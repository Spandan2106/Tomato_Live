  const requestHash = createHash("sha256")
    .update(JSON.stringify(input))
    .digest("hex");

  return createOrderTransaction(
    customerId,
    normalizedKey,
    requestHash,
    input
  );
};
