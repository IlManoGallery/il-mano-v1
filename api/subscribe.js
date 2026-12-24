const { randomBytes } = require("node:crypto");
const { getRedis, getRatelimit, clientIp } = require("./_lib/clients");
const { sendWelcomeEmail } = require("./_lib/newsletter");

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

  const { email, source } = req.body || {};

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

      local existing = redis.call("SISMEMBER", KEYS[1], email)
      local raw = redis.call("HGET", KEYS[2], email)
      local meta = {}

      if raw then
        local ok, decoded = pcall(cjson.decode, raw)

        if ok and type(decoded) == "table" then
          meta = decoded
        end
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
      else
        meta.at = meta.at or ARGV[3]
        meta.source = meta.source or ARGV[4]
      end

      meta.status = "subscribed"
      meta.unsubscribeToken = token
      meta.unsubscribedAt = nil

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
      "ilmano:unsubscribe-tokens"
    ], [
      clean,
      token,
      now,
      signupSource
    ]);

    // Send a welcome email only for a new subscription.
    if (result === 1) {
      try {
        await sendWelcomeEmail(clean, token);
        console.log("[subscribe] Welcome email accepted by Resend");
      } catch (e) {
        console.error("[subscribe] Welcome email failed");
      }
    }

    return res.status(200).json({ ok: true });

  } catch (e) {
    console.error("[subscribe] Database operation failed");

    return res.status(500).json({
      error: "Something went wrong. Please try again."
    });
  }
};
