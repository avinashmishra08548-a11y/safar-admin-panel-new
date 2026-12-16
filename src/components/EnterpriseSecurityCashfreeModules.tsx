import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Booking,
  OFFICIAL_COMPANY_NAME,
  OFFICIAL_EMAIL,
  OFFICIAL_GSTIN,
  OFFICIAL_HELPLINE,
  OFFICIAL_PROPRIETOR,
  OFFICIAL_REGISTERED_ADDRESS,
  OFFICIAL_SAC_CODE,
  formatINR,
} from '../types/safar';
import {
  ActiveSessionInfo,
  AdminNotification,
  AdminProfile,
  AdminRole,
  AuditLogEntry,
  CashfreeTransactionRecord,
  Permission,
  SecuritySettingsState,
  ServerIntegrationsStatus,
  adminApi,
  formatErrorMessage,
  maskPhoneNumber,
} from '../lib/adminApi';
import {
  ShieldCheck,
  KeyRound,
  CreditCard,
  Search,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Lock,
  UserPlus,
  Users,
  Bell,
  FileText,
  Download,
  Copy,
  Check,
  LogOut,
  Settings,
  Building2,
  Clock,
} from 'lucide-react';

/* ============================================================================
 * 1. MANDATORY FIRST-LOGIN PASSWORD ROTATION GATE
 * ========================================================================== */
export const ForcePasswordChangeModal: React.FC<{
  admin: AdminProfile;
  onPasswordChanged: (updatedAdmin: AdminProfile) => void;
  onLogout: () => void;
}> = ({ admin, onPasswordChanged, onLogout }) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await adminApi.changePassword(currentPassword, newPassword);
      onPasswordChanged(res.admin);
    } catch (err) {
      setError(formatErrorMessage(err, 'Password update failed.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F7FB] dark:bg-[#0B1220] flex items-center justify-center p-4">
      <div className="max-w-md w-full safar-card p-6 sm:p-8 space-y-5">
        <div className="space-y-1.5 pb-4 border-b border-[#E2E8F0] dark:border-slate-800">
          <div className="flex items-center gap-2 text-[#142B4A] dark:text-white">
            <Lock className="w-5 h-5 text-[#2463EB]" />
            <h1 className="text-lg font-bold font-display">
              Mandatory Initial Password Change
            </h1>
          </div>
          <p className="text-xs text-[#64748B] dark:text-slate-400">
            Account <span className="font-mono font-semibold">{admin.username}</span> requires a personal strong password before accessing SafarIndiaCabs Admin operations.
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1">
            <label className="block text-xs font-semibold text-[#172033] dark:text-slate-300">
              Current / Initial Password
            </label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2463EB]"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-[#172033] dark:text-slate-300">
              New Strong Password (10+ chars, upper, lower, number, symbol)
            </label>
            <input
              type="password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2463EB]"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-[#172033] dark:text-slate-300">
              Confirm New Password
            </label>
            <input
              type="password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2463EB]"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 bg-[#142B4A] hover:bg-[#1D3B63] disabled:opacity-50 text-white text-sm font-semibold rounded-lg cursor-pointer"
          >
            {loading ? 'Updating Password...' : 'Update Password & Enter Console'}
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="w-full py-2 text-xs font-medium text-[#64748B] hover:text-red-600 cursor-pointer"
          >
            Sign Out
          </button>
        </form>
      </div>
    </div>
  );
};

/* ============================================================================
 * 2. CASHFREE PAYMENT MANAGEMENT & SERVER-SIDE VERIFICATION MODULE
 * ========================================================================== */
export const CashfreePaymentsModule: React.FC<{
  bookings: Booking[];
  admin: AdminProfile;
  onTransactionsUpdated: (txs: CashfreeTransactionRecord[]) => void;
  onShowToast: (msg: string) => void;
}> = ({ bookings, admin, onTransactionsUpdated, onShowToast }) => {
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(false);
  const [webhookSecretConfigured, setWebhookSecretConfigured] = useState(false);
  const [webhookAuthSource, setWebhookAuthSource] = useState<
    'CUSTOM_WEBHOOK_SECRET' | 'CLIENT_SECRET' | 'UNCONFIGURED'
  >('UNCONFIGURED');
  const [environment, setEnvironment] = useState<'PRODUCTION' | 'SANDBOX'>('PRODUCTION');
  const [webhookPath, setWebhookPath] = useState('/api/webhooks/cashfree');
  const [transactions, setTransactions] = useState<CashfreeTransactionRecord[]>([]);

  const [orderIdInput, setOrderIdInput] = useState('');
  const [bookingIdInput, setBookingIdInput] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<
    'ALL' | 'SUCCESS' | 'PENDING' | 'FAILED' | 'REFUND'
  >('ALL');
  const [dateFilter, setDateFilter] = useState('');

  const canVerify = admin.permissions.includes('payments:verify');
  const canExport = admin.permissions.includes('reports:export');
  const canSeeFullPii = admin.permissions.includes('customers:read_full_pii');

  const fetchCashfreeData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.getCashfreeStatus();
      setConfigured(res.configured);
      setWebhookSecretConfigured(res.webhookSecretConfigured);
      setWebhookAuthSource(res.webhookAuthSource || (res.webhookSecretConfigured ? 'CLIENT_SECRET' : 'UNCONFIGURED'));
      setEnvironment(res.environment);
      setWebhookPath(res.webhookUrlPath);
      setTransactions(res.transactions);
      onTransactionsUpdated(res.transactions);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to load Cashfree status.');
    } finally {
      setLoading(false);
    }
  }, [onShowToast, onTransactionsUpdated]);

  useEffect(() => {
    void fetchCashfreeData();
  }, [fetchCashfreeData]);

  const handleVerifyOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyError(null);
    if (!orderIdInput.trim()) return;
    setVerifying(true);
    try {
      const res = await adminApi.verifyCashfreeOrder(
        orderIdInput.trim(),
        bookingIdInput.trim() || undefined
      );
      onShowToast(
        `Verified Cashfree Order ${res.transaction.cfOrderId}: ${res.transaction.paymentStatus} (${formatINR(res.transaction.amount)}).`
      );
      setOrderIdInput('');
      setBookingIdInput('');
      await fetchCashfreeData();
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setVerifying(false);
    }
  };

  // Combine verified Cashfree records and real Supabase booking advance/balance mappings
  const summary = useMemo(() => {
    const nonCancelled = bookings.filter((b) => b.status !== 'Cancelled');
    const grossBookingValue = nonCancelled.reduce((s, b) => s + (b.totalFare || 0), 0);
    const recordedAdvances = nonCancelled.reduce((s, b) => s + (b.advancePaid || 0), 0);
    const balanceReceivable = nonCancelled.reduce((s, b) => s + (b.balanceAmount || 0), 0);
    const verifiedSuccess = transactions.filter((t) => t.paymentStatus === 'SUCCESS');
    const verifiedAmount = verifiedSuccess.reduce((s, t) => s + (t.amount || 0), 0);
    const failedCount = transactions.filter(
      (t) => t.paymentStatus === 'FAILED' || t.paymentStatus === 'USER_DROPPED'
    ).length;
    const refundedAmount =
      transactions.reduce((s, t) => s + (t.refundAmount || 0), 0) +
      bookings.reduce((s, b) => s + (b.refundAmount || 0), 0);

    return {
      grossBookingValue,
      recordedAdvances,
      balanceReceivable,
      verifiedSuccessCount: verifiedSuccess.length,
      verifiedAmount,
      failedCount,
      refundedAmount,
    };
  }, [bookings, transactions]);

  const filteredTx = useMemo(() => {
    return transactions.filter((t) => {
      if (statusFilter === 'SUCCESS' && t.paymentStatus !== 'SUCCESS') return false;
      if (statusFilter === 'PENDING' && t.paymentStatus !== 'PENDING') return false;
      if (
        statusFilter === 'FAILED' &&
        t.paymentStatus !== 'FAILED' &&
        t.paymentStatus !== 'USER_DROPPED'
      ) {
        return false;
      }
      if (statusFilter === 'REFUND' && t.refundStatus === 'NONE') return false;
      if (dateFilter && !t.transactionDate.startsWith(dateFilter)) return false;
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return (
        t.cfOrderId.toLowerCase().includes(q) ||
        t.cfPaymentId.toLowerCase().includes(q) ||
        t.bookingId.toLowerCase().includes(q) ||
        t.customerName.toLowerCase().includes(q)
      );
    });
  }, [transactions, statusFilter, dateFilter, search]);

  const filteredBookingPayments = useMemo(() => {
    return bookings.filter((b) => {
      if (dateFilter && b.pickupDate !== dateFilter) return false;
      if (statusFilter === 'SUCCESS' && b.advancePaid <= 0) return false;
      if (statusFilter === 'PENDING' && b.balanceAmount <= 0) return false;
      if (statusFilter === 'REFUND' && !b.refundAmount) return false;
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return (
        b.bookingId.toLowerCase().includes(q) ||
        b.customerName.toLowerCase().includes(q) ||
        b.customerPhone.toLowerCase().includes(q)
      );
    });
  }, [bookings, dateFilter, statusFilter, search]);

  const handleExportVerifiedCsv = () => {
    if (!canExport) {
      onShowToast('Your role does not permit financial report exports.');
      return;
    }
    const headers = [
      'Booking ID',
      'Customer',
      'Pickup Date',
      'Gross Fare (INR)',
      'Advance Paid (INR)',
      'Balance Due (INR)',
      'Payment Mode',
      'Status',
    ];
    const rows = filteredBookingPayments.map((b) => [
      b.bookingId,
      b.customerName,
      b.pickupDate,
      b.totalFare,
      b.advancePaid,
      b.balanceAmount,
      b.paymentMode,
      b.status,
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `safarindiacabs-cashfree-payments-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    void adminApi.logAuditEvent({
      action: 'PAYMENT_REPORT_EXPORTED',
      category: 'EXPORT',
      recordRef: `${filteredBookingPayments.length}_rows`,
      details: `Exported Cashfree & booking payment ledger CSV (${filteredBookingPayments.length} rows).`,
    });
    onShowToast('Verified payment ledger exported to CSV.');
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#142B4A] dark:text-white font-display">
            Cashfree Payments & Reconciliation
          </h1>
          <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
            Server-side Cashfree PG order verification, HMAC-SHA256 webhook monitoring, and booking-to-payment mapping.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchCashfreeData()}
            className="px-3 py-2 text-xs font-medium text-[#172033] dark:text-slate-200 bg-white dark:bg-[#111A2E] border border-[#E2E8F0] dark:border-slate-800 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          {canExport && (
            <button
              type="button"
              onClick={handleExportVerifiedCsv}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-[#142B4A] hover:bg-[#1D3B63] rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Ledger CSV</span>
            </button>
          )}
        </div>
      </div>

      {/* Server Integration Status Notice (Honest, Zero Exposed Secrets) */}
      <div className="safar-card p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1 text-xs">
          <div className="flex flex-wrap items-center gap-2 font-semibold text-[#172033] dark:text-white">
            <CreditCard className="w-4 h-4 text-[#2463EB]" />
            <span>Cashfree Gateway Mode: {environment}</span>
            <span aria-hidden="true" className="text-slate-400">·</span>
            <span className={configured ? 'text-[#0F9D91]' : 'text-amber-600'}>
              {configured
                ? 'Server API Credentials Configured'
                : 'ACTION REQUIRED: Set CASHFREE_APP_ID & CASHFREE_SECRET_KEY in server env'}
            </span>
          </div>
          <p className="text-[#64748B] dark:text-slate-400">
            Webhook Endpoint: <code className="font-mono text-[#172033] dark:text-slate-200">{webhookPath}</code>{' '}
            (
            {webhookSecretConfigured
              ? webhookAuthSource === 'CUSTOM_WEBHOOK_SECRET'
                ? 'HMAC-SHA256 Active via CASHFREE_WEBHOOK_SECRET'
                : 'HMAC-SHA256 Active via CASHFREE_SECRET_KEY (Cashfree PG Default)'
              : 'Set CASHFREE_SECRET_KEY in server env — Cashfree PG signs webhooks using your API Client Secret automatically'}
            ). Secret keys are never sent to the browser.
          </p>
        </div>

        {/* Server-side Order Verification Form */}
        {canVerify && (
          <form onSubmit={handleVerifyOrder} className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              type="text"
              value={orderIdInput}
              onChange={(e) => setOrderIdInput(e.target.value)}
              placeholder="Cashfree Order ID"
              className="px-3 py-1.5 text-xs font-mono bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2463EB]"
            />
            <input
              type="text"
              value={bookingIdInput}
              onChange={(e) => setBookingIdInput(e.target.value)}
              placeholder="Booking ID (e.g. SIC2627)"
              className="px-3 py-1.5 text-xs font-mono w-40 bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2463EB]"
            />
            <button
              type="submit"
              disabled={verifying || !orderIdInput.trim()}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#2463EB] hover:bg-[#1D4ED8] disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
            >
              {verifying ? 'Verifying...' : 'Verify on Server'}
            </button>
          </form>
        )}
      </div>

      {verifyError && (
        <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
          <span>{verifyError}</span>
        </div>
      )}

      {/* Financial Reconciliation KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="safar-card p-4 space-y-1">
          <div className="text-xs text-[#64748B] dark:text-slate-400">Gross Booking Value</div>
          <div className="text-xl font-bold font-mono tabular-nums text-[#142B4A] dark:text-white">
            {formatINR(summary.grossBookingValue)}
          </div>
          <div className="text-[11px] text-[#64748B]">All non-cancelled rides</div>
        </div>
        <div className="safar-card p-4 space-y-1">
          <div className="text-xs text-[#64748B] dark:text-slate-400">Verified Cashfree Collected</div>
          <div className="text-xl font-bold font-mono tabular-nums text-[#0F9D91]">
            {formatINR(summary.verifiedAmount)}
          </div>
          <div className="text-[11px] text-[#64748B]">
            {summary.verifiedSuccessCount} server-verified transaction(s)
          </div>
        </div>
        <div className="safar-card p-4 space-y-1">
          <div className="text-xs text-[#64748B] dark:text-slate-400">Booking Advances Recorded</div>
          <div className="text-xl font-bold font-mono tabular-nums text-[#2463EB]">
            {formatINR(summary.recordedAdvances)}
          </div>
          <div className="text-[11px] text-[#64748B]">
            Pending balance: {formatINR(summary.balanceReceivable)}
          </div>
        </div>
        <div className="safar-card p-4 space-y-1">
          <div className="text-xs text-[#64748B] dark:text-slate-400">Failed / Refunded</div>
          <div className="text-xl font-bold font-mono tabular-nums text-red-600">
            {formatINR(summary.refundedAmount)}
          </div>
          <div className="text-[11px] text-[#64748B]">
            {summary.failedCount} failed Cashfree attempt(s)
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="safar-card p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Cashfree Order ID, Payment Ref, Booking ID, or Customer..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2463EB]"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs font-mono bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg"
          />
          <div className="flex items-center gap-1 p-1 bg-[#F5F7FB] dark:bg-slate-900 rounded-lg border border-[#E2E8F0] dark:border-slate-800">
            {(['ALL', 'SUCCESS', 'PENDING', 'FAILED', 'REFUND'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  statusFilter === tab
                    ? 'bg-[#142B4A] text-white'
                    : 'text-[#64748B] hover:text-[#172033] dark:hover:text-white'
                }`}
              >
                {tab === 'ALL' ? 'All' : tab.charAt(0) + tab.slice(1).toLowerCase()}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Table 1: Server-Verified Cashfree Webhook & API Transactions */}
      <div className="safar-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-bold text-[#142B4A] dark:text-white font-display">
            Verified Cashfree Gateway Transactions ({filteredTx.length})
          </h2>
          <span className="text-xs text-[#64748B]">Deduplicated server records only</span>
        </div>

        {filteredTx.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#64748B] dark:text-slate-400 space-y-1">
            <p className="font-medium text-[#172033] dark:text-slate-200">
              No server-verified Cashfree transactions recorded yet.
            </p>
            <p>
              Real transactions appear here automatically when Cashfree webhooks arrive at{' '}
              <code className="font-mono">/api/webhooks/cashfree</code> or when you verify an Order ID above. No synthetic or fake transactions are generated.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-[#F5F7FB] dark:bg-slate-900/60 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B]">
                  <th className="py-2.5 px-4 text-left font-semibold">Cashfree Order / Ref</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Booking ID</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Customer</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Amount</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Status & Source</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Refund</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                {filteredTx.map((tx) => (
                  <tr key={tx.id} className="hover:bg-[#F5F7FB]/60 dark:hover:bg-slate-800/30">
                    <td className="py-3 px-4 font-mono">
                      <div className="font-semibold text-[#172033] dark:text-white">{tx.cfOrderId}</div>
                      <div className="text-[11px] text-[#64748B]">Ref: {tx.cfPaymentId}</div>
                    </td>
                    <td className="py-3 px-4 font-mono font-semibold text-[#2463EB]">{tx.bookingId}</td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#172033] dark:text-slate-200">{tx.customerName}</div>
                      {tx.customerPhone && (
                        <div className="font-mono text-[11px] text-[#64748B]">
                          {canSeeFullPii ? tx.customerPhone : maskPhoneNumber(tx.customerPhone)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                      {tx.currency} {tx.amount.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-4">
                      <div
                        className={`font-semibold ${
                          tx.paymentStatus === 'SUCCESS'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : tx.paymentStatus === 'FAILED'
                              ? 'text-red-600'
                              : 'text-amber-600'
                        }`}
                      >
                        {tx.paymentStatus}
                      </div>
                      <div className="text-[11px] text-[#64748B]">{tx.verificationSource}</div>
                    </td>
                    <td className="py-3 px-4 font-mono">
                      {tx.refundStatus === 'NONE'
                        ? 'None'
                        : `${tx.refundStatus} (${formatINR(tx.refundAmount)})`}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-[#64748B]">
                      {tx.transactionDate.slice(0, 16).replace('T', ' ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Table 2: Booking-to-Payment Mapping from Live Supabase Bookings */}
      <div className="safar-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-bold text-[#142B4A] dark:text-white font-display">
            Booking Payment Ledger ({filteredBookingPayments.length})
          </h2>
          <span className="text-xs text-[#64748B]">Live mapping to Supabase bookings</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-[#F5F7FB] dark:bg-slate-900/60 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B]">
                <th className="py-2.5 px-4 text-left font-semibold">Booking ID</th>
                <th className="py-2.5 px-4 text-left font-semibold">Customer</th>
                <th className="py-2.5 px-4 text-left font-semibold">Journey</th>
                <th className="py-2.5 px-4 text-right font-semibold">Total Fare</th>
                <th className="py-2.5 px-4 text-right font-semibold">Advance Paid</th>
                <th className="py-2.5 px-4 text-right font-semibold">Balance Due</th>
                <th className="py-2.5 px-4 text-left font-semibold">Payment State</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
              {filteredBookingPayments.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-[#64748B]">
                    No bookings match the selected payment filter.
                  </td>
                </tr>
              ) : (
                filteredBookingPayments.map((b) => (
                  <tr key={b.bookingId} className="hover:bg-[#F5F7FB]/60 dark:hover:bg-slate-800/30">
                    <td className="py-3 px-4 font-mono font-bold text-[#142B4A] dark:text-white">
                      {b.bookingId}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#172033] dark:text-slate-200">
                        {b.customerName}
                      </div>
                      <div className="font-mono text-[11px] text-[#64748B]">
                        {canSeeFullPii ? b.customerPhone : maskPhoneNumber(b.customerPhone)}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-[#64748B] dark:text-slate-300">
                      <div>
                        {b.pickupCity} → {b.dropCity}
                      </div>
                      <div className="font-mono text-[11px]">{b.pickupDate}</div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                      {formatINR(b.totalFare)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#0F9D91]">
                      {formatINR(b.advancePaid)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-amber-700 dark:text-amber-400">
                      {formatINR(b.balanceAmount)}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-semibold ${
                          b.status === 'Cancelled'
                            ? 'text-red-600'
                            : b.balanceAmount === 0
                              ? 'text-[#0F9D91]'
                              : 'text-[#2463EB]'
                        }`}
                      >
                        {b.status === 'Cancelled'
                          ? 'Cancelled'
                          : b.balanceAmount === 0
                            ? 'Settled in Full'
                            : b.paymentMode}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
};

/* ============================================================================
 * 3. OWNER-ONLY ADMIN USERS & ROLE-BASED ACCESS CONTROL (RBAC) MODULE
 * ========================================================================== */
const ROLE_LABELS: Record<AdminRole, string> = {
  OWNER: 'Owner (Full Control)',
  ADMIN: 'Admin (Operations)',
  BOOKING_MANAGER: 'Booking Manager',
  FINANCE_MANAGER: 'Finance Manager',
  SUPPORT_STAFF: 'Support Staff',
};

export const AdminUsersAndRolesModule: React.FC<{
  currentAdmin: AdminProfile;
  onShowToast: (msg: string) => void;
}> = ({ currentAdmin, onShowToast }) => {
  const [users, setUsers] = useState<AdminProfile[]>([]);
  const [roleMatrix, setRoleMatrix] = useState<Record<AdminRole, Permission[]> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // New Admin Form (OWNER only)
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<AdminRole>('BOOKING_MANAGER');
  const [tempPassword, setTempPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const isOwner = currentAdmin.role === 'OWNER';

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getUsers();
      setUsers(res.users);
      setRoleMatrix(res.roleMatrix);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch administrator accounts.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await adminApi.createUser({
        username: username.trim(),
        email: email.trim(),
        fullName: fullName.trim(),
        role,
        temporaryPassword: tempPassword,
      });
      setUsername('');
      setEmail('');
      setFullName('');
      setTempPassword('');
      onShowToast(`Authorized new ${role} account (${username.trim()}). Password change required on first login.`);
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create administrator.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (target: AdminProfile) => {
    try {
      await adminApi.updateUser(target.id, { active: !target.active });
      onShowToast(
        target.active
          ? `Revoked console access for ${target.username} and terminated active sessions.`
          : `Restored access for ${target.username}.`
      );
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleChangeRole = async (target: AdminProfile, nextRole: AdminRole) => {
    try {
      await adminApi.updateUser(target.id, { role: nextRole });
      onShowToast(`Updated ${target.username} role to ${nextRole}.`);
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Role update failed.');
    }
  };

  if (!isOwner) {
    return (
      <section className="safar-card p-8 text-center space-y-2">
        <Lock className="w-6 h-6 text-[#142B4A] dark:text-slate-300 mx-auto" />
        <h1 className="text-base font-bold text-[#142B4A] dark:text-white">
          Owner Authorization Required
        </h1>
        <p className="text-xs text-[#64748B] dark:text-slate-400">
          Only the verified OWNER role may view, provision, modify, or revoke administrator accounts.
        </p>
      </section>
    );
  }

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[#142B4A] dark:text-white font-display">
          Admin Users & Role-Based Permissions
        </h1>
        <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
          Server-enforced RBAC. Only the Owner can authorize new staff accounts, assign roles, or revoke access.
        </p>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Authorized Users Table */}
        <div className="lg:col-span-7 safar-card overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#142B4A] dark:text-white font-display inline-flex items-center gap-2">
              <Users className="w-4 h-4 text-[#2463EB]" />
              <span>Authorized Administrators ({users.length})</span>
            </h2>
            {loading && <span className="text-xs text-[#64748B]">Loading...</span>}
          </div>

          <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
            {users.map((u) => (
              <div
                key={u.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-0.5 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[#172033] dark:text-white text-sm">
                      {u.fullName}
                    </span>
                    <span className="font-mono text-[#64748B]">@{u.username}</span>
                    {u.twoFactorEnabled && (
                      <span className="text-[11px] font-semibold text-[#0F9D91]">2FA Active</span>
                    )}
                  </div>
                  <div className="text-[#64748B]">
                    {u.email} · {u.active ? 'Active' : 'Revoked'}
                    {u.lastLoginAt ? ` · Last login ${u.lastLoginAt.slice(0, 16).replace('T', ' ')}` : ' · Never signed in'}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <select
                    value={u.role}
                    disabled={u.id === currentAdmin.id}
                    onChange={(e) => void handleChangeRole(u, e.target.value as AdminRole)}
                    className="px-2.5 py-1.5 text-xs bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-md disabled:opacity-60"
                  >
                    {(Object.keys(ROLE_LABELS) as AdminRole[]).map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>

                  {u.id !== currentAdmin.id && (
                    <button
                      type="button"
                      onClick={() => void handleToggleActive(u)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                        u.active
                          ? 'bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-950/50 dark:text-red-300'
                          : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                      }`}
                    >
                      {u.active ? 'Revoke' : 'Restore'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Provision New Administrator Form */}
        <div className="lg:col-span-5 safar-card p-5 space-y-4">
          <div className="pb-3 border-b border-[#E2E8F0] dark:border-slate-800">
            <h2 className="text-sm font-bold text-[#142B4A] dark:text-white font-display inline-flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[#0F9D91]" />
              <span>Authorize New Administrator</span>
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              New accounts must change their temporary password upon first login.
            </p>
          </div>

          <form onSubmit={handleCreateAdmin} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block font-semibold">Login Username</label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="dispatch_lead"
                  className="w-full px-3 py-2 bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="space-y-1">
                <label className="block font-semibold">Full Name</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Staff Name"
                  className="w-full px-3 py-2 bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block font-semibold">Email Address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="staff@safarindiacabs.com"
                className="w-full px-3 py-2 bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg"
              />
            </div>

            <div className="space-y-1">
              <label className="block font-semibold">Assigned Role</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as AdminRole)}
                className="w-full px-3 py-2 bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg"
              >
                {(Object.keys(ROLE_LABELS) as AdminRole[]).map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="block font-semibold">
                Temporary Initial Password (10+ chars, mixed case, number, symbol)
              </label>
              <input
                type="password"
                required
                value={tempPassword}
                onChange={(e) => setTempPassword(e.target.value)}
                placeholder="Temporary strong password"
                className="w-full px-3 py-2 bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 bg-[#142B4A] hover:bg-[#1D3B63] disabled:opacity-50 text-white font-semibold rounded-lg cursor-pointer"
            >
              {submitting ? 'Creating Account...' : 'Create Authorized Account'}
            </button>
          </form>
        </div>
      </div>

      {/* Server-Enforced RBAC Permission Matrix */}
      {roleMatrix && (
        <div className="safar-card p-5 space-y-3">
          <h2 className="text-sm font-bold text-[#142B4A] dark:text-white font-display">
            Server-Enforced Role Permissions Matrix
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3 text-xs">
            {(Object.keys(ROLE_LABELS) as AdminRole[]).map((r) => (
              <div
                key={r}
                className="p-3 rounded-lg bg-[#F5F7FB] dark:bg-slate-900/70 border border-[#E2E8F0] dark:border-slate-800 space-y-2"
              >
                <div className="font-bold text-[#142B4A] dark:text-white">{r}</div>
                <div className="text-[11px] text-[#64748B] font-mono leading-relaxed">
                  {roleMatrix[r].join(', ')}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};

/* ============================================================================
 * 4. SECURITY & ACTIVITY LOGS MODULE (TAMPER-RESISTANT AUDIT TRAIL)
 * ========================================================================== */
export const SecurityAuditLogsModule: React.FC<{
  onShowToast: (msg: string) => void;
}> = ({ onShowToast }) => {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [category, setCategory] = useState('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.getAuditLogs(category, 150);
      setLogs(res.logs);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to load audit logs.');
    } finally {
      setLoading(false);
    }
  }, [category, onShowToast]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (l) =>
        l.action.toLowerCase().includes(q) ||
        l.actorUsername.toLowerCase().includes(q) ||
        l.recordRef.toLowerCase().includes(q) ||
        l.details.toLowerCase().includes(q)
    );
  }, [logs, search]);

  return (
    <section className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#142B4A] dark:text-white font-display">
            Security & Activity Logs
          </h1>
          <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
            Append-only server audit trail for logins, failed attempts, booking updates, Cashfree verifications, fare edits, and permission changes. Passwords and tokens are never logged.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadLogs()}
          className="px-3.5 py-2 text-xs font-medium text-[#172033] dark:text-slate-200 bg-white dark:bg-[#111A2E] border border-[#E2E8F0] dark:border-slate-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Logs</span>
        </button>
      </div>

      <div className="safar-card p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by action, admin username, booking ID, or details..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F5F7FB] dark:bg-slate-900 rounded-lg border border-[#E2E8F0] dark:border-slate-800">
          {['ALL', 'AUTH', 'SECURITY', 'BOOKING', 'PAYMENT', 'FARE', 'ADMIN', 'EXPORT'].map(
            (cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  category === cat
                    ? 'bg-[#142B4A] text-white'
                    : 'text-[#64748B] hover:text-[#172033] dark:hover:text-white'
                }`}
              >
                {cat}
              </button>
            )
          )}
        </div>
      </div>

      <div className="safar-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-[#F5F7FB] dark:bg-slate-900/60 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B]">
                <th className="py-2.5 px-4 text-left font-semibold">Timestamp (UTC)</th>
                <th className="py-2.5 px-4 text-left font-semibold">Actor</th>
                <th className="py-2.5 px-4 text-left font-semibold">Action & Category</th>
                <th className="py-2.5 px-4 text-left font-semibold">Reference</th>
                <th className="py-2.5 px-4 text-left font-semibold">Result</th>
                <th className="py-2.5 px-4 text-left font-semibold">Details & IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[#64748B]">
                    No audit records found for this filter.
                  </td>
                </tr>
              ) : (
                filtered.map((log) => (
                  <tr key={log.id} className="hover:bg-[#F5F7FB]/60 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 px-4 font-mono text-[11px] text-[#64748B] whitespace-nowrap">
                      {log.timestamp.slice(0, 19).replace('T', ' ')}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-[#172033] dark:text-white">
                        {log.actorUsername}
                      </div>
                      <div className="text-[11px] text-[#64748B]">{log.actorRole}</div>
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-mono font-semibold text-[#142B4A] dark:text-blue-300">
                        {log.action}
                      </div>
                      <div className="text-[11px] text-[#64748B]">{log.category}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#172033] dark:text-slate-300">
                      {log.recordRef}
                    </td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`font-semibold ${
                          log.result === 'SUCCESS'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : log.result === 'DENIED'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-red-600'
                        }`}
                      >
                        {log.result}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-[#64748B] dark:text-slate-300 max-w-md">
                      <div>{log.details}</div>
                      <div className="font-mono text-[10px] text-slate-400 mt-0.5">
                        IP: {log.ip}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
};

/* ============================================================================
 * 5. REAL EVENT-DRIVEN NOTIFICATIONS & ALERTS CENTER
 * ========================================================================== */
export const NotificationsCenterModule: React.FC<{
  bookings: Booking[];
  notifications: AdminNotification[];
  onRefreshNotifications: () => Promise<void>;
  onSwitchModule: (module: string) => void;
}> = ({ bookings, notifications, onRefreshNotifications, onSwitchModule }) => {
  const unassigned = bookings.filter(
    (b) => b.status !== 'Completed' && b.status !== 'Cancelled' && !b.driverName
  );
  const pendingBalance = bookings.filter(
    (b) => b.status !== 'Cancelled' && b.balanceAmount > 0
  );

  const handleMarkRead = async (id?: string) => {
    await adminApi.markNotificationRead(id ? { id } : { markAll: true });
    await onRefreshNotifications();
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#142B4A] dark:text-white font-display">
            Notifications & Operational Alerts
          </h1>
          <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
            Real alerts generated from live bookings, payment verifications, and server security events.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleMarkRead()}
          className="px-3.5 py-2 text-xs font-semibold text-[#172033] dark:text-slate-200 bg-white dark:bg-[#111A2E] border border-[#E2E8F0] dark:border-slate-800 rounded-lg hover:bg-slate-50 cursor-pointer"
        >
          Mark All Read
        </button>
      </div>

      {/* Live Operational Action Alerts Derived from Real Bookings */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="safar-card p-4 flex items-center justify-between">
          <div className="space-y-0.5">
            <div className="text-xs font-semibold text-[#172033] dark:text-white">
              Rides Awaiting Chauffeur Assignment
            </div>
            <div className="text-xs text-[#64748B]">
              {unassigned.length} active booking(s) need driver dispatch
            </div>
          </div>
          <button
            type="button"
            onClick={() => onSwitchModule('control-room')}
            className="px-3 py-1.5 text-xs font-semibold text-white bg-[#2463EB] rounded-lg cursor-pointer"
          >
            Dispatch ({unassigned.length})
          </button>
        </div>

        <div className="safar-card p-4 flex items-center justify-between">
          <div className="space-y-0.5">
            <div className="text-xs font-semibold text-[#172033] dark:text-white">
              Bookings With Pending Balance
            </div>
            <div className="text-xs text-[#64748B]">
              {pendingBalance.length} booking(s) awaiting balance settlement
            </div>
          </div>
          <button
            type="button"
            onClick={() => onSwitchModule('cashfree-payments')}
            className="px-3 py-1.5 text-xs font-semibold text-[#142B4A] dark:text-white bg-[#F5F7FB] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-lg cursor-pointer"
          >
            View Payments ({pendingBalance.length})
          </button>
        </div>
      </div>

      {/* Server Event Notification History */}
      <div className="safar-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-bold text-[#142B4A] dark:text-white font-display inline-flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#2463EB]" />
            <span>System & Security Alert History ({notifications.length})</span>
          </h2>
        </div>

        {notifications.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#64748B]">
            No system or security notifications recorded yet. Real alerts will appear here when bookings, Cashfree webhooks, or security events occur.
          </div>
        ) : (
          <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
            {notifications.map((n) => (
              <div
                key={n.id}
                className={`p-4 flex items-start justify-between gap-4 ${
                  n.read ? 'opacity-75' : 'bg-[#F5F7FB]/70 dark:bg-slate-800/30'
                }`}
              >
                <div className="space-y-1 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[#172033] dark:text-white">
                      {n.title}
                    </span>
                    <span aria-hidden="true" className="text-slate-400">·</span>
                    <span
                      className={`font-semibold ${
                        n.priority === 'HIGH'
                          ? 'text-red-600'
                          : n.priority === 'MEDIUM'
                            ? 'text-amber-600'
                            : 'text-[#64748B]'
                      }`}
                    >
                      {n.priority} Priority
                    </span>
                    <span aria-hidden="true" className="text-slate-400">·</span>
                    <span className="font-mono text-[#64748B]">
                      {n.timestamp.slice(0, 19).replace('T', ' ')}
                    </span>
                  </div>
                  <p className="text-[#64748B] dark:text-slate-300">{n.message}</p>
                </div>

                {!n.read && (
                  <button
                    type="button"
                    onClick={() => void handleMarkRead(n.id)}
                    className="px-2.5 py-1 text-xs font-medium text-[#2463EB] hover:underline shrink-0 cursor-pointer"
                  >
                    Mark Read
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};

/* ============================================================================
 * 6. ENTERPRISE SETTINGS, PASSWORD CHANGE, 2FA (TOTP) & SESSIONS MODULE
 * ========================================================================== */
export const EnterpriseSettingsModule: React.FC<{
  admin: AdminProfile;
  activeSessions: ActiveSessionInfo[];
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onAdminUpdated: (updated: AdminProfile) => void;
  onRefreshSession: () => Promise<void>;
  onShowToast: (msg: string) => void;
}> = ({
  admin,
  activeSessions,
  darkMode,
  onToggleDarkMode,
  onAdminUpdated,
  onRefreshSession,
  onShowToast,
}) => {
  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);

  // 2FA TOTP Setup state
  const [twoFaDraft, setTwoFaDraft] = useState<{
    secret: string;
    otpauthUri: string;
    recoveryCodes: string[];
  } | null>(null);
  const [totpVerifyCode, setTotpVerifyCode] = useState('');
  const [disable2faPassword, setDisable2faPassword] = useState('');
  const [twoFaBusy, setTwoFaBusy] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Security Policy state (OWNER)
  const [secSettings, setSecSettings] = useState<SecuritySettingsState | null>(null);
  const [integrations, setIntegrations] = useState<ServerIntegrationsStatus | null>(null);

  useEffect(() => {
    if (admin.permissions.includes('settings:read')) {
      adminApi
        .getSecuritySettings()
        .then((res) => {
          setSecSettings(res.settings);
          setIntegrations(res.integrations);
        })
        .catch(() => {});
    }
  }, [admin.permissions]);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      onShowToast('New passwords do not match.');
      return;
    }
    setPwBusy(true);
    try {
      const res = await adminApi.changePassword(currentPassword, newPassword);
      onAdminUpdated(res.admin);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onShowToast('Password updated and other sessions revoked.');
      await onRefreshSession();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Password change failed.');
    } finally {
      setPwBusy(false);
    }
  };

  const handleStart2fa = async () => {
    setTwoFaBusy(true);
    try {
      const draft = await adminApi.setup2fa();
      setTwoFaDraft(draft);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to start 2FA setup.');
    } finally {
      setTwoFaBusy(false);
    }
  };

  const handleConfirm2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    setTwoFaBusy(true);
    try {
      const res = await adminApi.enable2fa(totpVerifyCode.trim());
      onAdminUpdated(res.admin);
      setTwoFaDraft(null);
      setTotpVerifyCode('');
      onShowToast('Two-Factor Authentication (TOTP) enabled successfully.');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : '2FA verification failed.');
    } finally {
      setTwoFaBusy(false);
    }
  };

  const handleDisable2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    setTwoFaBusy(true);
    try {
      const res = await adminApi.disable2fa(disable2faPassword);
      onAdminUpdated(res.admin);
      setDisable2faPassword('');
      onShowToast('Two-Factor Authentication disabled.');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to disable 2FA.');
    } finally {
      setTwoFaBusy(false);
    }
  };

  const handleSaveSecurityPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!secSettings) return;
    try {
      const res = await adminApi.updateSecuritySettings(secSettings);
      setSecSettings(res.settings);
      onShowToast('Global security policy saved.');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to update policy.');
    }
  };

  const handleRevokeOtherSessions = async () => {
    try {
      const res = await adminApi.logoutOtherSessions();
      onShowToast(`Revoked ${res.revokedCount} other active session(s).`);
      await onRefreshSession();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to revoke sessions.');
    }
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#142B4A] dark:text-white font-display">
            Admin Settings, Security & Business Profile
          </h1>
          <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
            Manage account password, Authenticator 2FA, active sessions, theme preference, and company details.
          </p>
        </div>

        <button
          type="button"
          onClick={onToggleDarkMode}
          className="px-3.5 py-2 text-xs font-semibold text-[#172033] dark:text-slate-200 bg-white dark:bg-[#111A2E] border border-[#E2E8F0] dark:border-slate-800 rounded-lg cursor-pointer"
        >
          Switch to {darkMode ? 'Light' : 'Dark'} Theme
        </button>
      </div>

      {/* Business Profile & Server Secrets Readiness */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="safar-card p-5 space-y-3 text-xs">
          <div className="flex items-center gap-2 pb-2 border-b border-[#E2E8F0] dark:border-slate-800">
            <Building2 className="w-4 h-4 text-[#2463EB]" />
            <h2 className="text-sm font-bold text-[#142B4A] dark:text-white font-display">
              Business Profile & GST Identity
            </h2>
          </div>
          <div className="grid grid-cols-2 gap-y-2 gap-x-4">
            <div className="text-[#64748B]">Company Name</div>
            <div className="font-semibold text-[#172033] dark:text-white">{OFFICIAL_COMPANY_NAME}</div>
            <div className="text-[#64748B]">Proprietor</div>
            <div className="font-semibold text-[#172033] dark:text-white">{OFFICIAL_PROPRIETOR}</div>
            <div className="text-[#64748B]">GSTIN / SAC</div>
            <div className="font-mono font-semibold text-[#142B4A] dark:text-blue-300">
              {OFFICIAL_GSTIN} · {OFFICIAL_SAC_CODE}
            </div>
            <div className="text-[#64748B]">Helpline / WhatsApp</div>
            <div className="font-mono">{OFFICIAL_HELPLINE}</div>
            <div className="text-[#64748B]">Official Email</div>
            <div className="font-mono">{OFFICIAL_EMAIL}</div>
            <div className="text-[#64748B]">Registered Office</div>
            <div>{OFFICIAL_REGISTERED_ADDRESS}</div>
          </div>
        </div>

        <div className="safar-card p-5 space-y-3 text-xs">
          <div className="flex items-center gap-2 pb-2 border-b border-[#E2E8F0] dark:border-slate-800">
            <ShieldCheck className="w-4 h-4 text-[#0F9D91]" />
            <h2 className="text-sm font-bold text-[#142B4A] dark:text-white font-display">
              Server Environment Secret Status (Read-Only)
            </h2>
          </div>
          <p className="text-[#64748B]">
            Private API credentials are never readable from the admin UI. Configure these in your server host environment variables:
          </p>
          <div className="space-y-2 font-mono">
            <div className="flex items-center justify-between py-1.5 border-b border-[#E2E8F0] dark:border-slate-800">
              <span>CASHFREE_APP_ID + SECRET_KEY</span>
              <span className={integrations?.cashfreeApiConfigured ? 'text-[#0F9D91] font-semibold' : 'text-amber-600 font-semibold'}>
                {integrations?.cashfreeApiConfigured ? 'Configured' : 'Action Required'}
              </span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-[#E2E8F0] dark:border-slate-800">
              <span>CASHFREE WEBHOOK VERIFICATION</span>
              <span className={integrations?.cashfreeWebhookConfigured ? 'text-[#0F9D91] font-semibold' : 'text-amber-600 font-semibold'}>
                {integrations?.cashfreeWebhookConfigured
                  ? integrations?.cashfreeWebhookSource === 'CUSTOM_WEBHOOK_SECRET'
                    ? 'Active (Custom Webhook Secret)'
                    : 'Active (via CASHFREE_SECRET_KEY)'
                  : 'Uses CASHFREE_SECRET_KEY'}
              </span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-[#E2E8F0] dark:border-slate-800">
              <span>GOOGLE_MAPS_API_KEY (Places &amp; Routes Proxy)</span>
              <span className={integrations?.googleMapsConfigured ? 'text-[#0F9D91] font-semibold' : 'text-[#64748B]'}>
                {integrations?.googleMapsConfigured ? 'Configured' : 'Set in Server Env (Matrix Fallback Active)'}
              </span>
            </div>
            <div className="flex items-center justify-between py-1.5">
              <span>SUPABASE WHATSAPP EDGE SECRETS</span>
              <span className="text-[#0F9D91] font-semibold">Managed in Supabase Vault</span>
            </div>
          </div>
        </div>
      </div>

      {/* Password Rotation & 2FA TOTP Setup */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Change Password */}
        <div className="safar-card p-5 space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-[#E2E8F0] dark:border-slate-800">
            <Lock className="w-4 h-4 text-[#2463EB]" />
            <h2 className="text-sm font-bold text-[#142B4A] dark:text-white font-display">
              Change Administrator Password
            </h2>
          </div>

          <form onSubmit={handlePasswordSubmit} className="space-y-3 text-xs">
            <div className="space-y-1">
              <label className="block font-semibold">Current Password</label>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full px-3 py-2 bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg"
              />
            </div>
            <div className="space-y-1">
              <label className="block font-semibold">New Password (10+ chars, upper/lower/num/symbol)</label>
              <input
                type="password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3 py-2 bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg"
              />
            </div>
            <div className="space-y-1">
              <label className="block font-semibold">Confirm New Password</label>
              <input
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3 py-2 bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg"
              />
            </div>
            <button
              type="submit"
              disabled={pwBusy}
              className="px-4 py-2 bg-[#142B4A] hover:bg-[#1D3B63] disabled:opacity-50 text-white font-semibold rounded-lg cursor-pointer"
            >
              {pwBusy ? 'Updating...' : 'Update Password'}
            </button>
          </form>
        </div>

        {/* Two-Factor Authentication (TOTP) */}
        <div className="safar-card p-5 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-[#E2E8F0] dark:border-slate-800">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#0F9D91]" />
              <h2 className="text-sm font-bold text-[#142B4A] dark:text-white font-display">
                Two-Factor Authentication (TOTP)
              </h2>
            </div>
            <span
              className={`text-xs font-semibold ${
                admin.twoFactorEnabled ? 'text-[#0F9D91]' : 'text-[#64748B]'
              }`}
            >
              {admin.twoFactorEnabled ? 'Enabled' : 'Disabled'}
            </span>
          </div>

          {admin.twoFactorEnabled ? (
            <form onSubmit={handleDisable2fa} className="space-y-3 text-xs">
              <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Your account is protected with Authenticator App 2FA.</span>
              </div>
              <div className="space-y-1">
                <label className="block font-semibold">Enter Password to Disable 2FA</label>
                <input
                  type="password"
                  required
                  value={disable2faPassword}
                  onChange={(e) => setDisable2faPassword(e.target.value)}
                  className="w-full px-3 py-2 bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={twoFaBusy}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-lg cursor-pointer"
              >
                Disable 2FA
              </button>
            </form>
          ) : twoFaDraft ? (
            <form onSubmit={handleConfirm2fa} className="space-y-3 text-xs">
              <p className="text-[#64748B]">
                Add this secret key in Google Authenticator, Authy, or Microsoft Authenticator (Time-based, 6 digits, 30s):
              </p>
              <div className="p-3 rounded-lg bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 flex items-center justify-between gap-2">
                <code className="font-mono font-bold text-[#142B4A] dark:text-white break-all">
                  {twoFaDraft.secret}
                </code>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(twoFaDraft.secret);
                    setCopiedSecret(true);
                    setTimeout(() => setCopiedSecret(false), 2000);
                  }}
                  className="px-2 py-1 rounded bg-white dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  {copiedSecret ? <Check className="w-3.5 h-3.5 text-[#0F9D91]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedSecret ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 space-y-1">
                <div className="font-semibold text-amber-900 dark:text-amber-200">
                  Save these 6 one-time recovery codes securely (shown once):
                </div>
                <div className="grid grid-cols-2 gap-1 font-mono text-[11px] text-amber-950 dark:text-amber-100">
                  {twoFaDraft.recoveryCodes.map((c) => (
                    <span key={c}>{c}</span>
                  ))}
                </div>
              </div>
              <div className="space-y-1">
                <label className="block font-semibold">Enter 6-Digit Code to Activate 2FA</label>
                <input
                  type="text"
                  required
                  value={totpVerifyCode}
                  onChange={(e) => setTotpVerifyCode(e.target.value)}
                  placeholder="123456"
                  className="w-full px-3 py-2 font-mono tracking-widest bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={twoFaBusy}
                  className="px-4 py-2 bg-[#0F9D91] hover:bg-[#0D8A80] text-white font-semibold rounded-lg cursor-pointer"
                >
                  Verify & Activate 2FA
                </button>
                <button
                  type="button"
                  onClick={() => setTwoFaDraft(null)}
                  className="px-3 py-2 text-[#64748B] hover:text-[#172033] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-3 text-xs">
              <p className="text-[#64748B] leading-relaxed">
                Protect your administrator login with RFC 6238 TOTP codes from Google Authenticator or Authy, plus 6 single-use recovery codes.
              </p>
              <button
                type="button"
                disabled={twoFaBusy}
                onClick={() => void handleStart2fa()}
                className="px-4 py-2 bg-[#2463EB] hover:bg-[#1D4ED8] text-white font-semibold rounded-lg cursor-pointer"
              >
                Configure Authenticator 2FA
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Active Sessions & Global Security Policy */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="safar-card p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between pb-2 border-b border-[#E2E8F0] dark:border-slate-800">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#2463EB]" />
              <h2 className="text-sm font-bold text-[#142B4A] dark:text-white font-display">
                Active Sessions ({activeSessions.length})
              </h2>
            </div>
            {activeSessions.length > 1 && (
              <button
                type="button"
                onClick={() => void handleRevokeOtherSessions()}
                className="text-xs font-semibold text-red-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Revoke Other Sessions</span>
              </button>
            )}
          </div>

          <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
            {activeSessions.map((s) => (
              <div key={s.id} className="py-2.5 space-y-0.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold text-[#172033] dark:text-white">
                    {s.ip} {s.current ? '(Current Session)' : ''}
                  </span>
                  <span className="font-mono text-[11px] text-[#64748B]">
                    Expires {s.expiresAt.slice(0, 16).replace('T', ' ')}
                  </span>
                </div>
                <div className="text-[11px] text-[#64748B] truncate">{s.userAgent}</div>
              </div>
            ))}
          </div>
        </div>

        {secSettings && admin.role === 'OWNER' && (
          <form onSubmit={handleSaveSecurityPolicy} className="safar-card p-5 space-y-4 text-xs">
            <div className="flex items-center gap-2 pb-2 border-b border-[#E2E8F0] dark:border-slate-800">
              <Settings className="w-4 h-4 text-[#142B4A] dark:text-blue-400" />
              <h2 className="text-sm font-bold text-[#142B4A] dark:text-white font-display">
                Owner Security Policy
              </h2>
            </div>

            <div className="space-y-1">
              <label className="block font-semibold">
                Inactivity Session Timeout (minutes: 15 - 240)
              </label>
              <input
                type="number"
                min={15}
                max={240}
                value={secSettings.sessionTimeoutMinutes}
                onChange={(e) =>
                  setSecSettings({
                    ...secSettings,
                    sessionTimeoutMinutes: Number(e.target.value) || 45,
                  })
                }
                className="w-32 px-3 py-1.5 font-mono bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg"
              />
            </div>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={secSettings.maskCustomerPhoneForSupport}
                onChange={(e) =>
                  setSecSettings({
                    ...secSettings,
                    maskCustomerPhoneForSupport: e.target.checked,
                  })
                }
                className="accent-[#2463EB]"
              />
              <span>Mask customer phone & email for Support / Booking Manager roles</span>
            </label>

            <button
              type="submit"
              className="px-4 py-2 bg-[#142B4A] hover:bg-[#1D3B63] text-white font-semibold rounded-lg cursor-pointer"
            >
              Save Security Policy
            </button>
          </form>
        )}
      </div>
    </section>
  );
};

/* ============================================================================
 * 7. REUSABLE CONFIRMATION DIALOG FOR SENSITIVE ACTIONS (CANCEL / REVOKE)
 * ========================================================================== */
export const SensitiveActionConfirmModal: React.FC<{
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({ title, description, confirmLabel, danger = true, onConfirm, onCancel }) => {
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="safar-modal-content max-w-md w-full safar-card p-6 space-y-4">
        <div className="flex items-start gap-3">
          <AlertTriangle
            className={`w-5 h-5 shrink-0 mt-0.5 ${
              danger ? 'text-red-600' : 'text-amber-600'
            }`}
          />
          <div className="space-y-1">
            <h3 className="text-base font-bold text-[#142B4A] dark:text-white font-display">
              {title}
            </h3>
            <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">
              {description}
            </p>
          </div>
        </div>
        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-3.5 py-2 text-xs font-medium text-[#64748B] bg-[#F5F7FB] dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`px-4 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer ${
              danger
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-[#142B4A] hover:bg-[#1D3B63]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export const FareChangeHistoryPanel: React.FC<{
  history: Array<{
    id: string;
    timestamp: string;
    actorUsername: string;
    vehicleCategory: string;
    summary: string;
  }>;
}> = ({ history }) => {
  return (
    <div className="safar-card p-5 space-y-3">
      <div className="flex items-center gap-2">
        <FileText className="w-4 h-4 text-[#2463EB]" />
        <h3 className="text-sm font-bold text-[#142B4A] dark:text-white font-display">
          Fare Configuration Audit History ({history.length})
        </h3>
      </div>
      {history.length === 0 ? (
        <p className="text-xs text-[#64748B]">
          No fare configuration modifications have been recorded yet. Every saved rate update is logged automatically.
        </p>
      ) : (
        <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800 text-xs">
          {history.slice(0, 10).map((item) => (
            <div key={item.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
              <div>
                <span className="font-semibold text-[#172033] dark:text-white">
                  {item.vehicleCategory}
                </span>
                <span className="mx-1.5 text-slate-400">·</span>
                <span className="text-[#64748B] dark:text-slate-300">{item.summary}</span>
              </div>
              <div className="font-mono text-[11px] text-[#64748B] shrink-0">
                {item.actorUsername} · {item.timestamp.slice(0, 16).replace('T', ' ')}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
