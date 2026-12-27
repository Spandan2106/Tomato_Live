const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const path = require("node:path");

function runHarness(mode, signalOnReady = false) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [
      path.join(__dirname, "fixtures/supervisor-harness.cjs"), mode
    ], { stdio: ["pipe", "pipe", "pipe"] });
    let output = "";
    let sent = false;
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Supervisor test timed out"));
    }, 7000);
    child.stdout.on("data", chunk => {
      output += chunk;
      if (signalOnReady && !sent && output.includes("fixture-ready wait") &&
          output.includes("fixture-ready stubborn")) {
        sent = true;
        if (mode === "signal") child.stdin.end("stop");
        else child.kill("SIGTERM");
      }
    });
    child.stderr.on("data", chunk => { output += chunk; });
    child.once("error", error => { clearTimeout(timeout); reject(error); });
    child.once("close", (code, signal) => {
      clearTimeout(timeout);
      resolve({ code, signal, output });
    });
  });
}

test("an unexpected child exit fails the supervisor and stops siblings", async () => {
  const result = await runHarness("failure");
  assert.equal(result.code, 1);
  assert.match(result.output, /exiting exited/);
  if (process.platform !== "win32") assert.match(result.output, /fixture-stopped wait/);
});

test("the shutdown handler exits successfully after stopping children", async () => {
  const result = await runHarness("signal", true);
  assert.equal(result.code, 0);
  assert.match(result.output, /Stopping Tomato Live processes: SIGTERM/);
});

test("SIGTERM stops children and forces an unresponsive child", {
  skip: process.platform === "win32" && "POSIX signal handling required"
}, async () => {
  const result = await runHarness("shutdown", true);
  assert.equal(result.code, 0);
  assert.match(result.output, /fixture-stopped wait/);
  assert.match(result.output, /Forcing remaining child to stop/);
});
