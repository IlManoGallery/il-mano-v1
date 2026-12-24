const { getResend } = require("./clients");

const SITE = "https://www.ilmanogallery.com";
const INSTAGRAM = "https://www.instagram.com/ilmanogallery/";

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function sendWelcomeEmail(email, token) {
  const resend = getResend();

  const from = process.env.NEWSLETTER_EMAIL_FROM;
  const address = process.env.NEWSLETTER_POSTAL_ADDRESS;

  if (!resend || !from || !address) {
    throw new Error("Newsletter email configuration missing");
  }

  if (
    typeof token !== "string" ||
    !/^[a-f0-9]{64}$/.test(token)
  ) {
    throw new Error("Invalid unsubscribe token");
  }

  const unsubscribeUrl =
    `${SITE}/api/unsubscribe?token=${token}`;

  const safeAddress = escapeHtml(address)
    .replace(/\r\n|\r|\n/g, "<br>");

  const { data, error } = await resend.emails.send({
    from,
    to: [email],
    subject: "Welcome to IL MANO",

    html: `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport"
    content="width=device-width, initial-scale=1">
  <title>Welcome to IL MANO</title>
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
      <td align="center" style="padding:40px 20px;">

        <table role="presentation"
          width="100%"
          cellspacing="0"
          cellpadding="0"
          border="0"
          style="max-width:600px;">

          <!-- BRAND HEADER -->

          <tr>
            <td align="center"
              style="padding:44px 10px 38px;">

              <div style="
                font-family:Georgia,'Times New Roman',serif;
                font-size:30px;
                font-weight:400;
                letter-spacing:7px;
                line-height:1.4;
                color:#111111;
              ">
                IL MANO
              </div>

              <div style="
                font-family:Georgia,'Times New Roman',serif;
                font-size:11px;
                font-weight:400;
                letter-spacing:6px;
                line-height:1.8;
                padding-top:8px;
                color:#111111;
              ">
                GALLERY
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

          <!-- WELCOME CONTENT -->

          <tr>
            <td align="center"
              style="padding:60px 18px 54px;">

              <h1 style="
                margin:0 0 30px;
                font-family:Georgia,'Times New Roman',serif;
                font-weight:400;
                font-size:34px;
                line-height:1.25;
                color:#111111;
              ">
                Welcome to IL MANO.
              </h1>

              <p style="
                margin:0 0 26px;
                font-family:Georgia,'Times New Roman',serif;
                font-size:17px;
                line-height:1.8;
                color:#454545;
              ">
                A dialogue between art,
                craftsmanship and individuality.
              </p>

              <p style="
                margin:0 0 38px;
                font-family:Georgia,'Times New Roman',serif;
                font-size:16px;
                line-height:1.8;
                color:#454545;
              ">
                You'll be among the first to discover
                our upcoming collections,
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

                    <a href="${SITE}"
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
                      DISCOVER IL MANO
                    </a>

                  </td>
                </tr>

              </table>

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
                You received this email because you
                subscribed to IL MANO newsletter updates.
              </p>

              <a href="${unsubscribeUrl}"
                style="
                  color:#555555;
                  font-family:Arial,sans-serif;
                  font-size:13px;
                  line-height:1.8;
                  text-decoration:underline;
                ">
                Unsubscribe
              </a>

            </td>
          </tr>

        </table>

      </td>
    </tr>

  </table>

</body>
</html>`,

    text: `Welcome to IL MANO.

A dialogue between art, craftsmanship and individuality.

You'll be among the first to discover our upcoming
collections, collaborations and releases.

Discover IL MANO:
${SITE}

Instagram:
${INSTAGRAM}

Il Mano Gallery Inc.
${address}

You received this email because you subscribed
to IL MANO newsletter updates.

Unsubscribe:
${unsubscribeUrl}`,

    headers: {
      "List-Unsubscribe": `<${unsubscribeUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"
    }
  });

  if (error || !data?.id) {
    throw new Error("Welcome email delivery request failed");
  }

  return data;
}

module.exports = { sendWelcomeEmail };
