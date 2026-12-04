import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  Booking,
  GatewayConfig,
  AppReleaseInfo,
  DEFAULT_GATEWAY_CONFIG,
  DEFAULT_APP_RELEASE_INFO,
  formatINR,
  OFFICIAL_COMPANY_NAME,
  OFFICIAL_GSTIN,
  OFFICIAL_SAC_CODE,
  OFFICIAL_PROPRIETOR,
  OFFICIAL_EMAIL,
  OFFICIAL_HELPLINE,
  OFFICIAL_REGISTERED_ADDRESS,
  OFFICIAL_ADMIN_PORTAL_URL,
  OFFICIAL_LOGO_URL,
  OFFICIAL_BANNER_URL,
  OLA_MAPS_CONFIG,
  WHATSAPP_CLOUD_CONFIG,
  RAZORPAY_DEFAULT_CONFIG,
} from '../types/safar';
import {
  SAFAR_6_WHATSAPP_TEMPLATE_SPECS,
  WhatsAppTemplateSyncItem,
  invokeCreateWhatsAppTemplates,
  RideSearchLead,
  fetchRideSearchesFromSupabase,
  invokeSendAbandonedSearchOffer,
  invokeAbandonedSearchesCronBatch,
} from '../lib/bookingSyncService';
import { supabase } from '../lib/supabase';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  Search,
  Phone,
  MessageSquare,
  FileText,
  Download,
  CreditCard,
  Smartphone,
  ShieldCheck,
  KeyRound,
  Lock,
  CheckCircle2,
  Save,
  Copy,
  Database,
  Package,
  MapPin,
  Building2,
  RefreshCw,
  Send,
  Clock,
  Terminal,
  Sparkles,
} from 'lucide-react';

/* ============================================================================
 * 1. CUSTOMERS DIRECTORY TAB
 * ========================================================================== */
interface CustomersDirectoryProps {
  bookings: Booking[];
  onOpenBillForBooking: (booking: Booking) => void;
  onOpenWhatsAppForBooking: (booking: Booking) => void;
  onExportCsv: () => void;
}

interface AggregatedCustomer {
  phoneKey: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  customerGstin: string;
  totalTrips: number;
  completedTrips: number;
  totalSpent: number;
  totalAdvancePaid: number;
  totalBalanceDue: number;
  lastPickupDate: string;
  lastRoute: string;
  latestBooking: Booking;
}

export const CustomersDirectoryModule: React.FC<CustomersDirectoryProps> = ({
  bookings,
  onOpenBillForBooking,
  onOpenWhatsAppForBooking,
  onExportCsv,
}) => {
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<'All' | 'Corporate' | 'Repeat'>(
    'All'
  );

  const customers = useMemo(() => {
    const map = new Map<string, AggregatedCustomer>();

    bookings.forEach((b) => {
      const key = b.customerPhone.replace(/\D/g, '').slice(-10) || b.bookingId;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          phoneKey: key,
          customerName: b.customerName,
          customerPhone: b.customerPhone,
          customerEmail: b.customerEmail,
          customerGstin: b.customerGstin || '',
          totalTrips: 1,
          completedTrips: b.status === 'Completed' ? 1 : 0,
          totalSpent: b.status !== 'Cancelled' ? b.totalFare : 0,
          totalAdvancePaid: b.status !== 'Cancelled' ? b.advancePaid : 0,
          totalBalanceDue: b.status !== 'Cancelled' ? b.balanceAmount : 0,
          lastPickupDate: b.pickupDate,
          lastRoute: `${b.pickupCity} → ${b.dropCity}`,
          latestBooking: b,
        });
      } else {
        existing.totalTrips += 1;
        if (b.status === 'Completed') existing.completedTrips += 1;
        if (b.status !== 'Cancelled') {
          existing.totalSpent += b.totalFare;
          existing.totalAdvancePaid += b.advancePaid;
          existing.totalBalanceDue += b.balanceAmount;
        }
        if (b.customerGstin && !existing.customerGstin) {
          existing.customerGstin = b.customerGstin;
        }
        if (b.pickupDate >= existing.lastPickupDate) {
          existing.lastPickupDate = b.pickupDate;
          existing.lastRoute = `${b.pickupCity} → ${b.dropCity}`;
          existing.latestBooking = b;
        }
      }
    });

    return Array.from(map.values());
  }, [bookings]);

  const filteredCustomers = useMemo(() => {
    return customers.filter((c) => {
      const q = search.trim().toLowerCase();
      const matchesQ =
        !q ||
        c.customerName.toLowerCase().includes(q) ||
        c.customerPhone.toLowerCase().includes(q) ||
        c.customerEmail.toLowerCase().includes(q) ||
        c.customerGstin.toLowerCase().includes(q) ||
        c.lastRoute.toLowerCase().includes(q);

      const matchesFilter =
        filterType === 'All' ||
        (filterType === 'Corporate' && Boolean(c.customerGstin)) ||
        (filterType === 'Repeat' && c.totalTrips > 1);

      return matchesQ && matchesFilter;
    });
  }, [customers, search, filterType]);

  return (
    <section className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100 font-display">
            Managed Customers Directory & Travel Ledger
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Complete directory of safarindiacabs.com travellers, corporate GSTIN accounts, travel frequency, and lifetime booking value
          </p>
        </div>

        <button
          type="button"
          onClick={onExportCsv}
          className="px-4 py-2 text-xs font-semibold text-white dark:text-slate-950 bg-slate-900 dark:bg-amber-500 hover:bg-slate-800 dark:hover:bg-amber-400 rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export Customer Ledger CSV</span>
        </button>
      </div>

      {/* Filter Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Customer Name, Mobile Number, Email, Corporate GSTIN, or City..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          {(['All', 'Corporate', 'Repeat'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilterType(tab)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                filterType === tab
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              {tab === 'All'
                ? `All Customers (${customers.length})`
                : tab === 'Corporate'
                ? 'Corporate GST Accounts'
                : 'Repeat Travellers'}
            </button>
          ))}
        </div>
      </div>

      {/* Customers Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                <th className="py-3 px-4 text-left font-semibold">
                  Customer Profile & Contact
                </th>
                <th className="py-3 px-4 text-left font-semibold">
                  Corporate GSTIN & Segment
                </th>
                <th className="py-3 px-4 text-left font-semibold">
                  Latest Route & Pickup
                </th>
                <th className="py-3 px-4 text-right font-semibold">
                  Travel Frequency
                </th>
                <th className="py-3 px-4 text-right font-semibold">
                  Lifetime Billing & Balance
                </th>
                <th className="py-3 px-4 text-right font-semibold">
                  Quick Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredCustomers.map((c) => (
                <tr
                  key={c.phoneKey}
                  className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                >
                  <td className="py-3.5 px-4 align-top">
                    <div className="font-semibold text-slate-900 dark:text-slate-100 text-sm">
                      {c.customerName}
                    </div>
                    <div className="font-mono text-slate-600 dark:text-slate-300 mt-0.5">
                      {c.customerPhone}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                      {c.customerEmail}
                    </div>
                  </td>

                  <td className="py-3.5 px-4 align-top">
                    {c.customerGstin ? (
                      <div>
                        <div className="font-semibold text-amber-700 dark:text-amber-400">
                          B2B Corporate Traveller
                        </div>
                        <div className="font-mono text-slate-700 dark:text-slate-300 mt-0.5">
                          GSTIN: {c.customerGstin}
                        </div>
                      </div>
                    ) : (
                      <div>
                        <div className="font-medium text-slate-700 dark:text-slate-300">
                          Individual / Retail Guest
                        </div>
                        <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                          B2C Unregistered
                        </div>
                      </div>
                    )}
                  </td>

                  <td className="py-3.5 px-4 align-top">
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {c.lastRoute}
                    </div>
                    <div className="font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                      Last Ride: {c.lastPickupDate} ({c.latestBooking.bookingId})
                    </div>
                  </td>

                  <td className="py-3.5 px-4 align-top text-right font-mono tabular-nums">
                    <div className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                      {c.totalTrips} {c.totalTrips === 1 ? 'Booking' : 'Bookings'}
                    </div>
                    <div className="text-emerald-700 dark:text-emerald-400 mt-0.5">
                      {c.completedTrips} Completed
                    </div>
                  </td>

                  <td className="py-3.5 px-4 align-top text-right font-mono tabular-nums">
                    <div className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                      {formatINR(c.totalSpent)}
                    </div>
                    <div className="text-slate-600 dark:text-slate-300 mt-0.5">
                      Adv Paid: {formatINR(c.totalAdvancePaid)}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                      Collect Due: {formatINR(c.totalBalanceDue)}
                    </div>
                  </td>

                  <td className="py-3.5 px-4 align-top text-right">
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      <a
                        href={`tel:${c.customerPhone.replace(/\s+/g, '')}`}
                        className="px-2.5 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-md font-medium inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        <span>Call</span>
                      </a>

                      <button
                        type="button"
                        onClick={() => onOpenWhatsAppForBooking(c.latestBooking)}
                        className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md font-medium inline-flex items-center gap-1 cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>WhatsApp</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onOpenBillForBooking(c.latestBooking)}
                        className="px-2.5 py-1.5 bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 rounded-md font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>PDF Bill</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
};

/* ============================================================================
 * 1B. INCOMPLETE SEARCHES (LEADS) — ABANDONED RIDE SEARCHES RECOVERY TAB
 * ========================================================================== */
interface AbandonedRideSearchesProps {
  onShowToast: (msg: string) => void;
}

export const AbandonedRideSearchesModule: React.FC<
  AbandonedRideSearchesProps
> = ({ onShowToast }) => {
  const [leads, setLeads] = useState<RideSearchLead[]>([]);
  const [statusFilter, setStatusFilter] = useState<
    'SEARCHED' | 'REMINDED' | 'ALL'
  >('SEARCHED');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [cronRunning, setCronRunning] = useState(false);
  const [liveJsonLog, setLiveJsonLog] = useState<unknown>(null);

  const loadLeads = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchRideSearchesFromSupabase();
      setLeads(res.leads);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLeads();

    const channel = supabase
      .channel('public:ride_searches_live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'ride_searches' },
        () => {
          void loadLeads();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loadLeads]);

  const [recentlyRemindedIds, setRecentlyRemindedIds] = useState<string[]>([]);

  const filteredLeads = useMemo(() => {
    return leads.filter((lead) => {
      if (
        statusFilter !== 'ALL' &&
        lead.status !== statusFilter &&
        !(statusFilter === 'SEARCHED' && recentlyRemindedIds.includes(lead.id))
      ) {
        return false;
      }
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        lead.customer_name.toLowerCase().includes(q) ||
        lead.customer_phone.toLowerCase().includes(q) ||
        lead.pickup.toLowerCase().includes(q) ||
        lead.drop.toLowerCase().includes(q)
      );
    });
  }, [leads, searchQuery, statusFilter, recentlyRemindedIds]);

  const handleSendOffer = async (lead: RideSearchLead) => {
    setSendingId(lead.id);
    try {
      const res = await invokeSendAbandonedSearchOffer(lead);
      setLiveJsonLog(res.response);
      setRecentlyRemindedIds((prev) =>
        prev.includes(lead.id) ? prev : [...prev, lead.id]
      );
      setLeads((prev) =>
        prev.map((item) =>
          item.id === lead.id
            ? {
                ...item,
                status: 'REMINDED',
                last_reminded_at: new Date().toISOString(),
              }
            : item
        )
      );
      onShowToast(
        `WhatsApp offer sent to ${lead.customer_name} (${lead.customer_phone}) via whatsapp-service (ABANDONED_REMINDER) & status updated to REMINDED.`
      );
    } finally {
      setSendingId(null);
    }
  };

  const handleRunCronBatch = async () => {
    setCronRunning(true);
    try {
      const res = await invokeAbandonedSearchesCronBatch();
      setLiveJsonLog(res.response);
      await loadLeads();
      onShowToast(
        `Cron send-abandoned-reminders executed: processed ${res.processed_count} leads older than 15 minutes.`
      );
    } finally {
      setCronRunning(false);
    }
  };

  const formatSearchAge = (iso: string): string => {
    const diffMs = Date.now() - new Date(iso).getTime();
    const mins = Math.max(1, Math.round(diffMs / 60000));
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    return `${hrs}h ${mins % 60}m ago`;
  };

  return (
    <section className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 rounded-2xl p-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-extrabold text-slate-900 dark:text-slate-100 font-display">
              Leads / Incomplete Searches · Abandoned Ride Search Recovery
            </h1>
            <span className="px-2.5 py-0.5 rounded-md text-[11px] font-mono font-extrabold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
              public.ride_searches
            </span>
          </div>
          <p className="text-xs font-bold text-slate-600 dark:text-slate-400 mt-1">
            Displays rows from <code>ride_searches</code> where{' '}
            <code>status = &apos;SEARCHED&apos;</code>. Sends Meta WhatsApp template{' '}
            <code>abandoned_search_reminder</code> (<code>en</code>) with{' '}
            <code>{'{{1}}'} customer_name</code>, <code>{'{{2}}'} pickup</code>,{' '}
            <code>{'{{3}}'} drop</code>, <code>{'{{4}}'} estimated_fare</code> and updates{' '}
            <code>status = &apos;REMINDED&apos;</code>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadLeads()}
            className="px-3.5 py-2 text-xs font-extrabold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Leads</span>
          </button>

          <button
            type="button"
            onClick={() => void handleRunCronBatch()}
            disabled={cronRunning}
            className="px-4 py-2 text-xs font-extrabold text-slate-950 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 rounded-xl inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <Clock className={`w-3.5 h-3.5 ${cronRunning ? 'animate-spin' : ''}`} />
            <span>
              {cronRunning
                ? 'Running 15m+ Cron...'
                : "Run 15m+ Auto-Reminder Cron (whatsapp-service: ABANDONED_REMINDER)"}
            </span>
          </button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter leads by Customer Name, Phone, Pickup City, or Drop City..."
            className="w-full pl-9 pr-3 py-2 text-xs font-bold bg-slate-50 dark:bg-slate-950 border-2 border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:border-amber-500"
          />
        </div>

        <div className="flex items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
          {(
            [
              { id: 'SEARCHED', label: "status = 'SEARCHED'" },
              { id: 'REMINDED', label: "status = 'REMINDED'" },
              { id: 'ALL', label: 'All Searches' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-extrabold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                statusFilter === tab.id
                  ? 'bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Leads Table */}
      <div className="bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-100 dark:bg-slate-950 border-b-2 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200">
                <th className="py-3.5 px-4 text-left font-extrabold uppercase tracking-wider">
                  Customer ({'{{1}}'}) & Phone
                </th>
                <th className="py-3.5 px-4 text-left font-extrabold uppercase tracking-wider">
                  Searched Route ({'{{2}}'} Pickup → {'{{3}}'} Drop)
                </th>
                <th className="py-3.5 px-4 text-left font-extrabold uppercase tracking-wider">
                  Vehicle & Trip Info
                </th>
                <th className="py-3.5 px-4 text-right font-extrabold uppercase tracking-wider">
                  Estimated Fare ({'{{4}}'})
                </th>
                <th className="py-3.5 px-4 text-left font-extrabold uppercase tracking-wider">
                  Search Time & Status
                </th>
                <th className="py-3.5 px-4 text-right font-extrabold uppercase tracking-wider">
                  WhatsApp Lead Recovery
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredLeads.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="py-8 px-4 text-center text-slate-500 dark:text-slate-400 font-bold"
                  >
                    No ride searches found for status filter &ldquo;{statusFilter}&rdquo;.
                  </td>
                </tr>
              ) : (
                filteredLeads.map((lead) => {
                  const isSending = sendingId === lead.id;
                  return (
                    <tr
                      key={lead.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3.5 px-4 align-top">
                        <div className="font-extrabold text-slate-900 dark:text-white text-sm">
                          {lead.customer_name}
                        </div>
                        <div className="font-mono font-bold text-slate-700 dark:text-amber-400 mt-0.5">
                          +91 {lead.customer_phone}
                        </div>
                        <div className="font-mono text-[11px] text-slate-400 mt-0.5">
                          ID: {lead.id}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-top">
                        <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5 text-sm">
                          <MapPin className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                          <span>
                            {lead.pickup} → {lead.drop}
                          </span>
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Template Params: {'{{2}}'}={lead.pickup} · {'{{3}}'}=
                          {lead.drop}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-top">
                        <div className="font-extrabold text-amber-700 dark:text-amber-400">
                          {lead.vehicle_type || 'Sedan (Dzire/Etios)'}
                        </div>
                        <div className="font-bold text-slate-600 dark:text-slate-400 mt-0.5">
                          {lead.trip_type || 'Outstation'}
                        </div>
                        {lead.pickup_datetime && (
                          <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                            Pickup: {lead.pickup_datetime}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 align-top text-right font-mono tabular-nums">
                        <div className="font-extrabold text-slate-900 dark:text-white text-base">
                          {formatINR(lead.estimated_fare)}
                        </div>
                        <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-bold">
                          Param {'{{4}}'}: {lead.estimated_fare}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-top">
                        <span
                          className={`inline-block px-2.5 py-1 rounded-lg font-mono font-extrabold text-[11px] ${
                            lead.status === 'REMINDED'
                              ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-300'
                              : 'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-300'
                          }`}
                        >
                          {lead.status}
                        </span>
                        <div className="font-mono font-bold text-slate-500 dark:text-slate-400 mt-1">
                          Searched: {formatSearchAge(lead.created_at)}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-top text-right">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleSendOffer(lead)}
                            disabled={isSending}
                            className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl font-extrabold inline-flex items-center gap-1.5 cursor-pointer shadow-xs whitespace-nowrap"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>
                              {isSending
                                ? 'Sending Offer...'
                                : 'Send WhatsApp Offer'}
                            </span>
                          </button>

                          <a
                            href={`tel:+91${lead.customer_phone}`}
                            className="px-2.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-800 dark:text-slate-200 rounded-xl font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Phone className="w-3.5 h-3.5" />
                            <span>Call</span>
                          </a>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Live Edge Function JSON Response Viewer */}
      {Boolean(liveJsonLog) && (
        <div className="bg-slate-950 text-slate-100 border-2 border-slate-800 rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-mono font-extrabold text-emerald-400">
              <Terminal className="w-4 h-4" />
              <span>
                Live Edge Function Response (`whatsapp-service` · action: ABANDONED_REMINDER · template: abandoned_search_reminder)
              </span>
            </div>
            <button
              type="button"
              onClick={() => setLiveJsonLog(null)}
              className="text-xs font-bold text-slate-400 hover:text-white cursor-pointer"
            >
              Clear JSON
            </button>
          </div>
          <pre className="text-[11px] font-mono text-emerald-300 overflow-x-auto max-h-64 p-3 bg-slate-900 rounded-xl">
            {JSON.stringify(liveJsonLog, null, 2)}
          </pre>
        </div>
      )}
    </section>
  );
};

/* ============================================================================
 * 2. GATEWAYS & APIS TAB (+ WHATSAPP API SETTINGS & 6 TEMPLATES ONE-CLICK SYNC)
 * ========================================================================== */
interface GatewaysAndApisProps {
  onShowToast: (msg: string) => void;
}

export const GatewaysAndApisModule: React.FC<GatewaysAndApisProps> = ({
  onShowToast,
}) => {
  const [config, setConfig] = useState<GatewayConfig>(() => {
    const saved = localStorage.getItem('safar_gateway_config');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        const merged: GatewayConfig = {
          ...DEFAULT_GATEWAY_CONFIG,
          ...parsed,
        };
        if (
          !merged.whatsappBusinessPhone ||
          merged.whatsappBusinessPhone.includes('7710080992')
        ) {
          merged.whatsappBusinessPhone = '+91 9570571516';
        }
        return merged;
      } catch {
        return DEFAULT_GATEWAY_CONFIG;
      }
    }
    return DEFAULT_GATEWAY_CONFIG;
  });

  const [syncingTemplates, setSyncingTemplates] = useState(false);
  const [templateResults, setTemplateResults] = useState<
    WhatsAppTemplateSyncItem[]
  >([]);
  const [templateRawJson, setTemplateRawJson] = useState<unknown>(null);

  const handleSaveGateways = (e: React.FormEvent) => {
    e.preventDefault();
    localStorage.setItem('safar_gateway_config', JSON.stringify(config));
    onShowToast(
      'Saved Ola Maps API, Razorpay Payment Gateway, and Meta WhatsApp Cloud API configurations.'
    );
  };

  const handleCreateSyncAll6Templates = async () => {
    setSyncingTemplates(true);
    try {
      const response = await invokeCreateWhatsAppTemplates();
      setTemplateResults(response.templates);
      setTemplateRawJson(response);
      onShowToast(
        `Synced all 6 Meta WhatsApp templates via Edge Function ${response.invoked_function}.`
      );
    } finally {
      setSyncingTemplates(false);
    }
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-slate-100 font-display">
            WhatsApp API Settings, Meta Templates & Payment Gateways
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            One-Click Meta WhatsApp Template Setup (`whatsapp-service` · action: CREATE_TEMPLATES), Ola Maps & Razorpay for {OFFICIAL_COMPANY_NAME}
          </p>
        </div>

        <button
          type="button"
          onClick={handleSaveGateways}
          className="px-4 py-2.5 text-xs font-extrabold text-slate-950 bg-amber-500 hover:bg-amber-400 rounded-xl inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs"
        >
          <Save className="w-3.5 h-3.5" />
          <span>Save All API Configurations</span>
        </button>
      </div>

      {/* FEATURE 1: WHATSAPP API SETTINGS & ONE-CLICK 6 TEMPLATES SETUP */}
      <div className="bg-white dark:bg-slate-900 border-2 border-emerald-500/60 dark:border-emerald-500/50 rounded-2xl p-5 space-y-4 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-md text-[11px] font-mono font-extrabold bg-emerald-600 text-white">
                WhatsApp API Settings
              </span>
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white font-display">
                One-Click Meta WhatsApp Template Setup (`whatsapp-service` · action: CREATE_TEMPLATES)
              </h2>
            </div>
            <p className="text-xs font-bold text-slate-600 dark:text-slate-400">
              Invokes Supabase Edge Function <code>whatsapp-service</code> with{' '}
              <code>{`{ action: 'CREATE_TEMPLATES' }`}</code> →{' '}
              <code>POST https://graph.facebook.com/v21.0/${'{WHATSAPP_WABA_ID}'}/message_templates</code>{' '}
              using your saved Supabase Secrets (<code>WHATSAPP_ACCESS_TOKEN</code>,{' '}
              <code>WHATSAPP_PHONE_NUMBER_ID</code>, <code>WHATSAPP_WABA_ID</code>,{' '}
              <code>WHATSAPP_GRAPH_VERSION</code>).
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleCreateSyncAll6Templates()}
            disabled={syncingTemplates}
            className="px-5 py-3 text-xs sm:text-sm font-extrabold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-xl inline-flex items-center gap-2 cursor-pointer shadow-sm whitespace-nowrap shrink-0"
          >
            <Sparkles
              className={`w-4 h-4 ${syncingTemplates ? 'animate-spin' : ''}`}
            />
            <span>
              {syncingTemplates
                ? 'Creating / Syncing All 6 Templates...'
                : 'Create / Sync All 6 WhatsApp Templates'}
            </span>
          </button>
        </div>

        {/* Live JSON Status Output for All 6 Templates — Prominently Placed right below Button */}
        {Boolean(templateRawJson) && (
          <div className="bg-slate-950 text-slate-100 border-2 border-emerald-500/60 rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-mono font-extrabold text-emerald-400">
                <Terminal className="w-4 h-4" />
                <span>
                  Live JSON Response (`whatsapp-service` · action: &apos;CREATE_TEMPLATES&apos;)
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(
                      JSON.stringify(templateRawJson, null, 2)
                    );
                    onShowToast('Copied live template creation JSON status.');
                  }}
                  className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-mono font-bold text-slate-200 cursor-pointer"
                >
                  Copy JSON
                </button>
                <button
                  type="button"
                  onClick={() => setTemplateRawJson(null)}
                  className="text-xs font-bold text-slate-400 hover:text-white cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
            <pre className="text-[11px] font-mono text-emerald-300 overflow-x-auto max-h-80 p-3 bg-slate-900 rounded-lg">
              {JSON.stringify(templateRawJson, null, 2)}
            </pre>
          </div>
        )}

        {/* Grid of the 6 Meta WhatsApp Templates */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {SAFAR_6_WHATSAPP_TEMPLATE_SPECS.map((tpl, idx) => {
            const liveResult = templateResults.find(
              (r) => r.template_name === tpl.name
            );
            return (
              <div
                key={tpl.name}
                className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border-2 border-slate-200 dark:border-slate-800 space-y-2 text-xs flex flex-col justify-between"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-extrabold text-slate-900 dark:text-white">
                      {idx + 1}. {tpl.name}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-mono font-extrabold ${
                        tpl.category === 'AUTHENTICATION'
                          ? 'bg-purple-100 text-purple-900 dark:bg-purple-950/70 dark:text-purple-300'
                          : tpl.category === 'MARKETING'
                            ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-300'
                            : 'bg-blue-100 text-blue-900 dark:bg-blue-950/70 dark:text-blue-300'
                      }`}
                    >
                      {tpl.category} ({tpl.language})
                    </span>
                  </div>
                  <p className="text-[11px] font-bold text-slate-600 dark:text-slate-400">
                    {tpl.samplePreview}
                  </p>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    Body Params ({tpl.paramsCount}):{' '}
                    {tpl.paramLabels.map((p, i) => `{{${i + 1}}} ${p}`).join(', ')}
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between font-mono text-[11px]">
                  <span className="text-slate-500">
                    Language: {tpl.language}
                  </span>
                  {liveResult ? (
                    <span
                      className={`px-2 py-0.5 rounded font-extrabold ${
                        liveResult.ok
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300'
                          : 'bg-red-100 text-red-800 dark:bg-red-950/80 dark:text-red-300'
                      }`}
                    >
                      {liveResult.ok ? 'SYNCED' : 'CHECK JSON'} ({liveResult.http_status})
                    </span>
                  ) : (
                    <span className="text-slate-400 font-bold">
                      Ready to Sync
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Official Company GST & Registered Office Card */}
      <div className="bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 rounded-2xl p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="flex items-start gap-3">
          <Building2 className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs">
            <div className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Official Company GST & Contact Details (Active in PDF Invoices)
            </div>
            <div>
              <strong>Company Name:</strong> {OFFICIAL_COMPANY_NAME} ·{' '}
              <strong>Proprietor / Signatory:</strong> {OFFICIAL_PROPRIETOR}
            </div>
            <div className="font-mono font-bold text-amber-700 dark:text-amber-400">
              GSTIN: {OFFICIAL_GSTIN} · SAC Code: {OFFICIAL_SAC_CODE}
            </div>
            <div>
              <strong>Registered Address:</strong> {OFFICIAL_REGISTERED_ADDRESS}
            </div>
          </div>
        </div>

        <div className="flex items-start gap-3">
          <Database className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs">
            <div className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Official Contact & Supabase Live Sync
            </div>
            <div>
              <strong>Official Email:</strong> {OFFICIAL_EMAIL}
            </div>
            <div>
              <strong>Helpline / WhatsApp:</strong> {OFFICIAL_HELPLINE}
            </div>
            <div className="font-mono text-slate-600 dark:text-slate-400">
              Supabase Project: <strong>tuexsdplewvxswreuuwh</strong> ·
              Portal: {OFFICIAL_ADMIN_PORTAL_URL}
            </div>
          </div>
        </div>
      </div>

      <form
        onSubmit={handleSaveGateways}
        className="grid grid-cols-1 lg:grid-cols-3 gap-6"
      >
        {/* Card 1: Ola Maps API */}
        <div className="bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-emerald-600" />
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 font-display">
                1. Ola Maps API (Autocomplete & KM)
              </h2>
            </div>
            <span className="px-2 py-0.5 text-[11px] font-extrabold bg-emerald-600 text-white rounded-md">
              Active
            </span>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                Ola Maps API Key
              </label>
              <input
                type="text"
                value={config.olaMapsApiKey}
                onChange={(e) =>
                  setConfig((c) => ({ ...c, olaMapsApiKey: e.target.value }))
                }
                className="w-full px-3 py-2 font-mono font-bold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                Ola Maps Client ID
              </label>
              <input
                type="text"
                value={config.olaMapsClientId}
                onChange={(e) =>
                  setConfig((c) => ({ ...c, olaMapsClientId: e.target.value }))
                }
                className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[11px] space-y-1 text-slate-600 dark:text-slate-400">
              <div>Autocomplete: {OLA_MAPS_CONFIG.autocompleteEndpoint}</div>
              <div>Directions: {OLA_MAPS_CONFIG.directionsEndpoint}</div>
              <div>Distance Matrix: {OLA_MAPS_CONFIG.distanceMatrixEndpoint}</div>
            </div>
          </div>
        </div>

        {/* Card 2: Razorpay Payment Gateway */}
        <div className="bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-amber-500" />
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 font-display">
                2. Razorpay 20% Advance Gateway
              </h2>
            </div>
            <span className="px-2 py-0.5 text-[11px] font-extrabold bg-emerald-600 text-white rounded-md">
              Active
            </span>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                Razorpay Key ID (VITE_RAZORPAY_KEY_ID)
              </label>
              <input
                type="text"
                value={config.razorpayKeyId}
                onChange={(e) =>
                  setConfig((c) => ({ ...c, razorpayKeyId: e.target.value }))
                }
                className="w-full px-3 py-2 font-mono font-bold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                Merchant Direct UPI ID
              </label>
              <input
                type="text"
                value={config.merchantUpiId}
                onChange={(e) =>
                  setConfig((c) => ({ ...c, merchantUpiId: e.target.value }))
                }
                className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[11px] space-y-1 text-slate-600 dark:text-slate-400">
              <div>Create Order: {RAZORPAY_DEFAULT_CONFIG.createOrderEndpoint}</div>
              <div>Verify Payment: {RAZORPAY_DEFAULT_CONFIG.verifyPaymentEndpoint}</div>
            </div>

            <label className="flex items-center gap-2 pt-1 cursor-pointer font-bold">
              <input
                type="checkbox"
                checked={config.autoSplitAdvance20Pct}
                onChange={(e) =>
                  setConfig((c) => ({
                    ...c,
                    autoSplitAdvance20Pct: e.target.checked,
                  }))
                }
                className="rounded border-slate-300 accent-amber-500"
              />
              <span className="text-slate-700 dark:text-slate-300">
                20% Advance Online + 80% Driver Collect Split
              </span>
            </label>
          </div>
        </div>

        {/* Card 3: Meta WhatsApp Cloud API */}
        <div className="bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-emerald-600" />
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 font-display">
                3. Meta WhatsApp Cloud API (v21.0)
              </h2>
            </div>
            <span className="px-2 py-0.5 text-[11px] font-extrabold bg-emerald-600 text-white rounded-md">
              Active
            </span>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                Phone Number ID (WHATSAPP_PHONE_NUMBER_ID)
              </label>
              <input
                type="text"
                value={config.whatsappPhoneNumberId}
                onChange={(e) =>
                  setConfig((c) => ({
                    ...c,
                    whatsappPhoneNumberId: e.target.value,
                  }))
                }
                className="w-full px-3 py-2 font-mono font-bold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                WhatsApp Business Account ID (WHATSAPP_WABA_ID)
              </label>
              <input
                type="text"
                value={config.whatsappWabaId}
                onChange={(e) =>
                  setConfig((c) => ({ ...c, whatsappWabaId: e.target.value }))
                }
                className="w-full px-3 py-2 font-mono font-bold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                Official Admin WhatsApp Number
              </label>
              <input
                type="text"
                value={config.whatsappBusinessPhone}
                onChange={(e) =>
                  setConfig((c) => ({
                    ...c,
                    whatsappBusinessPhone: e.target.value,
                  }))
                }
                className="w-full px-3 py-2 font-mono font-bold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[10px] break-all text-slate-600 dark:text-slate-400">
              Endpoint: {WHATSAPP_CLOUD_CONFIG.endpoint}
            </div>
          </div>
        </div>
      </form>
    </section>
  );
};

/* ============================================================================
 * 3. SECURITY & APP FILES (AAB / APK) TAB
 * ========================================================================== */
interface SecurityAndApkProps {
  onShowToast: (msg: string) => void;
  onTriggerPinLockNow: () => void;
}

export const SecurityAndApkModule: React.FC<SecurityAndApkProps> = ({
  onShowToast,
  onTriggerPinLockNow,
}) => {
  const [releaseInfo, setReleaseInfo] = useState<AppReleaseInfo>(() => {
    const saved = localStorage.getItem('safar_app_release_info');
    return saved ? JSON.parse(saved) : DEFAULT_APP_RELEASE_INFO;
  });

  const handleSaveSecurityConfig = (e: React.FormEvent) => {
    e.preventDefault();
    localStorage.setItem('safar_app_release_info', JSON.stringify(releaseInfo));
    onShowToast(
      `Saved Security PIN & Android Package (${releaseInfo.packageName}) configuration.`
    );
  };

  const handleDownloadReleaseArtifact = (
    artifactType: 'aab' | 'apk' | 'keystore'
  ) => {
    const fileMap = {
      aab: {
        filename: `com.safarindiacabs.app-v${releaseInfo.versionName}-code${releaseInfo.versionCode}-release-manifest.json`,
        content: JSON.stringify(
          {
            artifact: 'Android App Bundle (.aab) Production Release Descriptor',
            packageName: releaseInfo.packageName,
            appName: releaseInfo.appName,
            versionName: releaseInfo.versionName,
            versionCode: releaseInfo.versionCode,
            minSdk: releaseInfo.minSdk,
            targetSdk: releaseInfo.targetSdk,
            companyGstin: OFFICIAL_GSTIN,
            proprietor: OFFICIAL_PROPRIETOR,
            registeredAddress: OFFICIAL_REGISTERED_ADDRESS,
            firebaseProjectId: firebaseConfig.projectId,
            signingConfig: {
              keystoreAlias: releaseInfo.keystoreAlias,
              sha1: releaseInfo.sha1Fingerprint,
              sha256: releaseInfo.sha256Fingerprint,
            },
            generatedAt: new Date().toISOString(),
          },
          null,
          2
        ),
      },
      apk: {
        filename: `SafarIndiaCabs-v${releaseInfo.versionName}-universal-release-spec.json`,
        content: JSON.stringify(
          {
            artifact: 'Universal Signed Android APK Distribution Spec',
            packageName: releaseInfo.packageName,
            versionName: releaseInfo.versionName,
            versionCode: releaseInfo.versionCode,
            companyGstin: OFFICIAL_GSTIN,
            proprietor: OFFICIAL_PROPRIETOR,
            helpline: OFFICIAL_HELPLINE,
            apiEndpoint: 'https://safarindiacabs.com',
            adminEndpoint: OFFICIAL_ADMIN_PORTAL_URL,
            sha256Fingerprint: releaseInfo.sha256Fingerprint,
          },
          null,
          2
        ),
      },
      keystore: {
        filename: `safarindiacabs-release-keystore-fingerprints.txt`,
        content: `SAFAR INDIA CABS — ANDROID RELEASE KEYSTORE & DIGITAL ASSET LINKS
===================================================================
Package Name   : ${releaseInfo.packageName}
App Name       : ${releaseInfo.appName}
Version        : ${releaseInfo.versionName} (versionCode: ${releaseInfo.versionCode})
Proprietor     : ${OFFICIAL_PROPRIETOR}
Official GSTIN : ${OFFICIAL_GSTIN}
Address        : ${OFFICIAL_REGISTERED_ADDRESS}
Keystore Alias : ${releaseInfo.keystoreAlias}
SHA-1          : ${releaseInfo.sha1Fingerprint}
SHA-256        : ${releaseInfo.sha256Fingerprint}
Firebase App   : ${firebaseConfig.projectId}
===================================================================`,
      },
    };

    const selected = fileMap[artifactType];
    const blob = new Blob([selected.content], {
      type: 'text/plain;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', selected.filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    onShowToast(`Downloaded ${selected.filename}`);
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100 font-display">
            Security & Android App Files (AAB / APK / Keystore)
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Manage production Android builds for {releaseInfo.packageName}, release keystore SHA-256 fingerprints, brand assets, and Admin Route Security PIN
          </p>
        </div>

        <button
          type="button"
          onClick={onTriggerPinLockNow}
          className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-amber-500 dark:text-slate-950 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <Lock className="w-3.5 h-3.5" />
          <span>Lock Console with Admin PIN Now</span>
        </button>
      </div>

      {/* Android Production Build Cards (AAB & APK) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-2.5">
              <Package className="w-5 h-5 text-emerald-600" />
              <div>
                <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Google Play Production .AAB
                </div>
                <div className="text-xs font-mono text-slate-500">
                  {releaseInfo.packageName}
                </div>
              </div>
            </div>
            <span className="text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-400">
              {releaseInfo.aabSizeMb}
            </span>
          </div>

          <div className="text-xs text-slate-600 dark:text-slate-400 space-y-1 font-mono">
            <div>
              Version: {releaseInfo.versionName} (Code {releaseInfo.versionCode})
            </div>
            <div>
              SDK: minSdk {releaseInfo.minSdk} · targetSdk{' '}
              {releaseInfo.targetSdk}
            </div>
            <div>Track: {releaseInfo.playStoreTrack}</div>
          </div>

          <button
            type="button"
            onClick={() => handleDownloadReleaseArtifact('aab')}
            className="w-full py-2.5 px-3 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Download Production .AAB Bundle Spec</span>
          </button>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-2.5">
              <Smartphone className="w-5 h-5 text-amber-500" />
              <div>
                <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Direct Universal Release .APK
                </div>
                <div className="text-xs font-mono text-slate-500">
                  arm64-v8a + armeabi-v7a
                </div>
              </div>
            </div>
            <span className="text-xs font-mono font-semibold text-amber-600 dark:text-amber-400">
              {releaseInfo.apkSizeMb}
            </span>
          </div>

          <div className="text-xs text-slate-600 dark:text-slate-400 space-y-1 font-mono">
            <div>Signed with: {releaseInfo.keystoreAlias}</div>
            <div>Last Built: {releaseInfo.lastBuildDate}</div>
            <div>GSTIN Embedded: {OFFICIAL_GSTIN}</div>
          </div>

          <button
            type="button"
            onClick={() => handleDownloadReleaseArtifact('apk')}
            className="w-full py-2.5 px-3 text-xs font-semibold text-slate-950 bg-amber-500 hover:bg-amber-600 rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Download Universal .APK Package Spec</span>
          </button>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-2.5">
              <KeyRound className="w-5 h-5 text-slate-700 dark:text-slate-300" />
              <div>
                <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Release Keystore & AssetLinks
                </div>
                <div className="text-xs font-mono text-slate-500">
                  {releaseInfo.keystoreAlias}.jks
                </div>
              </div>
            </div>
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
          </div>

          <div className="text-[11px] text-slate-600 dark:text-slate-400 space-y-1 font-mono break-all">
            <div>SHA-1: {releaseInfo.sha1Fingerprint}</div>
            <div className="truncate">
              SHA-256: {releaseInfo.sha256Fingerprint}
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleDownloadReleaseArtifact('keystore')}
            className="w-full py-2.5 px-3 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Download Keystore & assetlinks.json</span>
          </button>
        </div>
      </div>

      {/* Brand Assets & Admin Security PIN Configuration */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="text-sm font-bold text-slate-900 dark:text-slate-100 font-display">
            Official Brand Assets & Invoice Logo Repository
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Active across Login Screen, Sidebar, GST Tax Invoices, and the Bill Generator module
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center pt-1">
            <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-col items-center text-center gap-2">
              <img
                src={OFFICIAL_LOGO_URL}
                alt="SafarIndiaCabs Square Logo"
                className="w-28 h-28 object-contain rounded-lg bg-white p-1 border border-slate-200"
              />
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Primary Invoice & App Logo
              </div>
              <div className="text-[11px] font-mono text-slate-500">
                {OFFICIAL_COMPANY_NAME} · {OFFICIAL_GSTIN}
              </div>
            </div>

            <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-col items-center text-center gap-2">
              <img
                src={OFFICIAL_BANNER_URL}
                alt="Safar India Cabs Wide Banner"
                className="w-full h-28 object-cover rounded-lg border border-slate-200"
              />
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Official Wide Brand Banner
              </div>
              <div className="text-[11px] font-mono text-slate-500">
                Your Journey, Our Priority
              </div>
            </div>
          </div>
        </div>

        {/* Admin Security PIN & Package Config Form */}
        <form
          onSubmit={handleSaveSecurityConfig}
          className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
            <div>
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100 font-display">
                Admin Route Security PIN & Release Metadata
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Protect sensitive dispatch & payout controls with a 4-digit Owner Security PIN
              </p>
            </div>
            <Lock className="w-4 h-4 text-amber-500" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1">
                Android Package Name
              </label>
              <input
                type="text"
                value={releaseInfo.packageName}
                onChange={(e) =>
                  setReleaseInfo((r) => ({ ...r, packageName: e.target.value }))
                }
                className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1">
                Release Version & Code
              </label>
              <input
                type="text"
                value={releaseInfo.versionName}
                onChange={(e) =>
                  setReleaseInfo((r) => ({ ...r, versionName: e.target.value }))
                }
                className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1">
                4-Digit Owner Security PIN
              </label>
              <input
                type="text"
                maxLength={6}
                value={releaseInfo.adminSecurityPin}
                onChange={(e) =>
                  setReleaseInfo((r) => ({
                    ...r,
                    adminSecurityPin: e.target.value.replace(/\D/g, ''),
                  }))
                }
                className="w-full px-3 py-2 font-mono font-bold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div className="flex items-end pb-1">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={releaseInfo.adminPinEnabled}
                  onChange={(e) =>
                    setReleaseInfo((r) => ({
                      ...r,
                      adminPinEnabled: e.target.checked,
                    }))
                  }
                  className="rounded border-slate-300"
                />
                <span className="text-slate-700 dark:text-slate-300 font-medium">
                  Require PIN on Console Launch
                </span>
              </label>
            </div>
          </div>

          <div className="pt-2 flex items-center justify-between">
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(
                    releaseInfo.sha256Fingerprint
                  );
                  onShowToast('Copied SHA-256 fingerprint to clipboard.');
                } catch {
                  // ignore
                }
              }}
              className="px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy SHA-256</span>
            </button>

            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-slate-950 bg-amber-500 hover:bg-amber-600 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save PIN & Package Settings</span>
            </button>
          </div>
        </form>
      </div>
    </section>
  );
};
