import 'dotenv/config';
import express from 'express';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const config = {
  api: {
    bodyParser: false,
  },
};

/* ============================================================================
 * 1. ROLE-BASED ACCESS CONTROL (RBAC) & SECURITY PRIMITIVES
 * ========================================================================== */
const ROLE_PERMISSIONS = {
  OWNER: [
    'dashboard:read', 'bookings:read', 'bookings:write', 'bookings:cancel',
    'customers:read', 'customers:read_full_pii', 'customers:export',
    'drivers:read', 'drivers:write', 'vehicles:read', 'vehicles:write',
    'payments:read', 'payments:verify', 'payments:refund',
    'fares:read', 'fares:write', 'reports:read', 'reports:export',
    'notifications:read', 'notifications:write', 'cms:read', 'cms:write',
    'admins:read', 'admins:manage', 'audit:read', 'settings:read', 'settings:write',
  ],
  ADMIN: [
    'dashboard:read', 'bookings:read', 'bookings:write', 'bookings:cancel',
    'customers:read', 'customers:read_full_pii', 'customers:export',
    'drivers:read', 'drivers:write', 'vehicles:read', 'vehicles:write',
    'payments:read', 'payments:verify', 'fares:read', 'fares:write',
    'reports:read', 'reports:export', 'notifications:read', 'notifications:write',
    'cms:read', 'cms:write', 'audit:read', 'settings:read',
  ],
  BOOKING_MANAGER: [
    'dashboard:read', 'bookings:read', 'bookings:write', 'bookings:cancel',
    'customers:read', 'drivers:read', 'drivers:write', 'vehicles:read',
    'vehicles:write', 'notifications:read', 'reports:read',
  ],
  FINANCE_MANAGER: [
    'dashboard:read', 'bookings:read', 'payments:read', 'payments:verify',
    'reports:read', 'reports:export', 'notifications:read', 'audit:read',
  ],
  SUPPORT_STAFF: [
    'dashboard:read', 'bookings:read', 'customers:read', 'notifications:read',
  ],
};

function hasPermission(role, permission) {
  const perms = ROLE_PERMISSIONS[role];
  return Array.isArray(perms) && perms.includes(permission);
}

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

function hashPassword(plainPassword) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plainPassword, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derived.toString('hex')}`;
}

function verifyPassword(plainPassword, storedHash) {
  try {
    const parts = String(storedHash || '').split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const N = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    const salt = parts[4];
    const hashHex = parts[5];
    if (!salt || !hashHex || !Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) {
      return false;
    }
    const expectedBuf = Buffer.from(hashHex, 'hex');
    const derivedBuf = crypto.scryptSync(plainPassword, salt, expectedBuf.length, { N, r, p });
    if (derivedBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derivedBuf, expectedBuf);
  } catch {
    return false;
  }
}

function validatePasswordStrength(password) {
  if (typeof password !== 'string' || password.length < 10) {
    return { valid: false, reason: 'Password must be at least 10 characters long.' };
  }
  if (password.length > 128) {
    return { valid: false, reason: 'Password must not exceed 128 characters.' };
  }
  if (!/[A-Z]/.test(password)) {
    return { valid: false, reason: 'Password must include at least one uppercase letter.' };
  }
  if (!/[a-z]/.test(password)) {
    return { valid: false, reason: 'Password must include at least one lowercase letter.' };
  }
  if (!/[0-9]/.test(password)) {
    return { valid: false, reason: 'Password must include at least one number.' };
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return { valid: false, reason: 'Password must include at least one special character.' };
  }
  return { valid: true };
}

const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32).toString('hex');

function getSessionSigningKey() {
  const secretMaterial =
    (process.env.SESSION_SECRET || '').trim() ||
    (process.env.ADMIN_INITIAL_PASSWORD || '').trim() ||
    (process.env.CASHFREE_SECRET_KEY || '').trim() ||
    EPHEMERAL_FALLBACK_KEY;
  return crypto.createHash('sha256').update(`safar-admin-hmac-v2:${secretMaterial}`).digest();
}

function createSignedSessionToken(payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSigningKey())
    .update(`v2.${body}`)
    .digest('base64url');
  return `v2.${body}.${sig}`;
}

function verifySignedSessionToken(token) {
  try {
    if (!token || !token.startsWith('v2.')) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [, body, providedSig] = parts;
    if (!body || !providedSig) return null;
    const expectedSig = crypto
      .createHmac('sha256', getSessionSigningKey())
      .update(`v2.${body}`)
      .digest('base64url');
    const providedBuf = Buffer.from(providedSig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (providedBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (
      typeof decoded.sid !== 'string' ||
      typeof decoded.aid !== 'string' ||
      typeof decoded.u !== 'string' ||
      typeof decoded.r !== 'string' ||
      typeof decoded.csrf !== 'string' ||
      typeof decoded.exp !== 'number' ||
      typeof decoded.iat !== 'number'
    ) {
      return null;
    }
    if (decoded.exp <= Date.now()) return null;
    return decoded;
  } catch {
    return null;
  }
}

function createSigned2faChallenge(payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSigningKey())
    .update(`2fa.${body}`)
    .digest('base64url');
  return `2fa.${body}.${sig}`;
}

function verifySigned2faChallenge(token) {
  try {
    if (!token || !token.startsWith('2fa.')) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [, body, providedSig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', getSessionSigningKey())
      .update(`2fa.${body}`)
      .digest('base64url');
    const providedBuf = Buffer.from(providedSig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (providedBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (
      typeof decoded.aid !== 'string' ||
      typeof decoded.u !== 'string' ||
      typeof decoded.exp !== 'number' ||
      decoded.exp <= Date.now()
    ) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

function generateOpaqueToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function generateTotpSecret(byteLength = 20) {
  const bytes = crypto.randomBytes(byteLength);
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

function decodeBase32(base32) {
  const cleaned = String(base32 || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function computeTotpCode(secretBase32, stepOffset = 0) {
  const key = decodeBase32(secretBase32);
  const counter = Math.floor(Date.now() / 1000 / 30) + stepOffset;
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter), 0);
  const hmac = crypto.createHmac('sha1', key).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

function verifyTotpCode(secretBase32, inputCode) {
  const clean = String(inputCode || '').replace(/\D/g, '');
  if (clean.length !== 6) return false;
  for (const offset of [-1, 0, 1]) {
    const expected = computeTotpCode(secretBase32, offset);
    if (crypto.timingSafeEqual(Buffer.from(clean, 'utf8'), Buffer.from(expected, 'utf8'))) {
      return true;
    }
  }
  return false;
}

function buildTotpOtpAuthUri(username, secretBase32) {
  const issuer = 'SafarIndiaCabs Admin';
  return `otpauth://totp/${encodeURIComponent(`${issuer}:${username}`)}?secret=${encodeURIComponent(secretBase32)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

function generateRecoveryCodes(count = 6) {
  const plainCodes = [];
  const hashedCodes = [];
  for (let i = 0; i < count; i++) {
    const partA = crypto.randomBytes(2).toString('hex').toUpperCase();
    const partB = crypto.randomBytes(2).toString('hex').toUpperCase();
    const code = `SIC-${partA}-${partB}`;
    plainCodes.push(code);
    hashedCodes.push(sha256Hex(code));
  }
  return { plainCodes, hashedCodes };
}

const loginBuckets = new Map();
const apiBuckets = new Map();
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 5;
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;

function checkLoginRateLimit(key) {
  const now = Date.now();
  const bucket = loginBuckets.get(key);
  if (!bucket) return { allowed: true, retryAfterSeconds: 0, remainingAttempts: LOGIN_MAX_FAILURES };
  if (bucket.lockedUntil > now) {
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil((bucket.lockedUntil - now) / 1000),
      remainingAttempts: 0,
    };
  }
  bucket.attempts = bucket.attempts.filter((ts) => now - ts < LOGIN_WINDOW_MS);
  const remaining = Math.max(0, LOGIN_MAX_FAILURES - bucket.attempts.length);
  return { allowed: remaining > 0, retryAfterSeconds: 0, remainingAttempts: remaining };
}

function recordFailedLogin(key) {
  const now = Date.now();
  const bucket = loginBuckets.get(key) || { attempts: [], lockedUntil: 0 };
  bucket.attempts = bucket.attempts.filter((ts) => now - ts < LOGIN_WINDOW_MS);
  bucket.attempts.push(now);
  let locked = false;
  if (bucket.attempts.length >= LOGIN_MAX_FAILURES) {
    bucket.lockedUntil = now + LOGIN_LOCKOUT_MS;
    locked = true;
  }
  loginBuckets.set(key, bucket);
  return {
    locked,
    attemptsInWindow: bucket.attempts.length,
    retryAfterSeconds: locked ? Math.ceil(LOGIN_LOCKOUT_MS / 1000) : 0,
  };
}

function clearLoginFailures(key) {
  loginBuckets.delete(key);
}

function checkGeneralApiRateLimit(ip, maxPerMinute = 240) {
  const now = Date.now();
  const list = (apiBuckets.get(ip) || []).filter((ts) => now - ts < 60_000);
  if (list.length >= maxPerMinute) {
    apiBuckets.set(ip, list);
    return false;
  }
  list.push(now);
  apiBuckets.set(ip, list);
  return true;
}

function verifyCashfreeWebhookSignature(rawBody, timestampHeader, signatureHeader, webhookSecret) {
  if (!rawBody || !timestampHeader || !signatureHeader || !webhookSecret) return false;
  try {
    const signedPayload = `${timestampHeader}${rawBody}`;
    const expectedSig = crypto
      .createHmac('sha256', webhookSecret)
      .update(signedPayload)
      .digest('base64');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    const providedBuf = Buffer.from(signatureHeader.trim(), 'utf8');
    if (expectedBuf.length !== providedBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, providedBuf);
  } catch {
    return false;
  }
}

const SENSITIVE_KEY_PATTERN = /pass|secret|token|cookie|otp|key|auth|signature/i;

function sanitizeAuditMeta(meta) {
  if (!meta) return {};
  const clean = {};
  for (const [k, v] of Object.entries(meta)) {
    if (SENSITIVE_KEY_PATTERN.test(k)) continue;
    if (typeof v === 'string') clean[k] = v.slice(0, 240);
    else if (typeof v === 'number' || typeof v === 'boolean') clean[k] = v;
  }
  return clean;
}

function parseCookieHeader(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const segment of cookieHeader.split(';')) {
    const idx = segment.indexOf('=');
    if (idx === -1) continue;
    const key = segment.slice(0, idx).trim();
    const val = segment.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

/* ============================================================================
 * 2. SERVERLESS-SAFE STORE (FALLBACK TO OS TMPDIR WHEN READ-ONLY)
 * ========================================================================== */
function resolveWritableDataDir() {
  const primaryDir = path.resolve(process.cwd(), '.data');
  try {
    if (!fs.existsSync(primaryDir)) fs.mkdirSync(primaryDir, { recursive: true, mode: 0o700 });
    fs.accessSync(primaryDir, fs.constants.W_OK);
    return primaryDir;
  } catch {
    const tmpDir = path.join(os.tmpdir(), 'safar-admin-data');
    try {
      if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true, mode: 0o700 });
    } catch {
      // memory-only fallback
    }
    return tmpDir;
  }
}

const DATA_DIR = resolveWritableDataDir();
const STORE_PATH = path.resolve(DATA_DIR, 'admin-store.json');

const DEFAULT_STORE = {
  version: 1,
  admins: [],
  sessions: [],
  revokedSessionIds: [],
  auditLogs: [],
  notifications: [],
  cashfreeTransactions: [],
  fareChangeHistory: [],
  securitySettings: {
    sessionTimeoutMinutes: 45,
    requireStrongPasswords: true,
    maskCustomerPhoneForSupport: true,
    allowExportsForFinanceOnly: false,
  },
};

function ensureStoreFile() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    if (!fs.existsSync(STORE_PATH)) {
      fs.writeFileSync(STORE_PATH, JSON.stringify(DEFAULT_STORE, null, 2), { encoding: 'utf8', mode: 0o600 });
      return structuredClone(DEFAULT_STORE);
    }
    const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
    return {
      version: parsed.version || 1,
      admins: Array.isArray(parsed.admins) ? parsed.admins : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      revokedSessionIds: Array.isArray(parsed.revokedSessionIds) ? parsed.revokedSessionIds : [],
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
      cashfreeTransactions: Array.isArray(parsed.cashfreeTransactions) ? parsed.cashfreeTransactions : [],
      fareChangeHistory: Array.isArray(parsed.fareChangeHistory) ? parsed.fareChangeHistory : [],
      securitySettings: { ...DEFAULT_STORE.securitySettings, ...(parsed.securitySettings || {}) },
    };
  } catch {
    return structuredClone(DEFAULT_STORE);
  }
}

const memoryStore = ensureStoreFile();

function persistStore() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    const tmpPath = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(memoryStore, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, STORE_PATH);
  } catch {
    // non-fatal on ephemeral containers
  }
}

const COMMON_EMAIL_DOMAINS = [
  'gmail.com', 'googlemail.com', 'outlook.com', 'yahoo.com',
  'hotmail.com', 'icloud.com', 'safarindiacabs.com',
];

function normalizeAdminEmail(rawEmail) {
  const cleaned = String(rawEmail || '').trim().toLowerCase();
  if (!cleaned || cleaned.includes('@')) return cleaned;
  for (const domain of COMMON_EMAIL_DOMAINS) {
    if (cleaned.endsWith(domain) && cleaned.length > domain.length) {
      return `${cleaned.slice(0, -domain.length)}@${domain}`;
    }
  }
  return cleaned;
}

function bootstrapOwnerFromEnvIfConfigured() {
  const envUser = (process.env.ADMIN_USERNAME || '').trim().toLowerCase();
  const envPass = (
    process.env.ADMIN_INITIAL_PASSWORD ||
    process.env.ADMIN_PASSWORD ||
    ''
  ).replace(/^[\r\n]+|[\r\n]+$/g, '');
  const envEmail = normalizeAdminEmail(
    process.env.ADMIN_EMAIL || (envUser.includes('@') ? envUser : 'owner@safarindiacabs.com')
  );
  const forceRotation =
    String(process.env.FORCE_INITIAL_PASSWORD_CHANGE || '').toLowerCase() === 'true';
  if (!envUser || !envPass) return;

  const existingOwner = memoryStore.admins.find(
    (a) => a.role === 'OWNER' && a.username.toLowerCase() === envUser
  );

  if (existingOwner) {
    let changed = false;
    if (existingOwner.email && !existingOwner.email.includes('@')) {
      const repaired = normalizeAdminEmail(existingOwner.email);
      if (repaired.includes('@')) {
        existingOwner.email = repaired;
        changed = true;
      }
    }
    if (
      !forceRotation &&
      existingOwner.createdBy === 'env_provisioning' &&
      existingOwner.mustChangePassword
    ) {
      existingOwner.mustChangePassword = false;
      changed = true;
    }
    if (changed) persistStore();
  }

  if (!existingOwner && memoryStore.admins.length === 0) {
    const newOwner = {
      id: `adm_env_${sha256Hex(envUser).slice(0, 12)}`,
      username: envUser,
      email: envEmail,
      fullName: 'SafarIndiaCabs Owner',
      role: 'OWNER',
      passwordHash: hashPassword(envPass),
      mustChangePassword: forceRotation,
      twoFactorEnabled: false,
      active: true,
      createdAt: new Date().toISOString(),
      createdBy: 'env_provisioning',
    };
    memoryStore.admins.push(newOwner);
    appendAuditLog({
      actorId: 'system',
      actorUsername: 'system',
      actorRole: 'SYSTEM',
      action: 'OWNER_ENV_PROVISIONED',
      category: 'SECURITY',
      recordRef: newOwner.username,
      result: 'SUCCESS',
      ip: '127.0.0.1',
      details: 'Initial OWNER account provisioned from server environment.',
    });
    persistStore();
  }
}

function isOwnerSetupRequired() {
  return memoryStore.admins.filter((a) => a.active && a.role === 'OWNER').length === 0;
}

function appendAuditLog(entry) {
  const record = {
    id: `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    timestamp: new Date().toISOString(),
    ...entry,
    meta: sanitizeAuditMeta(entry.meta),
  };
  memoryStore.auditLogs.unshift(record);
  if (memoryStore.auditLogs.length > 2000) memoryStore.auditLogs = memoryStore.auditLogs.slice(0, 2000);
  persistStore();
  return record;
}

function appendNotification(notif) {
  const record = {
    id: `ntf_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    timestamp: new Date().toISOString(),
    read: false,
    ...notif,
  };
  memoryStore.notifications.unshift(record);
  if (memoryStore.notifications.length > 300) memoryStore.notifications = memoryStore.notifications.slice(0, 300);
  persistStore();
  return record;
}

function upsertCashfreeTransaction(tx) {
  const existingIdx = memoryStore.cashfreeTransactions.findIndex(
    (item) =>
      (tx.cfPaymentId && item.cfPaymentId === tx.cfPaymentId) ||
      (tx.cfOrderId && item.cfOrderId === tx.cfOrderId && item.paymentStatus === tx.paymentStatus)
  );
  if (existingIdx !== -1) {
    memoryStore.cashfreeTransactions[existingIdx] = {
      ...memoryStore.cashfreeTransactions[existingIdx],
      ...tx,
    };
    persistStore();
    return { record: memoryStore.cashfreeTransactions[existingIdx], deduplicated: true };
  }
  memoryStore.cashfreeTransactions.unshift(tx);
  persistStore();
  return { record: tx, deduplicated: false };
}

function pruneExpiredSessions() {
  const now = Date.now();
  const inactivityMs = Math.max(15, memoryStore.securitySettings.sessionTimeoutMinutes || 45) * 60 * 1000;
  const before = memoryStore.sessions.length;
  memoryStore.sessions = memoryStore.sessions.filter(
    (s) => s.expiresAt > now && now - s.lastActiveAt < inactivityMs
  );
  if (memoryStore.sessions.length !== before) persistStore();
}

function findSessionByToken(rawToken) {
  pruneExpiredSessions();
  const tokenHash = sha256Hex(rawToken);
  return memoryStore.sessions.find((s) => s.tokenHash === tokenHash);
}

function markSessionRevoked(sessionId) {
  if (!sessionId) return;
  if (!memoryStore.revokedSessionIds.includes(sessionId)) {
    memoryStore.revokedSessionIds.unshift(sessionId);
    if (memoryStore.revokedSessionIds.length > 500) {
      memoryStore.revokedSessionIds = memoryStore.revokedSessionIds.slice(0, 500);
    }
    persistStore();
  }
}

function isSessionRevoked(sessionId) {
  return memoryStore.revokedSessionIds.includes(sessionId);
}

function revokeSessionsForAdmin(adminId, exceptSessionId) {
  const before = memoryStore.sessions.length;
  for (const s of memoryStore.sessions) {
    if (s.adminId === adminId && (!exceptSessionId || s.id !== exceptSessionId)) {
      if (!memoryStore.revokedSessionIds.includes(s.id)) {
        memoryStore.revokedSessionIds.unshift(s.id);
      }
    }
  }
  if (memoryStore.revokedSessionIds.length > 500) {
    memoryStore.revokedSessionIds = memoryStore.revokedSessionIds.slice(0, 500);
  }
  memoryStore.sessions = memoryStore.sessions.filter(
    (s) => s.adminId !== adminId || (exceptSessionId && s.id === exceptSessionId)
  );
  const removed = before - memoryStore.sessions.length;
  if (removed > 0) persistStore();
  return removed;
}

/* ============================================================================
 * 3. EXPRESS API APPLICATION
 * ========================================================================== */
const SESSION_COOKIE_NAME = 'safar_admin_sid';
const SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000;
const PENDING_2FA_TTL_MS = 5 * 60 * 1000;

const pendingTwoFactorChallenges = new Map();
const pendingTwoFactorSetups = new Map();

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim().slice(0, 64);
  return (req.socket?.remoteAddress || '127.0.0.1').slice(0, 64);
}

function isSecureRequest(req) {
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string') return proto.split(',')[0].trim().toLowerCase() === 'https';
  return Boolean(req.secure) || process.env.NODE_ENV === 'production';
}

function setSessionCookie(req, res, rawToken) {
  const maxAgeSec = Math.floor(SESSION_MAX_AGE_MS / 1000);
  const secure = isSecureRequest(req);
  const parts = [`${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`, 'Path=/', 'HttpOnly', `Max-Age=${maxAgeSec}`];
  if (secure) parts.push('Secure', 'SameSite=None', 'Partitioned');
  else parts.push('SameSite=Lax');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req, res) {
  const secure = isSecureRequest(req);
  const parts = [`${SESSION_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (secure) parts.push('Secure', 'SameSite=None', 'Partitioned');
  else parts.push('SameSite=Lax');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function toSafeAdminProfile(user) {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    permissions: ROLE_PERMISSIONS[user.role] || [],
    mustChangePassword: user.mustChangePassword,
    twoFactorEnabled: user.twoFactorEnabled,
    active: user.active,
    createdAt: user.createdAt,
    createdBy: user.createdBy,
    lastLoginAt: user.lastLoginAt || null,
    lastLoginIp: user.lastLoginIp || null,
  };
}

function extractSessionToken(req) {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token.length >= 24) return token;
  }
  const cookies = parseCookieHeader(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME] && cookies[SESSION_COOKIE_NAME].length >= 24) {
    return cookies[SESSION_COOKIE_NAME];
  }
  return null;
}

function resolveSessionAndAdmin(req, rawToken) {
  bootstrapOwnerFromEnvIfConfigured();
  const storedSession = findSessionByToken(rawToken);
  if (storedSession) {
    if (isSessionRevoked(storedSession.id)) return null;
    const admin = memoryStore.admins.find((a) => a.id === storedSession.adminId && a.active);
    if (!admin) {
      revokeSessionsForAdmin(storedSession.adminId);
      return null;
    }
    storedSession.lastActiveAt = Date.now();
    return { session: storedSession, admin };
  }

  const signed = verifySignedSessionToken(rawToken);
  if (!signed || isSessionRevoked(signed.sid)) return null;

  const admin = memoryStore.admins.find(
    (a) => a.active && (a.id === signed.aid || a.username.toLowerCase() === signed.u.toLowerCase())
  );
  if (!admin) return null;

  const hydratedAdmin =
    signed.pwOk && admin.mustChangePassword ? { ...admin, mustChangePassword: false } : admin;

  const hydratedSession = {
    id: signed.sid,
    tokenHash: sha256Hex(rawToken),
    csrfToken: signed.csrf,
    adminId: hydratedAdmin.id,
    username: hydratedAdmin.username,
    role: hydratedAdmin.role,
    createdAt: signed.iat,
    lastActiveAt: Date.now(),
    expiresAt: signed.exp,
    ip: getClientIp(req),
    userAgent: String(req.headers['user-agent'] || 'Unknown').slice(0, 180),
  };
  return { session: hydratedSession, admin: hydratedAdmin };
}

function requireAuth(req, res, next) {
  const rawToken = extractSessionToken(req);
  if (!rawToken) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const resolved = resolveSessionAndAdmin(req, rawToken);
  if (!resolved) {
    res.status(401).json({ error: 'Session expired or invalidated. Please sign in again.' });
    return;
  }
  const { session, admin } = resolved;
  const method = req.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    const csrfHeader = String(req.headers['x-csrf-token'] || '');
    const requestedWith = String(req.headers['x-requested-with'] || '');
    const csrfMatches =
      csrfHeader.length === session.csrfToken.length &&
      crypto.timingSafeEqual(Buffer.from(csrfHeader, 'utf8'), Buffer.from(session.csrfToken, 'utf8'));
    if (!csrfMatches || requestedWith !== 'XMLHttpRequest') {
      appendAuditLog({
        actorId: admin.id,
        actorUsername: admin.username,
        actorRole: admin.role,
        action: 'CSRF_VALIDATION_FAILED',
        category: 'SECURITY',
        recordRef: req.path,
        result: 'DENIED',
        ip: getClientIp(req),
        details: `Blocked ${method} ${req.path} due to missing or invalid CSRF token.`,
      });
      res.status(403).json({ error: 'Invalid security token. Please refresh and try again.' });
      return;
    }
  }
  req.adminUser = admin;
  req.adminSession = session;
  next();
}

function requirePermission(permission) {
  return (req, res, next) => {
    const admin = req.adminUser;
    if (!admin) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (admin.mustChangePassword) {
      res.status(403).json({
        error: 'Password update required before accessing administrative operations.',
        code: 'MUST_CHANGE_PASSWORD',
      });
      return;
    }
    if (!hasPermission(admin.role, permission)) {
      appendAuditLog({
        actorId: admin.id,
        actorUsername: admin.username,
        actorRole: admin.role,
        action: 'UNAUTHORIZED_ACCESS_ATTEMPT',
        category: 'SECURITY',
        recordRef: permission,
        result: 'DENIED',
        ip: getClientIp(req),
        details: `Role ${admin.role} denied access to ${req.method} ${req.path} (requires ${permission}).`,
      });
      res.status(403).json({
        error: `Access denied. Your role (${admin.role}) is not permitted for this action.`,
      });
      return;
    }
    next();
  };
}

function createSessionForAdmin(req, res, admin) {
  const sessionId = `ses_${crypto.randomBytes(6).toString('hex')}`;
  const csrfToken = generateOpaqueToken(24);
  const now = Date.now();
  const expiresAt = now + SESSION_MAX_AGE_MS;

  const rawToken = createSignedSessionToken({
    sid: sessionId,
    aid: admin.id,
    u: admin.username,
    r: admin.role,
    iat: now,
    exp: expiresAt,
    csrf: csrfToken,
    pwOk: !admin.mustChangePassword,
  });

  const session = {
    id: sessionId,
    tokenHash: sha256Hex(rawToken),
    csrfToken,
    adminId: admin.id,
    username: admin.username,
    role: admin.role,
    createdAt: now,
    lastActiveAt: now,
    expiresAt,
    ip: getClientIp(req),
    userAgent: String(req.headers['user-agent'] || 'Unknown').slice(0, 180),
  };

  memoryStore.sessions.unshift(session);
  admin.lastLoginAt = new Date(now).toISOString();
  admin.lastLoginIp = session.ip;
  persistStore();
  setSessionCookie(req, res, rawToken);
  return { rawToken, session };
}

bootstrapOwnerFromEnvIfConfigured();

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (isSecureRequest(req)) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  next();
});

app.use(
  express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      req.rawBody = buf.toString('utf8');
    },
  })
);

app.use('/api/', (req, res, next) => {
  if (!checkGeneralApiRateLimit(getClientIp(req), 240)) {
    res.status(429).json({ error: 'Too many API requests. Please wait a moment and try again.' });
    return;
  }
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'safar-admin-api' });
});

app.get('/api/auth/setup-status', (_req, res) => {
  bootstrapOwnerFromEnvIfConfigured();
  const envConfigured = Boolean((process.env.ADMIN_USERNAME || '').trim() && process.env.ADMIN_INITIAL_PASSWORD);
  res.json({ setupRequired: isOwnerSetupRequired(), envProvisioned: envConfigured });
});

app.post('/api/auth/bootstrap-owner', (req, res) => {
  bootstrapOwnerFromEnvIfConfigured();
  if (!isOwnerSetupRequired()) {
    res.status(403).json({ error: 'Initial Owner account is already provisioned. Public registration is disabled.' });
    return;
  }
  const ip = getClientIp(req);
  const { username, email, fullName, password } = req.body || {};
  const cleanUsername = String(username || '').trim().toLowerCase();
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanName = String(fullName || 'SafarIndiaCabs Owner').trim().slice(0, 80);

  if (!/^[a-z0-9._@-]{4,64}$/.test(cleanUsername)) {
    res.status(400).json({ error: 'Username must be 4-64 characters (letters, numbers, ., _, @, -).' });
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    res.status(400).json({ error: 'Please provide a valid Owner email address.' });
    return;
  }
  const strength = validatePasswordStrength(String(password || ''));
  if (!strength.valid) {
    res.status(400).json({ error: strength.reason });
    return;
  }

  const newOwner = {
    id: `adm_${crypto.randomBytes(6).toString('hex')}`,
    username: cleanUsername,
    email: cleanEmail,
    fullName: cleanName,
    role: 'OWNER',
    passwordHash: hashPassword(String(password)),
    mustChangePassword: false,
    twoFactorEnabled: false,
    active: true,
    createdAt: new Date().toISOString(),
    createdBy: 'initial_one_time_setup',
  };
  memoryStore.admins.push(newOwner);

  const { rawToken, session } = createSessionForAdmin(req, res, newOwner);
  appendAuditLog({
    actorId: newOwner.id,
    actorUsername: newOwner.username,
    actorRole: 'OWNER',
    action: 'INITIAL_OWNER_CLAIMED',
    category: 'SECURITY',
    recordRef: newOwner.username,
    result: 'SUCCESS',
    ip,
    details: 'One-time initial Owner account provisioned and bootstrap endpoint permanently locked.',
  });
  appendNotification({
    title: 'Owner Account Provisioned',
    message: `Primary OWNER account (${newOwner.username}) was securely initialized. Enable 2FA in Settings for maximum protection.`,
    category: 'SECURITY',
    priority: 'HIGH',
    recordRef: newOwner.username,
  });

  res.status(201).json({
    admin: toSafeAdminProfile(newOwner),
    csrfToken: session.csrfToken,
    sessionToken: rawToken,
    expiresAt: session.expiresAt,
  });
});

app.post('/api/auth/login', (req, res) => {
  bootstrapOwnerFromEnvIfConfigured();
  const ip = getClientIp(req);
  const { identifier, password, totpCode, challengeToken } = req.body || {};

  if (challengeToken) {
    const tokenStr = String(challengeToken);
    const memChallenge = pendingTwoFactorChallenges.get(tokenStr);
    const signedChallenge = verifySigned2faChallenge(tokenStr);
    const challengeAdminId =
      memChallenge && memChallenge.expiresAt >= Date.now()
        ? memChallenge.adminId
        : signedChallenge?.aid || null;

    if (!challengeAdminId) {
      pendingTwoFactorChallenges.delete(tokenStr);
      res.status(401).json({ error: '2FA verification challenge expired. Please sign in again.' });
      return;
    }

    const admin = memoryStore.admins.find(
      (a) =>
        a.active &&
        (a.id === challengeAdminId ||
          (signedChallenge && a.username.toLowerCase() === signedChallenge.u.toLowerCase()))
    );
    if (!admin || !admin.twoFactorEnabled || !admin.twoFactorSecret) {
      pendingTwoFactorChallenges.delete(tokenStr);
      res.status(401).json({ error: 'Account unavailable.' });
      return;
    }

    const codeStr = String(totpCode || '').trim().toUpperCase();
    const totpValid = verifyTotpCode(admin.twoFactorSecret, codeStr);
    let recoveryUsed = false;
    if (!totpValid && Array.isArray(admin.twoFactorRecoveryHashes)) {
      const hashed = sha256Hex(codeStr);
      const idx = admin.twoFactorRecoveryHashes.indexOf(hashed);
      if (idx !== -1) {
        admin.twoFactorRecoveryHashes.splice(idx, 1);
        recoveryUsed = true;
      }
    }

    if (!totpValid && !recoveryUsed) {
      const failInfo = recordFailedLogin(`2fa:${admin.username}:${ip}`);
      appendAuditLog({
        actorId: admin.id,
        actorUsername: admin.username,
        actorRole: admin.role,
        action: 'LOGIN_2FA_FAILED',
        category: 'AUTH',
        recordRef: admin.username,
        result: 'FAILED',
        ip,
        details: `Invalid 2FA code supplied (attempts: ${failInfo.attemptsInWindow}).`,
      });
      res.status(401).json({ error: 'Invalid 6-digit authenticator or recovery code.' });
      return;
    }

    pendingTwoFactorChallenges.delete(tokenStr);
    clearLoginFailures(`login:${ip}`);
    clearLoginFailures(`user:${admin.username}`);
    const { rawToken, session } = createSessionForAdmin(req, res, admin);

    appendAuditLog({
      actorId: admin.id,
      actorUsername: admin.username,
      actorRole: admin.role,
      action: recoveryUsed ? 'LOGIN_SUCCESS_RECOVERY_CODE' : 'LOGIN_SUCCESS_2FA',
      category: 'AUTH',
      recordRef: session.id,
      result: 'SUCCESS',
      ip,
      details: recoveryUsed
        ? 'Administrator signed in using a one-time 2FA recovery code.'
        : 'Administrator signed in with password + TOTP 2FA.',
    });

    res.json({
      admin: toSafeAdminProfile(admin),
      csrfToken: session.csrfToken,
      sessionToken: rawToken,
      expiresAt: session.expiresAt,
    });
    return;
  }

  const cleanId = String(identifier || '').trim().toLowerCase();
  const rawPass = String(password || '');

  if (!cleanId || !rawPass) {
    res.status(400).json({ error: 'Please enter both Admin Login ID and Password.' });
    return;
  }

  const ipLimit = checkLoginRateLimit(`login:${ip}`);
  const userLimit = checkLoginRateLimit(`user:${cleanId}`);
  if (!ipLimit.allowed || !userLimit.allowed) {
    const waitSec = Math.max(ipLimit.retryAfterSeconds, userLimit.retryAfterSeconds);
    appendAuditLog({
      actorId: 'anonymous',
      actorUsername: cleanId,
      actorRole: 'ANONYMOUS',
      action: 'LOGIN_RATE_LIMITED',
      category: 'SECURITY',
      recordRef: cleanId,
      result: 'DENIED',
      ip,
      details: `Login blocked by brute-force protection for ${waitSec}s.`,
    });
    res.setHeader('Retry-After', String(waitSec));
    res.status(429).json({
      error: `Too many failed login attempts. Access temporarily locked for ${Math.ceil(waitSec / 60)} minute(s).`,
      retryAfterSeconds: waitSec,
    });
    return;
  }

  const admin = memoryStore.admins.find(
    (a) => a.username.toLowerCase() === cleanId || a.email.toLowerCase() === cleanId
  );
  const passwordOk = Boolean(admin && admin.active && verifyPassword(rawPass, admin.passwordHash));
  if (!admin || !passwordOk) {
    const failIp = recordFailedLogin(`login:${ip}`);
    const failUser = recordFailedLogin(`user:${cleanId}`);
    appendAuditLog({
      actorId: admin?.id || 'anonymous',
      actorUsername: cleanId,
      actorRole: admin?.role || 'ANONYMOUS',
      action: 'LOGIN_FAILED',
      category: 'AUTH',
      recordRef: cleanId,
      result: 'FAILED',
      ip,
      details: admin && !admin.active
        ? 'Login rejected because administrator account is deactivated.'
        : `Invalid credentials (attempts in window: ${Math.max(failIp.attemptsInWindow, failUser.attemptsInWindow)}).`,
    });
    if (failUser.locked || failIp.locked) {
      appendNotification({
        title: 'Brute-Force Lockout Triggered',
        message: `5 consecutive failed login attempts detected for "${cleanId}" from IP ${ip}. Account temporarily locked for 15 minutes.`,
        category: 'SECURITY',
        priority: 'HIGH',
        recordRef: cleanId,
      });
    }
    res.status(401).json({
      error: 'Invalid administrator credentials.',
      remainingAttempts: Math.max(0, 5 - Math.max(failIp.attemptsInWindow, failUser.attemptsInWindow)),
    });
    return;
  }

  if (admin.twoFactorEnabled && admin.twoFactorSecret) {
    const expiresAt = Date.now() + PENDING_2FA_TTL_MS;
    const token = createSigned2faChallenge({ aid: admin.id, u: admin.username, exp: expiresAt });
    pendingTwoFactorChallenges.set(token, { adminId: admin.id, ip, expiresAt });
    res.json({ requiresTwoFactor: true, challengeToken: token, username: admin.username });
    return;
  }

  clearLoginFailures(`login:${ip}`);
  clearLoginFailures(`user:${cleanId}`);
  const { rawToken, session } = createSessionForAdmin(req, res, admin);

  appendAuditLog({
    actorId: admin.id,
    actorUsername: admin.username,
    actorRole: admin.role,
    action: 'LOGIN_SUCCESS',
    category: 'AUTH',
    recordRef: session.id,
    result: 'SUCCESS',
    ip,
    details: admin.mustChangePassword
      ? 'Initial sign-in succeeded; mandatory password rotation pending.'
      : 'Administrator signed in successfully.',
  });

  res.json({
    admin: toSafeAdminProfile(admin),
    csrfToken: session.csrfToken,
    sessionToken: rawToken,
    expiresAt: session.expiresAt,
  });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  const admin = req.adminUser;
  const session = req.adminSession;
  const activeSessions = memoryStore.sessions
    .filter((s) => s.adminId === admin.id)
    .map((s) => ({
      id: s.id,
      current: s.id === session.id,
      createdAt: new Date(s.createdAt).toISOString(),
      lastActiveAt: new Date(s.lastActiveAt).toISOString(),
      expiresAt: new Date(s.expiresAt).toISOString(),
      ip: s.ip,
      userAgent: s.userAgent,
    }));
  if (!activeSessions.some((s) => s.id === session.id)) {
    activeSessions.unshift({
      id: session.id,
      current: true,
      createdAt: new Date(session.createdAt).toISOString(),
      lastActiveAt: new Date(session.lastActiveAt).toISOString(),
      expiresAt: new Date(session.expiresAt).toISOString(),
      ip: session.ip,
      userAgent: session.userAgent,
    });
  }
  res.json({
    admin: toSafeAdminProfile(admin),
    csrfToken: session.csrfToken,
    expiresAt: session.expiresAt,
    activeSessions,
  });
});

app.post('/api/auth/logout', requireAuth, (req, res) => {
  const admin = req.adminUser;
  const session = req.adminSession;
  memoryStore.sessions = memoryStore.sessions.filter((s) => s.id !== session.id);
  markSessionRevoked(session.id);
  persistStore();
  clearSessionCookie(req, res);
  appendAuditLog({
    actorId: admin.id,
    actorUsername: admin.username,
    actorRole: admin.role,
    action: 'LOGOUT',
    category: 'AUTH',
    recordRef: session.id,
    result: 'SUCCESS',
    ip: getClientIp(req),
    details: 'Administrator signed out and session invalidated.',
  });
  res.json({ ok: true });
});

app.post('/api/auth/logout-all', requireAuth, (req, res) => {
  const admin = req.adminUser;
  const session = req.adminSession;
  const revoked = revokeSessionsForAdmin(admin.id, session.id);
  appendAuditLog({
    actorId: admin.id,
    actorUsername: admin.username,
    actorRole: admin.role,
    action: 'REVOKE_OTHER_SESSIONS',
    category: 'SECURITY',
    recordRef: admin.username,
    result: 'SUCCESS',
    ip: getClientIp(req),
    details: `Invalidated ${revoked} other active session(s).`,
  });
  res.json({ ok: true, revokedCount: revoked });
});

app.post('/api/auth/change-password', requireAuth, (req, res) => {
  const admin = req.adminUser;
  const session = req.adminSession;
  const { currentPassword, newPassword } = req.body || {};

  if (!verifyPassword(String(currentPassword || ''), admin.passwordHash)) {
    appendAuditLog({
      actorId: admin.id,
      actorUsername: admin.username,
      actorRole: admin.role,
      action: 'PASSWORD_CHANGE_FAILED',
      category: 'SECURITY',
      recordRef: admin.username,
      result: 'FAILED',
      ip: getClientIp(req),
      details: 'Incorrect current password provided.',
    });
    res.status(400).json({ error: 'Current password is incorrect.' });
    return;
  }
  if (String(currentPassword) === String(newPassword)) {
    res.status(400).json({ error: 'New password must be different from your current password.' });
    return;
  }
  const strength = validatePasswordStrength(String(newPassword || ''));
  if (!strength.valid) {
    res.status(400).json({ error: strength.reason });
    return;
  }

  admin.passwordHash = hashPassword(String(newPassword));
  admin.mustChangePassword = false;
  revokeSessionsForAdmin(admin.id, session.id);
  memoryStore.sessions = memoryStore.sessions.filter((s) => s.id !== session.id);
  markSessionRevoked(session.id);
  const { rawToken, session: rotated } = createSessionForAdmin(req, res, admin);

  appendAuditLog({
    actorId: admin.id,
    actorUsername: admin.username,
    actorRole: admin.role,
    action: 'PASSWORD_CHANGED',
    category: 'SECURITY',
    recordRef: admin.username,
    result: 'SUCCESS',
    ip: getClientIp(req),
    details: 'Password updated with scrypt hash; session rotated and other sessions revoked.',
  });

  res.json({
    ok: true,
    admin: toSafeAdminProfile(admin),
    csrfToken: rotated.csrfToken,
    sessionToken: rawToken,
    expiresAt: rotated.expiresAt,
  });
});

app.post('/api/auth/2fa/setup', requireAuth, (req, res) => {
  const admin = req.adminUser;
  const secret = generateTotpSecret();
  const { plainCodes, hashedCodes } = generateRecoveryCodes(6);
  pendingTwoFactorSetups.set(admin.id, {
    secret,
    recoveryPlain: plainCodes,
    recoveryHashes: hashedCodes,
    expiresAt: Date.now() + 10 * 60 * 1000,
  });
  res.json({
    secret,
    otpauthUri: buildTotpOtpAuthUri(admin.username, secret),
    recoveryCodes: plainCodes,
  });
});

app.post('/api/auth/2fa/enable', requireAuth, (req, res) => {
  const admin = req.adminUser;
  const pending = pendingTwoFactorSetups.get(admin.id);
  if (!pending || pending.expiresAt < Date.now()) {
    pendingTwoFactorSetups.delete(admin.id);
    res.status(400).json({ error: '2FA setup session expired. Please generate a new key.' });
    return;
  }
  const { code } = req.body || {};
  if (!verifyTotpCode(pending.secret, String(code || ''))) {
    res.status(400).json({ error: 'Invalid 6-digit verification code from your Authenticator app.' });
    return;
  }
  admin.twoFactorEnabled = true;
  admin.twoFactorSecret = pending.secret;
  admin.twoFactorRecoveryHashes = pending.recoveryHashes;
  pendingTwoFactorSetups.delete(admin.id);
  persistStore();
  appendAuditLog({
    actorId: admin.id,
    actorUsername: admin.username,
    actorRole: admin.role,
    action: 'TWO_FACTOR_ENABLED',
    category: 'SECURITY',
    recordRef: admin.username,
    result: 'SUCCESS',
    ip: getClientIp(req),
    details: 'TOTP Two-Factor Authentication enabled on administrator account.',
  });
  res.json({ ok: true, admin: toSafeAdminProfile(admin) });
});

app.post('/api/auth/2fa/disable', requireAuth, (req, res) => {
  const admin = req.adminUser;
  const { currentPassword } = req.body || {};
  if (!verifyPassword(String(currentPassword || ''), admin.passwordHash)) {
    res.status(400).json({ error: 'Current password is required to disable 2FA.' });
    return;
  }
  admin.twoFactorEnabled = false;
  admin.twoFactorSecret = undefined;
  admin.twoFactorRecoveryHashes = undefined;
  persistStore();
  appendAuditLog({
    actorId: admin.id,
    actorUsername: admin.username,
    actorRole: admin.role,
    action: 'TWO_FACTOR_DISABLED',
    category: 'SECURITY',
    recordRef: admin.username,
    result: 'SUCCESS',
    ip: getClientIp(req),
    details: 'TOTP Two-Factor Authentication disabled by account holder.',
  });
  res.json({ ok: true, admin: toSafeAdminProfile(admin) });
});

app.get('/api/admin/users', requireAuth, requirePermission('admins:read'), (_req, res) => {
  res.json({ users: memoryStore.admins.map(toSafeAdminProfile), roleMatrix: ROLE_PERMISSIONS });
});

app.post('/api/admin/users', requireAuth, requirePermission('admins:manage'), (req, res) => {
  const actor = req.adminUser;
  if (actor.role !== 'OWNER') {
    res.status(403).json({ error: 'Only the OWNER can authorize new administrator accounts.' });
    return;
  }
  const { username, email, fullName, role, temporaryPassword } = req.body || {};
  const cleanUsername = String(username || '').trim().toLowerCase();
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanName = String(fullName || '').trim().slice(0, 80);
  const validRoles = ['OWNER', 'ADMIN', 'BOOKING_MANAGER', 'FINANCE_MANAGER', 'SUPPORT_STAFF'];
  if (!validRoles.includes(role)) {
    res.status(400).json({ error: 'Invalid administrator role selected.' });
    return;
  }
  if (!/^[a-z0-9._@-]{4,64}$/.test(cleanUsername)) {
    res.status(400).json({ error: 'Username must be 4-64 valid characters.' });
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    res.status(400).json({ error: 'Please provide a valid email address.' });
    return;
  }
  const strength = validatePasswordStrength(String(temporaryPassword || ''));
  if (!strength.valid) {
    res.status(400).json({ error: strength.reason });
    return;
  }
  if (memoryStore.admins.some((a) => a.username.toLowerCase() === cleanUsername || a.email.toLowerCase() === cleanEmail)) {
    res.status(409).json({ error: 'An administrator with that username or email already exists.' });
    return;
  }
  const created = {
    id: `adm_${crypto.randomBytes(6).toString('hex')}`,
    username: cleanUsername,
    email: cleanEmail,
    fullName: cleanName || cleanUsername,
    role,
    passwordHash: hashPassword(String(temporaryPassword)),
    mustChangePassword: true,
    twoFactorEnabled: false,
    active: true,
    createdAt: new Date().toISOString(),
    createdBy: actor.username,
  };
  memoryStore.admins.push(created);
  persistStore();
  appendAuditLog({
    actorId: actor.id,
    actorUsername: actor.username,
    actorRole: actor.role,
    action: 'ADMIN_ACCOUNT_CREATED',
    category: 'ADMIN',
    recordRef: created.username,
    result: 'SUCCESS',
    ip: getClientIp(req),
    details: `Created ${role} account for ${created.username} (forced password change enabled).`,
  });
  res.status(201).json({ user: toSafeAdminProfile(created) });
});

app.patch('/api/admin/users/:id', requireAuth, requirePermission('admins:manage'), (req, res) => {
  const actor = req.adminUser;
  if (actor.role !== 'OWNER') {
    res.status(403).json({ error: 'Only the OWNER can modify or revoke administrator roles.' });
    return;
  }
  const target = memoryStore.admins.find((a) => a.id === req.params.id);
  if (!target) {
    res.status(404).json({ error: 'Administrator account not found.' });
    return;
  }
  const { role, active, resetPassword } = req.body || {};
  const activeOwners = memoryStore.admins.filter((a) => a.role === 'OWNER' && a.active);
  if (target.role === 'OWNER' && activeOwners.length <= 1 && ((role && role !== 'OWNER') || active === false)) {
    res.status(400).json({ error: 'Cannot revoke or demote the last active OWNER account.' });
    return;
  }
  if (role) {
    const validRoles = ['OWNER', 'ADMIN', 'BOOKING_MANAGER', 'FINANCE_MANAGER', 'SUPPORT_STAFF'];
    if (!validRoles.includes(role)) {
      res.status(400).json({ error: 'Invalid role.' });
      return;
    }
    target.role = role;
  }
  if (typeof active === 'boolean') {
    target.active = active;
    if (!active) revokeSessionsForAdmin(target.id);
  }
  if (typeof resetPassword === 'string' && resetPassword.length > 0) {
    const strength = validatePasswordStrength(resetPassword);
    if (!strength.valid) {
      res.status(400).json({ error: strength.reason });
      return;
    }
    target.passwordHash = hashPassword(resetPassword);
    target.mustChangePassword = true;
    revokeSessionsForAdmin(target.id);
  }
  persistStore();
  appendAuditLog({
    actorId: actor.id,
    actorUsername: actor.username,
    actorRole: actor.role,
    action: active === false ? 'ADMIN_ACCESS_REVOKED' : 'ADMIN_ACCOUNT_UPDATED',
    category: 'ADMIN',
    recordRef: target.username,
    result: 'SUCCESS',
    ip: getClientIp(req),
    details: `Updated ${target.username}: role=${target.role}, active=${target.active}${resetPassword ? ', password reset enforced' : ''}.`,
  });
  res.json({ user: toSafeAdminProfile(target) });
});

app.get('/api/admin/audit-logs', requireAuth, requirePermission('audit:read'), (req, res) => {
  const category = String(req.query.category || 'ALL').toUpperCase();
  const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 100));
  const filtered = category === 'ALL' ? memoryStore.auditLogs : memoryStore.auditLogs.filter((l) => l.category === category);
  res.json({ logs: filtered.slice(0, limit), total: filtered.length });
});

app.post('/api/admin/audit-events', requireAuth, (req, res) => {
  const actor = req.adminUser;
  const { action, category, recordRef, result, details, meta, notify } = req.body || {};
  const validCategories = ['AUTH', 'BOOKING', 'PAYMENT', 'FARE', 'ADMIN', 'EXPORT', 'SECURITY'];
  const safeCategory = validCategories.includes(String(category || '').toUpperCase())
    ? String(category).toUpperCase()
    : 'BOOKING';
  const entry = appendAuditLog({
    actorId: actor.id,
    actorUsername: actor.username,
    actorRole: actor.role,
    action: String(action || 'ADMIN_ACTION').slice(0, 64),
    category: safeCategory,
    recordRef: String(recordRef || 'N/A').slice(0, 64),
    result: result === 'FAILED' || result === 'DENIED' ? result : 'SUCCESS',
    ip: getClientIp(req),
    details: String(details || '').slice(0, 320),
    meta: typeof meta === 'object' && meta !== null ? meta : undefined,
  });
  if (notify && typeof notify === 'object') {
    appendNotification({
      title: String(notify.title || action || 'Operations Update').slice(0, 100),
      message: String(notify.message || details || '').slice(0, 260),
      category: ['PAYMENT', 'SECURITY', 'SYSTEM'].includes(notify.category) ? notify.category : 'BOOKING',
      priority: ['HIGH', 'LOW'].includes(notify.priority) ? notify.priority : 'MEDIUM',
      recordRef: String(recordRef || '').slice(0, 64),
    });
  }
  res.status(201).json({ entry });
});

app.get('/api/admin/notifications', requireAuth, requirePermission('notifications:read'), (_req, res) => {
  res.json({
    notifications: memoryStore.notifications,
    unreadCount: memoryStore.notifications.filter((n) => !n.read).length,
  });
});

app.post('/api/admin/notifications/read', requireAuth, requirePermission('notifications:read'), (req, res) => {
  const { id, markAll } = req.body || {};
  if (markAll) memoryStore.notifications.forEach((n) => { n.read = true; });
  else if (id) {
    const target = memoryStore.notifications.find((n) => n.id === String(id));
    if (target) target.read = true;
  }
  persistStore();
  res.json({ ok: true, unreadCount: memoryStore.notifications.filter((n) => !n.read).length });
});

app.get('/api/admin/cashfree/status', requireAuth, requirePermission('payments:read'), (_req, res) => {
  const envMode = (process.env.CASHFREE_ENV || 'PRODUCTION').toUpperCase() === 'SANDBOX' ? 'SANDBOX' : 'PRODUCTION';
  const hasCustomWebhookSecret = Boolean((process.env.CASHFREE_WEBHOOK_SECRET || '').trim());
  const hasClientSecret = Boolean((process.env.CASHFREE_SECRET_KEY || '').trim());
  const webhookAuthSource = hasCustomWebhookSecret ? 'CUSTOM_WEBHOOK_SECRET' : hasClientSecret ? 'CLIENT_SECRET' : 'UNCONFIGURED';
  res.json({
    configured: Boolean((process.env.CASHFREE_APP_ID || '').trim() && hasClientSecret),
    webhookSecretConfigured: hasCustomWebhookSecret || hasClientSecret,
    webhookAuthSource,
    environment: envMode,
    webhookUrlPath: '/api/webhooks/cashfree',
    transactions: memoryStore.cashfreeTransactions,
  });
});

app.post('/api/admin/cashfree/verify-order', requireAuth, requirePermission('payments:verify'), async (req, res) => {
  const actor = req.adminUser;
  const orderId = String(req.body?.orderId || '').trim();
  const bookingId = String(req.body?.bookingId || '').trim();
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(orderId)) {
    res.status(400).json({ error: 'Enter a valid Cashfree Order ID (letters, numbers, hyphen, or underscore).' });
    return;
  }
  const appId = (process.env.CASHFREE_APP_ID || '').trim();
  const secretKey = (process.env.CASHFREE_SECRET_KEY || '').trim();
  const envMode = (process.env.CASHFREE_ENV || 'PRODUCTION').toUpperCase() === 'SANDBOX' ? 'SANDBOX' : 'PRODUCTION';
  if (!appId || !secretKey) {
    res.status(503).json({
      error: 'Cashfree server credentials (CASHFREE_APP_ID and CASHFREE_SECRET_KEY) are not configured on the server yet.',
      actionRequired: true,
    });
    return;
  }
  const baseUrl = envMode === 'SANDBOX' ? 'https://sandbox.cashfree.com/pg' : 'https://api.cashfree.com/pg';
  try {
    const headers = { 'x-client-id': appId, 'x-client-secret': secretKey, 'x-api-version': '2023-08-01', Accept: 'application/json' };
    const orderRes = await fetch(`${baseUrl}/orders/${encodeURIComponent(orderId)}`, { method: 'GET', headers });
    const orderData = await orderRes.json();
    if (!orderRes.ok) {
      res.status(orderRes.status).json({ error: String(orderData.message || 'Cashfree could not find this Order ID.') });
      return;
    }
    const paymentsRes = await fetch(`${baseUrl}/orders/${encodeURIComponent(orderId)}/payments`, { method: 'GET', headers });
    const paymentsData = paymentsRes.ok ? await paymentsRes.json() : [];
    const latestPayment = Array.isArray(paymentsData) && paymentsData.length > 0 ? paymentsData[0] : null;
    const rawStatus = String(latestPayment?.payment_status || orderData.order_status || 'PENDING').toUpperCase();
    const normalizedStatus =
      rawStatus === 'SUCCESS' || rawStatus === 'PAID' ? 'SUCCESS' : rawStatus === 'FAILED' ? 'FAILED' : rawStatus === 'USER_DROPPED' ? 'USER_DROPPED' : 'PENDING';
    const custDetails = orderData.customer_details || {};
    const { record, deduplicated } = upsertCashfreeTransaction({
      id: `cf_${crypto.randomBytes(5).toString('hex')}`,
      cfOrderId: String(orderData.order_id || orderId),
      cfPaymentId: String(latestPayment?.cf_payment_id || orderData.cf_order_id || orderId),
      bookingId: bookingId || String(orderData.order_note || orderId),
      customerName: String(custDetails.customer_name || 'Verified Customer'),
      customerPhone: String(custDetails.customer_phone || ''),
      amount: Number(latestPayment?.payment_amount ?? orderData.order_amount ?? 0),
      currency: String(orderData.order_currency || 'INR'),
      paymentStatus: normalizedStatus,
      paymentMethod: String(latestPayment?.payment_group || 'Cashfree PG'),
      refundStatus: 'NONE',
      refundAmount: 0,
      verifiedByServer: true,
      verificationSource: 'CASHFREE_API',
      transactionDate: String(latestPayment?.payment_time || orderData.created_at || new Date().toISOString()),
      verifiedAt: new Date().toISOString(),
    });
    appendAuditLog({
      actorId: actor.id,
      actorUsername: actor.username,
      actorRole: actor.role,
      action: 'CASHFREE_ORDER_VERIFIED',
      category: 'PAYMENT',
      recordRef: record.cfOrderId,
      result: 'SUCCESS',
      ip: getClientIp(req),
      details: `Server verified Cashfree order ${record.cfOrderId}: status=${record.paymentStatus}, amount=${record.currency} ${record.amount}.`,
    });
    res.json({ transaction: record, deduplicated });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? `Cashfree server request failed: ${err.message}` : 'Unable to reach Cashfree API.' });
  }
});

app.post('/api/webhooks/cashfree', (req, res) => {
  const webhookSecret = (process.env.CASHFREE_WEBHOOK_SECRET || process.env.CASHFREE_SECRET_KEY || '').trim();
  const sig = req.headers['x-webhook-signature'];
  const ts = req.headers['x-webhook-timestamp'];
  const rawBody = req.rawBody || '';
  if (!webhookSecret) {
    res.status(503).json({ error: 'Cashfree webhook secret not configured on server.' });
    return;
  }
  if (!verifyCashfreeWebhookSignature(rawBody, ts, sig, webhookSecret)) {
    res.status(401).json({ error: 'Invalid webhook signature.' });
    return;
  }
  const payload = req.body || {};
  const data = payload.data || {};
  const order = data.order || {};
  const payment = data.payment || {};
  const customer = data.customer_details || {};
  const cfOrderId = String(order.order_id || '');
  if (!cfOrderId) {
    res.status(400).json({ error: 'Missing order_id in webhook payload.' });
    return;
  }
  const rawStatus = String(payment.payment_status || 'PENDING').toUpperCase();
  const paymentStatus = rawStatus === 'SUCCESS' ? 'SUCCESS' : rawStatus === 'FAILED' ? 'FAILED' : rawStatus === 'USER_DROPPED' ? 'USER_DROPPED' : 'PENDING';
  const { record, deduplicated } = upsertCashfreeTransaction({
    id: `cf_${crypto.randomBytes(5).toString('hex')}`,
    cfOrderId,
    cfPaymentId: String(payment.cf_payment_id || cfOrderId),
    bookingId: String(order.order_tags?.booking_id || cfOrderId),
    customerName: String(customer.customer_name || 'Cashfree Customer'),
    customerPhone: String(customer.customer_phone || ''),
    amount: Number(payment.payment_amount ?? order.order_amount ?? 0),
    currency: String(payment.payment_currency || order.order_currency || 'INR'),
    paymentStatus,
    paymentMethod: String(payment.payment_group || 'Cashfree'),
    refundStatus: 'NONE',
    refundAmount: 0,
    verifiedByServer: true,
    verificationSource: 'CASHFREE_WEBHOOK',
    transactionDate: String(payment.payment_time || new Date().toISOString()),
    verifiedAt: new Date().toISOString(),
  });
  if (!deduplicated) {
    appendAuditLog({
      actorId: 'webhook',
      actorUsername: 'cashfree_webhook',
      actorRole: 'SYSTEM',
      action: 'CASHFREE_WEBHOOK_VERIFIED',
      category: 'PAYMENT',
      recordRef: record.cfOrderId,
      result: 'SUCCESS',
      ip: getClientIp(req),
      details: `Verified webhook for ${record.cfOrderId}: ${record.paymentStatus} (${record.currency} ${record.amount}).`,
    });
  }
  res.json({ ok: true, deduplicated });
});

app.get('/api/admin/fare-history', requireAuth, requirePermission('fares:read'), (_req, res) => {
  res.json({ history: memoryStore.fareChangeHistory });
});

app.post('/api/admin/fare-history', requireAuth, requirePermission('fares:write'), (req, res) => {
  const actor = req.adminUser;
  const { vehicleCategory, summary, previousValues, newValues } = req.body || {};
  const entry = {
    id: `fare_${Date.now().toString(36)}`,
    timestamp: new Date().toISOString(),
    actorUsername: actor.username,
    actorRole: actor.role,
    vehicleCategory: String(vehicleCategory || 'All Categories').slice(0, 64),
    summary: String(summary || 'Tariff updated').slice(0, 260),
    previousValues: typeof previousValues === 'object' && previousValues ? previousValues : {},
    newValues: typeof newValues === 'object' && newValues ? newValues : {},
  };
  memoryStore.fareChangeHistory.unshift(entry);
  if (memoryStore.fareChangeHistory.length > 200) {
    memoryStore.fareChangeHistory = memoryStore.fareChangeHistory.slice(0, 200);
  }
  persistStore();
  appendAuditLog({
    actorId: actor.id,
    actorUsername: actor.username,
    actorRole: actor.role,
    action: 'FARE_CONFIGURATION_CHANGED',
    category: 'FARE',
    recordRef: entry.vehicleCategory,
    result: 'SUCCESS',
    ip: getClientIp(req),
    details: entry.summary,
  });
  res.status(201).json({ entry });
});

app.get('/api/admin/security-settings', requireAuth, requirePermission('settings:read'), (_req, res) => {
  pruneExpiredSessions();
  const hasCustomWebhookSecret = Boolean((process.env.CASHFREE_WEBHOOK_SECRET || '').trim());
  const hasClientSecret = Boolean((process.env.CASHFREE_SECRET_KEY || '').trim());
  const cashfreeWebhookSource = hasCustomWebhookSecret ? 'CUSTOM_WEBHOOK_SECRET' : hasClientSecret ? 'CLIENT_SECRET' : 'UNCONFIGURED';
  res.json({
    settings: memoryStore.securitySettings,
    integrations: {
      cashfreeApiConfigured: Boolean((process.env.CASHFREE_APP_ID || '').trim() && hasClientSecret),
      cashfreeWebhookConfigured: hasCustomWebhookSecret || hasClientSecret,
      cashfreeWebhookSource,
      googleMapsConfigured: Boolean((process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY || '').trim()),
      whatsappServerTokenConfigured: Boolean((process.env.WHATSAPP_ACCESS_TOKEN || '').trim()),
      supabaseServiceRoleConfigured: Boolean((process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()),
      supabaseProjectHost: (() => {
        try {
          const u = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
          return u ? new URL(u).host : '';
        } catch {
          return '';
        }
      })(),
    },
  });
});

app.patch('/api/admin/security-settings', requireAuth, requirePermission('settings:write'), (req, res) => {
  const actor = req.adminUser;
  if (actor.role !== 'OWNER') {
    res.status(403).json({ error: 'Only the OWNER can modify global security settings.' });
    return;
  }
  const { sessionTimeoutMinutes, requireStrongPasswords, maskCustomerPhoneForSupport, allowExportsForFinanceOnly } = req.body || {};
  if (typeof sessionTimeoutMinutes === 'number') {
    memoryStore.securitySettings.sessionTimeoutMinutes = Math.min(240, Math.max(15, Math.round(sessionTimeoutMinutes)));
  }
  if (typeof requireStrongPasswords === 'boolean') memoryStore.securitySettings.requireStrongPasswords = requireStrongPasswords;
  if (typeof maskCustomerPhoneForSupport === 'boolean') memoryStore.securitySettings.maskCustomerPhoneForSupport = maskCustomerPhoneForSupport;
  if (typeof allowExportsForFinanceOnly === 'boolean') memoryStore.securitySettings.allowExportsForFinanceOnly = allowExportsForFinanceOnly;
  persistStore();
  res.json({ settings: memoryStore.securitySettings });
});

app.get('/api/admin/google-maps/autocomplete', requireAuth, async (req, res) => {
  const input = String(req.query.input || '').trim().slice(0, 160);
  const sessionToken = String(req.query.sessionToken || '').trim().slice(0, 128);
  const apiKey = (process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  if (!apiKey || input.length < 2) {
    res.json({ predictions: [], configured: Boolean(apiKey) });
    return;
  }
  try {
    const bodyPayload = { input, includedRegionCodes: ['in'], languageCode: 'en', regionCode: 'in' };
    if (sessionToken) bodyPayload.sessionToken = sessionToken;
    const upstream = await fetch('https://places.googleapis.com/v1/places:autocomplete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'suggestions.placePrediction.placeId,suggestions.placePrediction.text.text,suggestions.placePrediction.structuredFormat',
        'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
      },
      body: JSON.stringify(bodyPayload),
    });
    if (!upstream.ok) {
      res.json({ predictions: [], configured: true, upstreamStatus: upstream.status });
      return;
    }
    const data = await upstream.json();
    const predictions = (data.suggestions || [])
      .filter((item) => Boolean(item.placePrediction?.placeId))
      .slice(0, 6)
      .map((item) => {
        const pred = item.placePrediction;
        const description = pred.text?.text || input;
        const mainText = pred.structuredFormat?.mainText?.text || description.split(',')[0]?.trim() || description;
        const secondaryText = pred.structuredFormat?.secondaryText?.text || description.split(',').slice(1).join(',').trim() || 'India';
        return { placeId: pred.placeId || '', description, mainText, secondaryText };
      });
    res.json({ predictions, configured: true });
  } catch {
    res.json({ predictions: [], configured: true });
  }
});

app.post('/api/admin/google-maps/route', requireAuth, async (req, res) => {
  const apiKey = (process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  if (!apiKey) {
    res.json({ configured: false, fallback: true });
    return;
  }
  const { originPlaceId, destinationPlaceId, originAddress, destinationAddress, originLatLng, destinationLatLng } = req.body || {};
  const buildWaypoint = (placeId, latLng, address) => {
    const cleanPlaceId = String(placeId || '').trim();
    if (cleanPlaceId && !cleanPlaceId.startsWith('in-hub-')) return { placeId: cleanPlaceId };
    if (latLng && typeof latLng.lat === 'number' && typeof latLng.lng === 'number' && Number.isFinite(latLng.lat) && Number.isFinite(latLng.lng)) {
      return { location: { latLng: { latitude: latLng.lat, longitude: latLng.lng } } };
    }
    const cleanAddress = String(address || '').trim();
    if (cleanAddress.length >= 2) return { address: cleanAddress };
    return null;
  };
  const origin = buildWaypoint(originPlaceId, originLatLng, originAddress);
  const destination = buildWaypoint(destinationPlaceId, destinationLatLng, destinationAddress);
  if (!origin || !destination) {
    res.status(400).json({ configured: true, fallback: true, error: 'Origin and destination are required to compute route distance.' });
    return;
  }
  try {
    const upstream = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration',
        'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
      },
      body: JSON.stringify({
        origin,
        destination,
        travelMode: 'DRIVE',
        routingPreference: 'TRAFFIC_AWARE',
        computeAlternativeRoutes: false,
        languageCode: 'en-IN',
        regionCode: 'in',
        units: 'METRIC',
      }),
    });
    if (!upstream.ok) {
      res.json({ configured: true, fallback: true, upstreamStatus: upstream.status });
      return;
    }
    const data = await upstream.json();
    const route = data.routes?.[0];
    if (!route || typeof route.distanceMeters !== 'number') {
      res.json({ configured: true, fallback: true });
      return;
    }
    const durationSec = Number(String(route.duration || '0s').replace(/[^0-9.]/g, ''));
    res.json({
      configured: true,
      fallback: false,
      distanceMeters: route.distanceMeters,
      durationSeconds: Number.isFinite(durationSec) ? durationSec : 0,
      source: 'Google Maps Routes API',
    });
  } catch {
    res.json({ configured: true, fallback: true });
  }
});

/* ============================================================================
 * 4. SERVICE-ROLE SUPABASE BOOKINGS API (BYPASSES RLS, NO HIDDEN FILTERS)
 * ========================================================================== */
let cachedSupabaseAdmin = null;
let cachedSupabaseSig = '';

function getVercelSupabaseAdmin() {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !/^https?:\/\//i.test(url)) {
    return {
      client: null,
      projectHost: '',
      error: 'Supabase project URL is missing on the server. Set SUPABASE_URL (or VITE_SUPABASE_URL) in Vercel environment variables.',
      errorCode: 'SUPABASE_URL_MISSING',
    };
  }
  let projectHost = url.replace(/^https?:\/\//i, '');
  try {
    projectHost = new URL(url).host;
  } catch {
    // keep stripped
  }
  if (!serviceRoleKey) {
    return {
      client: null,
      projectHost,
      error: 'SUPABASE_SERVICE_ROLE_KEY is not configured on the server. Add SUPABASE_SERVICE_ROLE_KEY in Vercel environment variables so the Admin Panel can bypass RLS and load all bookings.',
      errorCode: 'SUPABASE_SERVICE_ROLE_KEY_MISSING',
    };
  }
  const sig = `${url}|${serviceRoleKey.slice(0, 12)}|${serviceRoleKey.length}`;
  if (!cachedSupabaseAdmin || cachedSupabaseSig !== sig) {
    cachedSupabaseAdmin = createSupabaseClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    cachedSupabaseSig = sig;
  }
  return { client: cachedSupabaseAdmin, projectHost, error: null, errorCode: null };
}

const ALLOWED_BOOKING_COLUMNS = new Set([
  'booking_id', 'booking_code', 'customer_name', 'customer_phone', 'customer_email', 'customer_gstin',
  'pickup', 'drop', 'pickup_location', 'drop_location', 'pickup_datetime', 'trip_date', 'trip_time',
  'trip_type', 'vehicle_type', 'vehicle_model', 'vehicle_number', 'driver_name', 'driver_phone',
  'total_fare', 'advance_paid', 'remaining_balance', 'balance_due', 'toll_charges', 'state_tax',
  'base_fare', 'driver_allowance', 'night_charges', 'market_discount', 'gst_amount',
  'distance_km', 'booked_distance_km', 'extra_km', 'extra_km_rate', 'extra_km_charge',
  'parking_charges', 'start_odometer_km', 'end_odometer_km', 'trip_days', 'per_km_rate',
  'payment_mode', 'payment_status', 'payment_settlement_mode', 'status', 'workflow_stage',
  'booking_source', 'special_instructions', 'internal_notes', 'notes', 'voucher_code', 'ride_pin',
  'otp_verified', 'otp_verified_at', 'completed_at', 'invoice_number', 'invoice_ready',
]);

function filterAllowedBookingCols(source, existingRowKeys) {
  const out = {};
  if (!source || typeof source !== 'object') return out;
  for (const [k, v] of Object.entries(source)) {
    if (!ALLOWED_BOOKING_COLUMNS.has(k) || v === undefined) continue;
    if (existingRowKeys && !existingRowKeys.has(k)) continue;
    out[k] = v;
  }
  return out;
}

function sanitizeSearchTerm(raw) {
  return String(raw || '').trim().replace(/[,()*%\\'"`]/g, '').replace(/\s+/g, ' ').slice(0, 80);
}

app.get('/api/admin/bookings', requireAuth, requirePermission('bookings:read'), async (_req, res) => {
  const resolved = getVercelSupabaseAdmin();
  if (!resolved.client) {
    res.status(503).json({
      error: resolved.error,
      code: resolved.errorCode || 'SUPABASE_NOT_CONFIGURED',
      projectHost: resolved.projectHost,
    });
    return;
  }
  try {
    const { data, error } = await resolved.client
      .from('bookings')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) {
      res.status(502).json({
        error: `Supabase query on public.bookings failed: ${error.message}`,
        code: error.code || 'SUPABASE_QUERY_ERROR',
        projectHost: resolved.projectHost,
      });
      return;
    }
    const list = Array.isArray(data) ? data : [];
    res.json({
      bookings: list,
      count: list.length,
      source: 'supabase-service-role',
      projectHost: resolved.projectHost,
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? `Unable to reach Supabase: ${err.message}` : 'Unable to reach Supabase.',
      code: 'SUPABASE_NETWORK_ERROR',
      projectHost: resolved.projectHost,
    });
  }
});

app.get('/api/admin/bookings/search', requireAuth, requirePermission('bookings:read'), async (req, res) => {
  const resolved = getVercelSupabaseAdmin();
  if (!resolved.client) {
    res.status(503).json({ error: resolved.error, projectHost: resolved.projectHost });
    return;
  }
  const clean = sanitizeSearchTerm(req.query.q);
  if (!clean) {
    res.json({ bookings: [], matchedBy: 'empty', projectHost: resolved.projectHost });
    return;
  }
  const upper = clean.toUpperCase();
  const digits = clean.replace(/\D/g, '');
  const candidateIds = Array.from(new Set([clean, upper, digits.length >= 3 ? `SIC${digits.slice(0, 10)}` : ''].filter(Boolean)));
  try {
    const byCode = await resolved.client.from('bookings').select('*').in('booking_code', candidateIds).order('created_at', { ascending: false }).limit(10);
    if (!byCode.error && Array.isArray(byCode.data) && byCode.data.length > 0) {
      res.json({ bookings: byCode.data, matchedBy: 'booking_code', projectHost: resolved.projectHost });
      return;
    }
    const byId = await resolved.client.from('bookings').select('*').in('booking_id', candidateIds).order('created_at', { ascending: false }).limit(10);
    if (!byId.error && Array.isArray(byId.data) && byId.data.length > 0) {
      res.json({ bookings: byId.data, matchedBy: 'booking_id', projectHost: resolved.projectHost });
      return;
    }
    const pattern = `%${clean}%`;
    let fuzzy = await resolved.client
      .from('bookings')
      .select('*')
      .or(`booking_code.ilike.${pattern},booking_id.ilike.${pattern},customer_phone.ilike.${pattern},customer_name.ilike.${pattern}`)
      .order('created_at', { ascending: false })
      .limit(15);
    if (fuzzy.error) {
      fuzzy = await resolved.client
        .from('bookings')
        .select('*')
        .or(`customer_phone.ilike.${pattern},customer_name.ilike.${pattern}`)
        .order('created_at', { ascending: false })
        .limit(15);
    }
    if (fuzzy.error) {
      res.status(502).json({ error: `Supabase search failed: ${fuzzy.error.message}`, projectHost: resolved.projectHost });
      return;
    }
    res.json({ bookings: Array.isArray(fuzzy.data) ? fuzzy.data : [], matchedBy: 'field-query', projectHost: resolved.projectHost });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Supabase search failed.', projectHost: resolved.projectHost });
  }
});

async function handleUpsertBookingVercel(req, res, forcedIdentifier) {
  const actor = req.adminUser;
  const resolved = getVercelSupabaseAdmin();
  if (!resolved.client) {
    res.status(503).json({ error: resolved.error });
    return;
  }
  const body = req.body || {};
  const canonicalId = String(forcedIdentifier || body.canonicalId || '').trim();
  const rawRowId = body.rawRowId;
  const fields = typeof body.fields === 'object' && body.fields ? body.fields : (forcedIdentifier ? body : {});
  if (!canonicalId && (rawRowId === undefined || rawRowId === null)) {
    res.status(400).json({ error: 'Booking identifier (canonicalId or rawRowId) is required.' });
    return;
  }
  const client = resolved.client;
  const safeFields = filterAllowedBookingCols(fields);
  const updateMatched = async (col, val, existingRow) => {
    const patch = filterAllowedBookingCols(safeFields, new Set(Object.keys(existingRow)));
    if (Object.keys(patch).length === 0) return { data: existingRow, error: null };
    const { data, error } = await client.from('bookings').update(patch).eq(col, val).select('*').limit(1);
    if (error) return { data: null, error };
    return { data: Array.isArray(data) && data.length > 0 ? data[0] : existingRow, error: null };
  };

  try {
    if (rawRowId !== undefined && rawRowId !== null && String(rawRowId).trim() !== '') {
      const byPk = await client.from('bookings').select('*').eq('id', rawRowId).limit(1);
      if (!byPk.error && Array.isArray(byPk.data) && byPk.data.length > 0) {
        const u = await updateMatched('id', rawRowId, byPk.data[0]);
        if (u.error) { res.status(502).json({ error: `Failed to update booking in Supabase: ${u.error.message}` }); return; }
        appendAuditLog({ actorId: actor.id, actorUsername: actor.username, actorRole: actor.role, action: 'BOOKING_UPDATED_SUPABASE', category: 'BOOKING', recordRef: canonicalId || String(rawRowId), result: 'SUCCESS', ip: getClientIp(req), details: `Service-role updated booking ${canonicalId || rawRowId}.` });
        res.json({ ok: true, operation: 'updated', booking: u.data });
        return;
      }
    }
    if (canonicalId) {
      const byCode = await client.from('bookings').select('*').eq('booking_code', canonicalId).limit(1);
      if (!byCode.error && Array.isArray(byCode.data) && byCode.data.length > 0) {
        const u = await updateMatched('booking_code', canonicalId, byCode.data[0]);
        if (u.error) { res.status(502).json({ error: `Failed to update booking in Supabase: ${u.error.message}` }); return; }
        appendAuditLog({ actorId: actor.id, actorUsername: actor.username, actorRole: actor.role, action: 'BOOKING_UPDATED_SUPABASE', category: 'BOOKING', recordRef: canonicalId, result: 'SUCCESS', ip: getClientIp(req), details: `Service-role updated booking ${canonicalId}.` });
        res.json({ ok: true, operation: 'updated', booking: u.data });
        return;
      }
      const byId = await client.from('bookings').select('*').eq('booking_id', canonicalId).limit(1);
      if (!byId.error && Array.isArray(byId.data) && byId.data.length > 0) {
        const u = await updateMatched('booking_id', canonicalId, byId.data[0]);
        if (u.error) { res.status(502).json({ error: `Failed to update booking in Supabase: ${u.error.message}` }); return; }
        appendAuditLog({ actorId: actor.id, actorUsername: actor.username, actorRole: actor.role, action: 'BOOKING_UPDATED_SUPABASE', category: 'BOOKING', recordRef: canonicalId, result: 'SUCCESS', ip: getClientIp(req), details: `Service-role updated booking ${canonicalId}.` });
        res.json({ ok: true, operation: 'updated', booking: u.data });
        return;
      }
    }
    const primaryInsert = filterAllowedBookingCols(body.insertCustomerAppRow || safeFields);
    const ins1 = await client.from('bookings').insert([primaryInsert]).select('*').limit(1);
    if (!ins1.error) {
      appendAuditLog({ actorId: actor.id, actorUsername: actor.username, actorRole: actor.role, action: 'BOOKING_CREATED_SUPABASE', category: 'BOOKING', recordRef: canonicalId || 'BOOKING', result: 'SUCCESS', ip: getClientIp(req), details: `Service-role inserted booking ${canonicalId}.` });
      res.status(201).json({ ok: true, operation: 'inserted', booking: Array.isArray(ins1.data) && ins1.data[0] ? ins1.data[0] : primaryInsert });
      return;
    }
    if (body.insertLegacyRow) {
      const fallbackInsert = filterAllowedBookingCols(body.insertLegacyRow);
      const ins2 = await client.from('bookings').insert([fallbackInsert]).select('*').limit(1);
      if (!ins2.error) {
        appendAuditLog({ actorId: actor.id, actorUsername: actor.username, actorRole: actor.role, action: 'BOOKING_CREATED_SUPABASE', category: 'BOOKING', recordRef: canonicalId || 'BOOKING', result: 'SUCCESS', ip: getClientIp(req), details: `Service-role inserted booking ${canonicalId}.` });
        res.status(201).json({ ok: true, operation: 'inserted', booking: Array.isArray(ins2.data) && ins2.data[0] ? ins2.data[0] : fallbackInsert });
        return;
      }
      res.status(502).json({ error: `Failed to insert booking into Supabase: ${ins2.error.message}` });
      return;
    }
    res.status(502).json({ error: `Failed to insert booking into Supabase: ${ins1.error.message}` });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Supabase write failed.' });
  }
}

app.post('/api/admin/bookings', requireAuth, requirePermission('bookings:write'), (req, res) => {
  void handleUpsertBookingVercel(req, res, '');
});

app.patch('/api/admin/bookings/:identifier', requireAuth, requirePermission('bookings:write'), (req, res) => {
  void handleUpsertBookingVercel(req, res, String(req.params.identifier || '').trim());
});

app.delete('/api/admin/bookings/:identifier', requireAuth, requirePermission('bookings:cancel'), async (req, res) => {
  const actor = req.adminUser;
  const resolved = getVercelSupabaseAdmin();
  if (!resolved.client) {
    res.status(503).json({ error: resolved.error });
    return;
  }
  const identifier = String(req.params.identifier || '').trim();
  if (!identifier) {
    res.status(400).json({ error: 'Booking identifier is required.' });
    return;
  }
  try {
    for (const col of ['booking_code', 'booking_id', 'id']) {
      const { data, error } = await resolved.client.from('bookings').delete().eq(col, identifier).select('*');
      if (!error && Array.isArray(data) && data.length > 0) break;
    }
    appendAuditLog({ actorId: actor.id, actorUsername: actor.username, actorRole: actor.role, action: 'BOOKING_DELETED_SUPABASE', category: 'BOOKING', recordRef: identifier, result: 'SUCCESS', ip: getClientIp(req), details: `Service-role deleted booking ${identifier}.` });
    res.json({ ok: true, deleted: true });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Supabase delete failed.' });
  }
});

app.post('/api/admin/bookings/clear-all', requireAuth, requirePermission('bookings:cancel'), async (req, res) => {
  const actor = req.adminUser;
  if (actor.role !== 'OWNER') {
    res.status(403).json({ error: 'Only the OWNER can bulk-clear all bookings.' });
    return;
  }
  const resolved = getVercelSupabaseAdmin();
  if (!resolved.client) {
    res.status(503).json({ error: resolved.error });
    return;
  }
  try {
    const { data, error } = await resolved.client.from('bookings').select('*');
    if (error) {
      res.status(502).json({ error: `Failed to read bookings before clearing: ${error.message}` });
      return;
    }
    const list = Array.isArray(data) ? data : [];
    for (const r of list) {
      if (r.id !== undefined && r.id !== null) await resolved.client.from('bookings').delete().eq('id', r.id);
      else if (r.booking_code) await resolved.client.from('bookings').delete().eq('booking_code', String(r.booking_code));
      else if (r.booking_id) await resolved.client.from('bookings').delete().eq('booking_id', String(r.booking_id));
    }
    appendAuditLog({ actorId: actor.id, actorUsername: actor.username, actorRole: actor.role, action: 'BOOKINGS_CLEARED_SUPABASE', category: 'BOOKING', recordRef: 'ALL_BOOKINGS', result: 'SUCCESS', ip: getClientIp(req), details: `Service-role cleared ${list.length} row(s) from public.bookings.` });
    res.json({ ok: true, deletedCount: list.length });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to clear bookings.' });
  }
});

app.all('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.use((err, req, res, next) => {
  if (!req.path.startsWith('/api/')) {
    next(err);
    return;
  }
  if (err instanceof SyntaxError && 'status' in err) {
    res.status(400).json({ error: 'Invalid JSON request body.' });
    return;
  }
  const status = typeof err === 'object' && err !== null && typeof err.status === 'number' ? err.status : 500;
  const message = err instanceof Error && err.message && status < 500
    ? err.message
    : 'An unexpected server error occurred. Please try again.';
  res.status(status).json({ error: message });
});

function normalizeVercelApiUrl(rawUrl) {
  const original = rawUrl || '/api';
  try {
    const parsed = new URL(original, 'http://localhost');
    const rewrittenPath = parsed.searchParams.get('__path');
    if (rewrittenPath !== null) {
      parsed.searchParams.delete('__path');
      const cleanSubpath = rewrittenPath.replace(/^\/+/, '');
      const qs = parsed.searchParams.toString();
      return `/api/${cleanSubpath}${qs ? `?${qs}` : ''}`;
    }
    if (!parsed.pathname.startsWith('/api')) {
      const qs = parsed.searchParams.toString();
      const cleanPath = parsed.pathname.replace(/^\/+/, '');
      return `/api/${cleanPath}${qs ? `?${qs}` : ''}`;
    }
    return original;
  } catch {
    return original;
  }
}

export default function handler(req, res) {
  req.url = normalizeVercelApiUrl(req.url);
  return app(req, res);
}
