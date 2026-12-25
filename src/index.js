/**
 * CET-4 / CET-6 Study Platform — Cloudflare Workers Auth Gateway & Admin API
 *
 * Security model:
 * - Static assets live under ./public and are gated via `run_worker_first: true`.
 * - Public whitelist ONLY: /login, /admin/login, /api/auth/*.
 * - Every other HTML page, JS/CSS bundle, /data/*, and /audio/* requires a valid session
 *   in D1 (`sessions` table) whose user is `active` (not `revoked`).
 * - Passwords are hashed with Web Crypto PBKDF2-HMAC-SHA256 (100,000 iterations — Cloudflare
 *   Workers runtime ceiling) + unique 16-byte random salt. Never stored in plaintext.
 * - First login on a gift card (`must_change_password = 1`) returns a short-lived activation
 *   token (role='activation') and MUST complete password change before receiving a real
 *   session cookie. The initial card password becomes permanently invalid atomically.
 * - Anti-sharing: regular users (`role='user'`) may hold at most 2 active sessions; logging
 *   in on a 3rd device deletes the oldest session(s).
 * - Admin auth uses `env.ADMIN_USERNAME` and `env.ADMIN_PASSWORD` with constant-time compare
 *   and an isolated `cet_admin_session` cookie (`role='admin'`).
 */

const USER_COOKIE = 'cet_session';
const ADMIN_COOKIE = 'cet_admin_session';

const PBKDF2_ITERATIONS = 100000; // Cloudflare Workers Web Crypto maximum supported limit
const SALT_BYTES = 16;
const HASH_BITS = 256;

const USER_SESSION_DAYS = 30;
const ADMIN_SESSION_HOURS = 24;
const ACTIVATION_TOKEN_MINUTES = 15;
const MAX_USER_DEVICES = 2;
const MAX_ADMIN_SESSIONS = 5;

const READABLE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Excludes 0/O/1/I for print clarity

const BASE_SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer'
};

let schemaInitPromise = null;

// =========================================================================
// Database Auto-Initialization (idempotent CREATE TABLE IF NOT EXISTS)
// =========================================================================

async function ensureColumns(db, tableName, requiredCols) {
  const info = await db.prepare(`PRAGMA table_info(${tableName})`).all();
  const existing = new Set((info.results || []).map((col) => String(col.name || '').toLowerCase()));
  for (const [colName, colDef] of requiredCols) {
    if (existing.has(colName.toLowerCase())) continue;
    try {
      await db.prepare(`ALTER TABLE ${tableName} ADD COLUMN ${colName} ${colDef}`).run();
    } catch (err) {
      // Ignore concurrent cold-start duplicate column races safely
      const msg = String(err?.message || err || '').toLowerCase();
      if (!msg.includes('duplicate column')) {
        throw err;
      }
    }
  }
}

async function ensureSchema(db) {
  if (!db) {
    throw new Error('D1 binding `DB` is missing. Please bind your D1 database as `DB` in Cloudflare Dashboard.');
  }
  if (!schemaInitPromise) {
    schemaInitPromise = (async () => {
      await db.batch([
        db.prepare(`
          CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            password_salt TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'active',
            must_change_password INTEGER NOT NULL DEFAULT 1,
            note TEXT DEFAULT '',
            created_at TEXT NOT NULL,
            activated_at TEXT,
            last_login_at TEXT,
            last_ip TEXT DEFAULT '',
            last_location TEXT DEFAULT '',
            last_device TEXT DEFAULT ''
          )
        `),
        db.prepare(`
          CREATE TABLE IF NOT EXISTS sessions (
            token TEXT PRIMARY KEY,
            username TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'user',
            device_info TEXT DEFAULT '',
            ip_address TEXT DEFAULT '',
            location TEXT DEFAULT '',
            created_at TEXT NOT NULL,
            expires_at TEXT NOT NULL
          )
        `),
        db.prepare(`
          CREATE INDEX IF NOT EXISTS idx_sessions_username_role_expires
          ON sessions (username, role, expires_at)
        `)
      ]);

      // Auto-upgrade existing live D1 databases created before IP/location/device tracking
      await ensureColumns(db, 'users', [
        ['last_ip', "TEXT DEFAULT ''"],
        ['last_location', "TEXT DEFAULT ''"],
        ['last_device', "TEXT DEFAULT ''"]
      ]);
      await ensureColumns(db, 'sessions', [
        ['ip_address', "TEXT DEFAULT ''"],
        ['location', "TEXT DEFAULT ''"]
      ]);
    })().catch((err) => {
      schemaInitPromise = null;
      throw err;
    });
  }
  return schemaInitPromise;
}

// =========================================================================
// Crypto & Encoding Utilities (Web Crypto API — zero dependencies)
// =========================================================================

const encoder = new TextEncoder();

function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex) {
  const clean = String(hex || '');
  const len = Math.floor(clean.length / 2);
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function randomHex(byteLen = 32) {
  const buf = new Uint8Array(byteLen);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

function randomReadableCode(length = 8) {
  const buf = new Uint8Array(length);
  crypto.getRandomValues(buf);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += READABLE_ALPHABET[buf[i] % READABLE_ALPHABET.length];
  }
  return out;
}

function timingSafeEqualBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function constantTimeStringEqual(a, b) {
  const ha = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(String(a ?? ''))));
  const hb = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(String(b ?? ''))));
  return timingSafeEqualBytes(ha, hb);
}

async function derivePbkdf2Hex(password, saltHex, iterations = PBKDF2_ITERATIONS) {
  const keyMaterial = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: hexToBytes(saltHex),
      iterations,
      hash: 'SHA-256'
    },
    keyMaterial,
    HASH_BITS
  );
  return bytesToHex(new Uint8Array(derived));
}

async function hashPassword(password) {
  const saltHex = randomHex(SALT_BYTES);
  const hashHex = await derivePbkdf2Hex(password, saltHex, PBKDF2_ITERATIONS);
  return {
    salt: saltHex,
    hash: `pbkdf2$${PBKDF2_ITERATIONS}$${hashHex}`
  };
}

async function verifyPassword(password, storedHash, storedSalt) {
  if (!storedHash || !storedSalt) return false;
  const parts = String(storedHash).split('$');
  let iterations = PBKDF2_ITERATIONS;
  let expectedHex = String(storedHash);
  if (parts.length === 3 && parts[0] === 'pbkdf2') {
    const parsedIter = parseInt(parts[1], 10);
    if (Number.isFinite(parsedIter) && parsedIter >= 1000 && parsedIter <= PBKDF2_ITERATIONS) {
      iterations = parsedIter;
    }
    expectedHex = parts[2];
  }
  const actualHex = await derivePbkdf2Hex(String(password ?? ''), storedSalt, iterations);
  return timingSafeEqualBytes(hexToBytes(actualHex), hexToBytes(expectedHex));
}

// =========================================================================
// HTTP, Cookie & Device Helpers
// =========================================================================

function parseCookies(request) {
  const header = request.headers.get('Cookie') || '';
  const map = Object.create(null);
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        map[key] = decodeURIComponent(val);
      } catch {
        map[key] = val;
      }
    }
  }
  return map;
}

function shouldUseSecureCookie(request, url) {
  const forwardedProto = (request.headers.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  if (forwardedProto) return forwardedProto === 'https';

  const cfVisitor = request.headers.get('cf-visitor') || '';
  if (cfVisitor) {
    try {
      const scheme = String(JSON.parse(cfVisitor).scheme || '').toLowerCase();
      if (scheme === 'https') return true;
      if (scheme === 'http') return false;
    } catch {
      // Fall through to url.protocol check
    }
  }

  return url.protocol === 'https:';
}

function buildCookieHeader(name, value, maxAgeSec, request, url) {
  const attrs = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSec))}`
  ];
  if (shouldUseSecureCookie(request, url)) {
    attrs.push('Secure');
  }
  return attrs.join('; ');
}

function clearCookieHeader(name, request, url) {
  return buildCookieHeader(name, '', 0, request, url);
}

function parseDeviceInfo(request) {
  const ua = request.headers.get('User-Agent') || '';
  if (!ua) return '未知设备';

  let os = '未知系统';
  if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Macintosh|Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = '浏览器';
  if (/MicroMessenger/i.test(ua)) browser = '微信内置';
  else if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/CriOS|Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/FxiOS|Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';
  else if (/curl/i.test(ua)) browser = 'CLI';

  return `${os} · ${browser}`.slice(0, 60);
}

function extractClientMeta(request) {
  const rawIp =
    request.headers.get('CF-Connecting-IP') ||
    (request.headers.get('X-Forwarded-For') || '').split(',')[0] ||
    '';
  const ipAddress = String(rawIp).trim().slice(0, 64);

  const cf = request.cf && typeof request.cf === 'object' ? request.cf : null;
  const parts = [];
  if (cf) {
    for (const key of ['country', 'region', 'city']) {
      const val = String(cf[key] || '').trim();
      if (val && parts[parts.length - 1] !== val) {
        parts.push(val);
      }
    }
  }
  const location = parts.join(' · ').slice(0, 80);
  const deviceInfo = parseDeviceInfo(request);

  return { ipAddress, location, deviceInfo };
}

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'private, no-store',
    ...BASE_SECURITY_HEADERS
  });
  for (const [k, v] of Object.entries(extraHeaders)) {
    if (Array.isArray(v)) {
      v.forEach((val) => headers.append(k, val));
    } else if (v !== undefined && v !== null) {
      headers.set(k, v);
    }
  }
  return new Response(JSON.stringify(payload), { status, headers });
}

function redirectResponse(location, extraCookies = []) {
  const headers = new Headers({
    Location: location,
    'Cache-Control': 'private, no-store',
    ...BASE_SECURITY_HEADERS
  });
  for (const c of extraCookies) {
    headers.append('Set-Cookie', c);
  }
  return new Response(null, { status: 302, headers });
}

async function readJsonBody(request) {
  try {
    const data = await request.json();
    return data && typeof data === 'object' ? data : {};
  } catch {
    return null;
  }
}

function isSameOriginMutation(request, url) {
  const origin = request.headers.get('Origin');
  if (!origin) return true; // Non-browser CLI or same-origin callers omitting Origin
  try {
    return new URL(origin).origin === url.origin;
  } catch {
    return false;
  }
}

async function serveAsset(env, request, url, assetPath, cacheControl = 'private, no-store') {
  if (!env.ASSETS) {
    return new Response('Static assets binding `ASSETS` is missing.', {
      status: 500,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', ...BASE_SECURITY_HEADERS }
    });
  }
  const targetUrl = assetPath ? new URL(assetPath, url.origin).toString() : request.url;
  const assetReq = assetPath ? new Request(targetUrl, { method: request.method, headers: request.headers }) : request;
  const resp = await env.ASSETS.fetch(assetReq);
  const headers = new Headers(resp.headers);
  headers.set('Cache-Control', cacheControl);
  for (const [k, v] of Object.entries(BASE_SECURITY_HEADERS)) {
    headers.set(k, v);
  }
  return new Response(resp.body, {
    status: resp.status,
    statusText: resp.statusText,
    headers
  });
}

// =========================================================================
// Session Management Helpers
// =========================================================================

async function cleanupExpiredSessions(db) {
  await db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(new Date().toISOString()).run();
}

async function createSession(db, { username, role, deviceInfo, ipAddress, location, ttlMs, maxConcurrent }) {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const expiresIso = new Date(now + ttlMs).toISOString();
  const token = randomHex(32);

  await db
    .prepare(
      `INSERT INTO sessions (token, username, role, device_info, ip_address, location, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(token, username, role, deviceInfo || '', ipAddress || '', location || '', nowIso, expiresIso)
    .run();

  // Enforce concurrent session limit (kick oldest session(s) first)
  if (maxConcurrent > 0) {
    const active = await db
      .prepare(
        `SELECT token FROM sessions
         WHERE username = ? AND role = ? AND expires_at > ?
         ORDER BY created_at DESC, rowid DESC`
      )
      .bind(username, role, nowIso)
      .all();

    const rows = active.results || [];
    if (rows.length > maxConcurrent) {
      const dropTokens = rows.slice(maxConcurrent).map((r) => r.token);
      await db.batch(dropTokens.map((tok) => db.prepare('DELETE FROM sessions WHERE token = ?').bind(tok)));
    }
  }

  return { token, createdAt: nowIso, expiresAt: expiresIso };
}

async function getValidAdminSession(db, request) {
  const cookies = parseCookies(request);
  const token = cookies[ADMIN_COOKIE];
  if (!token) return { session: null, hadStaleCookie: false };

  const nowIso = new Date().toISOString();
  const row = await db
    .prepare(
      `SELECT token, username, role, device_info, created_at, expires_at
       FROM sessions
       WHERE token = ? AND role = 'admin' AND expires_at > ?`
    )
    .bind(token, nowIso)
    .first();

  if (!row) return { session: null, hadStaleCookie: true };
  return { session: row, hadStaleCookie: false };
}

async function getValidUserOrAdminSession(db, request) {
  const cookies = parseCookies(request);
  const nowIso = new Date().toISOString();
  let hadStaleUserCookie = false;

  const userToken = cookies[USER_COOKIE];
  if (userToken) {
    const row = await db
      .prepare(
        `SELECT s.token, s.username, s.role, s.device_info, s.created_at, s.expires_at,
                u.status AS user_status, u.must_change_password, u.activated_at, u.last_login_at
         FROM sessions s
         LEFT JOIN users u ON u.username = s.username
         WHERE s.token = ? AND s.role = 'user' AND s.expires_at > ?`
      )
      .bind(userToken, nowIso)
      .first();

    if (row && row.user_status === 'active' && Number(row.must_change_password) === 0) {
      return { session: row, hadStaleCookie: false };
    }
    hadStaleUserCookie = true;
    // Remove orphaned/revoked session token if it still exists
    if (row) {
      await db.prepare('DELETE FROM sessions WHERE token = ?').bind(userToken).run();
    }
  }

  // Also allow logged-in administrators to browse the learning platform seamlessly
  const adminToken = cookies[ADMIN_COOKIE];
  if (adminToken) {
    const adminRow = await db
      .prepare(
        `SELECT token, username, role, device_info, created_at, expires_at
         FROM sessions
         WHERE token = ? AND role = 'admin' AND expires_at > ?`
      )
      .bind(adminToken, nowIso)
      .first();

    if (adminRow) {
      return { session: adminRow, hadStaleCookie: false };
    }
  }

  return { session: null, hadStaleCookie: hadStaleUserCookie };
}

// =========================================================================
// Auth Route Handlers (/api/auth/*)
// =========================================================================

async function handleAuthApi(request, env, url) {
  const path = url.pathname;
  const method = request.method;
  const db = env.DB;

  if (method === 'GET' && path === '/api/auth/me') {
    const auth = await getValidUserOrAdminSession(db, request);
    if (!auth.session) {
      const headers = auth.hadStaleCookie ? { 'Set-Cookie': clearCookieHeader(USER_COOKIE, request, url) } : {};
      return jsonResponse(
        {
          authenticated: false,
          code: auth.hadStaleCookie ? 'SESSION_INVALIDATED' : 'UNAUTHORIZED',
          error: auth.hadStaleCookie ? '您的账号已在其他设备登录，请重新登录' : '请先登录后再访问学习内容'
        },
        401,
        headers
      );
    }

    const s = auth.session;
    if (s.role === 'admin') {
      return jsonResponse({
        authenticated: true,
        role: 'admin',
        username: s.username,
        status: 'active',
        licenseLabel: '管理员通行',
        activeDevices: null,
        maxDevices: null
      });
    }

    const nowIso = new Date().toISOString();
    const countRow = await db
      .prepare(`SELECT COUNT(*) AS cnt FROM sessions WHERE username = ? AND role = 'user' AND expires_at > ?`)
      .bind(s.username, nowIso)
      .first();

    return jsonResponse({
      authenticated: true,
      role: 'user',
      username: s.username,
      status: s.user_status || 'active',
      licenseLabel: '永久授权',
      activeDevices: Number(countRow?.cnt || 1),
      maxDevices: MAX_USER_DEVICES,
      activatedAt: s.activated_at || null,
      lastLoginAt: s.last_login_at || null
    });
  }

  if (method === 'GET' && path === '/api/auth/admin/me') {
    const auth = await getValidAdminSession(db, request);
    if (!auth.session) {
      const headers = auth.hadStaleCookie ? { 'Set-Cookie': clearCookieHeader(ADMIN_COOKIE, request, url) } : {};
      return jsonResponse(
        {
          authenticated: false,
          code: auth.hadStaleCookie ? 'SESSION_INVALIDATED' : 'UNAUTHORIZED',
          error: '未检测到有效的管理员登录态'
        },
        401,
        headers
      );
    }
    return jsonResponse({
      authenticated: true,
      role: 'admin',
      username: auth.session.username
    });
  }

  if (method !== 'POST') {
    return jsonResponse({ error: 'Method Not Allowed' }, 405);
  }

  if (!isSameOriginMutation(request, url)) {
    return jsonResponse({ error: '非法跨站请求' }, 403);
  }

  // ---- User Login (Gift Card / Permanent Account) ----
  if (path === '/api/auth/login') {
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: '请求格式错误' }, 400);

    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    if (!username || !password) {
      return jsonResponse({ error: '请输入账号和密码' }, 400);
    }

    await cleanupExpiredSessions(db);

    const user = await db
      .prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1')
      .bind(username)
      .first();

    if (!user) {
      return jsonResponse({ error: '账号或密码错误，请核对后重试' }, 401);
    }

    const ok = await verifyPassword(password, user.password_hash, user.password_salt);
    if (!ok) {
      return jsonResponse({ error: '账号或密码错误，请核对后重试' }, 401);
    }

    if (user.status === 'revoked') {
      return jsonResponse({ error: '该账号访问权限已被撤销', code: 'REVOKED' }, 403);
    }

    const { ipAddress, location, deviceInfo } = extractClientMeta(request);

    // Mandatory first-login password change (anti-reuse of printed card password)
    if (Number(user.must_change_password) === 1) {
      const actSession = await createSession(db, {
        username: user.username,
        role: 'activation',
        deviceInfo,
        ipAddress,
        location,
        ttlMs: ACTIVATION_TOKEN_MINUTES * 60 * 1000,
        maxConcurrent: 3
      });
      return jsonResponse({
        ok: true,
        status: 'must_change_password',
        username: user.username,
        activationToken: actSession.token
      });
    }

    // Active permanent user -> create real session & enforce 2-device cap
    const nowIso = new Date().toISOString();
    const sess = await createSession(db, {
      username: user.username,
      role: 'user',
      deviceInfo,
      ipAddress,
      location,
      ttlMs: USER_SESSION_DAYS * 24 * 60 * 60 * 1000,
      maxConcurrent: MAX_USER_DEVICES
    });
    await db
      .prepare(
        `UPDATE users
         SET last_login_at = ?, last_ip = ?, last_location = ?, last_device = ?
         WHERE id = ?`
      )
      .bind(nowIso, ipAddress, location, deviceInfo, user.id)
      .run();

    const cookie = buildCookieHeader(USER_COOKIE, sess.token, USER_SESSION_DAYS * 24 * 60 * 60, request, url);
    return jsonResponse(
      { ok: true, status: 'active', username: user.username, redirect: '/' },
      200,
      { 'Set-Cookie': cookie }
    );
  }

  // ---- Mandatory First-Login Activation / Password Change ----
  if (path === '/api/auth/activate') {
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: '请求格式错误' }, 400);

    const activationToken = String(body.activationToken || '').trim();
    const newPassword = String(body.newPassword || '');
    const confirmPassword = body.confirmPassword !== undefined ? String(body.confirmPassword) : newPassword;

    if (!activationToken) {
      return jsonResponse({ error: '激活凭证缺失，请重新登录礼品卡账号' }, 400);
    }
    if (newPassword.length < 6) {
      return jsonResponse({ error: '新密码长度至少为 6 位' }, 400);
    }
    if (newPassword.length > 128) {
      return jsonResponse({ error: '新密码长度不能超过 128 位' }, 400);
    }
    if (newPassword !== confirmPassword) {
      return jsonResponse({ error: '两次输入的新密码不一致' }, 400);
    }

    const nowIso = new Date().toISOString();
    const actRow = await db
      .prepare(
        `SELECT token, username FROM sessions
         WHERE token = ? AND role = 'activation' AND expires_at > ?`
      )
      .bind(activationToken, nowIso)
      .first();

    if (!actRow) {
      return jsonResponse({ error: '激活会话已过期，请重新输入礼品卡账号密码' }, 401);
    }

    const user = await db.prepare('SELECT * FROM users WHERE username = ? LIMIT 1').bind(actRow.username).first();
    if (!user) {
      return jsonResponse({ error: '账号不存在' }, 404);
    }
    if (user.status === 'revoked') {
      return jsonResponse({ error: '该账号访问权限已被撤销', code: 'REVOKED' }, 403);
    }
    if (Number(user.must_change_password) !== 1) {
      await db.prepare(`DELETE FROM sessions WHERE username = ? AND role = 'activation'`).bind(user.username).run();
      return jsonResponse({ error: '该礼品卡已完成激活，请使用新密码重新登录' }, 409);
    }

    // Disallow reusing the printed initial password
    const sameAsInitial = await verifyPassword(newPassword, user.password_hash, user.password_salt);
    if (sameAsInitial) {
      return jsonResponse({ error: '新密码不能与初始密码相同，请重新设置专属密码' }, 400);
    }

    const { hash, salt } = await hashPassword(newPassword);
    const { ipAddress, location, deviceInfo } = extractClientMeta(request);

    // Atomic activation guard prevents concurrent double-activation on the same card
    const updateRes = await db
      .prepare(
        `UPDATE users
         SET password_hash = ?, password_salt = ?, must_change_password = 0,
             activated_at = ?, last_login_at = ?,
             last_ip = ?, last_location = ?, last_device = ?
         WHERE id = ? AND must_change_password = 1 AND status = 'active'`
      )
      .bind(hash, salt, nowIso, nowIso, ipAddress, location, deviceInfo, user.id)
      .run();

    if (!updateRes.meta || updateRes.meta.changes !== 1) {
      return jsonResponse({ error: '该礼品卡已被激活或状态已变更，请重新登录' }, 409);
    }

    // Invalidate all temporary activation tokens for this account
    await db.prepare(`DELETE FROM sessions WHERE username = ? AND role = 'activation'`).bind(user.username).run();

    const sess = await createSession(db, {
      username: user.username,
      role: 'user',
      deviceInfo,
      ipAddress,
      location,
      ttlMs: USER_SESSION_DAYS * 24 * 60 * 60 * 1000,
      maxConcurrent: MAX_USER_DEVICES
    });

    const cookie = buildCookieHeader(USER_COOKIE, sess.token, USER_SESSION_DAYS * 24 * 60 * 60, request, url);
    return jsonResponse(
      { ok: true, username: user.username, redirect: '/' },
      200,
      { 'Set-Cookie': cookie }
    );
  }

  // ---- User Logout ----
  if (path === '/api/auth/logout') {
    const cookies = parseCookies(request);
    if (cookies[USER_COOKIE]) {
      await db.prepare('DELETE FROM sessions WHERE token = ?').bind(cookies[USER_COOKIE]).run();
    }
    return jsonResponse(
      { ok: true, redirect: '/login' },
      200,
      { 'Set-Cookie': clearCookieHeader(USER_COOKIE, request, url) }
    );
  }

  // ---- Admin Login ----
  if (path === '/api/auth/admin/login') {
    const expectedUser = String(env.ADMIN_USERNAME || '').trim();
    const expectedPass = String(env.ADMIN_PASSWORD || '');
    if (!expectedUser || !expectedPass) {
      return jsonResponse(
        { error: '管理员环境变量尚未配置，请在 Cloudflare 控制台设置 ADMIN_USERNAME 与 ADMIN_PASSWORD' },
        503
      );
    }

    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: '请求格式错误' }, 400);

    const username = String(body.username || '').trim();
    const password = String(body.password || '');

    const userMatch = await constantTimeStringEqual(username, expectedUser);
    const passMatch = await constantTimeStringEqual(password, expectedPass);
    if (!userMatch || !passMatch) {
      return jsonResponse({ error: '管理员账号或密码错误' }, 401);
    }

    await cleanupExpiredSessions(db);
    const { ipAddress, location, deviceInfo } = extractClientMeta(request);
    const sess = await createSession(db, {
      username: expectedUser,
      role: 'admin',
      deviceInfo,
      ipAddress,
      location,
      ttlMs: ADMIN_SESSION_HOURS * 60 * 60 * 1000,
      maxConcurrent: MAX_ADMIN_SESSIONS
    });

    const cookie = buildCookieHeader(ADMIN_COOKIE, sess.token, ADMIN_SESSION_HOURS * 60 * 60, request, url);
    return jsonResponse(
      { ok: true, username: expectedUser, redirect: '/admin' },
      200,
      { 'Set-Cookie': cookie }
    );
  }

  // ---- Admin Logout ----
  if (path === '/api/auth/admin/logout') {
    const cookies = parseCookies(request);
    if (cookies[ADMIN_COOKIE]) {
      await db.prepare('DELETE FROM sessions WHERE token = ?').bind(cookies[ADMIN_COOKIE]).run();
    }
    return jsonResponse(
      { ok: true, redirect: '/admin/login' },
      200,
      { 'Set-Cookie': clearCookieHeader(ADMIN_COOKIE, request, url) }
    );
  }

  return jsonResponse({ error: 'Not Found' }, 404);
}

// =========================================================================
// Admin API Handlers (/api/admin/*) — strictly requires role='admin'
// =========================================================================

async function handleAdminApi(request, env, url) {
  const db = env.DB;
  const auth = await getValidAdminSession(db, request);
  if (!auth.session) {
    const headers = auth.hadStaleCookie ? { 'Set-Cookie': clearCookieHeader(ADMIN_COOKIE, request, url) } : {};
    return jsonResponse({ error: '需要管理员权限，请重新登录后台', code: 'ADMIN_REQUIRED' }, 401, headers);
  }

  const path = url.pathname;
  const method = request.method;

  if (method !== 'GET' && !isSameOriginMutation(request, url)) {
    return jsonResponse({ error: '非法跨站请求' }, 403);
  }

  // ---- List Users + Stats + Online Devices ----
  if (method === 'GET' && path === '/api/admin/users') {
    await cleanupExpiredSessions(db);
    const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
    const statusFilter = String(url.searchParams.get('status') || 'all').trim();
    const nowIso = new Date().toISOString();

    const [usersRes, sessionsRes] = await Promise.all([
      db
        .prepare(
          `SELECT id, username, status, must_change_password, note,
                  created_at, activated_at, last_login_at, last_ip, last_location, last_device
           FROM users
           ORDER BY id DESC`
        )
        .all(),
      db
        .prepare(
          `SELECT username, device_info, ip_address, location, created_at, expires_at
           FROM sessions
           WHERE role = 'user' AND expires_at > ?
           ORDER BY created_at DESC`
        )
        .bind(nowIso)
        .all()
    ]);

    const sessionsByUser = new Map();
    for (const s of sessionsRes.results || []) {
      if (!sessionsByUser.has(s.username)) sessionsByUser.set(s.username, []);
      sessionsByUser.get(s.username).push({
        device_info: s.device_info || '未知设备',
        ip_address: s.ip_address || '',
        location: s.location || '',
        created_at: s.created_at
      });
    }

    const allUsers = usersRes.results || [];
    const stats = {
      total: allUsers.length,
      pending: 0,
      active: 0,
      revoked: 0,
      onlineDevices: (sessionsRes.results || []).length
    };

    const enriched = allUsers.map((u) => {
      const devices = sessionsByUser.get(u.username) || [];
      let stateKey = 'active';
      if (u.status === 'revoked') {
        stateKey = 'revoked';
        stats.revoked += 1;
      } else if (Number(u.must_change_password) === 1) {
        stateKey = 'pending';
        stats.pending += 1;
      } else {
        stats.active += 1;
      }
      return {
        id: u.id,
        username: u.username,
        status: u.status,
        state: stateKey,
        must_change_password: Number(u.must_change_password) === 1,
        note: u.note || '',
        created_at: u.created_at,
        activated_at: u.activated_at,
        last_login_at: u.last_login_at,
        last_ip: u.last_ip || '',
        last_location: u.last_location || '',
        last_device: u.last_device || '',
        active_sessions: devices.length,
        devices
      };
    });

    const filtered = enriched.filter((u) => {
      if (statusFilter !== 'all' && u.state !== statusFilter) return false;
      if (!q) return true;
      return (
        u.username.toLowerCase().includes(q) ||
        u.note.toLowerCase().includes(q) ||
        u.last_ip.toLowerCase().includes(q) ||
        u.last_location.toLowerCase().includes(q) ||
        u.last_device.toLowerCase().includes(q)
      );
    });

    return jsonResponse({
      ok: true,
      admin: auth.session.username,
      stats,
      users: filtered
    });
  }

  // ---- Batch Generate Gift Cards ----
  if (method === 'POST' && path === '/api/admin/cards/generate') {
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: '请求格式错误' }, 400);

    const rawPrefix = String(body.prefix || 'CET6')
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, '')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 12);
    const prefix = rawPrefix || 'CET6';

    const count = Math.floor(Number(body.count));
    if (!Number.isFinite(count) || count < 1 || count > 50) {
      return jsonResponse({ error: '单次生成数量需在 1–50 张之间' }, 400);
    }

    const note = String(body.note || '').trim().slice(0, 120);
    const nowIso = new Date().toISOString();

    const cards = [];
    const seen = new Set();

    while (cards.length < count) {
      const candidate = `${prefix}-${randomReadableCode(6)}`;
      if (seen.has(candidate)) continue;
      const existing = await db
        .prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1')
        .bind(candidate)
        .first();
      if (existing) continue;
      seen.add(candidate);
      const plainPassword = randomReadableCode(8);
      cards.push({ username: candidate, password: plainPassword });
    }

    const statements = [];
    for (const c of cards) {
      const { hash, salt } = await hashPassword(c.password);
      statements.push(
        db
          .prepare(
            `INSERT INTO users (username, password_hash, password_salt, status, must_change_password, note, created_at)
             VALUES (?, ?, ?, 'active', 1, ?, ?)`
          )
          .bind(c.username, hash, salt, note, nowIso)
      );
    }

    await db.batch(statements);

    return jsonResponse({
      ok: true,
      cards: cards.map((c) => ({
        username: c.username,
        password: c.password,
        note,
        status: '待激活',
        created_at: nowIso
      }))
    });
  }

  // ---- Manual Create Single User ----
  if (method === 'POST' && path === '/api/admin/users') {
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: '请求格式错误' }, 400);

    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    const note = String(body.note || '').trim().slice(0, 120);

    if (!/^[A-Za-z0-9_-]{3,40}$/.test(username)) {
      return jsonResponse({ error: '账号需为 3–40 位字母、数字、下划线或连字符' }, 400);
    }
    if (password.length < 6 || password.length > 128) {
      return jsonResponse({ error: '初始密码长度需在 6–128 位之间' }, 400);
    }

    const exists = await db
      .prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1')
      .bind(username)
      .first();
    if (exists) {
      return jsonResponse({ error: `账号「${username}」已存在，请更换其他账号` }, 409);
    }

    const nowIso = new Date().toISOString();
    const { hash, salt } = await hashPassword(password);

    const res = await db
      .prepare(
        `INSERT INTO users (username, password_hash, password_salt, status, must_change_password, note, created_at)
         VALUES (?, ?, ?, 'active', 1, ?, ?)`
      )
      .bind(username, hash, salt, note, nowIso)
      .run();

    return jsonResponse({
      ok: true,
      user: {
        id: res.meta?.last_row_id,
        username,
        password,
        note,
        status: 'active',
        state: 'pending',
        created_at: nowIso
      }
    });
  }

  // ---- Revoke / Restore User Authorization ----
  const statusMatch = path.match(/^\/api\/admin\/users\/(\d+)\/status$/);
  if (method === 'PATCH' && statusMatch) {
    const userId = Number(statusMatch[1]);
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: '请求格式错误' }, 400);

    const nextStatus = body.status;
    if (nextStatus !== 'active' && nextStatus !== 'revoked') {
      return jsonResponse({ error: '无效状态值，仅支持 active 或 revoked' }, 400);
    }

    const user = await db.prepare('SELECT id, username FROM users WHERE id = ? LIMIT 1').bind(userId).first();
    if (!user) return jsonResponse({ error: '未找到该账号' }, 404);

    if (nextStatus === 'revoked') {
      await db.batch([
        db.prepare(`UPDATE users SET status = 'revoked' WHERE id = ?`).bind(userId),
        db.prepare(`DELETE FROM sessions WHERE username = ?`).bind(user.username)
      ]);
    } else {
      await db.prepare(`UPDATE users SET status = 'active' WHERE id = ?`).bind(userId).run();
    }

    return jsonResponse({ ok: true, id: userId, username: user.username, status: nextStatus });
  }

  // ---- Reset User Temporary Password ----
  const resetMatch = path.match(/^\/api\/admin\/users\/(\d+)\/reset-password$/);
  if (method === 'POST' && resetMatch) {
    const userId = Number(resetMatch[1]);
    const body = (await readJsonBody(request)) || {};
    const customPwd = String(body.password || '').trim();

    if (customPwd && (customPwd.length < 6 || customPwd.length > 128)) {
      return jsonResponse({ error: '临时密码长度需在 6–128 位之间' }, 400);
    }

    const user = await db.prepare('SELECT id, username FROM users WHERE id = ? LIMIT 1').bind(userId).first();
    if (!user) return jsonResponse({ error: '未找到该账号' }, 404);

    const tempPassword = customPwd || randomReadableCode(8);
    const { hash, salt } = await hashPassword(tempPassword);

    await db.batch([
      db
        .prepare(
          `UPDATE users
           SET password_hash = ?, password_salt = ?, must_change_password = 1
           WHERE id = ?`
        )
        .bind(hash, salt, userId),
      db.prepare(`DELETE FROM sessions WHERE username = ?`).bind(user.username)
    ]);

    return jsonResponse({ ok: true, id: userId, username: user.username, tempPassword });
  }

  // ---- Permanently Delete User Account & All Sessions ----
  const deleteMatch = path.match(/^\/api\/admin\/users\/(\d+)$/);
  if (method === 'DELETE' && deleteMatch) {
    const userId = Number(deleteMatch[1]);
    const user = await db.prepare('SELECT id, username FROM users WHERE id = ? LIMIT 1').bind(userId).first();
    if (!user) return jsonResponse({ error: '未找到该账号' }, 404);

    await db.batch([
      db.prepare(`DELETE FROM sessions WHERE LOWER(username) = LOWER(?) AND role != 'admin'`).bind(user.username),
      db.prepare('DELETE FROM users WHERE id = ?').bind(userId)
    ]);

    return jsonResponse({ ok: true, id: userId, username: user.username, deleted: true });
  }

  return jsonResponse({ error: 'Not Found' }, 404);
}

// =========================================================================
// Main Worker Entrypoint & Strict Auth Gateway
// =========================================================================

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const pathname = url.pathname;

    // Basic path traversal defense
    if (pathname.includes('..') || /%2e%2e/i.test(pathname)) {
      return new Response('Bad Request', { status: 400, headers: BASE_SECURITY_HEADERS });
    }

    try {
      await ensureSchema(env.DB);
    } catch (err) {
      if (pathname.startsWith('/api/')) {
        return jsonResponse({ error: err instanceof Error ? err.message : 'Database initialization failed' }, 503);
      }
      return new Response(
        `<!DOCTYPE html><html lang="zh-CN"><meta charset="utf-8"><body style="font-family:system-ui,sans-serif;background:#faf9f5;color:#141413;padding:48px;max-width:560px;margin:0 auto;line-height:1.6;"><h2>数据库暂未连接</h2><p>请在 Cloudflare Workers 控制台将 D1 数据库绑定到变量名 <code>DB</code> 后重试。</p></body></html>`,
        { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', ...BASE_SECURITY_HEADERS } }
      );
    }

    // -------------------------------------------------------------------
    // 1. Public Whitelist: /login, /admin/login, /api/auth/*
    // -------------------------------------------------------------------
    if (pathname.startsWith('/api/auth/')) {
      return handleAuthApi(request, env, url);
    }

    if (pathname === '/login' || pathname === '/login/' || pathname === '/login.html') {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method Not Allowed', { status: 405, headers: BASE_SECURITY_HEADERS });
      }
      // If user already holds a valid user session and isn't explicitly viewing a logout/error redirect
      if (!url.searchParams.has('reason')) {
        const auth = await getValidUserOrAdminSession(env.DB, request);
        if (auth.session && auth.session.role === 'user') {
          return redirectResponse('/');
        }
      }
      return serveAsset(env, request, url, '/login.html', 'private, no-store');
    }

    if (pathname === '/admin/login' || pathname === '/admin/login/' || pathname === '/admin-login.html') {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method Not Allowed', { status: 405, headers: BASE_SECURITY_HEADERS });
      }
      const adminAuth = await getValidAdminSession(env.DB, request);
      if (adminAuth.session) {
        return redirectResponse('/admin');
      }
      return serveAsset(env, request, url, '/admin-login.html', 'private, no-store');
    }

    // -------------------------------------------------------------------
    // 2. Admin-Protected Routes: /api/admin/* and /admin
    // -------------------------------------------------------------------
    if (pathname.startsWith('/api/admin/')) {
      return handleAdminApi(request, env, url);
    }

    if (pathname === '/admin' || pathname === '/admin/' || pathname === '/admin.html') {
      const adminAuth = await getValidAdminSession(env.DB, request);
      if (!adminAuth.session) {
        const extraCookies = adminAuth.hadStaleCookie ? [clearCookieHeader(ADMIN_COOKIE, request, url)] : [];
        return redirectResponse('/admin/login', extraCookies);
      }
      return serveAsset(env, request, url, '/admin.html', 'private, no-store');
    }

    // -------------------------------------------------------------------
    // 3. Protected Main App & Static Assets (/, /index.html, /css/*, /js/*, /data/*, /audio/*)
    // -------------------------------------------------------------------
    const auth = await getValidUserOrAdminSession(env.DB, request);
    if (!auth.session) {
      const isApiOrData = pathname.startsWith('/data/') || pathname.startsWith('/api/');
      if (isApiOrData) {
        const headers = auth.hadStaleCookie ? { 'Set-Cookie': clearCookieHeader(USER_COOKIE, request, url) } : {};
        return jsonResponse(
          {
            error: auth.hadStaleCookie ? '您的账号已在其他设备登录，请重新登录' : '未登录或会话已过期',
            code: auth.hadStaleCookie ? 'SESSION_INVALIDATED' : 'UNAUTHORIZED'
          },
          401,
          headers
        );
      }

      const target = auth.hadStaleCookie ? '/login?reason=kicked' : '/login';
      const extraCookies = auth.hadStaleCookie ? [clearCookieHeader(USER_COOKIE, request, url)] : [];
      return redirectResponse(target, extraCookies);
    }

    if (pathname.startsWith('/api/')) {
      return jsonResponse({ error: 'Not Found' }, 404);
    }

    // Root & HTML pages (never cached publicly or across logout)
    if (pathname === '/' || pathname === '/index.html') {
      return serveAsset(env, request, url, '/index.html', 'private, no-store');
    }

    // Datasets are strictly private/no-store so revoked/logged-out devices never keep stale JSON
    if (pathname.startsWith('/data/')) {
      return serveAsset(env, request, url, null, 'private, no-store');
    }

    // Static artwork assets: private 1-day cache (still auth-gated!) for instant zero-flicker GIF switches
    if (pathname.startsWith('/assets/')) {
      return serveAsset(env, request, url, null, 'private, max-age=86400');
    }

    // Audio / CSS / JS: private cache only (preserves Range / 206 seeking for MP3s!)
    if (pathname.startsWith('/audio/') || pathname.startsWith('/css/') || pathname.startsWith('/js/')) {
      return serveAsset(env, request, url, null, 'private, max-age=300');
    }

    // Any other static asset request (after auth!)
    return serveAsset(env, request, url, null, 'private, no-store');
  }
};
