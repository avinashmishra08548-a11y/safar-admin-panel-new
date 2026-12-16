import crypto from 'node:crypto';

export type AdminRole =
  | 'OWNER'
  | 'ADMIN'
  | 'BOOKING_MANAGER'
  | 'FINANCE_MANAGER'
  | 'SUPPORT_STAFF';

export type Permission =
  | 'dashboard:read'
  | 'bookings:read'
  | 'bookings:write'
  | 'bookings:cancel'
  | 'customers:read'
  | 'customers:read_full_pii'
  | 'customers:export'
  | 'drivers:read'
  | 'drivers:write'
  | 'vehicles:read'
  | 'vehicles:write'
  | 'payments:read'
  | 'payments:verify'
  | 'payments:refund'
  | 'fares:read'
  | 'fares:write'
  | 'reports:read'
  | 'reports:export'
  | 'notifications:read'
  | 'notifications:write'
  | 'cms:read'
  | 'cms:write'
  | 'admins:read'
  | 'admins:manage'
  | 'audit:read'
  | 'settings:read'
  | 'settings:write';

export const ROLE_PERMISSIONS: Record<AdminRole, Permission[]> = {
  OWNER: [
    'dashboard:read',
    'bookings:read',
    'bookings:write',
    'bookings:cancel',
    'customers:read',
    'customers:read_full_pii',
    'customers:export',
    'drivers:read',
    'drivers:write',
    'vehicles:read',
    'vehicles:write',
    'payments:read',
    'payments:verify',
    'payments:refund',
    'fares:read',
    'fares:write',
    'reports:read',
    'reports:export',
    'notifications:read',
    'notifications:write',
    'cms:read',
    'cms:write',
    'admins:read',
    'admins:manage',
    'audit:read',
    'settings:read',
    'settings:write',
  ],
  ADMIN: [
    'dashboard:read',
    'bookings:read',
    'bookings:write',
    'bookings:cancel',
    'customers:read',
    'customers:read_full_pii',
    'customers:export',
    'drivers:read',
    'drivers:write',
    'vehicles:read',
    'vehicles:write',
    'payments:read',
    'payments:verify',
    'fares:read',
    'fares:write',
    'reports:read',
    'reports:export',
    'notifications:read',
    'notifications:write',
    'cms:read',
    'cms:write',
    'audit:read',
    'settings:read',
  ],
  BOOKING_MANAGER: [
    'dashboard:read',
    'bookings:read',
    'bookings:write',
    'bookings:cancel',
    'customers:read',
    'drivers:read',
    'drivers:write',
    'vehicles:read',
    'vehicles:write',
    'notifications:read',
    'reports:read',
  ],
  FINANCE_MANAGER: [
    'dashboard:read',
    'bookings:read',
    'payments:read',
    'payments:verify',
    'reports:read',
    'reports:export',
    'notifications:read',
    'audit:read',
  ],
  SUPPORT_STAFF: [
    'dashboard:read',
    'bookings:read',
    'customers:read',
    'notifications:read',
  ],
};

export function hasPermission(role: AdminRole, permission: Permission): boolean {
  const perms = ROLE_PERMISSIONS[role];
  return Array.isArray(perms) && perms.includes(permission);
}

/* ============================================================================
 * 1. SCRYPT PASSWORD HASHING (MEMORY-HARD, SALTED, CONSTANT-TIME VERIFY)
 * ========================================================================== */
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

export function hashPassword(plainPassword: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plainPassword, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derived.toString('hex')}`;
}

export function verifyPassword(plainPassword: string, storedHash: string): boolean {
  try {
    const parts = storedHash.split('$');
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
    const derivedBuf = crypto.scryptSync(plainPassword, salt, expectedBuf.length, {
      N,
      r,
      p,
    });
    if (derivedBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derivedBuf, expectedBuf);
  } catch {
    return false;
  }
}

export function validatePasswordStrength(password: string): {
  valid: boolean;
  reason?: string;
} {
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

/* ============================================================================
 * 2. SESSION TOKENS, SIGNED STATELESS TOKENS & HASHING
 * ========================================================================== */
const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32).toString('hex');

function getSessionSigningKey(): Buffer {
  const secretMaterial =
    (process.env.SESSION_SECRET || '').trim() ||
    (process.env.ADMIN_INITIAL_PASSWORD || '').trim() ||
    (process.env.CASHFREE_SECRET_KEY || '').trim() ||
    EPHEMERAL_FALLBACK_KEY;
  return crypto
    .createHash('sha256')
    .update(`safar-admin-hmac-v2:${secretMaterial}`)
    .digest();
}

export interface SignedSessionPayload {
  sid: string;
  aid: string;
  u: string;
  r: AdminRole;
  iat: number;
  exp: number;
  csrf: string;
  pwOk?: boolean;
}

export function createSignedSessionToken(payload: SignedSessionPayload): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSigningKey())
    .update(`v2.${body}`)
    .digest('base64url');
  return `v2.${body}.${sig}`;
}

export function verifySignedSessionToken(token: string): SignedSessionPayload | null {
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

    const decoded = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8')
    ) as Partial<SignedSessionPayload>;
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
    return decoded as SignedSessionPayload;
  } catch {
    return null;
  }
}

export interface Signed2faChallengePayload {
  aid: string;
  u: string;
  exp: number;
}

export function createSigned2faChallenge(payload: Signed2faChallengePayload): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSigningKey())
    .update(`2fa.${body}`)
    .digest('base64url');
  return `2fa.${body}.${sig}`;
}

export function verifySigned2faChallenge(token: string): Signed2faChallengePayload | null {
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
    const decoded = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8')
    ) as Partial<Signed2faChallengePayload>;
    if (
      typeof decoded.aid !== 'string' ||
      typeof decoded.u !== 'string' ||
      typeof decoded.exp !== 'number' ||
      decoded.exp <= Date.now()
    ) {
      return null;
    }
    return decoded as Signed2faChallengePayload;
  } catch {
    return null;
  }
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

/* ============================================================================
 * 3. RFC 6238 TOTP TWO-FACTOR AUTHENTICATION (PURE NODE CRYPTO)
 * ========================================================================== */
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateTotpSecret(byteLength = 20): string {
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
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function decodeBase32(base32: string): Buffer {
  const cleaned = base32.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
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

export function computeTotpCode(secretBase32: string, stepOffset = 0): string {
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

export function verifyTotpCode(secretBase32: string, inputCode: string): boolean {
  const clean = String(inputCode || '').replace(/\D/g, '');
  if (clean.length !== 6) return false;
  for (const offset of [-1, 0, 1]) {
    const expected = computeTotpCode(secretBase32, offset);
    if (
      crypto.timingSafeEqual(
        Buffer.from(clean, 'utf8'),
        Buffer.from(expected, 'utf8')
      )
    ) {
      return true;
    }
  }
  return false;
}

export function buildTotpOtpAuthUri(username: string, secretBase32: string): string {
  const issuer = 'SafarIndiaCabs Admin';
  return `otpauth://totp/${encodeURIComponent(`${issuer}:${username}`)}?secret=${encodeURIComponent(secretBase32)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

export function generateRecoveryCodes(count = 6): {
  plainCodes: string[];
  hashedCodes: string[];
} {
  const plainCodes: string[] = [];
  const hashedCodes: string[] = [];
  for (let i = 0; i < count; i++) {
    const partA = crypto.randomBytes(2).toString('hex').toUpperCase();
    const partB = crypto.randomBytes(2).toString('hex').toUpperCase();
    const code = `SIC-${partA}-${partB}`;
    plainCodes.push(code);
    hashedCodes.push(sha256Hex(code));
  }
  return { plainCodes, hashedCodes };
}

/* ============================================================================
 * 4. SLIDING-WINDOW LOGIN RATE LIMITER & BRUTE-FORCE LOCKOUT
 * ========================================================================== */
interface RateLimitBucket {
  attempts: number[];
  lockedUntil: number;
}

const loginBuckets = new Map<string, RateLimitBucket>();
const apiBuckets = new Map<string, number[]>();

const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const LOGIN_MAX_FAILURES = 5;
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes lockout

export function checkLoginRateLimit(key: string): {
  allowed: boolean;
  retryAfterSeconds: number;
  remainingAttempts: number;
} {
  const now = Date.now();
  const bucket = loginBuckets.get(key);
  if (!bucket) {
    return { allowed: true, retryAfterSeconds: 0, remainingAttempts: LOGIN_MAX_FAILURES };
  }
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

export function recordFailedLogin(key: string): {
  locked: boolean;
  attemptsInWindow: number;
  retryAfterSeconds: number;
} {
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

export function clearLoginFailures(key: string): void {
  loginBuckets.delete(key);
}

export function checkGeneralApiRateLimit(ip: string, maxPerMinute = 180): boolean {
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

/* ============================================================================
 * 5. CASHFREE WEBHOOK HMAC-SHA256 SIGNATURE VERIFICATION
 * ========================================================================== */
export function verifyCashfreeWebhookSignature(
  rawBody: string,
  timestampHeader: string | undefined,
  signatureHeader: string | undefined,
  webhookSecret: string | undefined
): boolean {
  if (!rawBody || !timestampHeader || !signatureHeader || !webhookSecret) {
    return false;
  }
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

/* ============================================================================
 * 6. SAFE AUDIT SANITIZATION & COOKIE PARSING
 * ========================================================================== */
const SENSITIVE_KEY_PATTERN = /pass|secret|token|cookie|otp|key|auth|signature/i;

export function sanitizeAuditMeta(
  meta: Record<string, unknown> | undefined
): Record<string, string | number | boolean> {
  if (!meta) return {};
  const clean: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (SENSITIVE_KEY_PATTERN.test(k)) continue;
    if (typeof v === 'string') {
      clean[k] = v.slice(0, 240);
    } else if (typeof v === 'number' || typeof v === 'boolean') {
      clean[k] = v;
    }
  }
  return clean;
}

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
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
