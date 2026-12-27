import { createServer } from "http";
import { readFile } from "fs/promises";
import { extname, join, normalize } from "path";
import { fileURLToPath } from "url";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const PORT = Number(process.env.PORT) || 8000;
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

function send(res, status, body, type = "application/json; charset=utf-8") {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(body);
}

function safePath(urlPath) {
  const clean = decodeURIComponent((urlPath || "/").split("?")[0]);
  const rel = clean === "/" ? "index.html" : clean.replace(/^\/+/, "");
  const full = normalize(join(ROOT, rel));
  if (!full.startsWith(ROOT)) return null;
  return full;
}

async function readBody(req, limit = 80000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error("Request too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function clipSnapshot(raw) {
  const snap = raw && typeof raw === "object" ? raw : {};
  const cats = Array.isArray(snap.categories) ? snap.categories.slice(0, 40) : [];
  const lines = Array.isArray(snap.lines) ? snap.lines.slice(0, 40) : [];
  return {
    month: String(snap.month || "").slice(0, 7),
    leftToAssign: Number(snap.leftToAssign) || 0,
    overspent: Number(snap.overspent) || 0,
    cashIn: Number(snap.cashIn) || 0,
    cashOut: Number(snap.cashOut) || 0,
    cashLeft: Number(snap.cashLeft) || 0,
    sideBusiness: snap.sideBusiness || {},
    categories: cats.map((c) => ({
      name: String(c.name || "").slice(0, 80),
      kind: String(c.kind || "").slice(0, 20),
      plan: Number(c.plan) || 0,
      used: Number(c.used) || 0
    })),
    lines: lines.map((t) => ({
      date: String(t.date || "").slice(0, 10),
      payee: String(t.payee || "").slice(0, 80),
      category: String(t.category || "").slice(0, 80),
      amount: Number(t.amount) || 0
    }))
  };
}

async function askGrok(question, snapshot) {
  const key = process.env.XAI_API_KEY;
  if (!key) {
    const err = new Error("AI is not configured");
    err.code = "NO_KEY";
    throw err;
  }
  const response = await fetch("https://api.grok.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: "grok-4.7",
      input: [
        {
          role: "system",
          content: "You are the coach inside Assigned, a personal zero-based budget. Answer only from the budget snapshot. Use dollars. Be direct and practical. Do not invent transactions. If the snapshot is empty, say so and tell the user to import a Cash App statement or add a line. Keep answers under 180 words."
        },
        {
          role: "user",
          content: "Question: " + question + "\n\nBudget snapshot:\n" + JSON.stringify(snapshot)
        }
      ]
    })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error && data.error.message ? data.error.message : "Grok request failed");
  }
  const text = data.output_text || (Array.isArray(data.output) ? data.output.map((item) => {
    if (item.content) return item.content.map((part) => part.text || "").join("");
    return item.text || "";
  }).join("\n") : "");
  if (!String(text).trim()) throw new Error("Grok returned an empty answer");
  return String(text).trim();
}

const server = createServer(async (req, res) => {
  try {
    if (req.method === "GET" && req.url === "/api/ask") {
      return send(res, 200, JSON.stringify({ ready: !!process.env.XAI_API_KEY }));
    }
    if (req.method === "POST" && req.url === "/api/ask") {
      const body = JSON.parse(await readBody(req) || "{}");
      const question = String(body.question || "").trim().slice(0, 400);
      if (!question) return send(res, 400, JSON.stringify({ error: "Ask a question." }));
      try {
        const answer = await askGrok(question, clipSnapshot(body.snapshot));
        return send(res, 200, JSON.stringify({ answer, source: "grok" }));
      } catch (err) {
        if (err.code === "NO_KEY") return send(res, 503, JSON.stringify({ error: "AI key missing", fallback: true }));
        return send(res, 502, JSON.stringify({ error: err.message || "AI request failed", fallback: true }));
      }
    }
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "Method not allowed", "text/plain; charset=utf-8");
    const file = safePath(req.url);
    if (!file) return send(res, 400, "Bad path", "text/plain; charset=utf-8");
    const data = await readFile(file);
    send(res, 200, data, TYPES[extname(file)] || "application/octet-stream");
  } catch (err) {
    if (err && err.code === "ENOENT") return send(res, 404, "Not found", "text/plain; charset=utf-8");
    send(res, 500, JSON.stringify({ error: "Server error" }));
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("Assigned running on " + PORT);
});
