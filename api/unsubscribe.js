const { getRedis } = require("./_lib/clients");
const { unsubscribeContact } = require("./_lib/newsletter-contacts");

const SITE = "https://www.ilmanogallery.com";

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

  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).end();
  }

  if (
    typeof token !== "string" ||
    !/^[a-f0-9]{64}$/.test(token)
  ) {
    return res.status(400).send(renderPage(
      "Invalid link.",
      "This unsubscribe link is invalid. Please contact Client Services for assistance.",
      home
    ));
  }

  const confirmForm = `
    <form method="POST" action="/api/unsubscribe?token=${token}">
<button type="submit">CONFIRM UNSUBSCRIBE</button>
</form>
  `;

  if (req.method === "GET") {
    return res.status(200).send(renderPage(
     "Unsubscribe.",
"Confirm below to stop receiving newsletter communications from IL MANO.",
      confirmForm
    ));
  }

  try {
    const redis = getRedis();

    // Remove the active subscription immediately
    // and record the pending Resend synchronization.
    const email = await redis.eval(`
      local email = redis.call("HGET", KEYS[1], ARGV[1])

      if not email then
        return false
      end

      local raw = redis.call("HGET", KEYS[3], email)
      local meta = {}

      if raw then
        local ok, decoded = pcall(cjson.decode, raw)

        if ok and type(decoded) == "table" then
          meta = decoded
        end
      end

      meta.status = "unsubscribed"
      meta.unsubscribedAt = meta.unsubscribedAt or ARGV[2]
      meta.unsubscribeToken = nil

      redis.call("SREM", KEYS[2], email)
      redis.call("HSET", KEYS[3], email, cjson.encode(meta))
      redis.call("HSET", KEYS[4], email, ARGV[1])

      return email
    `, [
      "ilmano:unsubscribe-tokens",
      "ilmano:subscribers",
      "ilmano:subscriber-meta",
      "ilmano:newsletter-optout-pending"
    ], [token, new Date().toISOString()]);

    if (typeof email !== "string" || !email) {
      return res.status(200).send(renderPage(
        "Link no longer active.",
        "This unsubscribe link has already been used or is no longer valid. Please contact Client Services if you need assistance.",
        home
      ));
    }

    // Synchronize the unsubscribe request with Resend.
    try {
      await unsubscribeContact(email);
    } catch (e) {
      console.error("[unsubscribe] Resend synchronization failed");

      return res.status(503).send(renderPage(
        "Request received.",
        "Your unsubscribe request has been recorded, but we could not complete synchronization. Please try again or contact support@ilmanogallery.com.",
        confirmForm
      ));
    }

    // Both systems have been updated.
    // Clear the pending request and invalidate the token.
    await redis.eval(`
      local pending = redis.call("HGET", KEYS[2], ARGV[1])

      if pending == ARGV[2] then
        redis.call("HDEL", KEYS[2], ARGV[1])
      end

      redis.call("HDEL", KEYS[1], ARGV[2])

      return 1
    `, [
      "ilmano:unsubscribe-tokens",
      "ilmano:newsletter-optout-pending"
    ], [email, token]);

    return res.status(200).send(renderPage(
      "You've been unsubscribed.",
      "You will no longer receive IL MANO newsletter communications from this mailing list.",
      home
    ));

  } catch (e) {
    console.error("[unsubscribe] Database operation failed");

    return res.status(500).send(renderPage(
      "Something went wrong.",
      "Please try again or contact support@ilmanogallery.com.",
      home
    ));
  }
};
