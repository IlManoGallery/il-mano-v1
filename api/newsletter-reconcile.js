const { randomBytes } = require("node:crypto");
const { getRedis } = require("./_lib/clients");
const {
  reconcileContact,
  unsubscribeContact
} = require("./_lib/newsletter-contacts");

const SUBSCRIBERS = "ilmano:subscribers";
const META = "ilmano:subscriber-meta";
const TOKENS = "ilmano:unsubscribe-tokens";
const PENDING = "ilmano:newsletter-optout-pending";
const LOCK = "ilmano:newsletter-reconcile-lock";

const BATCH_SIZE = 8;
const TIME_BUDGET = 25000;

async function getBatch(redis, items, cursorKey) {
  const sorted = [...items].sort();

  if (!sorted.length) {
    return [];
  }

  const cursor = await redis.get(cursorKey);

  let start = sorted.findIndex(item => item > (cursor || ""));

  if (start === -1) {
    start = 0;
  }

  const rotated = sorted
    .slice(start)
    .concat(sorted.slice(0, start));

  return rotated.slice(0, BATCH_SIZE);
}

// Complete an unsubscribe only after Resend accepts it.
async function retryOptout(redis, email, token) {
  await unsubscribeContact(email);

  await redis.eval(`
    local email = ARGV[1]
    local token = ARGV[2]

    if redis.call("HGET", KEYS[4], email) ~= token then
      return 0
    end

    local raw = redis.call("HGET", KEYS[2], email)
    local meta = {}

    if raw then
      local ok, decoded = pcall(cjson.decode, raw)

      if ok and type(decoded) == "table" then
        meta = decoded
      end
    end

    local activeToken = meta.unsubscribeToken

    if activeToken and
       redis.call("HGET", KEYS[3], activeToken) == email then
      redis.call("HDEL", KEYS[3], activeToken)
    end

    if redis.call("HGET", KEYS[3], token) == email then
      redis.call("HDEL", KEYS[3], token)
    end

    meta.status = "unsubscribed"
    meta.unsubscribedAt = meta.unsubscribedAt or ARGV[3]
    meta.unsubscribeToken = nil
    meta.resendSync = "synced"

    redis.call("SREM", KEYS[1], email)
    redis.call("HSET", KEYS[2], email, cjson.encode(meta))
    redis.call("HDEL", KEYS[4], email)

    return 1
  `, [
    SUBSCRIBERS,
    META,
    TOKENS,
    PENDING
  ], [
    email,
    token,
    new Date().toISOString()
  ]);
}

async function reconcileSubscriber(redis, email) {
  const pendingOptout = await redis.hget(PENDING, email);

  if (pendingOptout) {
    return "skipped";
  }

  let meta = await redis.hget(META, email);

  if (typeof meta === "string") {
    meta = JSON.parse(meta);
  }

  if (
    !meta ||
    meta.status !== "subscribed" ||
    typeof meta.unsubscribeToken !== "string"
  ) {
    return "review";
  }

  const token = meta.unsubscribeToken;

  const outcome = await reconcileContact(
    email,
    meta.resendSync === "pending"
  );

  const updated = await redis.eval(`
    local email = ARGV[1]
    local raw = redis.call("HGET", KEYS[2], email)

    if not raw then
      return 0
    end

    local ok, meta = pcall(cjson.decode, raw)

    if not ok or type(meta) ~= "table" or
       meta.unsubscribeToken ~= ARGV[2] or
       redis.call("SISMEMBER", KEYS[1], email) == 0 or
       redis.call("HEXISTS", KEYS[4], email) == 1 then
      return 0
    end

    if ARGV[3] == "unsubscribed" then
      meta.status = "unsubscribed"
      meta.unsubscribedAt = ARGV[4]
      meta.unsubscribeToken = nil
      meta.resendSync = "synced"

      redis.call("SREM", KEYS[1], email)
      redis.call("HDEL", KEYS[3], ARGV[2])

    elseif ARGV[3] == "synced" then
      meta.resendSync = "synced"

    else
      meta.resendSync = "review"
    end

    redis.call("HSET", KEYS[2], email, cjson.encode(meta))

    return 1
  `, [
    SUBSCRIBERS,
    META,
    TOKENS,
    PENDING
  ], [
    email,
    token,
    outcome,
    new Date().toISOString()
  ]);

  // Preserve opt-outs that occur while recovery is running.
  if (updated === 0 && outcome === "synced") {
    await redis.hsetnx(PENDING, email, token);

    const pendingToken = await redis.hget(PENDING, email);

    if (pendingToken) {
      await retryOptout(redis, email, pendingToken);
    }

    return "skipped";
  }

  return outcome;
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");

    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  const secret = process.env.CRON_SECRET;

  if (
    !secret ||
    req.headers.authorization !== `Bearer ${secret}`
  ) {
    return res.status(401).json({
      error: "Unauthorized"
    });
  }

  const redis = getRedis();
  const runId = randomBytes(16).toString("hex");
  const started = Date.now();

  let locked = false;

  const summary = {
    optoutsRetried: 0,
    subscribersChecked: 0,
    synced: 0,
    unsubscribed: 0,
    review: 0,
    failed: 0,
    skipped: 0
  };

  try {
    // Prevent overlapping maintenance runs.
    locked = Boolean(await redis.set(LOCK, runId, {
      nx: true,
      ex: 120
    }));

    if (!locked) {
      return res.status(200).json({
        ok: true,
        message: "Maintenance already running"
      });
    }

    // Always prioritize unfinished unsubscribe requests.
    const pending = await redis.hgetall(PENDING) || {};

    const optoutBatch = await getBatch(
      redis,
      Object.keys(pending),
      "ilmano:reconcile-optout-cursor"
    );

    for (const email of optoutBatch) {
      if (Date.now() - started > TIME_BUDGET) {
        break;
      }

      try {
        await retryOptout(redis, email, pending[email]);
        summary.optoutsRetried++;
      } catch (e) {
        summary.failed++;
      }

      await redis.set(
        "ilmano:reconcile-optout-cursor",
        email
      );
    }

    // Do not repair signups while unsubscribe requests remain.
    const remainingOptouts = await redis.hlen(PENDING);

    if (remainingOptouts === 0) {
      const subscribers = await redis.smembers(SUBSCRIBERS);

      const batch = await getBatch(
        redis,
        subscribers,
        "ilmano:reconcile-subscriber-cursor"
      );

      for (const email of batch) {
        if (Date.now() - started > TIME_BUDGET) {
          break;
        }

        summary.subscribersChecked++;

        try {
          const result = await reconcileSubscriber(redis, email);

          if (result === "synced") {
            summary.synced++;
          } else if (result === "unsubscribed") {
            summary.unsubscribed++;
          } else if (result === "skipped") {
            summary.skipped++;
          } else {
            summary.review++;
          }

        } catch (e) {
          summary.failed++;
        }

        await redis.set(
          "ilmano:reconcile-subscriber-cursor",
          email
        );
      }
    }

    const report = {
      ...summary,
      remainingOptouts: await redis.hlen(PENDING),
      activeSubscribers: await redis.scard(SUBSCRIBERS),
      completedAt: new Date().toISOString()
    };

    await redis.set("ilmano:newsletter-reconcile-last-run", report);

    console.log("[newsletter-reconcile]", JSON.stringify(report));

    return res.status(200).json({
      ok: true,
      ...report
    });

  } catch (e) {
    console.error("[newsletter-reconcile] Maintenance failed");

    return res.status(500).json({
      error: "Maintenance failed"
    });

  } finally {
    if (locked) {
      try {
        await redis.eval(`
          if redis.call("GET", KEYS[1]) == ARGV[1] then
            return redis.call("DEL", KEYS[1])
          end

          return 0
        `, [LOCK], [runId]);

      } catch (e) {
        console.error("[newsletter-reconcile] Lock cleanup failed");
      }
    }
  }
};
