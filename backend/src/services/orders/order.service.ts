    .update(JSON.stringify(input))
    .digest("hex");

  return createOrderTransaction(
    customerId,
    normalizedKey,
    requestHash,
    input
  );
};
