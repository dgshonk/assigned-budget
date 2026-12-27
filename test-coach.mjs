import { spawn } from "child_process";
import { setTimeout as delay } from "timers/promises";

const port = 8791;
const child = spawn(process.execPath, ["server.mjs"], {
  env: { ...process.env, PORT: String(port), XAI_API_KEY: "" },
  stdio: ["ignore", "pipe", "pipe"]
});

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

try {
  await delay(400);
  const home = await fetch("http://127.0.0.1:" + port + "/");
  assert(home.ok, "Home page should load");
  const html = await home.text();
  assert(html.includes("Assigned"), "Home page should be Assigned");

  const empty = await fetch("http://127.0.0.1:" + port + "/api/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question: "", snapshot: {} })
  });
  assert(empty.status === 400, "Empty question should be rejected");

  const status = await fetch("http://127.0.0.1:" + port + "/api/ask");
  const ready = await status.json();
  assert(status.ok && ready.ready === false, "Status should report that Grok is not ready without a key");

  const missing = await fetch("http://127.0.0.1:" + port + "/api/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question: "Where can I cut back?", snapshot: { month: "2026-12" } })
  });
  const payload = await missing.json();
  assert(missing.status === 503 && payload.fallback, "Missing API key should ask the page to use the local coach");
  console.log("Coach server checks passed.");
} finally {
  child.kill();
}
