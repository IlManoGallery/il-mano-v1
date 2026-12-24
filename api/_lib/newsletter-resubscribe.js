const { randomBytes, createHash } = require("node:crypto");
const { getRedis, getResend } = require("./clients");

const SITE = "https://www.ilmanogallery.com";
const INSTAGRAM = "https://www.instagram.com/ilmanogallery/";
const LINK_TTL = 30 * 60;
const COOLDOWN = 5 * 60;

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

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

  const safeAddress = escapeHtml(address)
    .replace(/\r\n|\r|\n/g, "<br>");

  const { data, error } = await resend.emails.send({
    from,
    to: [email],
    subject: "Confirm your IL MANO subscription",

    html: `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport"
    content="width=device-width, initial-scale=1">
  <title>Confirm your IL MANO subscription</title>
</head>

<body style="
  margin:0;
  padding:0;
  background-color:#FAF8F4;
  color:#111111;
  -webkit-text-size-adjust:100%;
">

  <table role="presentation"
    width="100%"
    cellspacing="0"
    cellpadding="0"
    border="0"
    bgcolor="#FAF8F4">

    <tr>
      <td align="center" style="padding:28px 20px;">

        <table role="presentation"
          width="100%"
          cellspacing="0"
          cellpadding="0"
          border="0"
          style="max-width:600px;">

          <!-- BRAND HEADER -->

          <tr>
            <td align="center"
              style="padding:30px 10px 30px;">

              <div style="
                font-family:Georgia,'Times New Roman',serif;
                font-size:34px;
                font-weight:400;
                letter-spacing:5px;
                line-height:1.4;
                color:#111111;
              ">
                IL MANO
              </div>

            </td>
          </tr>

          <!-- TOP DIVIDER -->

          <tr>
            <td style="
              border-top:1px solid #D1CCC3;
              font-size:0;
              line-height:0;
            ">&nbsp;</td>
          </tr>

          <!-- CONFIRMATION CONTENT -->

          <tr>
            <td align="center"
              style="padding:44px 18px 44px;">

              <h1 style="
                margin:0 0 26px;
                font-family:Georgia,'Times New Roman',serif;
                font-weight:400;
                font-size:34px;
                line-height:1.25;
                color:#111111;
              ">
                Welcome back.
              </h1>

              <p style="
                margin:0 0 26px;
                font-family:Georgia,'Times New Roman',serif;
                font-size:17px;
                line-height:1.8;
                color:#454545;
              ">
                We received a request to renew
                your IL&nbsp;MANO subscription.
              </p>

              <p style="
                margin:0 0 38px;
                font-family:Georgia,'Times New Roman',serif;
                font-size:16px;
                line-height:1.8;
                color:#454545;
              ">
                Confirm below to continue receiving
                updates on our upcoming collections,
                collaborations and releases.
              </p>

              <!-- CALL TO ACTION -->

              <table role="presentation"
                cellspacing="0"
                cellpadding="0"
                border="0"
                align="center">

                <tr>
                  <td bgcolor="#111111"
                    align="center">

                    <a href="${confirmUrl}"
                      style="
                        display:inline-block;
                        padding:18px 32px;
                        color:#FFFFFF;
                        font-family:Arial,sans-serif;
                        font-size:11px;
                        font-weight:400;
                        letter-spacing:2px;
                        text-decoration:none;
                        line-height:1.5;
                      ">
                      CONFIRM SUBSCRIPTION
                    </a>

                  </td>
                </tr>

              </table>

              <!-- CONFIRMATION NOTICE -->

              <p style="
                margin:26px 0 0;
                font-family:Arial,sans-serif;
                font-size:13px;
                line-height:1.8;
                color:#555555;
              ">
                This confirmation link expires in
                30 minutes. If you did not request
                this, no action is necessary.
              </p>

            </td>
          </tr>

          <!-- BOTTOM DIVIDER -->

          <tr>
            <td style="
              border-top:1px solid #D1CCC3;
              font-size:0;
              line-height:0;
            ">&nbsp;</td>
          </tr>

          <!-- FOOTER -->

          <tr>
            <td align="center"
              style="padding:36px 14px 24px;">

              <p style="
                margin:0 0 26px;
                font-family:Arial,sans-serif;
                font-size:12px;
                letter-spacing:2px;
                line-height:1.8;
              ">

                <a href="${INSTAGRAM}"
                  style="
                    color:#333333;
                    text-decoration:underline;
                  ">
                  INSTAGRAM
                </a>

                &nbsp;&nbsp;·&nbsp;&nbsp;

                <a href="${SITE}"
                  style="
                    color:#333333;
                    text-decoration:underline;
                  ">
                  WEBSITE
                </a>

              </p>

              <p style="
                margin:0 0 20px;
                font-family:Arial,sans-serif;
                font-size:13px;
                line-height:1.8;
                color:#555555;
              ">
                Il Mano Gallery Inc.<br>
                ${safeAddress}
              </p>

              <p style="
                margin:0 0 12px;
                font-family:Arial,sans-serif;
                font-size:12px;
                line-height:1.8;
                color:#555555;
              ">
                Your subscription will remain inactive
                until you confirm.
              </p>

            </td>
          </tr>

        </table>

      </td>
    </tr>

  </table>

</body>
</html>`,

    text: `Welcome back.

We received a request to renew your IL MANO subscription.

Confirm below to continue receiving updates on our
upcoming collections, collaborations and releases.

Confirm subscription:
${confirmUrl}

This confirmation link expires in 30 minutes.

If you did not request this, no action is necessary.
Your subscription will remain inactive until you confirm.

Instagram:
${INSTAGRAM}

Website:
${SITE}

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
