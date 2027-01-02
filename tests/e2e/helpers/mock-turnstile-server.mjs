import { createServer } from "node:http";

// Local siteverify stand-in for the E2E and rate-limit suites. Playwright
// starts it next to the dev server and points TURNSTILE_SITEVERIFY_URL at
// it, so tests do not call the real Cloudflare endpoint.
const HOST = "127.0.0.1";
const PORT = 3198;
const EXPECTED_SECRET = "e2e-turnstile-secret";
const VALID_TOKEN = "e2e-turnstile-token";
const EXPECTED_ACTION = "signup";
const EXPECTED_HOSTNAME = "localhost";

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

function sendJson(res, status, payload) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(payload));
}

const server = createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("ok");
    return;
  }

  if (req.method !== "POST" || req.url !== "/siteverify") {
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("not found");
    return;
  }

  try {
    const raw = await readBody(req);
    const body = JSON.parse(raw);
    if (body.secret !== EXPECTED_SECRET) {
      sendJson(res, 200, {
        success: false,
        "error-codes": ["invalid-input-secret"],
      });
      return;
    }
    if (body.response !== VALID_TOKEN) {
      sendJson(res, 200, {
        success: false,
        "error-codes": ["invalid-input-response"],
      });
      return;
    }
    sendJson(res, 200, {
      success: true,
      challenge_ts: new Date().toISOString(),
      hostname: EXPECTED_HOSTNAME,
      action: EXPECTED_ACTION,
    });
  } catch (error) {
    sendJson(res, 400, {
      success: false,
      "error-codes": ["bad-request"],
      message: String(error),
    });
  }
});

server.listen(PORT, HOST);
