const { randomBytes } = require("node:crypto");
const { getRedis } = require("./_lib/clients");
const { resubscribeKeys } = require("./_lib/newsletter-resubscribe");
const {
  resubscribeContact,
  unsubscribeContact
} = require("./_lib/newsletter-contacts");
const { sendWelcomeEmail } = require("./_lib/newsletter");

const SITE = "https://www.ilmanogallery.com";
const CONSENT_VERSION = "newsletter-resubscribe-v1";

const CONSENT_TEXT =
  "By confirming, you agree to receive email communications from IL MANO. Unsubscribe at any time. View our Privacy Policy.";

const CONSENT_PRIVACY_URL = "/privacy";

function renderPage(title, message, action) {
  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} · IL MANO</title>

  <style>
    * {
      box-sizing: border-box;
    }

    body {
      margin: 0;
      background: #FAF8F4;
      color: #111111;
      font-family: Georgia, "Times New Roman", serif;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 40px 20px;
    }

    main {
      width: 100%;
      max-width: 600px;
      text-align: center;
    }

    .brand {
      font-family: Georgia, "Times New Roman", serif;
      font-size: 34px;
      font-weight: 400;
      letter-spacing: 5px;
      line-height: 1.4;
      padding: 30px 10px;
      white-space: nowrap;
    }

    .content {
      border-top: 1px solid #D1CCC3;
      border-bottom: 1px solid #D1CCC3;
      padding: 44px 18px;
    }

    h1 {
      margin: 0 0 26px;
      font-size: 34px;
      font-weight: 400;
      line-height: 1.25;
      color: #111111;
    }

    p {
      margin: 0 auto 38px;
      max-width: 520px;
      font-size: 17px;
      line-height: 1.8;
      color: #454545;
      overflow-wrap: anywhere;
    }

    .content p a {
      color: inherit;
      text-decoration: underline;
      text-underline-offset: 3px;
    }

    form {
      margin: 0;
    }

    button, .button {
      display: inline-block;
      max-width: 100%;
      background: #111111;
      color: #ffffff;
      border: 1px solid #111111;
      padding: 17px 30px;
      min-height: 48px;
      text-decoration: none;
      font-family: Arial, sans-serif;
      font-size: 11px;
      font-weight: 500;
      letter-spacing: 1.8px;
      line-height: 1.6;
      cursor: pointer;
      border-radius: 0;
      transition: background 0.2s ease;
    }

    button:hover, .button:hover {
      background: #333333;
    }

    a:focus-visible,
    button:focus-visible {
      outline: 2px solid #555555;
      outline-offset: 4px;
    }

    footer {
      padding: 30px 10px 24px;
      font-family: Arial, sans-serif;
      font-size: 12px;
      line-height: 1.8;
      color: #555555;
    }

    .footer-links {
      display: flex;
      justify-content: center;
      align-items: center;
      flex-wrap: wrap;
      gap: 12px 22px;
      margin-bottom: 22px;
    }

    .footer-links a {
      color: #454545;
      text-decoration: underline;
      text-underline-offset: 3px;
      padding: 8px 0;
    }

    .copyright {
      font-size: 11px;
      color: #555555;
    }

    @media (max-width: 480px) {
      body {
        padding: 28px 20px;
      }

      .brand {
        font-size: 28px;
        letter-spacing: 4px;
        padding: 24px 0;
      }

      .content {
        padding: 34px 8px;
      }

      h1 {
        font-size: 28px;
        margin-bottom: 22px;
      }

      p {
        font-size: 16px;
        line-height: 1.7;
        margin-bottom: 30px;
      }

      button, .button {
        padding: 16px 22px;
      }

      footer {
        padding: 24px 0;
      }
    }
  </style>
</head>

<body>
  <main>

    <header class="brand">
      IL MANO
    </header>

    <section class="content">
      <h1>${title}</h1>
      <p>${message}</p>
      ${action}
    </section>

    <footer>

      <nav class="footer-links" aria-label="Footer">
        <a href="${SITE}/privacy">Privacy Policy</a>
        <a href="mailto:support@ilmanogallery.com">Client Services</a>
      </nav>

      <div class="copyright">
        &copy; ${new Date().getFullYear()} Il Mano Gallery Inc.
      </div>

    </footer>

  </main>
</body>
</html>`;
}

module.exports = async (req, res) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");

  const token = req.query?.token;

  const home = `<a class="button" href="${SITE}">RETURN HOME</a>`;

  const expired = () => res.status(400).send(renderPage(
    "Link no longer active.",
    "This confirmation link has expired or is no longer valid. Please request a new link through our website.",
    home
  ));

  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).end();
  }

  if (
    typeof token !== "string" ||
    !/^[a-f0-9]{64}$/.test(token)
  ) {
    return expired();
  }

  try {
    const redis = getRedis();

    let record = await redis.get(
      `ilmano:resubscribe-token:${token}`
    );

    if (typeof record === "string") {
      record = JSON.parse(record);
    }

    if (!record || typeof record.email !== "string") {
      return expired();
    }

    const email = record.email;
    const keys = resubscribeKeys(email, token);

    const current = await redis.get(keys.current);

    if (current !== token) {
      return expired();
    }

    // Opening the link alone does not restore a subscription.
    if (req.method === "GET") {
      return res.status(200).send(renderPage(
        "Welcome back.",
        CONSENT_TEXT
          .replace("IL MANO", "IL&nbsp;MANO")
          .replace(
            "Privacy Policy",
            `<a href="${SITE}${CONSENT_PRIVACY_URL}">Privacy Policy</a>`
          ),
        `<form method="POST" action="/api/resubscribe?token=${token}&amp;consentVersion=${CONSENT_VERSION}">
          <button type="submit">CONFIRM SUBSCRIPTION</button>
        </form>`
      ));
    }

    if (req.query?.consentVersion !== CONSENT_VERSION) {
      return res.status(400).send(renderPage(
        "Confirmation required.",
        "Please review the current subscription disclosure before confirming.",
        `<a class="button" href="/api/resubscribe?token=${token}">CONTINUE</a>`
      ));
    }

    const newToken = randomBytes(32).toString("hex");
    const now = new Date().toISOString();

    // Validate and consume the confirmation token atomically.
    const confirmed = await redis.eval(`
      local email = ARGV[1]
      local token = ARGV[2]

      local rawRequest = redis.call("GET", KEYS[1])

      if not rawRequest then
        return 0
      end

      if redis.call("GET", KEYS[2]) ~= token then
        return 0
      end

      local valid, request = pcall(cjson.decode, rawRequest)

      if not valid or type(request) ~= "table" or
         request.email ~= email or
         type(request.requestedAt) ~= "string" then
        return 0
      end

      if redis.call("HEXISTS", KEYS[6], email) == 1 then
        return 0
      end

      if redis.call("SISMEMBER", KEYS[3], email) == 1 then
        return 0
      end

      local raw = redis.call("HGET", KEYS[4], email)
      local meta = {}

      if raw then
        local ok, decoded = pcall(cjson.decode, raw)

        if ok and type(decoded) == "table" then
          meta = decoded
        end
      end

      if type(meta.unsubscribedAt) == "string" and
         meta.unsubscribedAt > request.requestedAt then
        return 0
      end

      meta.firstSubscribedAt =
        meta.firstSubscribedAt or meta.at or ARGV[4]

      meta.previousUnsubscribedAt =
        meta.unsubscribedAt or meta.previousUnsubscribedAt

      meta.at = ARGV[4]
      meta.source = request.source or "resubscribe"
      meta.status = "subscribed"
      meta.resubscribeVerifiedAt = ARGV[4]

      meta.resubscribeRequestedAt = request.requestedAt
      meta.resubscribeConsentMethod = "email-confirmation"
      meta.resubscribeConsentVersion = ARGV[5]
      meta.resubscribeConsentText = ARGV[6]
      meta.resubscribePrivacyPolicyUrl = ARGV[7]

      meta.unsubscribeToken = ARGV[3]
      meta.unsubscribedAt = nil
      meta.resendSync = "pending"

      redis.call("SADD", KEYS[3], email)
      redis.call("HSET", KEYS[4], email, cjson.encode(meta))
      redis.call("HSET", KEYS[5], ARGV[3], email)

      redis.call("DEL", KEYS[1], KEYS[2])

      return 1
    `, [
      keys.token,
      keys.current,
      "ilmano:subscribers",
      "ilmano:subscriber-meta",
      "ilmano:unsubscribe-tokens",
      "ilmano:newsletter-optout-pending"
    ], [
      email,
      token,
      newToken,
      now,
      CONSENT_VERSION,
      CONSENT_TEXT,
      CONSENT_PRIVACY_URL
    ]);

    if (confirmed !== 1) {
      return expired();
    }

    // Restore the verified subscription in Resend.
    try {
      await resubscribeContact(email);

      const synced = await redis.eval(`
        local raw = redis.call("HGET", KEYS[1], ARGV[1])

        if not raw then
          return 0
        end

        local ok, meta = pcall(cjson.decode, raw)

        if not ok or type(meta) ~= "table" or
           meta.unsubscribeToken ~= ARGV[2] or
           redis.call("SISMEMBER", KEYS[2], ARGV[1]) == 0 then
          return 0
        end

        meta.resendSync = "synced"

        redis.call("HSET", KEYS[1], ARGV[1], cjson.encode(meta))

        return 1
      `, [
        "ilmano:subscriber-meta",
        "ilmano:subscribers"
      ], [email, newToken]);

      // Preserve an unsubscribe that occurred during synchronization.
      if (synced !== 1) {
        await redis.hsetnx(
          "ilmano:newsletter-optout-pending",
          email,
          newToken
        );

        await unsubscribeContact(email);

        await redis.eval(`
          local pending = redis.call("HGET", KEYS[1], ARGV[1])

          if pending == ARGV[2] then
            redis.call("HDEL", KEYS[1], ARGV[1])
          end

          return 1
        `, [
          "ilmano:newsletter-optout-pending"
        ], [email, newToken]);

        return res.status(200).send(renderPage(
          "Subscription not restored.",
          "Your latest subscription preferences have been preserved.",
          home
        ));
      }

    } catch (e) {
      console.error("[resubscribe] Resend synchronization failed");

      return res.status(503).send(renderPage(
        "Confirmation received.",
        "Your request has been verified, but synchronization could not be completed. Please contact Client Services for assistance.",
        home
      ));
    }

    // Send a new welcome email and unsubscribe link.
    try {
      await sendWelcomeEmail(email, newToken);
    } catch (e) {
      console.error("[resubscribe] Welcome email failed");
    }

    return res.status(200).send(renderPage(
      "You're subscribed again.",
      "Welcome back to IL&nbsp;MANO. Your newsletter subscription has been restored.",
      home
    ));

  } catch (e) {
    console.error("[resubscribe] Request failed");

    return res.status(500).send(renderPage(
      "Something went wrong.",
      "Please contact support@ilmanogallery.com for assistance.",
      home
    ));
  }
};
