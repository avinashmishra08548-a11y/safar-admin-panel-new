import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import {
  type AdminRole,
  type Permission,
  ROLE_PERMISSIONS,
  buildTotpOtpAuthUri,
  checkGeneralApiRateLimit,
  checkLoginRateLimit,
  clearLoginFailures,
  createSigned2faChallenge,
  createSignedSessionToken,
  generateOpaqueToken,
  generateRecoveryCodes,
  generateTotpSecret,
  hasPermission,
  hashPassword,
  parseCookieHeader,
  recordFailedLogin,
  sha256Hex,
  validatePasswordStrength,
  verifyCashfreeWebhookSignature,
  verifyPassword,
  verifySigned2faChallenge,
  verifySignedSessionToken,
  verifyTotpCode,
} from './security.ts';
import {
  type StoredAdminSession,
  type StoredAdminUser,
  appendAuditLog,
  appendNotification,
  bootstrapOwnerFromEnvIfConfigured,
  findSessionByToken,
  getStore,
  isOwnerSetupRequired,
  isSessionRevoked,
  markSessionRevoked,
  pruneExpiredSessions,
  revokeSessionsForAdmin,
  saveStore,
  upsertCashfreeTransaction,
} from './store.ts';
import {
  clearAllBookingsAdmin,
  deleteBookingAdmin,
  fetchAllBookingsAdmin,
  getSupabaseAdminConfigStatus,
  searchBookingsAdmin,
  upsertBookingAdmin,
} from './supabaseAdmin.ts';

const SESSION_COOKIE_NAME = 'safar_admin_sid';
const SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000; // 8 hours
const PENDING_2FA_TTL_MS = 5 * 60 * 1000; // 5 minutes

// Ephemeral in-memory pending 2FA challenges (never written to disk)
const pendingTwoFactorChallenges = new Map<
  string,
  { adminId: string; ip: string; expiresAt: number }
>();

// Ephemeral in-memory pending 2FA setup secrets before verification
const pendingTwoFactorSetups = new Map<
  string,
  { secret: string; recoveryPlain: string[]; recoveryHashes: string[]; expiresAt: number }
>();

export interface AuthenticatedRequest extends Request {
  adminUser?: StoredAdminUser;
  adminSession?: StoredAdminSession;
  rawBody?: string;
}

export function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim().slice(0, 64);
  }
  return (req.socket?.remoteAddress || '127.0.0.1').slice(0, 64);
}

export function isSecureRequest(req: Request): boolean {
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string') {
    return proto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return req.secure || process.env.NODE_ENV === 'production';
}

function setSessionCookie(req: Request, res: Response, rawToken: string): void {
  const maxAgeSec = Math.floor(SESSION_MAX_AGE_MS / 1000);
  const secure = isSecureRequest(req);
  const cookieParts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSec}`,
  ];
  if (secure) {
    cookieParts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    cookieParts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', cookieParts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const secure = isSecureRequest(req);
  const cookieParts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (secure) {
    cookieParts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    cookieParts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', cookieParts.join('; '));
}

function toSafeAdminProfile(user: StoredAdminUser) {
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

function extractSessionToken(req: Request): string | null {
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

function resolveSessionAndAdmin(
  req: Request,
  rawToken: string
): { session: StoredAdminSession; admin: StoredAdminUser } | null {
  bootstrapOwnerFromEnvIfConfigured();
  const store = getStore();

  // 1. Check stateful store first
  const storedSession = findSessionByToken(rawToken);
  if (storedSession) {
    if (isSessionRevoked(storedSession.id)) {
      return null;
    }
    const admin = store.admins.find((a) => a.id === storedSession.adminId && a.active);
    if (!admin) {
      revokeSessionsForAdmin(storedSession.adminId);
      return null;
    }
    storedSession.lastActiveAt = Date.now();
    return { session: storedSession, admin };
  }

  // 2. Fallback to HMAC-SHA256 signed stateless session token (for serverless cold starts)
  const signed = verifySignedSessionToken(rawToken);
  if (!signed || isSessionRevoked(signed.sid)) {
    return null;
  }

  const admin = store.admins.find(
    (a) =>
      a.active &&
      (a.id === signed.aid || a.username.toLowerCase() === signed.u.toLowerCase())
  );
  if (!admin) {
    return null;
  }

  const hydratedAdmin: StoredAdminUser =
    signed.pwOk && admin.mustChangePassword
      ? { ...admin, mustChangePassword: false }
      : admin;

  const hydratedSession: StoredAdminSession = {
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

function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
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

  // Enforce CSRF check on state-changing requests
  const method = req.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    const csrfHeader = String(req.headers['x-csrf-token'] || '');
    const requestedWith = String(req.headers['x-requested-with'] || '');
    const csrfMatches =
      csrfHeader.length === session.csrfToken.length &&
      crypto.timingSafeEqual(
        Buffer.from(csrfHeader, 'utf8'),
        Buffer.from(session.csrfToken, 'utf8')
      );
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

function requirePermission(permission: Permission) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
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

function createSessionForAdmin(
  req: Request,
  res: Response,
  admin: StoredAdminUser
): { rawToken: string; session: StoredAdminSession } {
  const store = getStore();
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

  const session: StoredAdminSession = {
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

  store.sessions.unshift(session);
  admin.lastLoginAt = new Date(now).toISOString();
  admin.lastLoginIp = session.ip;
  saveStore();
  setSessionCookie(req, res, rawToken);
  return { rawToken, session };
}

export function createApiApp(): express.Express {
  bootstrapOwnerFromEnvIfConfigured();

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Strict security headers on all responses (iframe-compatible without X-Frame-Options)
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (isSecureRequest(req)) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
    }
    next();
  });

  // Capture raw body for Cashfree HMAC webhook verification
  app.use(
    express.json({
      limit: '1mb',
      verify: (req: AuthenticatedRequest, _res, buf) => {
        req.rawBody = buf.toString('utf8');
      },
    })
  );

  // General API rate limit
  app.use('/api/', (req: Request, res: Response, next: NextFunction) => {
    const ip = getClientIp(req);
    if (!checkGeneralApiRateLimit(ip, 240)) {
      res.status(429).json({
        error: 'Too many API requests. Please wait a moment and try again.',
      });
      return;
    }
    next();
  });

  /* ============================================================================
   * 1. HEALTH CHECK, AUTHENTICATION, ONE-TIME OWNER PROVISIONING & 2FA ENDPOINTS
   * ========================================================================== */
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'safar-admin-api' });
  });

  app.get('/api/auth/setup-status', (_req: Request, res: Response) => {
    bootstrapOwnerFromEnvIfConfigured();
    const envConfigured = Boolean(
      (process.env.ADMIN_USERNAME || '').trim() && process.env.ADMIN_INITIAL_PASSWORD
    );
    res.json({
      setupRequired: isOwnerSetupRequired(),
      envProvisioned: envConfigured,
    });
  });

  app.post('/api/auth/bootstrap-owner', (req: Request, res: Response) => {
    bootstrapOwnerFromEnvIfConfigured();
    if (!isOwnerSetupRequired()) {
      res.status(403).json({
        error: 'Initial Owner account is already provisioned. Public registration is disabled.',
      });
      return;
    }

    const ip = getClientIp(req);
    const { username, email, fullName, password } = req.body || {};
    const cleanUsername = String(username || '').trim().toLowerCase();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanName = String(fullName || 'SafarIndiaCabs Owner').trim().slice(0, 80);

    if (!/^[a-z0-9._@-]{4,64}$/.test(cleanUsername)) {
      res.status(400).json({
        error: 'Username must be 4-64 characters (letters, numbers, ., _, @, -).',
      });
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

    const store = getStore();
    const newOwner: StoredAdminUser = {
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
    store.admins.push(newOwner);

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

  app.post('/api/auth/login', (req: Request, res: Response) => {
    bootstrapOwnerFromEnvIfConfigured();
    const ip = getClientIp(req);
    const { identifier, password, totpCode, challengeToken } = req.body || {};

    // Step B: Completing a pending 2FA verification challenge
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

      const store = getStore();
      const admin = store.admins.find(
        (a) =>
          a.active &&
          (a.id === challengeAdminId ||
            (signedChallenge &&
              a.username.toLowerCase() === signedChallenge.u.toLowerCase()))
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

    // Step A: Primary username/email + password authentication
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

    const store = getStore();
    const admin = store.admins.find(
      (a) =>
        a.username.toLowerCase() === cleanId || a.email.toLowerCase() === cleanId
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

    // If 2FA is enabled, issue short-lived signed challenge token
    if (admin.twoFactorEnabled && admin.twoFactorSecret) {
      const expiresAt = Date.now() + PENDING_2FA_TTL_MS;
      const token = createSigned2faChallenge({
        aid: admin.id,
        u: admin.username,
        exp: expiresAt,
      });
      pendingTwoFactorChallenges.set(token, {
        adminId: admin.id,
        ip,
        expiresAt,
      });
      res.json({
        requiresTwoFactor: true,
        challengeToken: token,
        username: admin.username,
      });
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

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const admin = req.adminUser!;
    const session = req.adminSession!;
    const store = getStore();
    const activeSessions = store.sessions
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

  app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const admin = req.adminUser!;
    const session = req.adminSession!;
    const store = getStore();
    store.sessions = store.sessions.filter((s) => s.id !== session.id);
    markSessionRevoked(session.id);
    saveStore();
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

  app.post('/api/auth/logout-all', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const admin = req.adminUser!;
    const session = req.adminSession!;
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

  app.post('/api/auth/change-password', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const admin = req.adminUser!;
    const session = req.adminSession!;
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
    // Rotate session token after password change
    const store = getStore();
    store.sessions = store.sessions.filter((s) => s.id !== session.id);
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

  // 2FA Setup, Enable & Disable
  app.post('/api/auth/2fa/setup', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const admin = req.adminUser!;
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

  app.post('/api/auth/2fa/enable', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const admin = req.adminUser!;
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
    saveStore();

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

  app.post('/api/auth/2fa/disable', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const admin = req.adminUser!;
    const { currentPassword } = req.body || {};
    if (!verifyPassword(String(currentPassword || ''), admin.passwordHash)) {
      res.status(400).json({ error: 'Current password is required to disable 2FA.' });
      return;
    }
    admin.twoFactorEnabled = false;
    admin.twoFactorSecret = undefined;
    admin.twoFactorRecoveryHashes = undefined;
    saveStore();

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

  /* ============================================================================
   * 2. OWNER-ONLY ADMIN USERS & ROLES MANAGEMENT (RBAC)
   * ========================================================================== */
  app.get(
    '/api/admin/users',
    requireAuth,
    requirePermission('admins:read'),
    (_req: AuthenticatedRequest, res: Response) => {
      const store = getStore();
      res.json({
        users: store.admins.map(toSafeAdminProfile),
        roleMatrix: ROLE_PERMISSIONS,
      });
    }
  );

  app.post(
    '/api/admin/users',
    requireAuth,
    requirePermission('admins:manage'),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.adminUser!;
      if (actor.role !== 'OWNER') {
        res.status(403).json({ error: 'Only the OWNER can authorize new administrator accounts.' });
        return;
      }

      const { username, email, fullName, role, temporaryPassword } = req.body || {};
      const cleanUsername = String(username || '').trim().toLowerCase();
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanName = String(fullName || '').trim().slice(0, 80);
      const validRoles: AdminRole[] = [
        'OWNER',
        'ADMIN',
        'BOOKING_MANAGER',
        'FINANCE_MANAGER',
        'SUPPORT_STAFF',
      ];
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

      const store = getStore();
      if (
        store.admins.some(
          (a) =>
            a.username.toLowerCase() === cleanUsername ||
            a.email.toLowerCase() === cleanEmail
        )
      ) {
        res.status(409).json({ error: 'An administrator with that username or email already exists.' });
        return;
      }

      const created: StoredAdminUser = {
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
      store.admins.push(created);
      saveStore();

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
    }
  );

  app.patch(
    '/api/admin/users/:id',
    requireAuth,
    requirePermission('admins:manage'),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.adminUser!;
      if (actor.role !== 'OWNER') {
        res.status(403).json({ error: 'Only the OWNER can modify or revoke administrator roles.' });
        return;
      }

      const store = getStore();
      const target = store.admins.find((a) => a.id === req.params.id);
      if (!target) {
        res.status(404).json({ error: 'Administrator account not found.' });
        return;
      }

      const { role, active, resetPassword } = req.body || {};

      // Protect the last active OWNER from lockout or demotion
      const activeOwners = store.admins.filter((a) => a.role === 'OWNER' && a.active);
      if (
        target.role === 'OWNER' &&
        activeOwners.length <= 1 &&
        ((role && role !== 'OWNER') || active === false)
      ) {
        res.status(400).json({
          error: 'Cannot revoke or demote the last active OWNER account.',
        });
        return;
      }

      if (role) {
        const validRoles: AdminRole[] = [
          'OWNER',
          'ADMIN',
          'BOOKING_MANAGER',
          'FINANCE_MANAGER',
          'SUPPORT_STAFF',
        ];
        if (!validRoles.includes(role)) {
          res.status(400).json({ error: 'Invalid role.' });
          return;
        }
        target.role = role;
      }

      if (typeof active === 'boolean') {
        target.active = active;
        if (!active) {
          revokeSessionsForAdmin(target.id);
        }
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

      saveStore();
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
    }
  );

  /* ============================================================================
   * 3. AUDIT LOGS & NOTIFICATIONS
   * ========================================================================== */
  app.get(
    '/api/admin/audit-logs',
    requireAuth,
    requirePermission('audit:read'),
    (req: AuthenticatedRequest, res: Response) => {
      const store = getStore();
      const category = String(req.query.category || 'ALL').toUpperCase();
      const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 100));
      const filtered =
        category === 'ALL'
          ? store.auditLogs
          : store.auditLogs.filter((l) => l.category === category);
      res.json({ logs: filtered.slice(0, limit), total: filtered.length });
    }
  );

  app.post('/api/admin/audit-events', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.adminUser!;
    const { action, category, recordRef, result, details, meta, notify } = req.body || {};
    const validCategories = ['AUTH', 'BOOKING', 'PAYMENT', 'FARE', 'ADMIN', 'EXPORT', 'SECURITY'];
    const safeCategory = validCategories.includes(String(category || '').toUpperCase())
      ? (String(category).toUpperCase() as 'BOOKING')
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
        category:
          notify.category === 'PAYMENT' ||
          notify.category === 'SECURITY' ||
          notify.category === 'SYSTEM'
            ? notify.category
            : 'BOOKING',
        priority:
          notify.priority === 'HIGH' || notify.priority === 'LOW'
            ? notify.priority
            : 'MEDIUM',
        recordRef: String(recordRef || '').slice(0, 64),
      });
    }

    res.status(201).json({ entry });
  });

  app.get(
    '/api/admin/notifications',
    requireAuth,
    requirePermission('notifications:read'),
    (_req: AuthenticatedRequest, res: Response) => {
      const store = getStore();
      res.json({
        notifications: store.notifications,
        unreadCount: store.notifications.filter((n) => !n.read).length,
      });
    }
  );

  app.post(
    '/api/admin/notifications/read',
    requireAuth,
    requirePermission('notifications:read'),
    (req: AuthenticatedRequest, res: Response) => {
      const store = getStore();
      const { id, markAll } = req.body || {};
      if (markAll) {
        store.notifications.forEach((n) => {
          n.read = true;
        });
      } else if (id) {
        const target = store.notifications.find((n) => n.id === String(id));
        if (target) target.read = true;
      }
      saveStore();
      res.json({
        ok: true,
        unreadCount: store.notifications.filter((n) => !n.read).length,
      });
    }
  );

  /* ============================================================================
   * 4. CASHFREE PAYMENT VERIFICATION & WEBHOOK ENDPOINTS (ZERO EXPOSED SECRETS)
   * ========================================================================== */
  app.get(
    '/api/admin/cashfree/status',
    requireAuth,
    requirePermission('payments:read'),
    (_req: AuthenticatedRequest, res: Response) => {
      const store = getStore();
      const envMode =
        (process.env.CASHFREE_ENV || 'PRODUCTION').toUpperCase() === 'SANDBOX'
          ? 'SANDBOX'
          : 'PRODUCTION';
      const hasCustomWebhookSecret = Boolean(
        (process.env.CASHFREE_WEBHOOK_SECRET || '').trim()
      );
      const hasClientSecret = Boolean((process.env.CASHFREE_SECRET_KEY || '').trim());
      const webhookAuthSource = hasCustomWebhookSecret
        ? 'CUSTOM_WEBHOOK_SECRET'
        : hasClientSecret
          ? 'CLIENT_SECRET'
          : 'UNCONFIGURED';
      res.json({
        configured: Boolean(
          (process.env.CASHFREE_APP_ID || '').trim() && hasClientSecret
        ),
        webhookSecretConfigured: hasCustomWebhookSecret || hasClientSecret,
        webhookAuthSource,
        environment: envMode,
        webhookUrlPath: '/api/webhooks/cashfree',
        transactions: store.cashfreeTransactions,
      });
    }
  );

  app.post(
    '/api/admin/cashfree/verify-order',
    requireAuth,
    requirePermission('payments:verify'),
    async (req: AuthenticatedRequest, res: Response) => {
      const actor = req.adminUser!;
      const orderId = String(req.body?.orderId || '').trim();
      const bookingId = String(req.body?.bookingId || '').trim();

      if (!/^[A-Za-z0-9_-]{4,64}$/.test(orderId)) {
        res.status(400).json({
          error: 'Enter a valid Cashfree Order ID (letters, numbers, hyphen, or underscore).',
        });
        return;
      }

      const appId = (process.env.CASHFREE_APP_ID || '').trim();
      const secretKey = (process.env.CASHFREE_SECRET_KEY || '').trim();
      const envMode =
        (process.env.CASHFREE_ENV || 'PRODUCTION').toUpperCase() === 'SANDBOX'
          ? 'SANDBOX'
          : 'PRODUCTION';

      if (!appId || !secretKey) {
        appendAuditLog({
          actorId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: 'CASHFREE_VERIFY_UNCONFIGURED',
          category: 'PAYMENT',
          recordRef: orderId,
          result: 'FAILED',
          ip: getClientIp(req),
          details: 'Server-side Cashfree verification requested before CASHFREE_APP_ID / CASHFREE_SECRET_KEY were configured.',
        });
        res.status(503).json({
          error:
            'Cashfree server credentials (CASHFREE_APP_ID and CASHFREE_SECRET_KEY) are not configured on the server yet. Add them in your server environment variables to verify live orders.',
          actionRequired: true,
        });
        return;
      }

      const baseUrl =
        envMode === 'SANDBOX'
          ? 'https://sandbox.cashfree.com/pg'
          : 'https://api.cashfree.com/pg';

      try {
        const headers = {
          'x-client-id': appId,
          'x-client-secret': secretKey,
          'x-api-version': '2023-08-01',
          Accept: 'application/json',
        };

        const orderRes = await fetch(
          `${baseUrl}/orders/${encodeURIComponent(orderId)}`,
          { method: 'GET', headers }
        );
        const orderData = (await orderRes.json()) as Record<string, unknown>;

        if (!orderRes.ok) {
          appendAuditLog({
            actorId: actor.id,
            actorUsername: actor.username,
            actorRole: actor.role,
            action: 'CASHFREE_VERIFY_FAILED',
            category: 'PAYMENT',
            recordRef: orderId,
            result: 'FAILED',
            ip: getClientIp(req),
            details: `Cashfree returned HTTP ${orderRes.status}: ${String(orderData.message || 'Order lookup failed')}`,
          });
          res.status(orderRes.status).json({
            error: String(orderData.message || 'Cashfree could not find this Order ID.'),
          });
          return;
        }

        const paymentsRes = await fetch(
          `${baseUrl}/orders/${encodeURIComponent(orderId)}/payments`,
          { method: 'GET', headers }
        );
        const paymentsData = paymentsRes.ok ? await paymentsRes.json() : [];
        const latestPayment =
          Array.isArray(paymentsData) && paymentsData.length > 0
            ? (paymentsData[0] as Record<string, unknown>)
            : null;

        const rawStatus = String(
          latestPayment?.payment_status || orderData.order_status || 'PENDING'
        ).toUpperCase();
        const normalizedStatus =
          rawStatus === 'SUCCESS' || rawStatus === 'PAID'
            ? 'SUCCESS'
            : rawStatus === 'FAILED'
              ? 'FAILED'
              : rawStatus === 'USER_DROPPED'
                ? 'USER_DROPPED'
                : 'PENDING';

        const custDetails = (orderData.customer_details || {}) as Record<string, unknown>;
        const txRecord = {
          id: `cf_${crypto.randomBytes(5).toString('hex')}`,
          cfOrderId: String(orderData.order_id || orderId),
          cfPaymentId: String(latestPayment?.cf_payment_id || orderData.cf_order_id || orderId),
          bookingId: bookingId || String(orderData.order_note || orderId),
          customerName: String(custDetails.customer_name || 'Verified Customer'),
          customerPhone: String(custDetails.customer_phone || ''),
          amount: Number(latestPayment?.payment_amount ?? orderData.order_amount ?? 0),
          currency: String(orderData.order_currency || 'INR'),
          paymentStatus: normalizedStatus as 'SUCCESS' | 'FAILED' | 'PENDING' | 'USER_DROPPED',
          paymentMethod: String(latestPayment?.payment_group || 'Cashfree PG'),
          refundStatus: 'NONE' as const,
          refundAmount: 0,
          verifiedByServer: true,
          verificationSource: 'CASHFREE_API' as const,
          transactionDate: String(
            latestPayment?.payment_time || orderData.created_at || new Date().toISOString()
          ),
          verifiedAt: new Date().toISOString(),
        };

        const { record, deduplicated } = upsertCashfreeTransaction(txRecord);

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

        res.json({
          transaction: record,
          deduplicated,
        });
      } catch (err) {
        res.status(502).json({
          error:
            err instanceof Error
              ? `Cashfree server request failed: ${err.message}`
              : 'Unable to reach Cashfree API.',
        });
      }
    }
  );

  // Real Cashfree Webhook receiver with HMAC-SHA256 verification
  app.post('/api/webhooks/cashfree', (req: AuthenticatedRequest, res: Response) => {
    const webhookSecret = (
      process.env.CASHFREE_WEBHOOK_SECRET ||
      process.env.CASHFREE_SECRET_KEY ||
      ''
    ).trim();

    const sig = req.headers['x-webhook-signature'] as string | undefined;
    const ts = req.headers['x-webhook-timestamp'] as string | undefined;
    const rawBody = req.rawBody || '';

    if (!webhookSecret) {
      res.status(503).json({ error: 'Cashfree webhook secret not configured on server.' });
      return;
    }

    if (!verifyCashfreeWebhookSignature(rawBody, ts, sig, webhookSecret)) {
      appendAuditLog({
        actorId: 'webhook',
        actorUsername: 'cashfree_webhook',
        actorRole: 'SYSTEM',
        action: 'CASHFREE_WEBHOOK_SIGNATURE_REJECTED',
        category: 'SECURITY',
        recordRef: 'webhook',
        result: 'DENIED',
        ip: getClientIp(req),
        details: 'Rejected Cashfree webhook with invalid HMAC-SHA256 signature.',
      });
      res.status(401).json({ error: 'Invalid webhook signature.' });
      return;
    }

    const payload = (req.body || {}) as Record<string, unknown>;
    const data = (payload.data || {}) as Record<string, unknown>;
    const order = (data.order || {}) as Record<string, unknown>;
    const payment = (data.payment || {}) as Record<string, unknown>;
    const customer = (data.customer_details || {}) as Record<string, unknown>;

    const cfOrderId = String(order.order_id || '');
    const cfPaymentId = String(payment.cf_payment_id || '');
    if (!cfOrderId) {
      res.status(400).json({ error: 'Missing order_id in webhook payload.' });
      return;
    }

    const rawStatus = String(payment.payment_status || 'PENDING').toUpperCase();
    const paymentStatus =
      rawStatus === 'SUCCESS'
        ? 'SUCCESS'
        : rawStatus === 'FAILED'
          ? 'FAILED'
          : rawStatus === 'USER_DROPPED'
            ? 'USER_DROPPED'
            : 'PENDING';

    const { record, deduplicated } = upsertCashfreeTransaction({
      id: `cf_${crypto.randomBytes(5).toString('hex')}`,
      cfOrderId,
      cfPaymentId: cfPaymentId || cfOrderId,
      bookingId: String(order.order_tags?.['booking_id' as keyof object] || cfOrderId),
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
      appendNotification({
        title:
          record.paymentStatus === 'SUCCESS'
            ? `Cashfree Payment Verified (${record.cfOrderId})`
            : `Cashfree Payment ${record.paymentStatus} (${record.cfOrderId})`,
        message: `${record.customerName} — ${record.currency} ${record.amount} via ${record.paymentMethod}.`,
        category: 'PAYMENT',
        priority: record.paymentStatus === 'FAILED' ? 'HIGH' : 'MEDIUM',
        recordRef: record.cfOrderId,
      });
    }

    res.json({ ok: true, deduplicated });
  });

  /* ============================================================================
   * 5. FARE CHANGE HISTORY & SECURITY SETTINGS
   * ========================================================================== */
  app.get(
    '/api/admin/fare-history',
    requireAuth,
    requirePermission('fares:read'),
    (_req: AuthenticatedRequest, res: Response) => {
      res.json({ history: getStore().fareChangeHistory });
    }
  );

  app.post(
    '/api/admin/fare-history',
    requireAuth,
    requirePermission('fares:write'),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.adminUser!;
      const { vehicleCategory, summary, previousValues, newValues } = req.body || {};
      const store = getStore();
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
      store.fareChangeHistory.unshift(entry);
      if (store.fareChangeHistory.length > 200) {
        store.fareChangeHistory = store.fareChangeHistory.slice(0, 200);
      }
      saveStore();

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
    }
  );

  app.get(
    '/api/admin/security-settings',
    requireAuth,
    requirePermission('settings:read'),
    (_req: AuthenticatedRequest, res: Response) => {
      pruneExpiredSessions();
      const store = getStore();
      const hasCustomWebhookSecret = Boolean(
        (process.env.CASHFREE_WEBHOOK_SECRET || '').trim()
      );
      const hasClientSecret = Boolean((process.env.CASHFREE_SECRET_KEY || '').trim());
      const cashfreeWebhookSource = hasCustomWebhookSecret
        ? 'CUSTOM_WEBHOOK_SECRET'
        : hasClientSecret
          ? 'CLIENT_SECRET'
          : 'UNCONFIGURED';
      res.json({
        settings: store.securitySettings,
        integrations: {
          cashfreeApiConfigured: Boolean(
            (process.env.CASHFREE_APP_ID || '').trim() && hasClientSecret
          ),
          cashfreeWebhookConfigured: hasCustomWebhookSecret || hasClientSecret,
          cashfreeWebhookSource,
          googleMapsConfigured: Boolean(
            (
              process.env.GOOGLE_MAPS_API_KEY ||
              process.env.VITE_GOOGLE_MAPS_API_KEY ||
              ''
            ).trim()
          ),
          whatsappServerTokenConfigured: Boolean(
            (process.env.WHATSAPP_ACCESS_TOKEN || '').trim()
          ),
          supabaseServiceRoleConfigured: getSupabaseAdminConfigStatus().serviceRoleConfigured,
          supabaseProjectHost: getSupabaseAdminConfigStatus().projectHost,
        },
      });
    }
  );

  app.patch(
    '/api/admin/security-settings',
    requireAuth,
    requirePermission('settings:write'),
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.adminUser!;
      if (actor.role !== 'OWNER') {
        res.status(403).json({ error: 'Only the OWNER can modify global security settings.' });
        return;
      }
      const store = getStore();
      const {
        sessionTimeoutMinutes,
        requireStrongPasswords,
        maskCustomerPhoneForSupport,
        allowExportsForFinanceOnly,
      } = req.body || {};

      if (typeof sessionTimeoutMinutes === 'number') {
        store.securitySettings.sessionTimeoutMinutes = Math.min(
          240,
          Math.max(15, Math.round(sessionTimeoutMinutes))
        );
      }
      if (typeof requireStrongPasswords === 'boolean') {
        store.securitySettings.requireStrongPasswords = requireStrongPasswords;
      }
      if (typeof maskCustomerPhoneForSupport === 'boolean') {
        store.securitySettings.maskCustomerPhoneForSupport = maskCustomerPhoneForSupport;
      }
      if (typeof allowExportsForFinanceOnly === 'boolean') {
        store.securitySettings.allowExportsForFinanceOnly = allowExportsForFinanceOnly;
      }
      saveStore();

      appendAuditLog({
        actorId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: 'SECURITY_SETTINGS_UPDATED',
        category: 'SECURITY',
        recordRef: 'global_security_policy',
        result: 'SUCCESS',
        ip: getClientIp(req),
        details: `Updated session timeout to ${store.securitySettings.sessionTimeoutMinutes} min and privacy controls.`,
      });

      res.json({ settings: store.securitySettings });
    }
  );

  /* ============================================================================
   * 6. SERVER-SIDE GOOGLE MAPS PLATFORM PROXY (PLACES API NEW & ROUTES API)
   *    Secrets stay strictly on the server (no API key in client bundle, no CORS trap)
   * ========================================================================== */
  app.get(
    '/api/admin/google-maps/autocomplete',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const input = String(req.query.input || '').trim().slice(0, 160);
      const sessionToken = String(req.query.sessionToken || '')
        .trim()
        .slice(0, 128);
      const apiKey = (
        process.env.GOOGLE_MAPS_API_KEY ||
        process.env.VITE_GOOGLE_MAPS_API_KEY ||
        ''
      ).trim();

      if (!apiKey || input.length < 2) {
        res.json({ predictions: [], configured: Boolean(apiKey) });
        return;
      }

      try {
        const bodyPayload: Record<string, unknown> = {
          input,
          includedRegionCodes: ['in'],
          languageCode: 'en',
          regionCode: 'in',
        };
        if (sessionToken) {
          bodyPayload.sessionToken = sessionToken;
        }

        const upstream = await fetch(
          'https://places.googleapis.com/v1/places:autocomplete',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Goog-Api-Key': apiKey,
              'X-Goog-FieldMask':
                'suggestions.placePrediction.placeId,suggestions.placePrediction.text.text,suggestions.placePrediction.structuredFormat',
              'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
            },
            body: JSON.stringify(bodyPayload),
          }
        );

        if (!upstream.ok) {
          res.json({
            predictions: [],
            configured: true,
            upstreamStatus: upstream.status,
          });
          return;
        }

        const data = (await upstream.json()) as {
          suggestions?: Array<{
            placePrediction?: {
              placeId?: string;
              text?: { text?: string };
              structuredFormat?: {
                mainText?: { text?: string };
                secondaryText?: { text?: string };
              };
            };
          }>;
        };

        const predictions = (data.suggestions || [])
          .filter((item) => Boolean(item.placePrediction?.placeId))
          .slice(0, 6)
          .map((item) => {
            const pred = item.placePrediction!;
            const description = pred.text?.text || input;
            const mainText =
              pred.structuredFormat?.mainText?.text ||
              description.split(',')[0]?.trim() ||
              description;
            const secondaryText =
              pred.structuredFormat?.secondaryText?.text ||
              description.split(',').slice(1).join(',').trim() ||
              'India';
            return {
              placeId: pred.placeId || '',
              description,
              mainText,
              secondaryText,
            };
          });

        res.json({ predictions, configured: true });
      } catch {
        res.json({ predictions: [], configured: true });
      }
    }
  );

  app.post(
    '/api/admin/google-maps/route',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const apiKey = (
        process.env.GOOGLE_MAPS_API_KEY ||
        process.env.VITE_GOOGLE_MAPS_API_KEY ||
        ''
      ).trim();

      if (!apiKey) {
        res.json({ configured: false, fallback: true });
        return;
      }

      const {
        originPlaceId,
        destinationPlaceId,
        originAddress,
        destinationAddress,
        originLatLng,
        destinationLatLng,
      } = (req.body || {}) as {
        originPlaceId?: string;
        destinationPlaceId?: string;
        originAddress?: string;
        destinationAddress?: string;
        originLatLng?: { lat: number; lng: number } | null;
        destinationLatLng?: { lat: number; lng: number } | null;
      };

      const buildWaypoint = (
        placeId?: string,
        latLng?: { lat: number; lng: number } | null,
        address?: string
      ): Record<string, unknown> | null => {
        const cleanPlaceId = String(placeId || '').trim();
        if (cleanPlaceId && !cleanPlaceId.startsWith('in-hub-')) {
          return { placeId: cleanPlaceId };
        }
        if (
          latLng &&
          typeof latLng.lat === 'number' &&
          typeof latLng.lng === 'number' &&
          Number.isFinite(latLng.lat) &&
          Number.isFinite(latLng.lng)
        ) {
          return {
            location: {
              latLng: {
                latitude: latLng.lat,
                longitude: latLng.lng,
              },
            },
          };
        }
        const cleanAddress = String(address || '').trim();
        if (cleanAddress.length >= 2) {
          return { address: cleanAddress };
        }
        return null;
      };

      const origin = buildWaypoint(originPlaceId, originLatLng, originAddress);
      const destination = buildWaypoint(
        destinationPlaceId,
        destinationLatLng,
        destinationAddress
      );

      if (!origin || !destination) {
        res.status(400).json({
          configured: true,
          fallback: true,
          error: 'Origin and destination are required to compute route distance.',
        });
        return;
      }

      try {
        const upstream = await fetch(
          'https://routes.googleapis.com/directions/v2:computeRoutes',
          {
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
          }
        );

        if (!upstream.ok) {
          res.json({
            configured: true,
            fallback: true,
            upstreamStatus: upstream.status,
          });
          return;
        }

        const data = (await upstream.json()) as {
          routes?: Array<{
            distanceMeters?: number;
            duration?: string;
          }>;
        };

        const route = data.routes?.[0];
        if (!route || typeof route.distanceMeters !== 'number') {
          res.json({ configured: true, fallback: true });
          return;
        }

        const durationSec = Number(
          String(route.duration || '0s').replace(/[^0-9.]/g, '')
        );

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
    }
  );

  /* ============================================================================
   * 7. SERVICE-ROLE SUPABASE BOOKINGS API (BYPASSES RLS, NO HIDDEN FILTERS)
   *    Strictly queries the Customer App's Supabase `bookings` table newest-first.
   * ========================================================================== */
  app.get(
    '/api/admin/bookings',
    requireAuth,
    requirePermission('bookings:read'),
    async (_req: AuthenticatedRequest, res: Response) => {
      const result = await fetchAllBookingsAdmin();
      if (result.error) {
        res.status(result.httpStatus).json({
          error: result.error,
          code: result.errorCode || 'SUPABASE_FETCH_ERROR',
          projectHost: result.projectHost,
        });
        return;
      }
      res.json({
        bookings: result.bookings,
        count: result.bookings.length,
        source: 'supabase-service-role',
        projectHost: result.projectHost,
      });
    }
  );

  app.get(
    '/api/admin/bookings/search',
    requireAuth,
    requirePermission('bookings:read'),
    async (req: AuthenticatedRequest, res: Response) => {
      const q = String(req.query.q || '').trim();
      const result = await searchBookingsAdmin(q);
      if (result.error) {
        res.status(result.httpStatus).json({
          error: result.error,
          projectHost: result.projectHost,
        });
        return;
      }
      res.json({
        bookings: result.bookings,
        matchedBy: result.matchedBy,
        projectHost: result.projectHost,
      });
    }
  );

  app.post(
    '/api/admin/bookings',
    requireAuth,
    requirePermission('bookings:write'),
    async (req: AuthenticatedRequest, res: Response) => {
      const actor = req.adminUser!;
      const body = (req.body || {}) as {
        rawRowId?: string | number | null;
        canonicalId?: string;
        fields?: Record<string, unknown>;
        insertCustomerAppRow?: Record<string, unknown>;
        insertLegacyRow?: Record<string, unknown>;
      };

      const canonicalId = String(body.canonicalId || '').trim();
      if (!canonicalId && (body.rawRowId === undefined || body.rawRowId === null)) {
        res.status(400).json({ error: 'Booking identifier (canonicalId or rawRowId) is required.' });
        return;
      }

      const result = await upsertBookingAdmin({
        rawRowId: body.rawRowId,
        canonicalId,
        fields: typeof body.fields === 'object' && body.fields ? body.fields : {},
        insertCustomerAppRow:
          typeof body.insertCustomerAppRow === 'object' && body.insertCustomerAppRow
            ? body.insertCustomerAppRow
            : undefined,
        insertLegacyRow:
          typeof body.insertLegacyRow === 'object' && body.insertLegacyRow
            ? body.insertLegacyRow
            : undefined,
      });

      if (result.error) {
        res.status(result.httpStatus).json({ error: result.error });
        return;
      }

      appendAuditLog({
        actorId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: result.operation === 'inserted' ? 'BOOKING_CREATED_SUPABASE' : 'BOOKING_UPDATED_SUPABASE',
        category: 'BOOKING',
        recordRef: canonicalId || String(body.rawRowId || 'BOOKING'),
        result: 'SUCCESS',
        ip: getClientIp(req),
        details: `Service-role ${result.operation} booking ${canonicalId || body.rawRowId} in public.bookings.`,
      });

      res.status(result.httpStatus).json({
        ok: true,
        operation: result.operation,
        booking: result.booking,
      });
    }
  );

  app.patch(
    '/api/admin/bookings/:identifier',
    requireAuth,
    requirePermission('bookings:write'),
    async (req: AuthenticatedRequest, res: Response) => {
      const actor = req.adminUser!;
      const identifier = String(req.params.identifier || '').trim();
      if (!identifier) {
        res.status(400).json({ error: 'Booking identifier is required.' });
        return;
      }
      const body = (req.body || {}) as {
        rawRowId?: string | number | null;
        fields?: Record<string, unknown>;
      };
      const fields =
        typeof body.fields === 'object' && body.fields
          ? body.fields
          : (req.body as Record<string, unknown>) || {};

      const result = await upsertBookingAdmin({
        rawRowId: body.rawRowId,
        canonicalId: identifier,
        fields,
      });

      if (result.error) {
        res.status(result.httpStatus).json({ error: result.error });
        return;
      }

      appendAuditLog({
        actorId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: 'BOOKING_PATCHED_SUPABASE',
        category: 'BOOKING',
        recordRef: identifier,
        result: 'SUCCESS',
        ip: getClientIp(req),
        details: `Service-role updated booking ${identifier} in public.bookings.`,
      });

      res.json({
        ok: true,
        operation: result.operation,
        booking: result.booking,
      });
    }
  );

  app.delete(
    '/api/admin/bookings/:identifier',
    requireAuth,
    requirePermission('bookings:cancel'),
    async (req: AuthenticatedRequest, res: Response) => {
      const actor = req.adminUser!;
      const identifier = String(req.params.identifier || '').trim();
      const result = await deleteBookingAdmin(identifier);
      if (result.error) {
        res.status(result.httpStatus).json({ error: result.error });
        return;
      }

      appendAuditLog({
        actorId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: 'BOOKING_DELETED_SUPABASE',
        category: 'BOOKING',
        recordRef: identifier,
        result: 'SUCCESS',
        ip: getClientIp(req),
        details: `Service-role deleted booking ${identifier} from public.bookings.`,
      });

      res.json({ ok: true, deleted: result.deleted });
    }
  );

  app.post(
    '/api/admin/bookings/clear-all',
    requireAuth,
    requirePermission('bookings:cancel'),
    async (req: AuthenticatedRequest, res: Response) => {
      const actor = req.adminUser!;
      if (actor.role !== 'OWNER') {
        res.status(403).json({ error: 'Only the OWNER can bulk-clear all bookings.' });
        return;
      }

      const result = await clearAllBookingsAdmin();
      if (result.error) {
        res.status(result.httpStatus).json({ error: result.error });
        return;
      }

      appendAuditLog({
        actorId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: 'BOOKINGS_CLEARED_SUPABASE',
        category: 'BOOKING',
        recordRef: 'ALL_BOOKINGS',
        result: 'SUCCESS',
        ip: getClientIp(req),
        details: `Service-role cleared ${result.deletedCount} row(s) from public.bookings.`,
      });

      res.json({ ok: true, deletedCount: result.deletedCount });
    }
  );

  // Guaranteed JSON 404 for unknown /api/* paths
  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Guaranteed JSON error response (prevents HTML or non-string error objects)
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith('/api/')) {
      next(err);
      return;
    }
    if (err instanceof SyntaxError && 'status' in err) {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    const status =
      typeof err === 'object' &&
      err !== null &&
      'status' in err &&
      typeof (err as { status?: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 500;
    const message =
      err instanceof Error && err.message && status < 500
        ? err.message
        : 'An unexpected server error occurred. Please try again.';
    res.status(status).json({ error: message });
  });

  return app;
}
