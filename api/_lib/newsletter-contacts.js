const API = "https://api.resend.com";

async function resendRequest(
  path,
  method = "GET",
  body,
  allowNotFound = false
) {
  const key = process.env.RESEND_CONTACTS_API_KEY;

  if (!key) {
    throw new Error("RESEND_CONTACTS_API_KEY is not set");
  }

  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json"
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(8000)
  });

  if (response.status === 404 && allowNotFound) {
    return null;
  }

  if (!response.ok) {
    throw new Error(
      `Resend contacts request failed: ${response.status}`
    );
  }

  return response.json();
}

async function subscribeContact(email) {
  const segmentId = process.env.NEWSLETTER_SEGMENT_ID;

  if (!segmentId) {
    throw new Error("NEWSLETTER_SEGMENT_ID is not set");
  }

  const contactPath =
    `/contacts/${encodeURIComponent(email)}`;

  const existing = await resendRequest(
    contactPath,
    "GET",
    undefined,
    true
  );

  // Create a new contact in the newsletter segment.
  if (!existing) {
    await resendRequest("/contacts", "POST", {
      email,
      unsubscribed: false,
      segments: [
        { id: segmentId }
      ]
    });

    return "created";
  }

  // Preserve existing opt-outs.
  if (existing.unsubscribed) {
    return "unsubscribed";
  }

  // Add an existing active contact to the segment.
  await resendRequest(
    `${contactPath}/segments/${encodeURIComponent(segmentId)}`,
    "POST"
  );

  return "subscribed";
}

async function unsubscribeContact(email) {
  const contactPath =
    `/contacts/${encodeURIComponent(email)}`;

  await resendRequest(
    contactPath,
    "PATCH",
    { unsubscribed: true },
    true
  );
}

module.exports = {
  subscribeContact,
  unsubscribeContact
};
