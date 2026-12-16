import React, { useMemo, useState } from 'react';
import {
  Booking,
  FleetDriver,
  FleetVehicle,
  formatINR,
} from '../types/safar';
import { CashfreeTransactionRecord } from '../lib/adminApi';
import {
  Calendar,
  TrendingUp,
  Car,
  Users,
  CheckCircle2,
  Clock,
  CreditCard,
  AlertTriangle,
  ArrowRight,
  UserPlus,
  MapPin,
} from 'lucide-react';

type DatePreset =
  | 'all'
  | 'today'
  | 'yesterday'
  | 'last7'
  | 'last30'
  | 'thisMonth'
  | 'custom';

interface EnterpriseOverviewDashboardProps {
  bookings: Booking[];
  drivers: FleetDriver[];
  vehicles: FleetVehicle[];
  cashfreeTransactions: CashfreeTransactionRecord[];
  onSwitchModule: (moduleId: string) => void;
  onAssignDriver: (booking: Booking) => void;
  onInspectBooking: (booking: Booking) => void;
}

function getDateStrOffset(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

function bookingDateKey(b: Booking): string {
  if (b.pickupDate && /^\d{4}-\d{2}-\d{2}/.test(b.pickupDate)) {
    return b.pickupDate.slice(0, 10);
  }
  if (typeof b.createdAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(b.createdAt)) {
    return b.createdAt.slice(0, 10);
  }
  return new Date(b.timestampMs || Date.now()).toISOString().slice(0, 10);
}

export const EnterpriseOverviewDashboard: React.FC<
  EnterpriseOverviewDashboardProps
> = ({
  bookings,
  drivers,
  vehicles,
  cashfreeTransactions,
  onSwitchModule,
  onAssignDriver,
  onInspectBooking,
}) => {
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [customStart, setCustomStart] = useState(getDateStrOffset(30));
  const [customEnd, setCustomEnd] = useState(getDateStrOffset(0));

  const todayStr = getDateStrOffset(0);
  const yesterdayStr = getDateStrOffset(1);
  const monthStartStr = `${todayStr.slice(0, 7)}-01`;

  const filteredBookings = useMemo(() => {
    return bookings.filter((b) => {
      const d = bookingDateKey(b);
      if (datePreset === 'all') return true;
      if (datePreset === 'today') return d === todayStr;
      if (datePreset === 'yesterday') return d === yesterdayStr;
      if (datePreset === 'last7') return d >= getDateStrOffset(6) && d <= todayStr;
      if (datePreset === 'last30') return d >= getDateStrOffset(29) && d <= todayStr;
      if (datePreset === 'thisMonth') return d >= monthStartStr && d <= todayStr;
      if (datePreset === 'custom') {
        return (!customStart || d >= customStart) && (!customEnd || d <= customEnd);
      }
      return true;
    });
  }, [bookings, datePreset, customStart, customEnd, todayStr, yesterdayStr, monthStartStr]);

  const metrics = useMemo(() => {
    const totalBookings = filteredBookings.length;
    const todaysBookings = bookings.filter((b) => bookingDateKey(b) === todayStr).length;
    const confirmedBookings = filteredBookings.filter(
      (b) => b.status === 'Confirmed' || b.status === 'Driver Allotted' || b.status === 'Active'
    ).length;
    const pendingBookings = filteredBookings.filter((b) => b.status === 'Pending').length;
    const completedBookings = filteredBookings.filter((b) => b.status === 'Completed').length;
    const cancelledBookings = filteredBookings.filter((b) => b.status === 'Cancelled').length;

    const nonCancelled = filteredBookings.filter((b) => b.status !== 'Cancelled');
    const grossBookingValue = nonCancelled.reduce((s, b) => s + (b.totalFare || 0), 0);
    const collectedFromBookings = nonCancelled.reduce((s, b) => s + (b.advancePaid || 0), 0);
    const pendingReceivable = nonCancelled.reduce((s, b) => s + (b.balanceAmount || 0), 0);
    const refundedTotal = filteredBookings.reduce((s, b) => s + (b.refundAmount || 0), 0);

    const verifiedCashfreeSuccess = cashfreeTransactions.filter(
      (t) => t.paymentStatus === 'SUCCESS'
    );
    const verifiedCashfreeFailed = cashfreeTransactions.filter(
      (t) => t.paymentStatus === 'FAILED' || t.paymentStatus === 'USER_DROPPED'
    );
    const verifiedCashfreePending = cashfreeTransactions.filter(
      (t) => t.paymentStatus === 'PENDING'
    );
    const verifiedCashfreeCollected = verifiedCashfreeSuccess.reduce(
      (s, t) => s + (t.amount || 0),
      0
    );

    const uniqueCustomers = new Set(
      filteredBookings.map(
        (b) => (b.customerPhone || '').replace(/\D/g, '').slice(-10) || b.bookingId
      )
    ).size;

    const activeDrivers = drivers.filter((d) => d.dutyStatus !== 'Off Duty').length;

    return {
      totalBookings,
      todaysBookings,
      confirmedBookings,
      pendingBookings,
      completedBookings,
      cancelledBookings,
      grossBookingValue,
      collectedFromBookings,
      pendingReceivable,
      refundedTotal,
      verifiedCashfreeCollected,
      successfulPaymentsCount:
        verifiedCashfreeSuccess.length +
        nonCancelled.filter((b) => b.advancePaid > 0).length,
      failedPaymentsCount: verifiedCashfreeFailed.length,
      pendingPaymentsCount:
        verifiedCashfreePending.length +
        nonCancelled.filter((b) => b.balanceAmount > 0).length,
      uniqueCustomers,
      activeDrivers,
    };
  }, [filteredBookings, bookings, cashfreeTransactions, drivers, todayStr]);

  // Real 7-day trend buckets from actual bookings
  const trendData = useMemo(() => {
    const buckets: Array<{ date: string; label: string; count: number; value: number }> = [];
    for (let i = 6; i >= 0; i--) {
      const iso = getDateStrOffset(i);
      const dObj = new Date(`${iso}T00:00:00`);
      const label = dObj.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
      const dayRows = bookings.filter(
        (b) => bookingDateKey(b) === iso && b.status !== 'Cancelled'
      );
      buckets.push({
        date: iso,
        label,
        count: dayRows.length,
        value: dayRows.reduce((s, b) => s + (b.totalFare || 0), 0),
      });
    }
    const maxVal = Math.max(1, ...buckets.map((b) => b.value));
    const maxCount = Math.max(1, ...buckets.map((b) => b.count));
    return { buckets, maxVal, maxCount };
  }, [bookings]);

  const popularRoutes = useMemo(() => {
    const map = new Map<string, { trips: number; grossValue: number; collected: number }>();
    filteredBookings.forEach((b) => {
      if (b.status === 'Cancelled') return;
      const route = `${b.pickupCity} → ${b.dropCity}`;
      const prev = map.get(route) || { trips: 0, grossValue: 0, collected: 0 };
      map.set(route, {
        trips: prev.trips + 1,
        grossValue: prev.grossValue + (b.totalFare || 0),
        collected: prev.collected + (b.advancePaid || 0),
      });
    });
    return Array.from(map.entries())
      .sort((a, b) => b[1].trips - a[1].trips || b[1].grossValue - a[1].grossValue)
      .slice(0, 6);
  }, [filteredBookings]);

  const statusBreakdown = useMemo(() => {
    const total = Math.max(1, filteredBookings.length);
    return [
      {
        label: 'Confirmed / Active',
        count: metrics.confirmedBookings,
        pct: Math.round((metrics.confirmedBookings / total) * 100),
        barClass: 'bg-[#2463EB]',
      },
      {
        label: 'Completed',
        count: metrics.completedBookings,
        pct: Math.round((metrics.completedBookings / total) * 100),
        barClass: 'bg-[#0F9D91]',
      },
      {
        label: 'Pending Review',
        count: metrics.pendingBookings,
        pct: Math.round((metrics.pendingBookings / total) * 100),
        barClass: 'bg-amber-500',
      },
      {
        label: 'Cancelled',
        count: metrics.cancelledBookings,
        pct: Math.round((metrics.cancelledBookings / total) * 100),
        barClass: 'bg-red-500',
      },
    ];
  }, [filteredBookings.length, metrics]);

  const upcomingRides = useMemo(() => {
    return bookings
      .filter((b) => b.status !== 'Completed' && b.status !== 'Cancelled')
      .slice(0, 5);
  }, [bookings]);

  return (
    <section className="space-y-6">
      {/* Header & Date Filter Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#142B4A] dark:text-white font-display">
            Business Overview
          </h1>
          <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
            Verified real-time metrics computed directly from SafarIndiaCabs bookings, fleet records, and Cashfree payment verifications.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 p-1 bg-white dark:bg-[#111A2E] border border-[#E2E8F0] dark:border-slate-800 rounded-lg overflow-x-auto">
            {(
              [
                ['all', 'All Time'],
                ['today', 'Today'],
                ['yesterday', 'Yesterday'],
                ['last7', 'Last 7 Days'],
                ['last30', 'Last 30 Days'],
                ['thisMonth', 'This Month'],
                ['custom', 'Custom'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setDatePreset(key)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  datePreset === key
                    ? 'bg-[#142B4A] text-white'
                    : 'text-[#64748B] dark:text-slate-400 hover:text-[#172033] dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {datePreset === 'custom' && (
            <div className="flex items-center gap-1.5 bg-white dark:bg-[#111A2E] border border-[#E2E8F0] dark:border-slate-800 rounded-lg px-2.5 py-1 text-xs">
              <Calendar className="w-3.5 h-3.5 text-[#64748B]" />
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="bg-transparent font-mono text-xs focus:outline-none"
              />
              <span className="text-[#64748B]">to</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="bg-transparent font-mono text-xs focus:outline-none"
              />
            </div>
          )}
        </div>
      </div>

      {/* Primary KPI Grid — Clear separation between Gross Booking Value, Collected Payments, and Pending Balance */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="safar-card safar-stat-lift p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-slate-400">
            <span className="font-medium">Gross Booking Value</span>
            <TrendingUp className="w-4 h-4 text-[#2463EB]" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[#142B4A] dark:text-white">
            {formatINR(metrics.grossBookingValue)}
          </div>
          <div className="text-xs text-[#64748B] dark:text-slate-400 flex items-center gap-1.5">
            <span className="font-mono">{metrics.totalBookings} bookings</span>
            <span aria-hidden="true">·</span>
            <span>{metrics.todaysBookings} today</span>
          </div>
        </div>

        <div className="safar-card safar-stat-lift p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-slate-400">
            <span className="font-medium">Collected Payments</span>
            <CreditCard className="w-4 h-4 text-[#0F9D91]" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[#0F9D91]">
            {formatINR(
              metrics.verifiedCashfreeCollected > 0
                ? metrics.verifiedCashfreeCollected
                : metrics.collectedFromBookings
            )}
          </div>
          <div className="text-xs text-[#64748B] dark:text-slate-400 flex items-center gap-1.5">
            <span>
              {metrics.verifiedCashfreeCollected > 0
                ? 'Cashfree server-verified'
                : 'Recorded advance receipts'}
            </span>
          </div>
        </div>

        <div className="safar-card safar-stat-lift p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-slate-400">
            <span className="font-medium">Pending Balance Receivable</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[#172033] dark:text-white">
            {formatINR(metrics.pendingReceivable)}
          </div>
          <div className="text-xs text-[#64748B] dark:text-slate-400 flex items-center gap-1.5">
            <span>Refunds: {formatINR(metrics.refundedTotal)}</span>
            <span aria-hidden="true">·</span>
            <span>{metrics.failedPaymentsCount} failed</span>
          </div>
        </div>

        <div className="safar-card safar-stat-lift p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-slate-400">
            <span className="font-medium">Customers & Active Fleet</span>
            <Users className="w-4 h-4 text-[#142B4A] dark:text-blue-400" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[#142B4A] dark:text-white">
            {metrics.uniqueCustomers}
          </div>
          <div className="text-xs text-[#64748B] dark:text-slate-400 flex items-center gap-1.5">
            <span>{metrics.activeDrivers} active drivers</span>
            <span aria-hidden="true">·</span>
            <span>{vehicles.length} vehicles</span>
          </div>
        </div>
      </div>

      {/* Secondary Operations Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="safar-card px-4 py-3 flex items-center justify-between">
          <div>
            <div className="text-xs text-[#64748B] dark:text-slate-400">Confirmed / Active</div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#2463EB] mt-0.5">
              {metrics.confirmedBookings}
            </div>
          </div>
          <CheckCircle2 className="w-4 h-4 text-[#2463EB]" />
        </div>
        <div className="safar-card px-4 py-3 flex items-center justify-between">
          <div>
            <div className="text-xs text-[#64748B] dark:text-slate-400">Pending Bookings</div>
            <div className="text-lg font-bold font-mono tabular-nums text-amber-600 mt-0.5">
              {metrics.pendingBookings}
            </div>
          </div>
          <Clock className="w-4 h-4 text-amber-600" />
        </div>
        <div className="safar-card px-4 py-3 flex items-center justify-between">
          <div>
            <div className="text-xs text-[#64748B] dark:text-slate-400">Completed Trips</div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#0F9D91] mt-0.5">
              {metrics.completedBookings}
            </div>
          </div>
          <Car className="w-4 h-4 text-[#0F9D91]" />
        </div>
        <div className="safar-card px-4 py-3 flex items-center justify-between">
          <div>
            <div className="text-xs text-[#64748B] dark:text-slate-400">Cancelled</div>
            <div className="text-lg font-bold font-mono tabular-nums text-red-600 mt-0.5">
              {metrics.cancelledBookings}
            </div>
          </div>
          <AlertTriangle className="w-4 h-4 text-red-600" />
        </div>
      </div>

      {/* Charts Row: 7-Day Revenue & Booking Trend + Booking Status Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 safar-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-[#142B4A] dark:text-white font-display">
                7-Day Booking Value & Ride Volume Trend
              </h2>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Daily non-cancelled gross booking value across the last 7 days
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSwitchModule('reports-analytics')}
              className="text-xs font-semibold text-[#2463EB] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Full Reports</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="w-full pt-2">
            <div className="grid grid-cols-7 gap-2 sm:gap-3 items-end h-44 border-b border-[#E2E8F0] dark:border-slate-800 pb-2">
              {trendData.buckets.map((bucket) => {
                const heightPct =
                  bucket.value > 0
                    ? Math.max(12, Math.round((bucket.value / trendData.maxVal) * 100))
                    : 4;
                return (
                  <div
                    key={bucket.date}
                    className="flex flex-col items-center justify-end h-full gap-1.5 group"
                  >
                    <div className="text-[10px] font-mono tabular-nums text-[#64748B] dark:text-slate-400 opacity-85 group-hover:text-[#142B4A] dark:group-hover:text-white">
                      {bucket.value > 0 ? formatINR(bucket.value) : '₹0'}
                    </div>
                    <div className="w-full max-w-[38px] flex-1 flex items-end">
                      <div
                        style={{ height: `${heightPct}%` }}
                        className={`w-full rounded-t-md transition-all ${
                          bucket.value > 0
                            ? 'bg-[#2463EB] group-hover:bg-[#142B4A]'
                            : 'bg-slate-200 dark:bg-slate-800'
                        }`}
                        title={`${bucket.label}: ${bucket.count} ride(s), ${formatINR(bucket.value)}`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="grid grid-cols-7 gap-2 sm:gap-3 pt-2 text-center">
              {trendData.buckets.map((bucket) => (
                <div key={bucket.date} className="space-y-0.5">
                  <div className="text-[11px] font-medium text-[#172033] dark:text-slate-300">
                    {bucket.label}
                  </div>
                  <div className="text-[10px] font-mono text-[#64748B] dark:text-slate-400">
                    {bucket.count} {bucket.count === 1 ? 'ride' : 'rides'}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Status Distribution & Cashfree Summary */}
        <div className="lg:col-span-4 safar-card p-5 space-y-5 flex flex-col justify-between">
          <div className="space-y-4">
            <div>
              <h2 className="text-sm font-bold text-[#142B4A] dark:text-white font-display">
                Booking Status Distribution
              </h2>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Breakdown of {filteredBookings.length} booking(s) in selected window
              </p>
            </div>

            <div className="space-y-3">
              {statusBreakdown.map((item) => (
                <div key={item.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#172033] dark:text-slate-200">
                      {item.label}
                    </span>
                    <span className="font-mono tabular-nums text-[#64748B] dark:text-slate-400">
                      {item.count} ({item.pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      style={{ width: `${item.pct}%` }}
                      className={`h-full rounded-full ${item.barClass}`}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="text-[#64748B] dark:text-slate-400">
              Verified Cashfree Txns: <strong className="font-mono text-[#172033] dark:text-white">{cashfreeTransactions.length}</strong>
            </span>
            <button
              type="button"
              onClick={() => onSwitchModule('cashfree-payments')}
              className="font-semibold text-[#2463EB] hover:underline cursor-pointer"
            >
              Open Payments
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Row: Upcoming Rides Queue + Popular Routes */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 safar-card overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-[#142B4A] dark:text-white font-display">
                Upcoming & Active Rides
              </h2>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Live rides awaiting chauffeur assignment or scheduled for dispatch
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSwitchModule('control-room')}
              className="text-xs font-semibold text-[#2463EB] hover:underline cursor-pointer"
            >
              Manage All Bookings
            </button>
          </div>

          {upcomingRides.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#64748B] dark:text-slate-400">
              No active or upcoming bookings found. New customer bookings from safarindiacabs.com appear here automatically.
            </div>
          ) : (
            <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
              {upcomingRides.map((b) => (
                <div
                  key={b.bookingId}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#F5F7FB]/70 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono font-bold text-[#142B4A] dark:text-white">
                        {b.bookingId}
                      </span>
                      <span aria-hidden="true" className="text-slate-400">·</span>
                      <span className="font-medium text-[#172033] dark:text-slate-200 truncate">
                        {b.customerName}
                      </span>
                      <span aria-hidden="true" className="text-slate-400">·</span>
                      <span className="text-[#0F9D91] font-medium">{b.status}</span>
                    </div>
                    <div className="text-xs text-[#64748B] dark:text-slate-400 truncate">
                      {b.pickupCity} → {b.dropCity} · {b.pickupDate} {b.pickupTime} · {b.distanceKm} KM
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-xs font-semibold text-[#172033] dark:text-slate-100 tabular-nums">
                      {formatINR(b.totalFare)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onInspectBooking(b)}
                      className="px-2.5 py-1.5 text-xs font-medium text-[#172033] dark:text-slate-200 bg-[#F5F7FB] dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 border border-[#E2E8F0] dark:border-slate-700 rounded-md cursor-pointer"
                    >
                      Details
                    </button>
                    <button
                      type="button"
                      onClick={() => onAssignDriver(b)}
                      className="px-2.5 py-1.5 text-xs font-medium text-white bg-[#2463EB] hover:bg-[#1D4ED8] rounded-md inline-flex items-center gap-1 cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>{b.driverName ? 'Update Driver' : 'Assign'}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Popular Routes Table */}
        <div className="lg:col-span-5 safar-card overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-[#142B4A] dark:text-white font-display">
                Popular Routes
              </h2>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Top corridors by booking volume and gross value
              </p>
            </div>
            <MapPin className="w-4 h-4 text-[#0F9D91]" />
          </div>

          {popularRoutes.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#64748B] dark:text-slate-400">
              Route performance analytics will populate automatically from verified bookings.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-[#F5F7FB] dark:bg-slate-900/60 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                    <th className="py-2.5 px-4 text-left font-semibold">Route</th>
                    <th className="py-2.5 px-3 text-right font-semibold">Trips</th>
                    <th className="py-2.5 px-4 text-right font-semibold">Gross Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                  {popularRoutes.map(([route, info]) => (
                    <tr key={route} className="hover:bg-[#F5F7FB]/60 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-4 font-medium text-[#172033] dark:text-slate-200">
                        {route}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[#64748B] dark:text-slate-300">
                        {info.trips}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#142B4A] dark:text-white">
                        {formatINR(info.grossValue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
