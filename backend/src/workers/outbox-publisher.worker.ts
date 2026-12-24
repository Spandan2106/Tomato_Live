};

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());

runPublisher().catch((error) => {
  console.error("Publisher process failed:", error);
  process.exit(1);
});