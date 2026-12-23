

  if (
    typeof recordedAt !== "string" ||
    !isoTimestampPattern.test(recordedAt)
  ) {
    return { success: false, message: "Invalid recordedAt timestamp" };
  }

  const timestamp = Date.parse(recordedAt);

  if (!Number.isFinite(timestamp)) {
    return { success: false, message: "Invalid recordedAt timestamp" };
  }

  // Allow 30 seconds of clock difference.
  if (timestamp > Date.now() + 30_000) {
    return {
      success: false,
      message: "Location timestamp cannot be in the future"
    };
  }

  return {
    success: true,
    data: { latitude, longitude, recordedAt }
  };
};
