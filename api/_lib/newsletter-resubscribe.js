const { randomBytes, createHash } = require("node:crypto");
const { getRedis, getResend } = require("./clients");

const SITE = "https://www.ilmanogallery.com";
const LINK_TTL = 30 * 60;
const COOLDOWN = 5 * 60;

function resubscribeKeys(email, token) {
  const hash = createHash("sha256")
    .update(email)
    .digest("hex");

  return {
    token: `ilmano:resubscribe-token:${token}`,
    current: `ilmano:resubscribe-current:${hash}`,
    cooldown: `ilmano:resubscribe-cooldown:${hash}`
  };
}

async function requestResubscription(email, source) {
  const redis = getRedis();
  const resend = getResend();

  const from = process.env.NEWSLETTER_EMAIL_FROM;
  const address = process.env.NEWSLETTER_POSTAL_ADDRESS;

  if (!resend || !from || !address) {
    throw new Error("Newsletter configuration missing");
  }

  const token = randomBytes(32).toString("hex");
  const keys = resubscribeKeys(email, token);

  const record = JSON.stringify({
    email,
    source,
    requestedAt: new Date().toISOString()
  });

  // Store a temporary confirmation token and prevent
  // excessive confirmation email requests.
  const created = await redis.eval(`
    local email = ARGV[1]

    if redis.call("SISMEMBER", KEYS[4], email) == 1 then
      return 0
    end

    if redis.call("HEXISTS", KEYS[5], email) == 1 then
      return 0
    end

    local allowed = redis.call(
      "SET", KEYS[3], ARGV[2],
      "NX", "EX", ARGV[5]
    )

    if not allowed then
      return 0
    end

    redis.call(
      "SET", KEYS[1], ARGV[3],
      "EX", ARGV[4]
    )

    redis.call(
      "SET", KEYS[2], ARGV[2],
      "EX", ARGV[4]
    )

    return 1
  `, [
    keys.token,
    keys.current,
    keys.cooldown,
    "ilmano:subscribers",
    "ilmano:newsletter-optout-pending"
  ], [
    email,
    token,
    record,
    LINK_TTL,
    COOLDOWN
  ]);

  if (created !== 1) {
    return false;
  }

  const confirmUrl =
    `${SITE}/api/resubscribe?token=${token}`;

  const { data, error } = await resend.emails.send({
    from,
    to: [email],
    subject: "Confirm your IL MANO subscription",

    text: `Rejoin IL MANO.

A request was made to restore your newsletter subscription.

To confirm that you would like to receive emails
from IL MANO again, visit:

${confirmUrl}

This link expires in 30 minutes.

If you did not request this change, you can ignore
this email. Your subscription will remain inactive.

Il Mano Gallery Inc.
${address}`
  });

  if (error || !data?.id) {
    throw new Error("Confirmation email request failed");
  }

  return true;
}

module.exports = {
  requestResubscription,
  resubscribeKeys
};
