const { getRedis } = require("./_lib/clients");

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
    body {
      margin: 0;
      background: #FAF8F4;
      color: #111;
      font-family: Georgia, serif;
      min-height: 100vh;
      display: grid;
      place-items: center;
    }
    main {
      max-width: 480px;
      padding: 32px;
      text-align: center;
    }
    h1 {
      font-size: 38px;
      font-weight: normal;
    }
    p {
      line-height: 1.7;
      color: #555;
    }
    .brand {
      letter-spacing: 5px;
      font-size: 20px;
    }
    button, .button {
      display: inline-block;
      background: #111;
      color: #fff;
      border: 0;
      padding: 16px 28px;
      text-decoration: none;
      font-size: 12px;
      letter-spacing: 2px;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <main>
    <div class="brand">IL MANO</div>
    <h1>${title}</h1>
    <p>${message}</p>
    ${action}
  </main>
</body>
</html>`;
}

module.exports = async (req, res) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");

  const token = req.query?.token;

  const home = `<a class="button" href="${SITE}">RETURN HOME</a>`;

  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).end();
  }

  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) {
    return res.status(400).send(renderPage(
      "Invalid link.",
      "This unsubscribe link is invalid. Please contact Client Services for assistance.",
      home
    ));
  }

  if (req.method === "GET") {
    return res.status(200).send(renderPage(
      "Manage your subscription.",
      "If you no longer wish to receive updates from IL MANO, please confirm below.",
      `<form method="POST" action="/api/unsubscribe?token=${token}">
        <button type="submit">UNSUBSCRIBE</button>
      </form>`
    ));
  }

  try {
    const redis = getRedis();

    await redis.eval(`
      local email = redis.call("HGET", KEYS[1], ARGV[1])

      if not email then
        return 0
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
      meta.unsubscribedAt = ARGV[2]
      meta.unsubscribeToken = nil

      redis.call("SREM", KEYS[2], email)
      redis.call("HSET", KEYS[3], email, cjson.encode(meta))
      redis.call("HDEL", KEYS[1], ARGV[1])

      return 1
    `, [
      "ilmano:unsubscribe-tokens",
      "ilmano:subscribers",
      "ilmano:subscriber-meta"
    ], [token, new Date().toISOString()]);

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
