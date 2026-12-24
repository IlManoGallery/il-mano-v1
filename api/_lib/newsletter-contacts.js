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

// Only call this after the customer has verified
// their resubscription request.
async function resubscribeContact(email) {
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

  // Restore the contact if it does not exist in Resend.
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

  // Ensure the contact belongs to the newsletter segment.
  const segments = await resendRequest(
    `${contactPath}/segments`
  );

  const belongsToSegment = Array.isArray(segments.data) &&
    segments.data.some(segment => segment.id === segmentId);

  if (!belongsToSegment) {
    if (segments.has_more) {
      throw new Error("Segment membership requires review");
    }

    await resendRequest(
      `${contactPath}/segments/${encodeURIComponent(segmentId)}`,
      "POST"
    );
  }

  // Restore the verified contact's subscription.
  await resendRequest(
    contactPath,
    "PATCH",
    { unsubscribed: false }
  );

  return "resubscribed";
}

// Check a contact and repair an incomplete signup
// without reversing an existing unsubscribe.
async function reconcileContact(email, pendingSignup) {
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

  if (!existing) {
    // Only create a missing contact if its signup
    // genuinely needs to finish synchronizing.
    if (pendingSignup) {
      await resendRequest("/contacts", "POST", {
        email,
        unsubscribed: false,
        segments: [
          { id: segmentId }
        ]
      });

      return "synced";
    }

    return "missing";
  }

  // Never automatically override an unsubscribe.
  if (existing.unsubscribed) {
    return "unsubscribed";
  }

  if (pendingSignup) {
    const segments = await resendRequest(
      `${contactPath}/segments`
    );

    const belongsToSegment = Array.isArray(segments.data) &&
      segments.data.some(segment => segment.id === segmentId);

    if (!belongsToSegment) {
      if (segments.has_more) {
        return "review";
      }

      await resendRequest(
        `${contactPath}/segments/${encodeURIComponent(segmentId)}`,
        "POST"
      );
    }
  }

  return "synced";
}

module.exports = {
  subscribeContact,
  unsubscribeContact,
  resubscribeContact,
  reconcileContact
};
