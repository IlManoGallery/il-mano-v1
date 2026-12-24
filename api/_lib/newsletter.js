const { getResend } = require("./clients");

const SITE = "https://www.ilmanogallery.com";

async function sendWelcomeEmail(email, token) {
  const resend = getResend();

  const from = process.env.NEWSLETTER_EMAIL_FROM;
  const address = process.env.NEWSLETTER_POSTAL_ADDRESS;

  if (!resend || !from || !address) {
    throw new Error("Newsletter email configuration missing");
  }

  if (!/^[a-f0-9]{64}$/.test(token)) {
    throw new Error("Invalid unsubscribe token");
  }

  const unsubscribeUrl =
    `${SITE}/api/unsubscribe?token=${token}`;

  const { data, error } = await resend.emails.send({
    from,
    to: [email],
    subject: "Welcome to IL MANO",

    text: `Welcome to IL MANO.

Thank you for joining us.

You'll receive updates on upcoming collections,
artist collaborations, new releases and restocks.

Explore IL MANO:
${SITE}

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
