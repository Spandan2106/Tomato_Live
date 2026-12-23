    .digest("hex");

  return createOrderTransaction(
    customerId,
    normalizedKey,
    requestHash,
    input
  );
};
