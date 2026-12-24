
runPublisher().catch((error) => {
  console.error("Publisher process failed:", error);
  process.exit(1);
});