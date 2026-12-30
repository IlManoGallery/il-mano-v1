const { Ratelimit } = require("@upstash/ratelimit");
const {
  getRedis,
  getResend,
  clientIp
} = require("./_lib/clients");

const ROUTES = {
  general: {
    label: "General inquiry",
    email: "info@ilmanogallery.com"
  },
  orders: {
    label: "Order inquiry",
    email: "support@ilmanogallery.com"
  },
  shipping: {
    label: "Shipping inquiry",
    email: "support@ilmanogallery.com"
  },
  returns: {
    label: "Return inquiry",
    email: "support@ilmanogallery.com"
  },
  products: {
    label: "Product inquiry",
    email: "support@ilmanogallery.com"
  },
  authentication: {
    label: "Authentication inquiry",
    email: "support@ilmanogallery.com"
  },
  partnerships: {
    label: "Collaboration & partnership inquiry",
    email: "partnerships@ilmanogallery.com"
  },
  press: {
    label: "Press & media inquiry",
    email: "press@ilmanogallery.com"
  },
  privacy: {
    label: "Privacy inquiry",
    email: "privacy@ilmanogallery.com"
  }
};

let contactLimit;
let globalLimit;

function getContactLimits() {
  if (!contactLimit || !globalLimit) {
    const redis = getRedis();

    contactLimit = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(5, "10 m"),
      prefix: "ilmano:contact:ratelimit",
      timeout: 3000
    });

    globalLimit = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(40, "1 h"),
      prefix: "ilmano:contact:global",
      timeout: 3000
    });
  }

  return { contactLimit, globalLimit };
}

function cleanField(value) {
  return typeof value === "string"
    ? value.trim()
    : "";
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");

    return res.status(405).json({
      error: "Method not allowed."
    });
  }

  const contentType = String(
    req.headers["content-type"] || ""
  ).split(";")[0].trim().toLowerCase();

  if (contentType !== "application/json") {
    return res.status(415).json({
      error: "Unsupported request format."
    });
  }

  let stage = "Rate limiter initialization";

  try {
    const limits = getContactLimits();

    // Individual rate limit.
    stage = "IP rate limiting";

    const limit = await limits.contactLimit.limit(
      clientIp(req)
    );

    if (limit.reason === "timeout") {
      throw new Error("Rate limit unavailable");
    }

    if (!limit.success) {
      return res.status(429).json({
        error: "Too many inquiries. Please try again later."
      });
    }

    // Validate submitted information.
    stage = "Form validation";

    const body = req.body || {};

    const name = cleanField(body.name);
    const email = cleanField(body.email);
    const category = cleanField(body.category);
    const orderNumber = cleanField(body.orderNumber);
    const message = cleanField(body.message);

    // Hidden spam-prevention field.
    if (body.website) {
      return res.status(400).json({
        error: "Unable to submit your inquiry."
      });
    }

    if (
      !name ||
      name.length > 100 ||
      /[\r\n]/.test(name)
    ) {
      return res.status(400).json({
        error: "Please enter a valid name."
      });
    }

    if (
      !email ||
      email.length > 254 ||
      !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(email)
    ) {
      return res.status(400).json({
        error: "Please enter a valid email address."
      });
    }

    if (!Object.prototype.hasOwnProperty.call(
      ROUTES, category
    )) {
      return res.status(400).json({
        error: "Please select an inquiry type."
      });
    }

    if (
      orderNumber.length > 100 ||
      /[\r\n]/.test(orderNumber)
    ) {
      return res.status(400).json({
        error: "Please enter a valid order number."
      });
    }

    if (!message || message.length > 5000) {
      return res.status(400).json({
        error: "Please enter a valid message."
      });
    }

    // Determine destination and sender configuration.
    stage = "Email configuration";

    const route = ROUTES[category];
    const resend = getResend();
    const from = process.env.CONTACT_EMAIL_FROM;

    if (!resend || !from) {
      throw new Error("Contact email unavailable");
    }

    // Protect email sending capacity across all visitors.
    stage = "Global rate limiting";

    const global = await limits.globalLimit.limit("all");

    if (global.reason === "timeout") {
      throw new Error("Rate limit unavailable");
    }

    if (!global.success) {
      return res.status(429).json({
        error: "Please try again later or contact us by email."
      });
    }

    // Send inquiry through Resend.
    stage = "Resend email sending";

    const { data, error } = await resend.emails.send({
      from,
      to: [route.email],
      replyTo: email,
      subject: `[IL MANO] ${route.label}`,
      text: [
        "NEW WEBSITE INQUIRY",
        "",
        `Name: ${name}`,
        `Email: ${email}`,
        `Category: ${route.label}`,
        `Order number: ${orderNumber || "Not provided"}`,
        `Submitted: ${new Date().toISOString()}`,
        "",
        "MESSAGE",
        "",
        message
      ].join("\n")
    });

    if (error || !data?.id) {
      console.error("[contact] Resend rejection", {
  type: error?.name,
  status: error?.statusCode,
  message: error?.message
});

      throw new Error("Resend rejected inquiry");
    }

    console.log("[contact] Inquiry accepted by Resend");

    return res.status(200).json({
      ok: true
    });

  } catch (e) {
    console.error("[contact] Inquiry submission failed", {
      stage,
      errorType: e?.name,
      resendConfigured: Boolean(process.env.RESEND_API_KEY),
      senderConfigured: Boolean(process.env.CONTACT_EMAIL_FROM),
      rateLimitTimeout: e?.message === "Rate limit unavailable"
    });

    return res.status(503).json({
      error: "We could not send your inquiry. Please try again or contact us by email."
    });
  }
};
