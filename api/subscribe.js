const { randomBytes } = require("node:crypto");
const { getRedis, getRatelimit, clientIp } = require("./_lib/clients");
const { sendWelcomeEmail } = require("./_lib/newsletter");
const {
  subscribeContact,
  unsubscribeContact
} = require("./_lib/newsletter-contacts");
const {
  requestResubscription
} = require("./_lib/newsletter-resubscribe");
const CONSENT_VERSION = "newsletter-signup-v1";

const CONSENT_TEXT =
  "By subscribing, you agree to receive email communications from IL MANO. Unsubscribe at any time. View our Privacy Policy.";

const CONSENT_PRIVACY_URL = "/privacy";
async function sendResubscribeResponse(res, email, source) {
  try {
    await requestResubscription(email, source);

    return res.status(202).json({
      ok: true,
      confirmationRequired: true
    });

  } catch (e) {
    console.error("[subscribe] Resubscription request failed");

    return res.status(503).json({
      error: "Please try again in a few minutes."
    });
  }
}

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const { success } = await getRatelimit().limit(
      "newsletter:" + clientIp(req)
    );

    if (!success) {
      return res.status(429).json({
        error: "Too many requests. Please try again in a moment."
      });
    }
  } catch (e) {
    console.error("[subscribe] Rate limit check failed");

    return res.status(503).json({
      error: "Please try again in a moment."
    });
  }

const { email, source, consentVersion } = req.body || {};
  
  const clean = typeof email === "string"
    ? email.trim().toLowerCase()
    : "";

  if (
    clean.length > 254 ||
    !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)
  ) {
    return res.status(400).json({
      error: "Please enter a valid email."
    });
  }
if (consentVersion !== CONSENT_VERSION) {
  return res.status(400).json({
    error: "Please refresh the page and try again."
  });
}
  try {
    const redis = getRedis();
    const token = randomBytes(32).toString("hex");
    const now = new Date().toISOString();

    const signupSource = typeof source === "string"
      ? source.slice(0, 30)
      : "unknown";

    const result = await redis.eval(`
      local email = ARGV[1]
      local token = ARGV[2]

      if redis.call("HEXISTS", KEYS[4], email) == 1 then
        return -1
      end

      local existing = redis.call("SISMEMBER", KEYS[1], email)
      local raw = redis.call("HGET", KEYS[2], email)
      local meta = {}

      if raw then
        local ok, decoded = pcall(cjson.decode, raw)

        if ok and type(decoded) == "table" then
          meta = decoded
        end
      end

   -- Previously unsubscribed contacts must verify first.
      if existing == 0 and meta.status == "unsubscribed" then
        return 3
      end

      if existing == 1 and meta.unsubscribeToken then
        local owner = redis.call(
          "HGET", KEYS[3], meta.unsubscribeToken
        )

        if owner == email then
          return 0
        end
      end

     if existing == 0 then
  meta.at = ARGV[3]
  meta.source = ARGV[4]

  meta.consentedAt = ARGV[3]
  meta.consentMethod = "newsletter-signup"
  meta.consentVersion = ARGV[5]
  meta.consentText = ARGV[6]
  meta.privacyPolicyUrl = ARGV[7]
else
  meta.at = meta.at or ARGV[3]
  meta.source = meta.source or ARGV[4]
end

      meta.status = "subscribed"
      meta.unsubscribeToken = token
      meta.unsubscribedAt = nil
      meta.resendSync = "pending"

      redis.call("SADD", KEYS[1], email)
      redis.call("HSET", KEYS[2], email, cjson.encode(meta))
      redis.call("HSET", KEYS[3], token, email)

      if existing == 0 then
        return 1
      end

      return 2
    `, [
      "ilmano:subscribers",
      "ilmano:subscriber-meta",
      "ilmano:unsubscribe-tokens",
      "ilmano:newsletter-optout-pending"
   ], [
  clean,
  token,
  now,
  signupSource,
  CONSENT_VERSION,
  CONSENT_TEXT,
  CONSENT_PRIVACY_URL
]);

    if (result === -1) {
      return res.status(503).json({
        error: "Please try again later or contact Client Services."
      });
    }

    if (result === 0) {
      return res.status(200).json({ ok: true });
    }

    // Send confirmation instead of automatically resubscribing.
    if (result === 3) {
      return sendResubscribeResponse(
        res,
        clean,
        signupSource
      );
    }

    // Synchronize new subscribers with Resend.
    try {
      const sync = await subscribeContact(clean);

      const finalized = await redis.eval(`
        local email = ARGV[1]
        local token = ARGV[2]
        local sync = ARGV[3]

        local raw = redis.call("HGET", KEYS[2], email)

        if not raw then
          return 0
        end

        local ok, meta = pcall(cjson.decode, raw)

        if not ok or type(meta) ~= "table" then
          return 0
        end

        if meta.unsubscribeToken ~= token or
           redis.call("SISMEMBER", KEYS[1], email) == 0 then
          return 0
        end

        if sync == "unsubscribed" then
          meta.status = "unsubscribed"
          meta.unsubscribedAt = ARGV[4]
          meta.unsubscribeToken = nil
          meta.resendSync = "suppressed"

          redis.call("SREM", KEYS[1], email)
          redis.call("HDEL", KEYS[3], token)
          redis.call("HSET", KEYS[2], email, cjson.encode(meta))

          return 2
        end

        meta.resendSync = "synced"

        redis.call("HSET", KEYS[2], email, cjson.encode(meta))

        return 1
      `, [
        "ilmano:subscribers",
        "ilmano:subscriber-meta",
        "ilmano:unsubscribe-tokens"
      ], [
        clean,
        token,
        sync,
        new Date().toISOString()
      ]);

      // Protect concurrent unsubscribe requests.
      if (finalized === 0 && sync !== "unsubscribed") {
        await redis.hsetnx(
          "ilmano:newsletter-optout-pending",
          clean,
          token
        );

        await unsubscribeContact(clean);

        await redis.eval(`
          local pending = redis.call("HGET", KEYS[1], ARGV[1])

          if pending == ARGV[2] then
            redis.call("HDEL", KEYS[1], ARGV[1])
          end

          return 1
        `, [
          "ilmano:newsletter-optout-pending"
        ], [clean, token]);
      }

      // Existing Resend opt-outs also require confirmation.
      if (finalized === 2) {
        return sendResubscribeResponse(
          res,
          clean,
          signupSource
        );
      }

      if (result === 1 && finalized === 1) {
        try {
          await sendWelcomeEmail(clean, token);

          console.log(
            "[subscribe] Welcome email accepted by Resend"
          );
        } catch (e) {
          console.error("[subscribe] Welcome email failed");
        }
      }

    } catch (e) {
      console.error("[subscribe] Resend synchronization failed");
    }

    return res.status(200).json({ ok: true });

  } catch (e) {
    console.error("[subscribe] Database operation failed");

    return res.status(500).json({
      error: "Something went wrong. Please try again."
    });
  }
};
