import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  type AdminRole,
  hashPassword,
  sanitizeAuditMeta,
  sha256Hex,
} from './security.ts';

export interface StoredAdminUser {
  id: string;
  username: string;
  email: string;
  fullName: string;
  role: AdminRole;
  passwordHash: string;
  mustChangePassword: boolean;
  twoFactorEnabled: boolean;
  twoFactorSecret?: string;
  twoFactorRecoveryHashes?: string[];
  active: boolean;
  createdAt: string;
  createdBy: string;
  lastLoginAt?: string;
  lastLoginIp?: string;
}

export interface StoredAdminSession {
  id: string;
  tokenHash: string;
  csrfToken: string;
  adminId: string;
  username: string;
  role: AdminRole;
  createdAt: number;
  lastActiveAt: number;
  expiresAt: number;
  ip: string;
  userAgent: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorId: string;
  actorUsername: string;
  actorRole: AdminRole | 'SYSTEM' | 'ANONYMOUS';
  action: string;
  category: 'AUTH' | 'BOOKING' | 'PAYMENT' | 'FARE' | 'ADMIN' | 'EXPORT' | 'SECURITY';
  recordRef: string;
  result: 'SUCCESS' | 'DENIED' | 'FAILED';
  ip: string;
  details: string;
  meta?: Record<string, string | number | boolean>;
}

export interface AdminNotification {
  id: string;
  timestamp: string;
  title: string;
  message: string;
  category: 'BOOKING' | 'PAYMENT' | 'SECURITY' | 'SYSTEM';
  priority: 'HIGH' | 'MEDIUM' | 'LOW';
  recordRef?: string;
  read: boolean;
}

export interface CashfreeTransactionRecord {
  id: string;
  cfOrderId: string;
  cfPaymentId: string;
  bookingId: string;
  customerName: string;
  customerPhone: string;
  amount: number;
  currency: string;
  paymentStatus: 'SUCCESS' | 'FAILED' | 'PENDING' | 'USER_DROPPED';
  paymentMethod: string;
  refundStatus: 'NONE' | 'PENDING' | 'SUCCESS' | 'FAILED';
  refundAmount: number;
  verifiedByServer: boolean;
  verificationSource: 'CASHFREE_API' | 'CASHFREE_WEBHOOK';
  transactionDate: string;
  verifiedAt: string;
}

export interface FareChangeHistoryEntry {
  id: string;
  timestamp: string;
  actorUsername: string;
  actorRole: AdminRole;
  vehicleCategory: string;
  summary: string;
  previousValues: Record<string, number | boolean | string>;
  newValues: Record<string, number | boolean | string>;
}

interface AdminStoreSchema {
  version: number;
  admins: StoredAdminUser[];
  sessions: StoredAdminSession[];
  revokedSessionIds: string[];
  auditLogs: AuditLogEntry[];
  notifications: AdminNotification[];
  cashfreeTransactions: CashfreeTransactionRecord[];
  fareChangeHistory: FareChangeHistoryEntry[];
  securitySettings: {
    sessionTimeoutMinutes: number;
    requireStrongPasswords: boolean;
    maskCustomerPhoneForSupport: boolean;
    allowExportsForFinanceOnly: boolean;
  };
}

function resolveWritableDataDir(): string {
  const primaryDir = path.resolve(process.cwd(), '.data');
  try {
    if (!fs.existsSync(primaryDir)) {
      fs.mkdirSync(primaryDir, { recursive: true, mode: 0o700 });
    }
    fs.accessSync(primaryDir, fs.constants.W_OK);
    return primaryDir;
  } catch {
    const tmpDir = path.join(os.tmpdir(), 'safar-admin-data');
    try {
      if (!fs.existsSync(tmpDir)) {
        fs.mkdirSync(tmpDir, { recursive: true, mode: 0o700 });
      }
    } catch {
      // Fallback to in-memory only if tmp is also restricted
    }
    return tmpDir;
  }
}

const DATA_DIR = resolveWritableDataDir();
const STORE_PATH = path.resolve(DATA_DIR, 'admin-store.json');

const DEFAULT_STORE: AdminStoreSchema = {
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

function ensureStoreFile(): AdminStoreSchema {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    }
    if (!fs.existsSync(STORE_PATH)) {
      fs.writeFileSync(STORE_PATH, JSON.stringify(DEFAULT_STORE, null, 2), {
        encoding: 'utf8',
        mode: 0o600,
      });
      return structuredClone(DEFAULT_STORE);
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<AdminStoreSchema>;
    return {
      version: parsed.version || 1,
      admins: Array.isArray(parsed.admins) ? parsed.admins : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      revokedSessionIds: Array.isArray(parsed.revokedSessionIds)
        ? parsed.revokedSessionIds
        : [],
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
      cashfreeTransactions: Array.isArray(parsed.cashfreeTransactions)
        ? parsed.cashfreeTransactions
        : [],
      fareChangeHistory: Array.isArray(parsed.fareChangeHistory)
        ? parsed.fareChangeHistory
        : [],
      securitySettings: {
        ...DEFAULT_STORE.securitySettings,
        ...(parsed.securitySettings || {}),
      },
    };
  } catch {
    return structuredClone(DEFAULT_STORE);
  }
}

let memoryStore: AdminStoreSchema = ensureStoreFile();

function persistStore(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    }
    const tmpPath = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(memoryStore, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
    fs.renameSync(tmpPath, STORE_PATH);
  } catch (err) {
    console.error('[SafarIndiaCabs Security Store] Persist warning:', err);
  }
}

const COMMON_EMAIL_DOMAINS = [
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'yahoo.com',
  'hotmail.com',
  'icloud.com',
  'safarindiacabs.com',
];

function normalizeAdminEmail(rawEmail: string): string {
  const cleaned = rawEmail.trim().toLowerCase();
  if (!cleaned || cleaned.includes('@')) return cleaned;
  for (const domain of COMMON_EMAIL_DOMAINS) {
    if (cleaned.endsWith(domain) && cleaned.length > domain.length) {
      const localPart = cleaned.slice(0, -domain.length);
      return `${localPart}@${domain}`;
    }
  }
  return cleaned;
}

/**
 * Provision initial OWNER from environment variables if configured (`ADMIN_USERNAME` + `ADMIN_INITIAL_PASSWORD` / `ADMIN_PASSWORD`).
 * Never stores plain-text password; hashes via scrypt.
 * Does NOT trap the Owner in a repeated password-change loop on serverless cold starts unless `FORCE_INITIAL_PASSWORD_CHANGE=true`.
 */
export function bootstrapOwnerFromEnvIfConfigured(): void {
  const envUser = (process.env.ADMIN_USERNAME || '').trim().toLowerCase();
  const envPass = (
    process.env.ADMIN_INITIAL_PASSWORD ||
    process.env.ADMIN_PASSWORD ||
    ''
  ).replace(/^[\r\n]+|[\r\n]+$/g, '');
  const envEmail = normalizeAdminEmail(
    process.env.ADMIN_EMAIL ||
      (envUser.includes('@') ? envUser : 'owner@safarindiacabs.com')
  );
  const forceRotation =
    String(process.env.FORCE_INITIAL_PASSWORD_CHANGE || '').toLowerCase() === 'true';

  if (!envUser || !envPass) {
    return;
  }

  const existingOwner = memoryStore.admins.find(
    (a) => a.role === 'OWNER' && a.username.toLowerCase() === envUser
  );

  // Repair malformed env-provisioned email & clear stuck initial-password loop on existing env owner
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
    if (changed) {
      persistStore();
    }
  }

  if (!existingOwner && memoryStore.admins.length === 0) {
    const newOwner: StoredAdminUser = {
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

export function getStore(): AdminStoreSchema {
  return memoryStore;
}

export function saveStore(): void {
  persistStore();
}

export function isOwnerSetupRequired(): boolean {
  return memoryStore.admins.filter((a) => a.active && a.role === 'OWNER').length === 0;
}

export function appendAuditLog(entry: Omit<AuditLogEntry, 'id' | 'timestamp'>): AuditLogEntry {
  const record: AuditLogEntry = {
    id: `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    timestamp: new Date().toISOString(),
    ...entry,
    meta: sanitizeAuditMeta(entry.meta),
  };
  memoryStore.auditLogs.unshift(record);
  if (memoryStore.auditLogs.length > 2000) {
    memoryStore.auditLogs = memoryStore.auditLogs.slice(0, 2000);
  }
  persistStore();
  return record;
}

export function appendNotification(
  notif: Omit<AdminNotification, 'id' | 'timestamp' | 'read'>
): AdminNotification {
  const record: AdminNotification = {
    id: `ntf_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    timestamp: new Date().toISOString(),
    read: false,
    ...notif,
  };
  memoryStore.notifications.unshift(record);
  if (memoryStore.notifications.length > 300) {
    memoryStore.notifications = memoryStore.notifications.slice(0, 300);
  }
  persistStore();
  return record;
}

export function upsertCashfreeTransaction(
  tx: CashfreeTransactionRecord
): { record: CashfreeTransactionRecord; deduplicated: boolean } {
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

export function pruneExpiredSessions(): void {
  const now = Date.now();
  const inactivityMs =
    Math.max(15, memoryStore.securitySettings.sessionTimeoutMinutes || 45) * 60 * 1000;
  const before = memoryStore.sessions.length;
  memoryStore.sessions = memoryStore.sessions.filter(
    (s) => s.expiresAt > now && now - s.lastActiveAt < inactivityMs
  );
  if (memoryStore.sessions.length !== before) {
    persistStore();
  }
}

export function findSessionByToken(rawToken: string): StoredAdminSession | undefined {
  pruneExpiredSessions();
  const tokenHash = sha256Hex(rawToken);
  return memoryStore.sessions.find((s) => s.tokenHash === tokenHash);
}

export function markSessionRevoked(sessionId: string): void {
  if (!sessionId) return;
  if (!memoryStore.revokedSessionIds.includes(sessionId)) {
    memoryStore.revokedSessionIds.unshift(sessionId);
    if (memoryStore.revokedSessionIds.length > 500) {
      memoryStore.revokedSessionIds = memoryStore.revokedSessionIds.slice(0, 500);
    }
    persistStore();
  }
}

export function isSessionRevoked(sessionId: string): boolean {
  return memoryStore.revokedSessionIds.includes(sessionId);
}

export function revokeSessionsForAdmin(adminId: string, exceptSessionId?: string): number {
  const before = memoryStore.sessions.length;
  const toRevoke = memoryStore.sessions.filter(
    (s) => s.adminId === adminId && (!exceptSessionId || s.id !== exceptSessionId)
  );
  for (const s of toRevoke) {
    if (!memoryStore.revokedSessionIds.includes(s.id)) {
      memoryStore.revokedSessionIds.unshift(s.id);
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
