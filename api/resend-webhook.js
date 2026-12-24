const { createHmac, timingSafeEqual } = require("node:crypto");
const { getRedis } = require("./_lib/clients");

// Read the original request body for signature verification.
async function readRawBody(req) {
  const limit = 256 * 1024;

  if (Buffer.isBuffer(req.body)) {
    if (req.body.length > limit) {
      throw new Error("Request too large");
    }

    return req.body;
  }

  if (typeof req.body === "string") {
    const body = Buffer.from(req.body, "utf8");

    if (body.length > limit) {
      throw new Error("Request too large");
    }

    return body;
  }

  const chunks = [];
  let size = 0;

  for await (const chunk of req) {
    const buffer = Buffer.from(chunk);

    size += buffer.length;

    if (size > limit) {
      throw new Error("Request too large");
    }

    chunks.push(buffer);
  }

  return Buffer.concat(chunks);
}

// Verify that the webhook genuinely came from Resend.
function verifySignature(req, rawBody, secret) {
  const id = req.headers["svix-id"];
  const timestamp = req.headers["svix-timestamp"];
  const signatures = req.headers["svix-signature"];

  if (
    typeof id !== "string" ||
    typeof timestamp !== "string" ||
    typeof signatures !== "string"
  ) {
    return false;
  }

  if (!/^\d+$/.test(timestamp)) {
    return false;
  }

  const eventTime = Number(timestamp);
  const currentTime = Math.floor(Date.now() / 1000);

  // Reject requests outside the five-minute tolerance.
  if (
    !Number.isSafeInteger(eventTime) ||
    Math.abs(currentTime - eventTime) > 300
  ) {
    return false;
  }

  const secretBytes = Buffer.from(
    secret.slice("whsec_".length),
    "base64"
  );

  const expected = createHmac("sha256", secretBytes)
    .update(`${id}.${timestamp}.`)
    .update(rawBody)
    .digest();

  return signatures.split(/\s+/).some(signature => {
    const [version, value] = signature.split(",");

    if (version !== "v1" || !value) {
      return false;
    }

    const received = Buffer.from(value, "base64");

    return received.length === expected.length &&
      timingSafeEqual(received, expected);
  });
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");

    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  const secret = process.env.RESEND_WEBHOOK_SECRET;

  if (!secret || !secret.startsWith("whsec_")) {
    console.error("[resend-webhook] Signing secret missing");

    return res.status(503).json({
      error: "Webhook unavailable"
    });
  }

  let event;

  try {
    const rawBody = await readRawBody(req);

    if (!verifySignature(req, rawBody, secret)) {
      return res.status(400).json({
        error: "Invalid webhook signature"
      });
    }

    event = JSON.parse(rawBody.toString("utf8"));

  } catch (e) {
    return res.status(400).json({
      error: "Invalid webhook request"
    });
  }

  // Only process contact updates involving an unsubscribe.
  if (
    event?.type !== "contact.updated" ||
    event.data?.unsubscribed !== true
  ) {
    return res.status(200).json({ received: true });
  }

  const email = typeof event.data.email === "string"
    ? event.data.email.trim().toLowerCase()
    : "";

  if (
    email.length > 254 ||
    !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)
  ) {
    return res.status(400).json({
      error: "Invalid contact"
    });
  }

  const date = new Date(event.created_at);

  const now = Number.isFinite(date.getTime())
    ? date.toISOString()
    : new Date().toISOString();

  try {
    const redis = getRedis();

    await redis.eval(`
      local email = ARGV[1]
      local raw = redis.call("HGET", KEYS[2], email)
      local active = redis.call("SISMEMBER", KEYS[1], email)
      local pending = redis.call("HGET", KEYS[4], email)

      if not raw and active == 0 and not pending then
        return 0
      end

      local meta = {}

      if raw then
        local ok, decoded = pcall(cjson.decode, raw)

        if ok and type(decoded) == "table" then
          meta = decoded
        end
      end

      local token = meta.unsubscribeToken

      if token and
         redis.call("HGET", KEYS[3], token) == email then
        redis.call("HDEL", KEYS[3], token)
      end

      if pending and
         redis.call("HGET", KEYS[3], pending) == email then
        redis.call("HDEL", KEYS[3], pending)
      end

      meta.status = "unsubscribed"
      meta.unsubscribedAt = meta.unsubscribedAt or ARGV[2]
      meta.unsubscribeToken = nil
      meta.resendSync = "synced"

      redis.call("SREM", KEYS[1], email)
      redis.call("HSET", KEYS[2], email, cjson.encode(meta))
      redis.call("HDEL", KEYS[4], email)

      return 1
    `, [
      "ilmano:subscribers",
      "ilmano:subscriber-meta",
      "ilmano:unsubscribe-tokens",
      "ilmano:newsletter-optout-pending"
    ], [email, now]);

    console.log("[resend-webhook] Unsubscribe processed");

    return res.status(200).json({
      received: true
    });

  } catch (e) {
    console.error("[resend-webhook] Database operation failed");

    return res.status(500).json({
      error: "Webhook processing failed"
    });
  }
};

// Preserve the original request body for signature verification.
module.exports.config = {
  api: {
    bodyParser: false
  }
};
