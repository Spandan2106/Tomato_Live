const { spawn } = require("node:child_process");
const { existsSync } = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const processes = [
  { name: "api", file: "dist/server.js" },
  { name: "outbox publisher", file: "dist/workers/outbox-publisher.worker.js" },
  { name: "dispatch worker", file: "dist/workers/dispatch.worker.js" },
  { name: "expiration worker", file: "dist/workers/offer-expiration.worker.js" }
];

// Each supervisor owns exactly one child per entry.
function supervise(specs, { cwd = root, graceMs = 15000 } = {}) {
  const children = new Set();
  let stopping = false;
  let forceTimer;

  const finish = () => {
    if (forceTimer) clearTimeout(forceTimer);
    process.off("SIGTERM", onTerm);
    process.off("SIGINT", onInt);
  };

  const stop = (reason, failed) => {
    if (stopping) return;
    stopping = true;
    process.exitCode = failed ? 1 : 0;
    console.log("Stopping Tomato Live processes: " + reason);
    if (children.size === 0) { finish(); return; }
    for (const child of children) {
      try { child.kill("SIGTERM"); } catch { /* Already stopped. */ }
    }
    forceTimer = setTimeout(() => {
      for (const child of children) {
        console.error("Forcing remaining child to stop.");
        try { child.kill("SIGKILL"); } catch { /* Already stopped. */ }
      }
    }, graceMs);
  };

  const onTerm = () => stop("SIGTERM", false);
  const onInt = () => stop("SIGINT", false);
  process.on("SIGTERM", onTerm);
  process.on("SIGINT", onInt);

  for (const spec of specs) {
    if (stopping) break;
    let child;
    try {
      child = spawn(process.execPath, [path.resolve(cwd, spec.file), ...(spec.args || [])], {
        cwd, env: process.env, stdio: "inherit"
      });
    } catch {
      stop(spec.name + " could not start", true);
      break;
    }
    children.add(child);
    child.once("error", () => stop(spec.name + " could not start", true));
    child.once("close", (code, signal) => {
      children.delete(child);
      if (!stopping) stop(spec.name + " exited (" + (signal || code) + ")", true);
      if (children.size === 0) finish();
    });
  }
  if (specs.length === 0) finish();
}

if (require.main === module) {
  const missing = processes.filter(spec => !existsSync(path.join(root, spec.file)));
  if (missing.length) {
    console.error("Missing build output. Run npm run build first.");
    process.exitCode = 1;
  } else {
    supervise(processes);
  }
}

module.exports = { supervise };
