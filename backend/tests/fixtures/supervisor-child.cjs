const mode = process.argv[2];
console.log("fixture-ready " + mode);
if (mode === "fail") {
  setTimeout(() => process.exit(0), 200);
} else {
  process.on("SIGTERM", () => {
    if (mode === "stubborn") return;
    console.log("fixture-stopped " + mode);
    process.exit(0);
  });
  // Bound the fixture lifetime even if the harness itself fails.
  setTimeout(() => process.exit(2), 4000);
}
