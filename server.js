/* =========================================================
   server.js — Studio Sertifikat
   Template siap pakai + QR verifikasi + penyimpanan JSON
   Jalankan: npm start   (Node 18+)
   ========================================================= */
"use strict";

const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

const ROOT = __dirname;
const PORT = parseInt(process.env.PORT || "3000", 10);
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, "data");
const DATA_FILE = path.join(DATA_DIR, "certificates.json");
const ADMIN_FILE = path.join(DATA_DIR, "admin.json");
const ADMIN_KEY = process.env.ADMIN_KEY || "";
const SESSION_COOKIE = "pma_admin";
const SESSION_TTL = 7 * 24 * 60 * 60 * 1000;

/* ---------------- alamat publik ---------------- */

function lanAddress() {
  const nets = os.networkInterfaces();
  const names = Object.keys(nets);
  for (let i = 0; i < names.length; i++) {
    const list = nets[names[i]] || [];
    for (let j = 0; j < list.length; j++) {
      const net = list[j];
      if (net && net.family === "IPv4" && !net.internal) return net.address;
    }
  }
  return "";
}

function publicBaseFor(req) {
  const explicit = String(process.env.PUBLIC_BASE_URL || "").trim().replace(/\/+$/, "");
  if (explicit) return explicit;

  const host = String((req && req.headers.host) || "").trim();
  if (host && !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host)) {
    const proto = String(req.headers["x-forwarded-proto"] || "http").split(",")[0].trim() || "http";
    return proto + "://" + host;
  }

  const csName = process.env.CODESPACE_NAME;
  const csDomain = process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN;
  if (csName && csDomain) {
    return "https://" + csName + "-" + PORT + "." + csDomain;
  }

  const ip = lanAddress();
  return ip ? "http://" + ip + ":" + PORT : "";
}

fs.mkdirSync(DATA_DIR, { recursive: true });

/* ---------------- admin auth ---------------- */

const sessions = new Map();
const loginFails = new Map();
let admin = loadAdmin();

if (!admin && process.env.ADMIN_PASSWORD) {
  const initial = String(process.env.ADMIN_PASSWORD);
  if (initial.length >= 8) saveAdminPassword(initial);
  else console.warn("[auth] ADMIN_PASSWORD minimal 8 karakter — diabaikan");
}

function loadAdmin() {
  try {
    const raw = fs.readFileSync(ADMIN_FILE, "utf8");
    const data = JSON.parse(raw);
    if (data && typeof data.salt === "string" && typeof data.hash === "string") return data;
    return null;
  } catch (e) {
    return null;
  }
}

function saveAdminPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  const data = { salt, hash, createdAt: new Date().toISOString() };
  const tmp = ADMIN_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(tmp, ADMIN_FILE);
  admin = data;
}

function verifyAdminPassword(password) {
  if (!admin || !admin.salt || !admin.hash) return false;
  const hash = crypto.scryptSync(password, admin.salt, 64);
  const stored = Buffer.from(admin.hash, "hex");
  return hash.length === stored.length && crypto.timingSafeEqual(hash, stored);
}

function parseCookies(req) {
  const out = {};
  const raw = String((req && req.headers.cookie) || "");
  raw.split(";").forEach((part) => {
    const idx = part.indexOf("=");
    if (idx < 0) return;
    const key = part.slice(0, idx).trim();
    if (!key) return;
    try {
      out[key] = decodeURIComponent(part.slice(idx + 1).trim());
    } catch (e) {
      out[key] = part.slice(idx + 1).trim();
    }
  });
  return out;
}

function currentSession(req) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return "";
  const expires = sessions.get(token);
  if (!expires || expires <= Date.now()) {
    if (expires) sessions.delete(token);
    return "";
  }
  return token;
}

function isAuthenticated(req) {
  if (currentSession(req)) return true;
  const key = String(req.headers["x-admin-key"] || "");
  return !!(ADMIN_KEY && key === ADMIN_KEY);
}

function requestIsSecure(req) {
  const proto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim();
  return proto === "https" || !!req.socket.encrypted;
}

function createSession(req, res) {
  const token = crypto.randomBytes(32).toString("base64url");
  sessions.set(token, Date.now() + SESSION_TTL);
  const secure = requestIsSecure(req) ? "; Secure" : "";
  res.setHeader(
    "Set-Cookie",
    SESSION_COOKIE + "=" + token + "; HttpOnly; Path=/; SameSite=Lax; Max-Age=" + Math.floor(SESSION_TTL / 1000) + secure
  );
  return token;
}

function destroySession(req, res) {
  const token = currentSession(req);
  if (token) sessions.delete(token);
  const secure = requestIsSecure(req) ? "; Secure" : "";
  res.setHeader(
    "Set-Cookie",
    SESSION_COOKIE + "=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0" + secure
  );
}

function clientIp(req) {
  const forwarded = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  return forwarded || req.socket.remoteAddress || "unknown";
}

function loginBlocked(ip) {
  const rec = loginFails.get(ip);
  if (!rec) return false;
  if (Date.now() - rec.first > 15 * 60 * 1000) {
    loginFails.delete(ip);
    return false;
  }
  return rec.count >= 10;
}

function noteLoginFail(ip) {
  const now = Date.now();
  const rec = loginFails.get(ip);
  if (!rec || now - rec.first > 15 * 60 * 1000) loginFails.set(ip, { count: 1, first: now });
  else rec.count += 1;
}

function handleAuthStatus(req, res) {
  sendJson(res, 200, {
    ok: true,
    configured: !!admin,
    authenticated: isAuthenticated(req)
  });
}

function handleAuthSetup(req, res) {
  if (admin) {
    sendJson(res, 409, { ok: false, error: "already_configured" });
    return;
  }
  readBody(req, 16 * 1024)
    .then((raw) => {
      let body;
      try {
        body = JSON.parse(raw.toString("utf8"));
      } catch (e) {
        sendJson(res, 400, { ok: false, error: "invalid_json" });
        return;
      }
      const password = String(body.password || "");
      if (password.length < 8) {
        sendJson(res, 400, { ok: false, error: "password_too_short" });
        return;
      }
      if (password.length > 200) {
        sendJson(res, 400, { ok: false, error: "password_too_long" });
        return;
      }
      saveAdminPassword(password);
      createSession(req, res);
      sendJson(res, 201, { ok: true });
    })
    .catch(() => sendJson(res, 400, { ok: false, error: "invalid_request" }));
}

function handleAuthLogin(req, res) {
  if (!admin) {
    sendJson(res, 409, { ok: false, error: "setup_required" });
    return;
  }
  const ip = clientIp(req);
  if (loginBlocked(ip)) {
    sendJson(res, 429, { ok: false, error: "too_many_attempts" });
    return;
  }
  readBody(req, 16 * 1024)
    .then((raw) => {
      let body;
      try {
        body = JSON.parse(raw.toString("utf8"));
      } catch (e) {
        sendJson(res, 400, { ok: false, error: "invalid_json" });
        return;
      }
      const password = String(body.password || "");
      if (!verifyAdminPassword(password)) {
        noteLoginFail(ip);
        sendJson(res, 401, { ok: false, error: "invalid_password" });
        return;
      }
      loginFails.delete(ip);
      createSession(req, res);
      sendJson(res, 200, { ok: true });
    })
    .catch(() => sendJson(res, 400, { ok: false, error: "invalid_request" }));
}

function handleAuthLogout(req, res) {
  destroySession(req, res);
  sendJson(res, 200, { ok: true });
}

function redirect(res, location) {
  res.writeHead(302, {
    Location: location,
    "Cache-Control": "no-store"
  });
  res.end();
}


/* ---------------- penyimpanan JSON ---------------- */

function emptyStore() {
  return { nextSeq: 1, certificates: [] };
}

function loadStore() {
  try {
    const raw = fs.readFileSync(DATA_FILE, "utf8");
    const data = JSON.parse(raw);
    if (Array.isArray(data)) return { nextSeq: 1, certificates: data };
    if (data && Array.isArray(data.certificates)) {
      return {
        nextSeq: Number.isFinite(data.nextSeq) ? data.nextSeq : 1,
        certificates: data.certificates
      };
    }
    return emptyStore();
  } catch (e) {
    return emptyStore();
  }
}

let store = loadStore();

function saveStore() {
  const tmp = DATA_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, DATA_FILE);
}

if (!fs.existsSync(DATA_FILE)) saveStore();

const tokenSet = new Set(store.certificates.map((c) => c.token).filter(Boolean));
const certNoSet = new Set(store.certificates.map((c) => c.certNo).filter(Boolean));

/* ---------------- util ---------------- */

function pad(n, len) {
  return String(n).padStart(len || 2, "0");
}

function todayISO() {
  const d = new Date();
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}

function clean(value, max) {
  if (value === null || value === undefined) return "";
  return String(value).replace(/\s+/g, " ").trim().slice(0, max || 160);
}

function normalizePrefix(value) {
  const p = clean(value, 12).toUpperCase().replace(/[^A-Z0-9._-]/g, "");
  return p || "PMA";
}

function makeToken() {
  let token = crypto.randomBytes(7).toString("base64url");
  while (tokenSet.has(token)) token = crypto.randomBytes(7).toString("base64url");
  tokenSet.add(token);
  return token;
}

function makeCertNo(prefix, seq) {
  let no = prefix + "-" + pad(seq, 4);
  let guard = 0;
  while (certNoSet.has(no) && guard < 100000) {
    seq += 1;
    no = prefix + "-" + pad(seq, 4);
    guard += 1;
  }
  certNoSet.add(no);
  return { certNo: no, seq };
}

function maxSeq() {
  return store.certificates.reduce((max, c) => (Number.isFinite(c.seq) && c.seq > max ? c.seq : max), 0);
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(body);
}

function sendText(res, status, text) {
  res.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(text);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("payload_too_large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function authorized(req) {
  return isAuthenticated(req);
}

/* ---------------- API ---------------- */

function handleIssue(req, res) {
  if (!authorized(req)) {
    sendJson(res, 401, { ok: false, error: "unauthorized" });
    return;
  }

  readBody(req, 1024 * 1024)
    .then((raw) => {
      let body;
      try {
        body = JSON.parse(raw.toString("utf8"));
      } catch (e) {
        sendJson(res, 400, { ok: false, error: "invalid_json" });
        return;
      }

      const recipients = Array.isArray(body.recipients) ? body.recipients : [];
      if (!recipients.length) {
        sendJson(res, 400, { ok: false, error: "empty_recipients" });
        return;
      }
      if (recipients.length > 2000) {
        sendJson(res, 400, { ok: false, error: "too_many_recipients" });
        return;
      }

      const date = /^\d{4}-\d{2}-\d{2}$/.test(body.date || "") ? body.date : todayISO();
      const event = clean(body.event || body.eventName, 160);
      const prefix = normalizePrefix(body.prefix);
      const start = Math.max(1, Math.min(999999, parseInt(body.startNumber, 10) || 1));
      const numberMode = body.numberMode === "shared" ? "shared" : "auto";
      const sharedCertNo = clean(body.sharedCertNo, 120);
      if (numberMode === "shared" && !sharedCertNo) {
        sendJson(res, 400, { ok: false, error: "missing_cert_no" });
        return;
      }
      const issuedAt = new Date().toISOString();
      const results = [];
      const prepared = [];

      for (const rec of recipients) {
        const name = clean(rec.name, 160);
        if (!name) {
          sendJson(res, 400, { ok: false, error: "invalid_name" });
          return;
        }
        prepared.push({
          name,
          category: clean(rec.category, 80) || "peserta",
          identity: clean(rec.identity, 80),
          institution: clean(rec.institution, 160),
          email: clean(rec.email, 160)
        });
      }

      let seq = Math.max(store.nextSeq || 1, maxSeq() + 1, start);

      for (const rec of prepared) {
        const { name, category, identity, institution, email } = rec;
        const token = makeToken();
        let certNo = sharedCertNo;
        let recordSeq = null;
        if (numberMode === "auto") {
          const numbered = makeCertNo(prefix, seq);
          seq = numbered.seq + 1;
          certNo = numbered.certNo;
          recordSeq = numbered.seq;
        } else {
          certNoSet.add(certNo);
        }

        const record = {
          token,
          certNo,
          seq: recordSeq,
          numberMode,
          name,
          category,
          identity,
          institution,
          email,
          date,
          event,
          issuedAt
        };
        store.certificates.push(record);
        results.push({
          token: record.token,
          certNo: record.certNo,
          seq: record.seq,
          name,
          category,
          identity,
          institution,
          date,
          event
        });
      }

      store.nextSeq = seq;
      saveStore();
      sendJson(res, 201, { ok: true, issuedAt, results });
    })
    .catch((err) => {
      if (err && err.message === "payload_too_large") {
        sendJson(res, 413, { ok: false, error: "payload_too_large" });
      } else {
        console.error("[issue]", err);
        sendJson(res, 500, { ok: false, error: "server_error" });
      }
    });
}

function findCertificate(code) {
  const key = String(code || "").trim();
  if (!key) return null;
  const exact = store.certificates.find((c) => c.token === key);
  if (exact) return exact;
  for (let i = store.certificates.length - 1; i >= 0; i--) {
    if (store.certificates[i].certNo === key) return store.certificates[i];
  }
  return null;
}

function handleRecordUpdate(req, res, code) {
  if (!authorized(req)) {
    sendJson(res, 401, { ok: false, error: "unauthorized" });
    return;
  }
  const record = findCertificate(code);
  if (!record) {
    sendJson(res, 404, { ok: false, error: "not_found" });
    return;
  }

  readBody(req, 64 * 1024)
    .then((raw) => {
      let body;
      try {
        body = JSON.parse(raw.toString("utf8"));
      } catch (e) {
        sendJson(res, 400, { ok: false, error: "invalid_json" });
        return;
      }
      if (!body || typeof body !== "object") {
        sendJson(res, 400, { ok: false, error: "invalid_body" });
        return;
      }

      if (body.name !== undefined) {
        const name = clean(body.name, 160);
        if (!name) {
          sendJson(res, 400, { ok: false, error: "invalid_name" });
          return;
        }
        record.name = name;
      }
      if (body.category !== undefined) {
        record.category = clean(body.category, 80) || "peserta";
      }
      if (body.identity !== undefined) record.identity = clean(body.identity, 80);
      if (body.institution !== undefined) record.institution = clean(body.institution, 160);
      if (body.email !== undefined) record.email = clean(body.email, 160);
      if (body.event !== undefined) record.event = clean(body.event, 160);
      if (body.date !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(body.date)) {
        record.date = body.date;
      }
      record.updatedAt = new Date().toISOString();
      saveStore();
      sendJson(res, 200, { ok: true, certificate: record });
    })
    .catch((err) => {
      if (err && err.message === "payload_too_large") {
        sendJson(res, 413, { ok: false, error: "payload_too_large" });
      } else {
        console.error("[record-update]", err);
        sendJson(res, 500, { ok: false, error: "server_error" });
      }
    });
}

function handleVerify(res, code) {
  if (!code) {
    sendJson(res, 400, { ok: false, valid: false, error: "missing_code" });
    return;
  }
  const found = findCertificate(code);
  if (!found) {
    sendJson(res, 404, { ok: false, valid: false, error: "not_found" });
    return;
  }
  sendJson(res, 200, {
    ok: true,
    valid: true,
    certificate: {
      token: found.token,
      certNo: found.certNo || "",
      name: found.name,
      category: found.category,
      identity: found.identity || "",
      institution: found.institution || "",
      date: found.date,
      event: found.event || "",
      issuedAt: found.issuedAt
    }
  });
}

/* ---------------- static files ---------------- */

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8"
};

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === "/" || rel === "") rel = "/index.html";
  if (rel === "/verifikasi" || rel === "/verifikasi/") rel = "/verifikasi.html";

  if (
    /^\/(data|node_modules|\.git)(\/|$)/.test(rel) ||
    /^\/(server\.js|package\.json|package-lock\.json|README\.md)$/.test(rel) ||
    rel.startsWith("/.")
  ) {
    sendText(res, 404, "Not found");
    return;
  }

  const ext = path.extname(rel).toLowerCase();
  if (!MIME[ext]) {
    sendText(res, 404, "Not found");
    return;
  }

  const filePath = path.normalize(path.join(ROOT, rel));
  if (!filePath.startsWith(ROOT + path.sep)) {
    sendText(res, 403, "Forbidden");
    return;
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      sendText(res, 404, "Not found");
      return;
    }
    res.writeHead(200, {
      "Content-Type": MIME[ext],
      "Content-Length": stat.size,
      "Cache-Control": /^\.(html|js|css|json)$/i.test(ext) ? "no-store" : "public, max-age=3600",
      "X-Content-Type-Options": "nosniff"
    });
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    fs.createReadStream(filePath).pipe(res);
  });
}

/* ---------------- server ---------------- */

const server = http.createServer((req, res) => {
  let url;
  try {
    url = new URL(req.url, "http://localhost");
  } catch (e) {
    sendText(res, 400, "Bad request");
    return;
  }
  const pathname = url.pathname;

  if (req.method === "OPTIONS") {
    res.writeHead(204, { Allow: "GET,HEAD,POST,PATCH" });
    res.end();
    return;
  }

  if (pathname === "/api/health" && req.method === "GET") {
    sendJson(res, 200, {
      ok: true,
      total: store.certificates.length,
      date: todayISO(),
      authRequired: true,
      configured: !!admin
    });
    return;
  }

  if (pathname === "/api/config" && req.method === "GET") {
    sendJson(res, 200, {
      ok: true,
      publicBase: publicBaseFor(req),
      port: PORT,
      authRequired: true,
      configured: !!admin
    });
    return;
  }

  if (pathname === "/api/auth/status" && req.method === "GET") {
    handleAuthStatus(req, res);
    return;
  }

  if (pathname === "/api/auth/setup" && req.method === "POST") {
    handleAuthSetup(req, res);
    return;
  }

  if (pathname === "/api/auth/login" && req.method === "POST") {
    handleAuthLogin(req, res);
    return;
  }

  if (pathname === "/api/auth/logout" && req.method === "POST") {
    handleAuthLogout(req, res);
    return;
  }

  if (pathname === "/login" || pathname === "/login.html") {
    if (isAuthenticated(req)) {
      redirect(res, "/");
      return;
    }
    serveStatic(req, res, "/login.html");
    return;
  }

  if ((pathname === "/" || pathname === "/index.html") && !isAuthenticated(req)) {
    redirect(res, "/login");
    return;
  }

  if (pathname === "/api/certificates" && req.method === "POST") {
    handleIssue(req, res);
    return;
  }

  if (pathname === "/api/records" && req.method === "GET") {
    if (!authorized(req)) {
      sendJson(res, 401, { ok: false, error: "unauthorized" });
      return;
    }
    sendJson(res, 200, {
      ok: true,
      generatedAt: new Date().toISOString(),
      total: store.certificates.length,
      certificates: store.certificates
    });
    return;
  }

  const recordMatch = /^\/api\/records\/([^/]+)$/.exec(pathname);
  if (recordMatch && req.method === "PATCH") {
    handleRecordUpdate(req, res, decodeURIComponent(recordMatch[1]));
    return;
  }

  if (pathname === "/api/verify" && req.method === "GET") {
    handleVerify(res, url.searchParams.get("id") || url.searchParams.get("no") || "");
    return;
  }

  const match = /^\/api\/verify\/([^/]+)$/.exec(pathname);
  if (match && req.method === "GET") {
    handleVerify(res, decodeURIComponent(match[1]));
    return;
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    sendJson(res, 405, { ok: false, error: "method_not_allowed" });
    return;
  }

  if (/^\/v\/([^/]+)\/?$/.test(pathname)) {
    const token = /^\/v\/([^/]+)\/?$/.exec(pathname)[1];
    redirect(res, "/verifikasi.html?id=" + token);
    return;
  }

  serveStatic(req, res, pathname);
});

server.listen(PORT, () => {
  console.log("Studio Sertifikat PMA: http://localhost:" + PORT);
  console.log("Data JSON: " + DATA_FILE);
  if (!admin) console.log("Admin: belum diatur — buka /login untuk membuat password");
  if (ADMIN_KEY) console.log("Kunci admin API: aktif (ADMIN_KEY)");
});

setInterval(() => {
  const now = Date.now();
  sessions.forEach((expires, token) => {
    if (expires <= now) sessions.delete(token);
  });
}, 60 * 60 * 1000).unref();

function shutdown() {
  try {
    saveStore();
  } catch (e) {
    /* ignore */
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
