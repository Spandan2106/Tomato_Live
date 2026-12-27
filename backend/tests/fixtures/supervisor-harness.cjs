const { supervise } = require("../../scripts/start-all.cjs");
const mode = process.argv[2];
const child = (name, argument) => ({
  name, file: "supervisor-child.cjs", args: [argument]
});
const specs = mode === "failure"
  ? [child("waiting", "wait"), child("exiting", "fail")]
  : [child("waiting", "wait"), child("unresponsive", "stubborn")];
supervise(specs, { cwd: __dirname, graceMs: 300 });
if (mode === "signal") {
  process.stdin.once("data", () => {
    process.stdin.destroy();
    process.emit("SIGTERM");
  });
}
