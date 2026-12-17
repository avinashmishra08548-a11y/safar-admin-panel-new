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

export interface AdminProfile {
  id: string;
  username: string;
  email: string;
  fullName: string;
  role: AdminRole;
  permissions: Permission[];
  mustChangePassword: boolean;
  twoFactorEnabled: boolean;
  active: boolean;
  createdAt: string;
  createdBy: string;
  lastLoginAt: string | null;
  lastLoginIp: string | null;
}

export interface ActiveSessionInfo {
  id: string;
  current: boolean;
  createdAt: string;
  lastActiveAt: string;
  expiresAt: string;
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

export interface SecuritySettingsState {
  sessionTimeoutMinutes: number;
  requireStrongPasswords: boolean;
  maskCustomerPhoneForSupport: boolean;
  allowExportsForFinanceOnly: boolean;
}

export interface ServerIntegrationsStatus {
  cashfreeApiConfigured: boolean;
  cashfreeWebhookConfigured: boolean;
  cashfreeWebhookSource?: 'CUSTOM_WEBHOOK_SECRET' | 'CLIENT_SECRET' | 'UNCONFIGURED';
  googleMapsConfigured: boolean;
  whatsappServerTokenConfigured: boolean;
  supabaseServiceRoleConfigured?: boolean;
  supabaseProjectHost?: string;
}

// Memory-only tokens (NEVER stored in localStorage or sessionStorage)
let inMemorySessionToken: string | null = null;
let inMemoryCsrfToken: string | null = null;

export function setAuthMemoryTokens(sessionToken: string | null, csrfToken: string | null) {
  inMemorySessionToken = sessionToken;
  inMemoryCsrfToken = csrfToken;
}

export function clearAuthMemoryTokens() {
  inMemorySessionToken = null;
  inMemoryCsrfToken = null;
}

export function extractErrorMessage(payload: unknown, fallback: string): string {
  if (typeof payload === 'string') {
    const trimmed = payload.trim();
    if (!trimmed || /^<!doctype|^<html/i.test(trimmed)) return fallback;
    return trimmed;
  }
  if (payload && typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    if (typeof record.error === 'string' && record.error.trim()) {
      return record.error.trim();
    }
    if (record.error && typeof record.error === 'object') {
      const nested = record.error as Record<string, unknown>;
      if (typeof nested.message === 'string' && nested.message.trim()) {
        return nested.message.trim();
      }
      if (typeof nested.code === 'string' && nested.code.trim()) {
        return `Server error (${nested.code.trim()}). Please try again.`;
      }
    }
    if (typeof record.message === 'string' && record.message.trim()) {
      return record.message.trim();
    }
    if (typeof record.detail === 'string' && record.detail.trim()) {
      return record.detail.trim();
    }
  }
  return fallback;
}

export function formatErrorMessage(err: unknown, fallback = 'An unexpected error occurred.'): string {
  if (err instanceof Error) {
    const msg = (err.message || '').trim();
    if (msg && msg !== '[object Object]') return msg;
    return fallback;
  }
  return extractErrorMessage(err, fallback);
}

async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
  } = {}
): Promise<T> {
  const method = options.method || 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (inMemorySessionToken) {
    headers.Authorization = `Bearer ${inMemorySessionToken}`;
  }
  if (inMemoryCsrfToken && method !== 'GET') {
    headers['X-CSRF-Token'] = inMemoryCsrfToken;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers,
      credentials: 'include',
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new Error(
      'Unable to reach the admin authentication server. Please check your connection and try again.'
    );
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text().catch(() => '');
  const trimmedText = rawText.trim();
  const looksLikeHtml =
    contentType.includes('text/html') || /^<!doctype|^<html/i.test(trimmedText);

  let data: Record<string, unknown> = {};
  if (trimmedText && !looksLikeHtml) {
    try {
      const parsed = JSON.parse(trimmedText);
      if (parsed && typeof parsed === 'object') {
        data = parsed as Record<string, unknown>;
      }
    } catch {
      // Non-JSON plain text body handled below
    }
  }

  if (!res.ok) {
    const fallbackMessage = looksLikeHtml
      ? `Admin API endpoint (${path}) is unavailable (HTTP ${res.status}). Ensure backend API routes are deployed and running.`
      : `Request failed (HTTP ${res.status}).`;
    const message = extractErrorMessage(
      Object.keys(data).length > 0 ? data : trimmedText,
      fallbackMessage
    );
    const err = new Error(message) as Error & {
      status?: number;
      code?: string;
      actionRequired?: boolean;
    };
    err.status = res.status;
    const nestedError =
      data.error && typeof data.error === 'object'
        ? (data.error as Record<string, unknown>)
        : null;
    if (typeof data.code === 'string') {
      err.code = data.code;
    } else if (nestedError && typeof nestedError.code === 'string') {
      err.code = nestedError.code;
    }
    err.actionRequired = Boolean(data.actionRequired);
    throw err;
  }

  if (looksLikeHtml) {
    throw new Error(
      'Admin API backend did not return JSON. If deployed on a static host, please deploy with Node/Serverless API routes enabled.'
    );
  }

  return data as T;
}

export const adminApi = {
  getSetupStatus: () =>
    apiRequest<{ setupRequired: boolean; envProvisioned: boolean }>(
      '/api/auth/setup-status'
    ),

  bootstrapOwner: async (payload: {
    username: string;
    email: string;
    fullName: string;
    password: string;
  }) => {
    const res = await apiRequest<{
      admin: AdminProfile;
      csrfToken: string;
      sessionToken: string;
      expiresAt: number;
    }>('/api/auth/bootstrap-owner', { method: 'POST', body: payload });
    setAuthMemoryTokens(res.sessionToken, res.csrfToken);
    return res;
  },

  login: async (payload: {
    identifier?: string;
    password?: string;
    challengeToken?: string;
    totpCode?: string;
  }) => {
    const res = await apiRequest<{
      requiresTwoFactor?: boolean;
      challengeToken?: string;
      username?: string;
      admin?: AdminProfile;
      csrfToken?: string;
      sessionToken?: string;
      expiresAt?: number;
    }>('/api/auth/login', { method: 'POST', body: payload });
    if (res.sessionToken && res.csrfToken) {
      setAuthMemoryTokens(res.sessionToken, res.csrfToken);
    }
    return res;
  },

  getMe: async () => {
    const res = await apiRequest<{
      admin: AdminProfile;
      csrfToken: string;
      expiresAt: number;
      activeSessions: ActiveSessionInfo[];
    }>('/api/auth/me');
    if (res.csrfToken) {
      inMemoryCsrfToken = res.csrfToken;
    }
    return res;
  },

  logout: async () => {
    try {
      await apiRequest<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
    } finally {
      clearAuthMemoryTokens();
    }
  },

  logoutOtherSessions: () =>
    apiRequest<{ ok: boolean; revokedCount: number }>('/api/auth/logout-all', {
      method: 'POST',
    }),

  changePassword: async (currentPassword: string, newPassword: string) => {
    const res = await apiRequest<{
      ok: boolean;
      admin: AdminProfile;
      csrfToken: string;
      sessionToken: string;
      expiresAt: number;
    }>('/api/auth/change-password', {
      method: 'POST',
      body: { currentPassword, newPassword },
    });
    setAuthMemoryTokens(res.sessionToken, res.csrfToken);
    return res;
  },

  setup2fa: () =>
    apiRequest<{ secret: string; otpauthUri: string; recoveryCodes: string[] }>(
      '/api/auth/2fa/setup',
      { method: 'POST' }
    ),

  enable2fa: (code: string) =>
    apiRequest<{ ok: boolean; admin: AdminProfile }>('/api/auth/2fa/enable', {
      method: 'POST',
      body: { code },
    }),

  disable2fa: (currentPassword: string) =>
    apiRequest<{ ok: boolean; admin: AdminProfile }>('/api/auth/2fa/disable', {
      method: 'POST',
      body: { currentPassword },
    }),

  getUsers: () =>
    apiRequest<{
      users: AdminProfile[];
      roleMatrix: Record<AdminRole, Permission[]>;
    }>('/api/admin/users'),

  createUser: (payload: {
    username: string;
    email: string;
    fullName: string;
    role: AdminRole;
    temporaryPassword: string;
  }) =>
    apiRequest<{ user: AdminProfile }>('/api/admin/users', {
      method: 'POST',
      body: payload,
    }),

  updateUser: (
    id: string,
    payload: { role?: AdminRole; active?: boolean; resetPassword?: string }
  ) =>
    apiRequest<{ user: AdminProfile }>(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
    }),

  getAuditLogs: (category = 'ALL', limit = 120) =>
    apiRequest<{ logs: AuditLogEntry[]; total: number }>(
      `/api/admin/audit-logs?category=${encodeURIComponent(category)}&limit=${limit}`
    ),

  logAuditEvent: (payload: {
    action: string;
    category: AuditLogEntry['category'];
    recordRef: string;
    result?: 'SUCCESS' | 'FAILED' | 'DENIED';
    details: string;
    meta?: Record<string, string | number | boolean>;
    notify?: {
      title: string;
      message: string;
      category: AdminNotification['category'];
      priority: AdminNotification['priority'];
    };
  }) =>
    apiRequest<{ entry: AuditLogEntry }>('/api/admin/audit-events', {
      method: 'POST',
      body: payload,
    }).catch(() => null),

  getNotifications: () =>
    apiRequest<{ notifications: AdminNotification[]; unreadCount: number }>(
      '/api/admin/notifications'
    ),

  markNotificationRead: (payload: { id?: string; markAll?: boolean }) =>
    apiRequest<{ ok: boolean; unreadCount: number }>(
      '/api/admin/notifications/read',
      { method: 'POST', body: payload }
    ),

  getCashfreeStatus: () =>
    apiRequest<{
      configured: boolean;
      webhookSecretConfigured: boolean;
      webhookAuthSource?: 'CUSTOM_WEBHOOK_SECRET' | 'CLIENT_SECRET' | 'UNCONFIGURED';
      environment: 'PRODUCTION' | 'SANDBOX';
      webhookUrlPath: string;
      transactions: CashfreeTransactionRecord[];
    }>('/api/admin/cashfree/status'),

  verifyCashfreeOrder: (orderId: string, bookingId?: string) =>
    apiRequest<{ transaction: CashfreeTransactionRecord; deduplicated: boolean }>(
      '/api/admin/cashfree/verify-order',
      { method: 'POST', body: { orderId, bookingId } }
    ),

  getFareHistory: () =>
    apiRequest<{ history: FareChangeHistoryEntry[] }>('/api/admin/fare-history'),

  recordFareChange: (payload: {
    vehicleCategory: string;
    summary: string;
    previousValues: Record<string, number | boolean | string>;
    newValues: Record<string, number | boolean | string>;
  }) =>
    apiRequest<{ entry: FareChangeHistoryEntry }>('/api/admin/fare-history', {
      method: 'POST',
      body: payload,
    }).catch(() => null),

  getSecuritySettings: () =>
    apiRequest<{
      settings: SecuritySettingsState;
      integrations: ServerIntegrationsStatus;
    }>('/api/admin/security-settings'),

  updateSecuritySettings: (payload: Partial<SecuritySettingsState>) =>
    apiRequest<{ settings: SecuritySettingsState }>('/api/admin/security-settings', {
      method: 'PATCH',
      body: payload,
    }),

  googleMapsAutocomplete: (input: string, sessionToken?: string) => {
    const params = new URLSearchParams({ input });
    if (sessionToken) params.set('sessionToken', sessionToken);
    return apiRequest<{
      predictions?: Array<{
        placeId: string;
        description: string;
        mainText: string;
        secondaryText: string;
      }>;
      configured?: boolean;
      upstreamStatus?: number;
    }>(`/api/admin/google-maps/autocomplete?${params.toString()}`);
  },

  googleMapsComputeRoute: (payload: {
    originPlaceId?: string;
    destinationPlaceId?: string;
    originAddress?: string;
    destinationAddress?: string;
    originLatLng?: { lat: number; lng: number } | null;
    destinationLatLng?: { lat: number; lng: number } | null;
  }) =>
    apiRequest<{
      configured: boolean;
      fallback?: boolean;
      distanceMeters?: number;
      durationSeconds?: number;
      source?: string;
      upstreamStatus?: number;
    }>('/api/admin/google-maps/route', { method: 'POST', body: payload }),

  getBookings: () =>
    apiRequest<{
      bookings: Record<string, unknown>[];
      count: number;
      source: string;
      projectHost: string;
    }>('/api/admin/bookings'),

  searchBookings: (q: string) =>
    apiRequest<{
      bookings: Record<string, unknown>[];
      matchedBy: string;
      projectHost: string;
    }>(`/api/admin/bookings/search?q=${encodeURIComponent(q)}`),

  upsertBooking: (payload: {
    rawRowId?: string | number | null;
    canonicalId: string;
    fields: Record<string, unknown>;
    insertCustomerAppRow?: Record<string, unknown>;
    insertLegacyRow?: Record<string, unknown>;
  }) =>
    apiRequest<{
      ok: boolean;
      operation: 'updated' | 'inserted';
      booking: Record<string, unknown> | null;
    }>('/api/admin/bookings', { method: 'POST', body: payload }),

  deleteBooking: (identifier: string) =>
    apiRequest<{ ok: boolean; deleted: boolean }>(
      `/api/admin/bookings/${encodeURIComponent(identifier)}`,
      { method: 'DELETE' }
    ),

  clearAllBookings: () =>
    apiRequest<{ ok: boolean; deletedCount: number }>(
      '/api/admin/bookings/clear-all',
      { method: 'POST' }
    ),
};

export function maskPhoneNumber(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 6) return '••••••••';
  const last4 = digits.slice(-4);
  return `+91 ••••••${last4}`;
}

export function maskEmailAddress(email: string): string {
  const [local, domain] = String(email || '').split('@');
  if (!domain) return '•••@•••';
  const visible = local.slice(0, 2);
  return `${visible}•••@${domain}`;
}
