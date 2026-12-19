/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Booking,
  BookingStatus,
  TariffPlan,
  FleetDriver,
  FleetVehicle,
  SupportTicket,
  DriverDutyStatus,
  DEFAULT_TARIFF_PLANS,
  INITIAL_SAMPLE_DRIVERS,
  BLUEPRINT_CONSTRAINTS,
  OFFICIAL_GSTIN,
  OFFICIAL_LOGO_URL,
  sanitizeString,
  clampNumber,
  formatINR,
  isSampleDemoDriver,
  normalizeIncomingBooking,
  sortBookingsNewestFirst,
} from './types/safar';
import {
  adminApi,
  AdminProfile,
  ActiveSessionInfo,
  AdminNotification,
  CashfreeTransactionRecord,
  FareChangeHistoryEntry,
  Permission,
  maskPhoneNumber,
} from './lib/adminApi';
import { LoginScreen } from './components/LoginScreen';
import { AssignDriverModal } from './components/AssignDriverModal';
import { GstInvoiceModal } from './components/GstInvoiceModal';
import { CustomerMyRidesDrawer } from './components/CustomerMyRidesDrawer';
import { AddDriverModal } from './components/AddDriverModal';
import { WhatsAppDispatchModal } from './components/WhatsAppDispatchModal';
import { BillGeneratorModule } from './components/BillGeneratorModule';
import {
  PickupOtpVerifyModal,
  CompleteRideBillingModal,
  PickupOtpConfirmPayload,
  CompleteRideBillingPayload,
} from './components/RideDispatchWorkflowModals';
import {
  CustomersDirectoryModule,
  AbandonedRideSearchesModule,
  GatewaysAndApisModule,
  SecurityAndApkModule,
} from './components/CustomersGatewaysApkModules';
import {
  BookingDetailAndWorkflowModal,
  VehicleFleetManagementModule,
  SupportAndComplaintsModule,
  WebsiteAppCmsAndNotificationsModule,
  BusinessReportsAndAnalyticsModule,
} from './components/EnterpriseOperationsModules';
import { EnterpriseOverviewDashboard } from './components/EnterpriseOverviewDashboard';
import {
  ForcePasswordChangeModal,
  CashfreePaymentsModule,
  AdminUsersAndRolesModule,
  SecurityAuditLogsModule,
  NotificationsCenterModule,
  EnterpriseSettingsModule,
  SensitiveActionConfirmModal,
  FareChangeHistoryPanel,
} from './components/EnterpriseSecurityCashfreeModules';
import { BookingIdFirestoreSearchBar } from './components/BookingIdFirestoreSearchBar';
import {
  BOOKING_BROADCAST_CHANNEL,
  FirestoreSyncDiagnosticState,
  PRIMARY_BOOKINGS_COLLECTION,
  clearAllBookingsFreshStart,
  deleteBookingFromSupabase,
  fetchAllBookingsFromSupabase,
  generateUniqueBookingId,
  invokeCreateWhatsAppTemplates,
  normalizeBookingIdInput,
  persistBookingToFirestore,
  subscribeToRealtimeCustomerBookings,
} from './lib/bookingSyncService';
import {
  Search,
  UserPlus,
  CheckCircle2,
  FileText,
  Download,
  Sliders,
  Receipt,
  LayoutGrid,
  Plus,
  RefreshCw,
  LogOut,
  Smartphone,
  Calculator,
  XCircle,
  AlertTriangle,
  Save,
  Users,
  ShieldCheck,
  Sun,
  Moon,
  Wallet,
  Stamp,
  MessageSquare,
  Globe,
  Package,
  MapPin,
  Phone,
  Car,
  BarChart3,
  Headphones,
  Megaphone,
  ClipboardList,
  Menu,
  X,
  ChevronLeft,
  ChevronRight,
  Bell,
  CreditCard,
  Activity,
  Settings,
  UserCog,
  Navigation,
  KeyRound,
} from 'lucide-react';

type ActiveModule =
  | 'overview-dashboard'
  | 'control-room'
  | 'live-rides'
  | 'abandoned-searches'
  | 'bill-generator'
  | 'cashfree-payments'
  | 'customers'
  | 'tariff-engine'
  | 'driver-fleet'
  | 'vehicle-fleet'
  | 'support-desk'
  | 'cms-portal'
  | 'reports-analytics'
  | 'gateways-apis'
  | 'notifications'
  | 'admin-users'
  | 'security-logs'
  | 'settings'
  | 'security-apk'
  | 'billing-logs';

type DispatchStatusFilter =
  | 'All'
  | 'Pending Driver'
  | 'Driver Allotted'
  | 'Active'
  | 'Completed'
  | 'Cancelled';

type TripCategoryFilter =
  | 'All'
  | 'One-Way'
  | 'Round-Trip'
  | 'Local'
  | 'Airport';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class FirestoreErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected database error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-red-700 dark:text-red-400 font-extrabold text-sm">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Operations Database Notice</span>
            </div>
            <pre className="p-3 bg-slate-100 dark:bg-slate-950 rounded-lg text-xs font-mono text-slate-800 dark:text-slate-200 overflow-x-auto whitespace-pre-wrap">
              {this.state.errorMessage}
            </pre>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-xs font-extrabold text-white bg-slate-900 dark:bg-amber-500 dark:text-slate-950 rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              Reload Control Room
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function loadInitialBookings(): Booking[] {
  try {
    const saved = localStorage.getItem('safar_local_bookings');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const sorted = sortBookingsNewestFirst(parsed.filter(Boolean));
        localStorage.setItem('safar_local_bookings', JSON.stringify(sorted));
        return sorted;
      }
    }
    localStorage.setItem('safar_local_bookings', JSON.stringify([]));
  } catch {
    // ignore corrupt storage
  }
  return [];
}

function loadInitialTariffs(): TariffPlan[] {
  try {
    const saved = localStorage.getItem('safar_local_tariffs');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  return DEFAULT_TARIFF_PLANS.map((t) => ({
    ...t,
    createdBy: 'direct_admin',
  }));
}

function loadInitialDrivers(): FleetDriver[] {
  const seedDrivers: FleetDriver[] = INITIAL_SAMPLE_DRIVERS.map((d) => ({
    ...d,
    createdBy: 'direct_admin',
  }));
  try {
    const saved = localStorage.getItem('safar_local_drivers');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const realOnly = parsed.filter(
          (d: FleetDriver) => d && !isSampleDemoDriver(d)
        );
        if (realOnly.length > 0) {
          return realOnly;
        }
      }
    }
    localStorage.setItem('safar_local_drivers', JSON.stringify(seedDrivers));
  } catch {
    // ignore
  }
  return seedDrivers;
}

function loadInitialVehicles(): FleetVehicle[] {
  try {
    const saved = localStorage.getItem('safar_fleet_vehicles');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

function loadInitialSupportTickets(): SupportTicket[] {
  try {
    const saved = localStorage.getItem('safar_support_tickets');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

/**
 * Bookings and real-time operations are backed by Supabase (`public.bookings` & `public.ride_searches`).
 */

function AdminDashboard() {
  // Server-Side Authenticated Owner/Admin Session State (HttpOnly Cookie + Memory CSRF)
  const [currentAdmin, setCurrentAdmin] = useState<AdminProfile | null>(null);
  const [activeSessions, setActiveSessions] = useState<ActiveSessionInfo[]>([]);
  const [authReady, setAuthReady] = useState(false);
  const [activeModule, setActiveModule] =
    useState<ActiveModule>('overview-dashboard');

  // Enterprise Collapsible Sidebar & Mobile Drawer State
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  // Server-Backed Enterprise Operations Data
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [cashfreeTransactions, setCashfreeTransactions] = useState<
    CashfreeTransactionRecord[]
  >([]);
  const [fareHistory, setFareHistory] = useState<FareChangeHistoryEntry[]>([]);
  const [pendingConfirmAction, setPendingConfirmAction] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => Promise<void> | void;
  } | null>(null);

  // Dual-Theme (Enterprise Light Default / Dark Mode Optional)
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    return localStorage.getItem('safar_admin_theme_v2') === 'dark';
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem('safar_admin_theme_v2', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  // Real-Time Operational State
  const [bookings, setBookings] = useState<Booking[]>(loadInitialBookings);
  const [tariffs, setTariffs] = useState<TariffPlan[]>(loadInitialTariffs);
  const [drivers, setDrivers] = useState<FleetDriver[]>(loadInitialDrivers);
  const [vehicles, setVehicles] = useState<FleetVehicle[]>(loadInitialVehicles);
  const [supportTickets, setSupportTickets] = useState<SupportTicket[]>(
    loadInitialSupportTickets
  );
  const [dataLoading, setDataLoading] = useState(false);
  const [bookingsFetchError, setBookingsFetchError] = useState<string | null>(
    null
  );
  const [seedingData, setSeedingData] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [syncingTemplatesHeader, setSyncingTemplatesHeader] = useState(false);
  const [liveEdgeFunctionJson, setLiveEdgeFunctionJson] = useState<{
    action: string;
    title: string;
    response: unknown;
  } | null>(null);
  const [firestoreSyncDiag, setFirestoreSyncDiag] =
    useState<FirestoreSyncDiagnosticState>({
      status: 'connecting',
      activeCollection: PRIMARY_BOOKINGS_COLLECTION,
      activeDatabase: 'supabase.co (public.bookings)',
      totalCloudDocs: 0,
      lastSyncedAt: null,
      lastErrorCode: null,
      lastErrorMessage: null,
      collectionCounts: {},
    });

  // Control Room Filters (Status + Trip Category + Payment Status + Date + Search)
  const [searchQuery, setSearchQuery] = useState('');
  const [pickupDateFilter, setPickupDateFilter] = useState('');
  const [statusFilter, setStatusFilter] =
    useState<DispatchStatusFilter>('All');
  const [categoryFilter, setCategoryFilter] =
    useState<TripCategoryFilter>('All');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<
    'All' | 'Advance Paid' | 'Full Paid' | 'Pending Balance'
  >('All');

  // Driver & Fleet Filters
  const [driverSearchQuery, setDriverSearchQuery] = useState('');
  const [driverDutyFilter, setDriverDutyFilter] = useState<
    'All' | DriverDutyStatus
  >('All');

  // Modals & Drawers
  const [assignDriverTarget, setAssignDriverTarget] = useState<Booking | null>(
    null
  );
  const [bookingDetailTarget, setBookingDetailTarget] =
    useState<Booking | null>(null);
  const [invoiceTarget, setInvoiceTarget] = useState<Booking | null>(null);
  const [whatsAppTarget, setWhatsAppTarget] = useState<Booking | null>(null);
  const [billGeneratorBookingTarget, setBillGeneratorBookingTarget] =
    useState<Booking | null>(null);
  const [myRidesPreviewTarget, setMyRidesPreviewTarget] =
    useState<Booking | null>(null);
  const [pickupOtpTarget, setPickupOtpTarget] = useState<Booking | null>(null);
  const [completeBillingTarget, setCompleteBillingTarget] =
    useState<Booking | null>(null);
  const [showAddDriverModal, setShowAddDriverModal] = useState(false);
  const [showSyncIncomingModal, setShowSyncIncomingModal] = useState(false);
  const [syncRawText, setSyncRawText] = useState('');
  const [syncBookingDraft, setSyncBookingDraft] = useState({
    bookingId: `SIC${Math.floor(3000 + Math.random() * 6000)}`,
    customerName: '',
    customerPhone: '+91 ',
    pickupCity: 'New Delhi',
    dropCity: '',
    pickupDate: new Date().toISOString().slice(0, 10),
    pickupTime: '08:30 AM',
    tripType: 'Round Trip Outstation' as Booking['tripType'],
    vehicleCategory: 'Sedan' as Booking['vehicleCategory'],
    distanceKm: 300,
    tripDays: 1,
    sameDayReturn: true,
    perKmRate: 14,
    baseFare: 4200,
    driverAllowance: 300,
    tollTax: 450,
    stateTax: 350,
    marketDiscount: 200,
    advancePaid: 1000,
  });

  // Tariff Editor Draft State
  const [tariffDrafts, setTariffDrafts] = useState<Record<string, TariffPlan>>(
    () => {
      const initial = loadInitialTariffs();
      const map: Record<string, TariffPlan> = {};
      initial.forEach((t) => {
        map[t.categoryId] = { ...t };
      });
      return map;
    }
  );
  const [savingTariffId, setSavingTariffId] = useState<string | null>(null);
  const [globalDiscountToggleBusy, setGlobalDiscountToggleBusy] =
    useState(false);

  // Live Outstation Fare & Commission Simulator (Default 1 Day Same-Day Return)
  const [simCategory, setSimCategory] =
    useState<TariffPlan['categoryId']>('sedan');
  const [simDistanceKm, setSimDistanceKm] = useState(300);
  const [simDays, setSimDays] = useState(1);
  const [simTripMode, setSimTripMode] = useState<'round' | 'oneway'>('round');
  const [simCommissionPct, setSimCommissionPct] = useState(12);
  const [simQuoteRoute, setSimQuoteRoute] = useState('New Delhi → Chandigarh');
  const [simQuotePhone, setSimQuotePhone] = useState('+91 ');

  // Billing Logs Filter
  const [billingCustomerSearch, setBillingCustomerSearch] = useState('');
  const [billingPaymentFilter, setBillingPaymentFilter] = useState<
    'All' | '20% Advance' | 'Full Paid'
  >('All');

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 4000);
  };

  const hasPerm = useCallback(
    (perm: Permission): boolean => {
      if (!currentAdmin) return false;
      return currentAdmin.permissions.includes(perm);
    },
    [currentAdmin]
  );

  const refreshServerSession = useCallback(async (preserveOnError = false) => {
    try {
      const me = await adminApi.getMe();
      setCurrentAdmin(me.admin);
      setActiveSessions(me.activeSessions || []);
    } catch {
      if (!preserveOnError) {
        setCurrentAdmin(null);
        setActiveSessions([]);
      }
    } finally {
      setAuthReady(true);
    }
  }, []);

  const refreshAdminServerModules = useCallback(
    async (admin: AdminProfile) => {
      if (admin.mustChangePassword) return;
      try {
        const notifRes = await adminApi.getNotifications();
        setNotifications(notifRes.notifications || []);
      } catch {
        // ignore if unauthorized
      }
      if (admin.permissions.includes('payments:read')) {
        try {
          const cfRes = await adminApi.getCashfreeStatus();
          setCashfreeTransactions(cfRes.transactions || []);
        } catch {
          // ignore
        }
      }
      if (admin.permissions.includes('fares:read')) {
        try {
          const fareRes = await adminApi.getFareHistory();
          setFareHistory(fareRes.history || []);
        } catch {
          // ignore
        }
      }
    },
    []
  );

  // Verify existing server-side HttpOnly session on mount
  useEffect(() => {
    void refreshServerSession();
  }, [refreshServerSession]);

  // Load server-backed notifications, Cashfree transactions, and fare change logs once authenticated
  useEffect(() => {
    if (currentAdmin && !currentAdmin.mustChangePassword) {
      void refreshAdminServerModules(currentAdmin);
    }
  }, [currentAdmin, refreshAdminServerModules]);

  // Real-time Supabase customer bookings listener (only when authenticated & password rotation complete)
  useEffect(() => {
    if (!authReady || !currentAdmin || currentAdmin.mustChangePassword) {
      setDataLoading(false);
      return;
    }

    setDataLoading(true);
    const unsubRealtimeBookings = subscribeToRealtimeCustomerBookings({
      onBookingsSnapshot: (
        cloudBookings,
        { source, addedBookings, removedBookingIds, isInitialLoad }
      ) => {
        setBookingsFetchError(null);

        if (source === 'supabase-fresh-start-reset') {
          setBookings([]);
          try {
            localStorage.setItem('safar_local_bookings', JSON.stringify([]));
          } catch {
            // ignore
          }
          setDataLoading(false);
          return;
        }

        const isAuthoritativeFullFetch =
          source === 'supabase-initial-fetch' ||
          source === 'supabase-auto-sync' ||
          source.endsWith('-reconcile');

        const removedSet = new Set(removedBookingIds);

        setBookings((prev) => {
          const byId = new Map<string, Booking>();

          if (!isAuthoritativeFullFetch) {
            prev.forEach((b) => {
              if (b && b.bookingId && !removedSet.has(b.bookingId)) {
                byId.set(b.bookingId, b);
              }
            });
          }

          cloudBookings.forEach((b) => {
            if (b && b.bookingId) {
              byId.set(b.bookingId, b);
            }
          });

          const merged = sortBookingsNewestFirst(Array.from(byId.values()));
          try {
            localStorage.setItem(
              'safar_local_bookings',
              JSON.stringify(merged)
            );
          } catch {
            // ignore storage quota errors
          }
          return merged;
        });

        setDataLoading(false);

        if (!isInitialLoad && addedBookings.length > 0) {
          const latest = addedBookings[0];
          setStatusFilter((prevStatus) =>
            prevStatus !== 'All' && prevStatus !== 'Pending Driver'
              ? 'All'
              : prevStatus
          );
          setCategoryFilter('All');
          setPickupDateFilter('');
          showToast(
            `New Customer Booking Live Synced: ${latest.bookingId} (${latest.customerName} • ${latest.pickupCity} → ${latest.dropCity})`
          );
        }
      },
      onError: (errMsg) => {
        setBookingsFetchError(errMsg);
        setDataLoading(false);
      },
      onDiagnosticChange: (diag) => {
        setFirestoreSyncDiag(diag);
      },
    });

    return () => {
      unsubRealtimeBookings();
    };
  }, [authReady, currentAdmin]);

  // Cross-tab & customer portal real-time booking sync listener (Storage + BroadcastChannel)
  useEffect(() => {
    const handleStorageSync = (e: StorageEvent) => {
      if (e.key === 'safar_local_bookings' && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          if (Array.isArray(parsed)) {
            const realOnly: Booking[] = [];
            parsed.forEach((b: Record<string, unknown>, idx: number) => {
              if (!b) return;
              const norm = normalizeIncomingBooking(
                String(b.bookingId || b.id || `SIC${2700 + idx}`),
                b
              );
              if (norm) {
                realOnly.push(norm);
              }
            });
            setBookings(sortBookingsNewestFirst(realOnly));
          }
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('storage', handleStorageSync);

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(BOOKING_BROADCAST_CHANNEL);
      bc.onmessage = (ev) => {
        if (ev.data?.type === 'BOOKINGS_CLEARED') {
          setBookings([]);
          return;
        }
        if (ev.data?.type === 'BOOKING_UPSERT' && ev.data?.booking) {
          const incoming = normalizeIncomingBooking(
            String(ev.data.booking.bookingId || ''),
            ev.data.booking as Record<string, unknown>
          );
          if (incoming) {
            setBookings((prev) => {
              const filtered = prev.filter(
                (b) => b.bookingId !== incoming.bookingId
              );
              return sortBookingsNewestFirst([incoming, ...filtered]);
            });
          }
        }
      };
    }

    return () => {
      window.removeEventListener('storage', handleStorageSync);
      if (bc) bc.close();
    };
  }, []);

  // Actively fetch & sync ALL live customer bookings from Supabase `bookings` table ordered by `created_at` DESC
  const handleSeedInitialOperationsData = async () => {
    setSeedingData(true);
    try {
      const { bookings: supabaseBookings, error } =
        await fetchAllBookingsFromSupabase();
      if (error) {
        setBookingsFetchError(error);
        showToast(`Supabase fetch failed: ${error}`);
        return;
      }

      setBookingsFetchError(null);
      const cleanBookings = sortBookingsNewestFirst(
        supabaseBookings.filter(Boolean)
      );

      setBookings(cleanBookings);
      try {
        localStorage.setItem(
          'safar_local_bookings',
          JSON.stringify(cleanBookings)
        );
      } catch {
        // ignore
      }

      showToast(
        `Supabase Live Stream refreshed (${cleanBookings.length} booking(s) loaded newest-first).`
      );
    } finally {
      setSeedingData(false);
    }
  };

  // Wipe all bookings from Supabase & local storage (requires Owner confirmation)
  const executeClearAllBookingsFreshStart = async () => {
    setSeedingData(true);
    try {
      await clearAllBookingsFreshStart();
      localStorage.setItem('safar_fresh_reset_dec2026_v1', 'done');
      setBookings([]);
      setSearchQuery('');
      setPickupDateFilter('');
      setStatusFilter('All');
      setCategoryFilter('All');
      setPaymentStatusFilter('All');
      void adminApi.logAuditEvent({
        action: 'BOOKINGS_BULK_CLEARED',
        category: 'BOOKING',
        recordRef: 'ALL_BOOKINGS',
        details: 'Cleared all booking records from Control Room & Supabase.',
      });
      showToast(
        'All old bookings cleared from Admin Console & Supabase. Ready for fresh live customer bookings.'
      );
    } finally {
      setSeedingData(false);
    }
  };

  const handleClearAllBookingsFreshStart = () => {
    if (!hasPerm('bookings:cancel')) {
      showToast('Your role does not have permission to clear bookings.');
      return;
    }
    setPendingConfirmAction({
      title: 'Clear All Bookings?',
      description:
        'This removes all current booking rows from the admin view and Supabase bookings table. Use only for a deliberate fresh start.',
      confirmLabel: 'Confirm Clear All',
      danger: true,
      onConfirm: executeClearAllBookingsFreshStart,
    });
  };

  // Delete a booking record (with confirmation modal + audit trail)
  const executeDeleteBooking = async (bookingId: string) => {
    const updatedList = bookings.filter((b) => b.bookingId !== bookingId);
    setBookings(updatedList);
    localStorage.setItem('safar_local_bookings', JSON.stringify(updatedList));
    void adminApi.logAuditEvent({
      action: 'BOOKING_DELETED',
      category: 'BOOKING',
      recordRef: bookingId,
      details: `Deleted booking ${bookingId} from Control Room & Supabase.`,
    });
    showToast(`Removed booking ${bookingId} from Control Room & Supabase.`);

    await deleteBookingFromSupabase(bookingId);
  };

  const handleDeleteBooking = (bookingId: string) => {
    if (!hasPerm('bookings:cancel')) {
      showToast('Your role does not have permission to delete bookings.');
      return;
    }
    setPendingConfirmAction({
      title: `Delete Booking ${bookingId}?`,
      description: `Permanently delete booking ${bookingId} from the Admin Control Room and Supabase. This action is recorded in the audit log.`,
      confirmLabel: 'Delete Booking',
      danger: true,
      onConfirm: () => executeDeleteBooking(bookingId),
    });
  };

  // Assign driver details, vehicle, status (Pending -> Driver Allotted -> Active -> Completed -> Cancelled) & Toll/State Tax handler — Instant Optimistic Update + Supabase Sync
  const handleAssignDriver = async (
    bookingId: string,
    driverDetails: {
      driverName: string;
      driverPhone: string;
      vehicleNumber: string;
      vehicleModel: string;
      markConfirmed: boolean;
      nextStatus?: BookingStatus;
      tollTax?: number;
      stateTax?: number;
      driverAllowance?: number;
    }
  ) => {
    const target = bookings.find((b) => b.bookingId === bookingId);
    if (!target) return;

    const nextStatus: BookingStatus =
      driverDetails.nextStatus ||
      (driverDetails.markConfirmed ? 'Driver Allotted' : target.status);

    const cleanName = sanitizeString(
      driverDetails.driverName,
      BLUEPRINT_CONSTRAINTS.MAX_DRIVER_NAME
    );
    const cleanPhone = sanitizeString(
      driverDetails.driverPhone,
      BLUEPRINT_CONSTRAINTS.MAX_PHONE
    );
    const cleanPlate = sanitizeString(
      driverDetails.vehicleNumber,
      BLUEPRINT_CONSTRAINTS.MAX_VEHICLE_NUMBER
    );
    const cleanModel = sanitizeString(
      driverDetails.vehicleModel,
      BLUEPRINT_CONSTRAINTS.MAX_VEHICLE_MODEL
    );

    const nextToll =
      driverDetails.tollTax !== undefined
        ? clampNumber(driverDetails.tollTax, 0, 500000)
        : target.tollTax ?? 0;
    const nextStateTax =
      driverDetails.stateTax !== undefined
        ? clampNumber(driverDetails.stateTax, 0, 500000)
        : target.stateTax;
    const nextDa =
      driverDetails.driverAllowance !== undefined
        ? clampNumber(driverDetails.driverAllowance, 0, 500000)
        : target.driverAllowance;

    const deltaTaxable =
      nextToll -
      (target.tollTax || 0) +
      (nextStateTax - (target.stateTax || 0)) +
      (nextDa - (target.driverAllowance || 0));

    const taxable = Math.max(
      0,
      target.baseFare +
        nextDa +
        nextToll +
        nextStateTax +
        (target.nightCharges || 0) -
        (target.marketDiscount || 0)
    );
    const nextGst = Math.round(taxable * 0.05);
    const rawRecomputedTotal = taxable + nextGst;
    const nextTotalFare = Math.max(
      rawRecomputedTotal,
      (target.totalFare || 0) + Math.round(deltaTaxable * 1.05)
    );
    const isCompleting = nextStatus === 'Completed';
    const nextAdvancePaid = isCompleting ? nextTotalFare : target.advancePaid;
    const nextBalance = isCompleting
      ? 0
      : Math.max(0, nextTotalFare - target.advancePaid);
    const nextInvoiceNo = isCompleting
      ? target.invoiceNumber ||
        `INV-SIC${target.bookingId.replace(/^SIC-?/i, '')}`
      : target.invoiceNumber;

    const nextWorkflowStage =
      nextStatus === 'Completed'
        ? 'Trip Completed'
        : nextStatus === 'Active'
          ? 'Driver Reached Pickup'
          : nextStatus === 'Driver Allotted' || nextStatus === 'Confirmed'
            ? 'Driver Assigned'
            : nextStatus === 'Cancelled'
              ? 'Admin Cancelled'
              : target.workflowStage || 'Requested';

    const nextRawStatus =
      nextStatus === 'Completed'
        ? 'COMPLETED'
        : nextStatus === 'Active'
          ? 'PICKUP_READY'
          : nextStatus === 'Driver Allotted'
            ? 'DRIVER_ASSIGNED'
            : nextStatus === 'Confirmed'
              ? 'CONFIRMED'
              : nextStatus === 'Cancelled'
                ? 'CANCELLED'
                : 'PENDING';

    const updatedRecord: Booking = {
      ...target,
      driverName: cleanName,
      driverPhone: cleanPhone,
      vehicleNumber: cleanPlate,
      vehicleModel: cleanModel,
      status: nextStatus,
      rawStatus: nextRawStatus,
      workflowStage: nextWorkflowStage,
      tollTax: nextToll,
      stateTax: nextStateTax,
      driverAllowance: nextDa,
      gstAmount: nextGst,
      totalFare: nextTotalFare,
      advancePaid: nextAdvancePaid,
      balanceAmount: nextBalance,
      invoiceNumber: nextInvoiceNo,
      invoiceReady: isCompleting ? true : target.invoiceReady,
    };

    const updated = bookings.map((b) =>
      b.bookingId === bookingId ? updatedRecord : b
    );
    setBookings(updated);
    localStorage.setItem('safar_local_bookings', JSON.stringify(updated));

    if (myRidesPreviewTarget?.bookingId === bookingId) {
      setMyRidesPreviewTarget(updatedRecord);
    }

    void adminApi.logAuditEvent({
      action: 'DRIVER_ASSIGNED',
      category: 'BOOKING',
      recordRef: bookingId,
      details: `Assigned ${cleanName} (${cleanPlate}) to ${bookingId} with status ${nextStatus}.`,
    });

    showToast(
      `Assigned ${cleanName} (${cleanPlate}) to ${bookingId} · Status: ${nextStatus} · Toll ₹${nextToll} / State Tax ₹${nextStateTax} synced to Supabase.`
    );

    await persistBookingToFirestore(updatedRecord, updated);
  };

  const mapStatusToDbRawStatus = (
    nextStatus: BookingStatus,
    fallbackRaw?: string
  ): string => {
    if (nextStatus === 'Completed') return 'COMPLETED';
    if (nextStatus === 'Active') return 'PICKUP_READY';
    if (nextStatus === 'Driver Allotted') return 'DRIVER_ASSIGNED';
    if (nextStatus === 'Confirmed') return 'CONFIRMED';
    if (nextStatus === 'Cancelled') return 'CANCELLED';
    return fallbackRaw && fallbackRaw.trim() ? fallbackRaw.trim() : 'PENDING';
  };

  // One-click status changer (with confirmation on cancellation + audit trail)
  const executeStatusChange = async (
    booking: Booking,
    nextStatus: BookingStatus
  ) => {
    const isCompleting = nextStatus === 'Completed';
    const generatedInvoiceNo = isCompleting
      ? booking.invoiceNumber && booking.invoiceNumber.startsWith('INV-')
        ? booking.invoiceNumber
        : `INV-SIC${booking.bookingId.replace(/^SIC-?/i, '')}`
      : booking.invoiceNumber;

    const updatedAdvancePaid = isCompleting
      ? booking.totalFare
      : booking.advancePaid;
    const updatedBalance = isCompleting ? 0 : booking.balanceAmount;
    const nextWorkflowStage =
      nextStatus === 'Completed'
        ? 'Trip Completed'
        : nextStatus === 'Active'
          ? 'Trip Started'
          : nextStatus === 'Driver Allotted'
            ? 'Driver Assigned'
            : nextStatus === 'Confirmed'
              ? 'Confirmed'
              : nextStatus === 'Cancelled'
                ? 'Admin Cancelled'
                : 'Requested';

    const nextRawStatus = mapStatusToDbRawStatus(nextStatus, booking.rawStatus);

    const updatedRecord: Booking = {
      ...booking,
      status: nextStatus,
      rawStatus: nextRawStatus,
      workflowStage: nextWorkflowStage,
      invoiceNumber: generatedInvoiceNo,
      invoiceReady: isCompleting ? true : booking.invoiceReady,
      advancePaid: updatedAdvancePaid,
      balanceAmount: updatedBalance,
    };

    const updated = bookings.map((b) =>
      b.bookingId === booking.bookingId ? updatedRecord : b
    );
    setBookings(updated);
    localStorage.setItem('safar_local_bookings', JSON.stringify(updated));

    if (myRidesPreviewTarget?.bookingId === booking.bookingId) {
      setMyRidesPreviewTarget(updatedRecord);
    }

    void adminApi.logAuditEvent({
      action: nextStatus === 'Cancelled' ? 'BOOKING_CANCELLED' : 'BOOKING_STATUS_UPDATED',
      category: 'BOOKING',
      recordRef: booking.bookingId,
      details: `Updated booking ${booking.bookingId} status from ${booking.status} to ${nextStatus} (${nextRawStatus}).`,
      notify:
        nextStatus === 'Cancelled'
          ? {
              title: `Booking ${booking.bookingId} Cancelled`,
              message: `${booking.customerName} (${booking.pickupCity} → ${booking.dropCity}) marked Cancelled.`,
              category: 'BOOKING',
              priority: 'HIGH',
            }
          : undefined,
    });

    showToast(
      isCompleting
        ? `Marked ${booking.bookingId} Completed in Supabase. Final GST Invoice (${generatedInvoiceNo}) is now unlocked.`
        : `Updated ${booking.bookingId} status to ${nextStatus} in Supabase.`
    );

    await persistBookingToFirestore(updatedRecord, updated);
  };

  // Stage 3: Admin Pickup OTP Verification handler -> marks ride PICKUP_READY (Active)
  const handleConfirmPickupOtp = async (
    booking: Booking,
    payload: PickupOtpConfirmPayload
  ) => {
    const nowIso = new Date().toISOString();
    const auditNote = payload.usedAdminOverride
      ? `[Admin OTP Override: ${payload.overrideReason || 'Verified by Admin'}]`
      : `[Pickup OTP ${payload.otpCode} verified by Admin]`;
    const combinedNotes = [booking.internalNotes, auditNote]
      .filter(Boolean)
      .join(' · ');

    const updatedRecord: Booking = {
      ...booking,
      status: 'Active',
      rawStatus: 'PICKUP_READY',
      workflowStage: 'Trip Started',
      pickupOtpVerified: true,
      pickupOtpVerifiedAt: nowIso,
      startOdometerKm: payload.startOdometerKm ?? booking.startOdometerKm,
      internalNotes: combinedNotes,
      auditHistory: [
        ...(booking.auditHistory || []),
        {
          timestamp: nowIso,
          actor: currentAdmin?.username || 'admin',
          stage: 'Pickup Ready (OTP Verified)',
          note: payload.usedAdminOverride
            ? `Admin override used (${payload.overrideReason || 'Phone verified'})${
                payload.startOdometerKm ? ` · Start Odo ${payload.startOdometerKm} KM` : ''
              }`
            : `Customer Pickup OTP ${payload.otpCode} verified${
                payload.startOdometerKm ? ` · Start Odo ${payload.startOdometerKm} KM` : ''
              }`,
        },
      ],
    };

    const updated = bookings.map((b) =>
      b.bookingId === booking.bookingId ? updatedRecord : b
    );
    setBookings(updated);
    localStorage.setItem('safar_local_bookings', JSON.stringify(updated));

    if (myRidesPreviewTarget?.bookingId === booking.bookingId) {
      setMyRidesPreviewTarget(updatedRecord);
    }

    void adminApi.logAuditEvent({
      action: 'PICKUP_OTP_VERIFIED',
      category: 'BOOKING',
      recordRef: booking.bookingId,
      details: `${booking.bookingId} marked PICKUP_READY via ${
        payload.usedAdminOverride ? 'Admin Override' : 'Customer 4-digit OTP'
      }.${payload.startOdometerKm ? ` Start Odometer: ${payload.startOdometerKm} KM.` : ''}`,
    });

    const { syncedToCloud, error } = await persistBookingToFirestore(
      updatedRecord,
      updated
    );
    showToast(
      syncedToCloud
        ? `Pickup OTP verified for ${booking.bookingId}! Ride is now PICKUP READY — proceed to Complete & Bill when trip ends.`
        : `Pickup OTP verified locally for ${booking.bookingId}${error ? ` (Supabase sync warning: ${error})` : ''}.`
    );
  };

  // Stage 4: Complete Ride & Final Billing Settlement handler (Extra KM + Customer Toll + Auto GST Invoice)
  const handleCompleteRideWithBill = async (
    booking: Booking,
    payload: CompleteRideBillingPayload
  ) => {
    const nowIso = new Date().toISOString();
    const generatedInvoiceNo =
      booking.invoiceNumber && booking.invoiceNumber.startsWith('INV-')
        ? booking.invoiceNumber
        : `INV-SIC${booking.bookingId.replace(/^SIC-?/i, '') || '2608'}`;

    const summaryTag = [
      payload.extraKm > 0
        ? `Extra KM: ${payload.extraKm} KM × ₹${payload.extraKmRate} = ₹${payload.extraKmCharge}`
        : null,
      payload.tollTax > 0 ? `Toll: ₹${payload.tollTax}` : null,
      payload.stateTax > 0 ? `State Tax: ₹${payload.stateTax}` : null,
      payload.parkingCharges > 0 ? `Parking: ₹${payload.parkingCharges}` : null,
      payload.paymentSettlementMode
        ? `Settled via: ${payload.paymentSettlementMode}`
        : null,
    ]
      .filter(Boolean)
      .join(' | ');

    const finalNotes = [payload.billingNote, summaryTag]
      .filter(Boolean)
      .join(' — ');

    const updatedRecord: Booking = {
      ...booking,
      status: 'Completed',
      rawStatus: 'COMPLETED',
      workflowStage: 'Trip Completed',
      bookedDistanceKm: payload.bookedDistanceKm,
      distanceKm: payload.actualTotalDistanceKm,
      extraKm: payload.extraKm,
      extraKmRate: payload.extraKmRate,
      extraKmCharge: payload.extraKmCharge,
      startOdometerKm: payload.startOdometerKm ?? booking.startOdometerKm,
      endOdometerKm: payload.endOdometerKm ?? booking.endOdometerKm,
      baseFare: payload.baseCabFare,
      driverAllowance: payload.driverAllowance,
      tollTax: payload.tollTax,
      stateTax: payload.stateTax,
      parkingCharges: payload.parkingCharges,
      nightCharges: payload.nightCharges,
      marketDiscount: payload.marketDiscount,
      gstAmount: payload.gstAmount,
      totalFare: payload.finalTotalFare,
      advancePaid: payload.finalSettledAmount,
      balanceAmount: payload.balanceAmount,
      paymentMode:
        payload.balanceAmount === 0 ? 'Full Paid' : booking.paymentMode,
      paymentSettlementMode: payload.paymentSettlementMode,
      invoiceNumber: generatedInvoiceNo,
      invoiceReady: true,
      completedAt: nowIso,
      internalNotes: finalNotes,
      auditHistory: [
        ...(booking.auditHistory || []),
        {
          timestamp: nowIso,
          actor: currentAdmin?.username || 'admin',
          stage: 'Trip Completed & Final Bill Published',
          note: `Invoice ${generatedInvoiceNo} · Total ${formatINR(payload.finalTotalFare)} · ${payload.actualTotalDistanceKm} KM (${payload.extraKm} Extra KM) · Toll ₹${payload.tollTax}`,
        },
      ],
    };

    const updated = bookings.map((b) =>
      b.bookingId === booking.bookingId ? updatedRecord : b
    );
    setBookings(updated);
    localStorage.setItem('safar_local_bookings', JSON.stringify(updated));

    if (myRidesPreviewTarget?.bookingId === booking.bookingId) {
      setMyRidesPreviewTarget(updatedRecord);
    }

    void adminApi.logAuditEvent({
      action: 'TRIP_COMPLETED_BILLED',
      category: 'BOOKING',
      recordRef: booking.bookingId,
      details: `Completed ${booking.bookingId} (${generatedInvoiceNo}) · Total ${formatINR(payload.finalTotalFare)} · Extra KM ${payload.extraKm} (₹${payload.extraKmCharge}) · Toll ₹${payload.tollTax}.`,
    });

    const { syncedToCloud, error } = await persistBookingToFirestore(
      updatedRecord,
      updated
    );
    showToast(
      syncedToCloud
        ? `Ride ${booking.bookingId} Completed! Final Bill (${formatINR(payload.finalTotalFare)}) published to Customer App & GST Invoice ${generatedInvoiceNo} is ready.`
        : `Ride ${booking.bookingId} Completed locally (${formatINR(payload.finalTotalFare)})${error ? ` · Supabase warning: ${error}` : ''}.`
    );

    // Automatically open the official GST Tax Invoice so Admin can immediately download PDF or share on WhatsApp
    setInvoiceTarget(updatedRecord);
  };

  const handleStatusChange = (
    booking: Booking,
    nextStatus: BookingStatus
  ) => {
    if (nextStatus === 'Active') {
      // Stage 3: Pickup Ready requires Admin 4-digit Customer OTP Verification
      setPickupOtpTarget(booking);
      return;
    }
    if (nextStatus === 'Completed') {
      // Stage 4: Completed opens Enterprise Trip Completion & Final Billing Settlement (Extra KM + Toll + GST Bill)
      setCompleteBillingTarget(booking);
      return;
    }
    if (nextStatus === 'Cancelled') {
      if (!hasPerm('bookings:cancel')) {
        showToast('Your role does not have permission to cancel bookings.');
        return;
      }
      setPendingConfirmAction({
        title: `Cancel Booking ${booking.bookingId}?`,
        description: `Mark ${booking.customerName}'s ride (${booking.pickupCity} → ${booking.dropCity}) as Cancelled? This will be logged in the Security & Activity Audit trail.`,
        confirmLabel: 'Confirm Cancellation',
        danger: true,
        onConfirm: () => executeStatusChange(booking, 'Cancelled'),
      });
      return;
    }
    void executeStatusChange(booking, nextStatus);
  };

  // Quick inline Toll Tax, State Permit Tax & Status update handler
  const handleQuickUpdateStatusAndTaxes = async (
    booking: Booking,
    updates: {
      status?: BookingStatus;
      tollTax?: number;
      stateTax?: number;
    }
  ) => {
    const nextStatus = updates.status ?? booking.status;
    const nextToll = clampNumber(
      updates.tollTax ?? booking.tollTax ?? 0,
      0,
      500000
    );
    const nextState = clampNumber(
      updates.stateTax ?? booking.stateTax ?? 0,
      0,
      500000
    );

    const deltaTax =
      nextToll - (booking.tollTax || 0) + (nextState - (booking.stateTax || 0));

    const taxable = Math.max(
      0,
      booking.baseFare +
        booking.driverAllowance +
        nextToll +
        nextState +
        (booking.nightCharges || 0) -
        (booking.marketDiscount || 0)
    );
    const nextGst = Math.round(taxable * 0.05);
    const rawRecomputedTotal = taxable + nextGst;
    const nextTotal = Math.max(
      rawRecomputedTotal,
      (booking.totalFare || 0) + Math.round(deltaTax * 1.05)
    );
    const isCompleting = nextStatus === 'Completed';
    const nextAdvance = isCompleting ? nextTotal : booking.advancePaid;
    const nextBalance = isCompleting
      ? 0
      : Math.max(0, nextTotal - booking.advancePaid);
    const nextInvoiceNo = isCompleting
      ? booking.invoiceNumber ||
        `INV-SIC${booking.bookingId.replace(/^SIC-?/i, '')}`
      : booking.invoiceNumber;

    const updatedRecord: Booking = {
      ...booking,
      status: nextStatus,
      rawStatus: mapStatusToDbRawStatus(nextStatus, booking.rawStatus),
      workflowStage:
        nextStatus === 'Completed'
          ? 'Trip Completed'
          : nextStatus === 'Active'
            ? 'Trip Started'
            : nextStatus === 'Driver Allotted'
              ? 'Driver Assigned'
              : nextStatus === 'Confirmed'
                ? 'Confirmed'
                : nextStatus === 'Cancelled'
                  ? 'Admin Cancelled'
                  : 'Requested',
      tollTax: nextToll,
      stateTax: nextState,
      gstAmount: nextGst,
      totalFare: nextTotal,
      advancePaid: nextAdvance,
      balanceAmount: nextBalance,
      invoiceNumber: nextInvoiceNo,
      invoiceReady: isCompleting ? true : booking.invoiceReady,
    };

    const updatedList = bookings.map((b) =>
      b.bookingId === booking.bookingId ? updatedRecord : b
    );
    setBookings(updatedList);
    localStorage.setItem('safar_local_bookings', JSON.stringify(updatedList));

    if (myRidesPreviewTarget?.bookingId === booking.bookingId) {
      setMyRidesPreviewTarget(updatedRecord);
    }

    showToast(
      `Synced ${booking.bookingId} to Supabase: Status → ${nextStatus} · Toll ₹${nextToll} · State Tax ₹${nextState} · Total ${formatINR(nextTotal)}.`
    );

    await persistBookingToFirestore(updatedRecord, updatedList);
  };

  // Save updated booking from 9-stage Booking Detail & Workflow Modal
  const handleSaveUpdatedBooking = async (updatedBooking: Booking) => {
    const syncedBooking: Booking = {
      ...updatedBooking,
      rawStatus: mapStatusToDbRawStatus(
        updatedBooking.status,
        updatedBooking.rawStatus
      ),
    };
    const updatedList = bookings.map((b) =>
      b.bookingId === syncedBooking.bookingId ? syncedBooking : b
    );
    setBookings(updatedList);
    localStorage.setItem('safar_local_bookings', JSON.stringify(updatedList));
    setBookingDetailTarget(syncedBooking);
    showToast(
      `Saved ${syncedBooking.bookingId} (${syncedBooking.status}) with Toll ₹${syncedBooking.tollTax || 0} & State Tax ₹${syncedBooking.stateTax}.`
    );

    await persistBookingToFirestore(syncedBooking, updatedList);
  };

  // Save single vehicle category tariff (with audit trail & fare change history)
  const handleSaveTariff = async (categoryId: string) => {
    const draft = tariffDrafts[categoryId];
    if (!draft) return;
    if (!hasPerm('fares:write')) {
      showToast('Your role does not have permission to edit fares.');
      return;
    }

    const previous = tariffs.find((t) => t.categoryId === categoryId);
    setSavingTariffId(categoryId);
    try {
      const updated = tariffs.map((t) =>
        t.categoryId === categoryId ? { ...draft } : t
      );
      setTariffs(updated);
      localStorage.setItem('safar_local_tariffs', JSON.stringify(updated));
      const fareRes = await adminApi.recordFareChange({
        vehicleCategory: draft.vehicleCategory,
        summary: `Updated ${draft.vehicleCategory}: Round-Trip ₹${draft.baseRatePerKm}/km, One-Way ₹${draft.oneWayRatePerKm}/km, DA ₹${draft.driverAllowancePerDay}/day`,
        previousValues: previous
          ? {
              baseRatePerKm: previous.baseRatePerKm,
              oneWayRatePerKm: previous.oneWayRatePerKm,
              driverAllowancePerDay: previous.driverAllowancePerDay,
              minKmPerDay: previous.minKmPerDay,
            }
          : {},
        newValues: {
          baseRatePerKm: draft.baseRatePerKm,
          oneWayRatePerKm: draft.oneWayRatePerKm,
          driverAllowancePerDay: draft.driverAllowancePerDay,
          minKmPerDay: draft.minKmPerDay,
        },
      });
      if (fareRes?.entry) {
        setFareHistory((prev) => [fareRes.entry, ...prev]);
      }
      showToast(
        `Published updated ${draft.vehicleCategory} outstation tariff and logged change history.`
      );
    } finally {
      setSavingTariffId(null);
    }
  };

  // Global Market Discount Toggle across all 4 vehicle classes
  const handleApplyGlobalMarketDiscount = async (
    enabled: boolean,
    discountAmount: number
  ) => {
    if (!hasPerm('fares:write')) {
      showToast('Your role does not have permission to update market discounts.');
      return;
    }
    setGlobalDiscountToggleBusy(true);
    const clampedDiscount = clampNumber(discountAmount, 0, 10000);
    try {
      const prevDiscount = tariffs[0]?.marketDiscountAmount ?? 0;
      const prevEnabled = tariffs[0]?.marketDiscountEnabled ?? false;
      const updated = tariffs.map((t) => ({
        ...t,
        marketDiscountEnabled: enabled,
        marketDiscountAmount: clampedDiscount,
      }));
      setTariffs(updated);
      localStorage.setItem('safar_local_tariffs', JSON.stringify(updated));
      const nextDrafts: Record<string, TariffPlan> = {};
      updated.forEach((t) => {
        nextDrafts[t.categoryId] = { ...t };
      });
      setTariffDrafts(nextDrafts);
      const fareRes = await adminApi.recordFareChange({
        vehicleCategory: 'All Categories',
        summary: enabled
          ? `Enabled global market discount of ${formatINR(clampedDiscount)}`
          : 'Disabled global market discount across all categories',
        previousValues: { enabled: prevEnabled, discountAmount: prevDiscount },
        newValues: { enabled, discountAmount: clampedDiscount },
      });
      if (fareRes?.entry) {
        setFareHistory((prev) => [fareRes.entry, ...prev]);
      }
      showToast(
        enabled
          ? `Competitive Market Price Discount (${formatINR(clampedDiscount)}) enabled across all vehicle categories.`
          : 'Competitive Market Price Discount disabled across all vehicle categories.'
      );
    } finally {
      setGlobalDiscountToggleBusy(false);
    }
  };

  // Add New Fleet Chauffeur
  const handleAddFleetDriver = async (
    newDriver: Omit<FleetDriver, 'createdBy' | 'updatedAt'>
  ) => {
    const created: FleetDriver = {
      ...newDriver,
      createdBy: currentAdmin?.username || 'admin',
    };
    const updated = [
      ...drivers.filter(
        (d) => d.driverId !== newDriver.driverId && !isSampleDemoDriver(d)
      ),
      created,
    ];
    setDrivers(updated);
    localStorage.setItem('safar_local_drivers', JSON.stringify(updated));
    showToast(
      `Onboarded chauffeur ${newDriver.driverName} (${newDriver.vehicleNumber}).`
    );
  };

  // Delete a Driver from Fleet Directory
  const handleDeleteDriver = async (driverId: string) => {
    const updated = drivers.filter((d) => d.driverId !== driverId);
    setDrivers(updated);
    localStorage.setItem('safar_local_drivers', JSON.stringify(updated));
    showToast(`Removed chauffeur ${driverId} from Fleet Directory.`);
  };

  // Verify Driver Documents / KYC
  const handleApproveDriverKyc = async (drv: FleetDriver) => {
    const updated = drivers.map((d) =>
      d.driverId === drv.driverId
        ? {
            ...d,
            kycStatus: 'Verified' as const,
            rcVerified: true,
            insuranceVerified: true,
          }
        : d
    );
    setDrivers(updated);
    localStorage.setItem('safar_local_drivers', JSON.stringify(updated));
    showToast(`Verified commercial DL, RC & Insurance for ${drv.driverName}.`);
  };

  // Toggle Driver Duty Status
  const handleCycleDriverDuty = async (drv: FleetDriver) => {
    const order: DriverDutyStatus[] = ['Available', 'On Trip', 'Off Duty'];
    const nextDuty =
      order[(order.indexOf(drv.dutyStatus) + 1) % order.length];

    const updated = drivers.map((d) =>
      d.driverId === drv.driverId ? { ...d, dutyStatus: nextDuty } : d
    );
    setDrivers(updated);
    localStorage.setItem('safar_local_drivers', JSON.stringify(updated));
    showToast(`${drv.driverName} duty status updated to ${nextDuty}.`);
  };

  // Settle Driver Pending Payout
  const handleSettleDriverPayout = async (drv: FleetDriver) => {
    if (drv.pendingPayout <= 0) return;
    const settledAmount = drv.pendingPayout;

    const updated = drivers.map((d) =>
      d.driverId === drv.driverId ? { ...d, pendingPayout: 0 } : d
    );
    setDrivers(updated);
    localStorage.setItem('safar_local_drivers', JSON.stringify(updated));
    showToast(
      `Settled payout of ${formatINR(settledAmount)} to ${drv.driverName} via IMPS/UPI.`
    );
  };

  // Export all booking & billing details to Excel-compatible UTF-8 CSV
  const handleExportBookingsCsv = () => {
    const headers = [
      'Booking ID',
      'Status',
      'Customer Name',
      'Customer Phone',
      'Customer Email',
      'Customer GSTIN',
      'Company GSTIN',
      'Trip Type',
      'Pickup City',
      'Drop City',
      'Pickup Date',
      'Pickup Time',
      'Vehicle Category',
      'Vehicle Model',
      'Vehicle Plate',
      'Driver Name',
      'Driver Phone',
      'Distance (KM)',
      'Trip Days',
      'Per KM Rate (INR)',
      'Base Fare (INR)',
      'Driver Allowance (INR)',
      'State Tax (INR)',
      'Night Charges (INR)',
      'Market Discount (INR)',
      '5% GST Amount (INR)',
      'Total Fare (INR)',
      'Payment Mode',
      'Advance Paid (INR)',
      'Balance Collectible (INR)',
      'GST Invoice Number',
      'Invoice Unlocked',
    ];

    const escapeCsv = (val: string | number | boolean) => {
      const str = String(val ?? '');
      if (str.includes(',') || str.includes('"') || str.includes('\n')) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const rows = bookings.map((b) =>
      [
        b.bookingId,
        b.status,
        b.customerName,
        b.customerPhone,
        b.customerEmail,
        b.customerGstin || 'Unregistered',
        OFFICIAL_GSTIN,
        b.tripType,
        b.pickupCity,
        b.dropCity,
        b.pickupDate,
        b.pickupTime,
        b.vehicleCategory,
        b.vehicleModel,
        b.vehicleNumber,
        b.driverName,
        b.driverPhone,
        b.distanceKm,
        b.tripDays,
        b.perKmRate,
        b.baseFare,
        b.driverAllowance,
        b.stateTax,
        b.nightCharges,
        b.marketDiscount,
        b.gstAmount,
        b.totalFare,
        b.paymentMode,
        b.advancePaid,
        b.balanceAmount,
        b.invoiceNumber || 'Pending Completion',
        b.invoiceReady ? 'Yes' : 'No',
      ]
        .map(escapeCsv)
        .join(',')
    );

    const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute(
      'download',
      `safarindiacabs_bookings_${OFFICIAL_GSTIN}_${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    void adminApi.logAuditEvent({
      action: 'BOOKINGS_EXPORTED_CSV',
      category: 'EXPORT',
      recordRef: `CSV_${bookings.length}_ROWS`,
      details: `Exported ${bookings.length} booking records to CSV.`,
    });
    showToast(`Exported ${bookings.length} booking records to Excel/CSV.`);
  };

  // Filtered bookings for Control Room (Status + Category + Payment Status + Date + Search)
  const filteredBookings = useMemo(() => {
    return bookings.filter((b) => {
      const q = searchQuery.trim().toLowerCase();
      const matchesQuery =
        !q ||
        b.bookingId.toLowerCase().includes(q) ||
        b.customerPhone.toLowerCase().includes(q) ||
        b.customerName.toLowerCase().includes(q) ||
        b.pickupCity.toLowerCase().includes(q) ||
        b.dropCity.toLowerCase().includes(q) ||
        b.vehicleNumber.toLowerCase().includes(q);

      const matchesDate = !pickupDateFilter || b.pickupDate === pickupDateFilter;

      const hasDriver = Boolean(b.driverName && b.vehicleNumber);
      const matchesStatus =
        statusFilter === 'All' ||
        (statusFilter === 'Pending Driver' &&
          b.status !== 'Cancelled' &&
          b.status !== 'Completed' &&
          !hasDriver) ||
        (statusFilter === 'Driver Allotted' &&
          hasDriver &&
          b.status !== 'Cancelled') ||
        (statusFilter === 'Active' &&
          (b.status === 'Active' || b.status === 'Confirmed')) ||
        (statusFilter === 'Completed' && b.status === 'Completed') ||
        (statusFilter === 'Cancelled' && b.status === 'Cancelled');

      const matchesCategory =
        categoryFilter === 'All' ||
        (categoryFilter === 'One-Way' &&
          b.tripType === 'One Way Outstation') ||
        (categoryFilter === 'Round-Trip' &&
          b.tripType === 'Round Trip Outstation') ||
        (categoryFilter === 'Local' && b.tripType === 'Local 8Hr/80Km') ||
        (categoryFilter === 'Airport' && b.tripType === 'Airport Transfer');

      const matchesPayment =
        paymentStatusFilter === 'All' ||
        (paymentStatusFilter === 'Advance Paid' &&
          b.advancePaid > 0 &&
          b.balanceAmount > 0) ||
        (paymentStatusFilter === 'Full Paid' &&
          b.advancePaid >= b.totalFare &&
          b.totalFare > 0) ||
        (paymentStatusFilter === 'Pending Balance' && b.balanceAmount > 0);

      return (
        matchesQuery &&
        matchesDate &&
        matchesStatus &&
        matchesCategory &&
        matchesPayment
      );
    });
  }, [
    bookings,
    searchQuery,
    pickupDateFilter,
    statusFilter,
    categoryFilter,
    paymentStatusFilter,
  ]);

  // Filtered Fleet Drivers
  const filteredDrivers = useMemo(() => {
    return drivers.filter((d) => {
      const q = driverSearchQuery.trim().toLowerCase();
      const matchesQuery =
        !q ||
        d.driverId.toLowerCase().includes(q) ||
        d.driverName.toLowerCase().includes(q) ||
        d.driverPhone.toLowerCase().includes(q) ||
        d.vehicleNumber.toLowerCase().includes(q) ||
        d.homeBaseCity.toLowerCase().includes(q);
      const matchesDuty =
        driverDutyFilter === 'All' || d.dutyStatus === driverDutyFilter;
      return matchesQuery && matchesDuty;
    });
  }, [drivers, driverSearchQuery, driverDutyFilter]);

  // Filtered bookings for Billing & Customer Logs
  const filteredBillingLogs = useMemo(() => {
    return bookings.filter((b) => {
      const q = billingCustomerSearch.trim().toLowerCase();
      const matchesCustomer =
        !q ||
        b.customerName.toLowerCase().includes(q) ||
        b.customerPhone.toLowerCase().includes(q) ||
        b.bookingId.toLowerCase().includes(q) ||
        b.invoiceNumber.toLowerCase().includes(q);
      const matchesPayment =
        billingPaymentFilter === 'All' || b.paymentMode === billingPaymentFilter;
      return matchesCustomer && matchesPayment;
    });
  }, [bookings, billingCustomerSearch, billingPaymentFilter]);

  // Live Fare & Commission Simulator inside Tariff Engine
  const simulatedQuote = useMemo(() => {
    const plan =
      tariffDrafts[simCategory] ||
      tariffs.find((t) => t.categoryId === simCategory) ||
      DEFAULT_TARIFF_PLANS[1];
    const days = clampNumber(simDays, 1, 30);
    const minKm =
      simTripMode === 'round' ? plan.minKmPerDay * days : plan.minKmPerDay;
    const billableKm = Math.max(clampNumber(simDistanceKm, 50, 10000), minKm);
    const rate =
      simTripMode === 'oneway' ? plan.oneWayRatePerKm : plan.baseRatePerKm;
    const baseFare = billableKm * rate;
    const da = plan.driverAllowancePerDay * days;
    const tax = plan.stateTaxDefault;
    const discount = plan.marketDiscountEnabled ? plan.marketDiscountAmount : 0;
    const taxable = Math.max(0, baseFare + da + tax - discount);
    const gst = Math.round(taxable * (plan.gstPercentage / 100));
    const total = taxable + gst;
    const operatorCommission = Math.round(
      baseFare * (clampNumber(simCommissionPct, 1, 40) / 100)
    );
    const driverNetTakeHome = Math.max(0, taxable - operatorCommission);
    return {
      plan,
      billableKm,
      rate,
      baseFare,
      da,
      tax,
      discount,
      gst,
      total,
      operatorCommission,
      driverNetTakeHome,
    };
  }, [
    tariffDrafts,
    tariffs,
    simCategory,
    simDistanceKm,
    simDays,
    simTripMode,
    simCommissionPct,
  ]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F5F7FB] dark:bg-[#0B1220] flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3">
          <div className="w-9 h-9 border-2 border-[#2463EB] border-t-transparent rounded-full animate-spin" />
          <div className="text-sm font-semibold text-[#172033] dark:text-slate-300">
            Verifying SafarIndiaCabs Admin Session...
          </div>
        </div>
      </div>
    );
  }

  if (!currentAdmin) {
    return (
      <LoginScreen
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        onAuthenticated={(admin) => {
          setCurrentAdmin(admin);
          void refreshServerSession(true);
        }}
      />
    );
  }

  const handleSignOutAll = async () => {
    try {
      await adminApi.logout();
    } catch {
      // ignore
    }
    setCurrentAdmin(null);
    setActiveSessions([]);
    setNotifications([]);
    setCashfreeTransactions([]);
    setFareHistory([]);
  };

  if (currentAdmin.mustChangePassword) {
    return (
      <ForcePasswordChangeModal
        admin={currentAdmin}
        onPasswordChanged={(updated) => {
          setCurrentAdmin(updated);
          showToast('Password updated. Welcome to SafarIndiaCabs Enterprise Admin.');
        }}
        onLogout={handleSignOutAll}
      />
    );
  }

  const firstTariff = tariffs[0] || DEFAULT_TARIFF_PLANS[0];

  const handleHeaderCreateWhatsAppTemplates = async () => {
    setSyncingTemplatesHeader(true);
    try {
      const result = await invokeCreateWhatsAppTemplates();
      const okCount = Array.isArray(result.templates)
        ? result.templates.filter((t) => t.ok).length
        : 6;
      const totalCount = Array.isArray(result.templates)
        ? result.templates.length
        : 6;
      setLiveEdgeFunctionJson({
        action: 'CREATE_TEMPLATES',
        title:
          "supabase.functions.invoke('whatsapp-service', { body: { action: 'CREATE_TEMPLATES' } })",
        response: result.raw_payload ?? result,
      });
      void adminApi.logAuditEvent({
        action: 'WHATSAPP_TEMPLATES_SYNCED',
        category: 'SECURITY',
        recordRef: `${okCount}/${totalCount}`,
        details: `Invoked whatsapp-service CREATE_TEMPLATES (${okCount}/${totalCount} templates processed).`,
      });
      showToast(
        `WhatsApp Templates Sync Executed (${okCount}/${totalCount} templates processed).`
      );
    } catch (err) {
      setLiveEdgeFunctionJson({
        action: 'CREATE_TEMPLATES',
        title:
          "supabase.functions.invoke('whatsapp-service', { body: { action: 'CREATE_TEMPLATES' } }) — Error",
        response: {
          error:
            err instanceof Error
              ? err.message
              : 'Edge Function invocation error',
        },
      });
      showToast('WhatsApp Template Sync completed with error message.');
    } finally {
      setSyncingTemplatesHeader(false);
    }
  };

  const unreadNotificationsCount = notifications.filter((n) => !n.read).length;
  const liveUpcomingBookings = bookings.filter(
    (b) => b.status !== 'Completed' && b.status !== 'Cancelled'
  );

  type NavItemDef = {
    id: ActiveModule;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: string;
    perm?: Permission;
  };

  const navGroups: Array<{ group: string; items: NavItemDef[] }> = [
    {
      group: 'Operations',
      items: [
        {
          id: 'overview-dashboard',
          label: 'Dashboard Overview',
          icon: BarChart3,
          perm: 'dashboard:read',
        },
        {
          id: 'control-room',
          label: 'Bookings',
          icon: LayoutGrid,
          badge: String(bookings.length),
          perm: 'bookings:read',
        },
        {
          id: 'live-rides',
          label: 'Live / Upcoming Rides',
          icon: Navigation,
          badge: String(liveUpcomingBookings.length),
          perm: 'bookings:read',
        },
        {
          id: 'abandoned-searches',
          label: 'Incomplete Searches',
          icon: Search,
          perm: 'bookings:read',
        },
        {
          id: 'notifications',
          label: 'Notifications & Alerts',
          icon: Bell,
          badge:
            unreadNotificationsCount > 0
              ? String(unreadNotificationsCount)
              : undefined,
          perm: 'notifications:read',
        },
      ],
    },
    {
      group: 'Fleet & Customers',
      items: [
        {
          id: 'customers',
          label: 'Customers',
          icon: Users,
          perm: 'customers:read',
        },
        {
          id: 'driver-fleet',
          label: 'Drivers',
          icon: ShieldCheck,
          badge: String(drivers.length),
          perm: 'drivers:read',
        },
        {
          id: 'vehicle-fleet',
          label: 'Vehicles / Fleet',
          icon: Car,
          badge: String(vehicles.length),
          perm: 'vehicles:read',
        },
        {
          id: 'tariff-engine',
          label: 'Fare & Routes',
          icon: Sliders,
          perm: 'fares:read',
        },
      ],
    },
    {
      group: 'Finance & Billing',
      items: [
        {
          id: 'cashfree-payments',
          label: 'Cashfree Payments',
          icon: CreditCard,
          badge:
            cashfreeTransactions.length > 0
              ? String(cashfreeTransactions.length)
              : undefined,
          perm: 'payments:read',
        },
        {
          id: 'bill-generator',
          label: 'GST Invoice Studio',
          icon: Stamp,
          perm: 'payments:read',
        },
        {
          id: 'billing-logs',
          label: 'Billing & GST Ledger',
          icon: Receipt,
          perm: 'payments:read',
        },
        {
          id: 'reports-analytics',
          label: 'Reports & Analytics',
          icon: ClipboardList,
          perm: 'reports:read',
        },
      ],
    },
    {
      group: 'Platform & Security',
      items: [
        {
          id: 'gateways-apis',
          label: 'WhatsApp & Integrations',
          icon: Globe,
          perm: 'settings:read',
        },
        {
          id: 'cms-portal',
          label: 'Website & Content',
          icon: Megaphone,
          perm: 'cms:read',
        },
        {
          id: 'support-desk',
          label: 'Support & Help',
          icon: Headphones,
          badge:
            supportTickets.length > 0 ? String(supportTickets.length) : undefined,
          perm: 'bookings:read',
        },
        {
          id: 'admin-users',
          label: 'Admin Users & Roles',
          icon: UserCog,
          perm: 'admins:read',
        },
        {
          id: 'security-logs',
          label: 'Security & Activity Logs',
          icon: Activity,
          perm: 'audit:read',
        },
        {
          id: 'settings',
          label: 'Settings & 2FA',
          icon: Settings,
          perm: 'settings:read',
        },
        {
          id: 'security-apk',
          label: 'Android App Files',
          icon: Package,
          perm: 'settings:read',
        },
      ],
    },
  ];

  const allVisibleNavItems = navGroups.flatMap((g) =>
    g.items.filter((item) => !item.perm || hasPerm(item.perm))
  );
  const currentNavMeta = allVisibleNavItems.find((i) => i.id === activeModule);

  const selectModule = (id: ActiveModule) => {
    setActiveModule(id);
    setMobileDrawerOpen(false);
  };

  const renderSidebarNav = (collapsed: boolean) => (
    <div className="flex flex-col h-full justify-between">
      <div className="space-y-4 overflow-y-auto pr-1">
        {/* Brand Block */}
        <div
          className={`flex items-center ${
            collapsed ? 'justify-center' : 'justify-between'
          } gap-2 px-2 py-2 border-b border-white/10`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={OFFICIAL_LOGO_URL}
              alt="SafarIndiaCabs Logo"
              className="w-9 h-9 object-contain rounded-lg bg-white p-0.5 shrink-0"
            />
            {!collapsed && (
              <div className="min-w-0">
                <div className="text-sm font-bold text-white tracking-tight truncate font-display">
                  SafarIndiaCabs
                </div>
                <div className="text-[11px] font-mono text-slate-300 truncate">
                  {OFFICIAL_GSTIN}
                </div>
              </div>
            )}
          </div>
          {!collapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              title="Collapse Sidebar"
              className="hidden lg:inline-flex p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
        </div>

        {collapsed && (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              title="Expand Sidebar"
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Grouped Navigation */}
        {navGroups.map((group) => {
          const visible = group.items.filter(
            (item) => !item.perm || hasPerm(item.perm)
          );
          if (visible.length === 0) return null;
          return (
            <div key={group.group} className="space-y-1">
              {!collapsed && (
                <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  {group.group}
                </div>
              )}
              {visible.map((item) => {
                const IconComp = item.icon;
                const isActive = activeModule === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={collapsed ? item.label : undefined}
                    onClick={() => selectModule(item.id)}
                    className={`w-full flex items-center ${
                      collapsed ? 'justify-center px-2' : 'justify-between px-3'
                    } py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[#2463EB] text-white font-semibold'
                        : 'text-slate-300 hover:text-white hover:bg-white/10 font-medium'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5 min-w-0">
                      <IconComp
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? 'text-white' : 'text-slate-400'
                        }`}
                      />
                      {!collapsed && (
                        <span className="truncate">{item.label}</span>
                      )}
                    </span>
                    {!collapsed && item.badge && (
                      <span
                        className={`font-mono text-[10px] font-semibold tabular-nums px-1.5 py-0.5 rounded-md ${
                          isActive
                            ? 'bg-white/20 text-white'
                            : 'bg-white/10 text-slate-200'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>

      {/* Bottom Profile & Logout */}
      <div className="pt-3 mt-3 border-t border-white/10 space-y-2">
        {!collapsed && (
          <div className="px-2.5 py-1.5 rounded-lg bg-white/5">
            <div className="text-xs font-semibold text-white truncate">
              {currentAdmin.fullName}
            </div>
            <div className="flex items-center justify-between gap-2 mt-0.5">
              <span className="text-[11px] font-mono text-slate-300 truncate">
                @{currentAdmin.username}
              </span>
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#0F9D91]/20 text-teal-300">
                {currentAdmin.role}
              </span>
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={() => void handleSignOutAll()}
          title="Sign Out"
          className={`w-full flex items-center ${
            collapsed ? 'justify-center px-2' : 'justify-center gap-2 px-3'
          } py-2 rounded-lg text-xs font-semibold text-red-200 hover:text-white hover:bg-red-600/80 bg-white/5 transition-colors cursor-pointer`}
        >
          <LogOut className="w-4 h-4 shrink-0" />
          {!collapsed && <span>Logout</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#F5F7FB] dark:bg-[#0B1220] text-[#172033] dark:text-slate-100 flex">
      {/* Desktop Collapsible Deep Navy Enterprise Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 bg-[#142B4A] text-white border-r border-slate-800/40 p-3 sticky top-0 h-screen transition-[width] duration-200 ${
          sidebarCollapsed ? 'w-[72px]' : 'w-[256px]'
        }`}
      >
        {renderSidebarNav(sidebarCollapsed)}
      </aside>

      {/* Mobile Slide-Out Navigation Drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <aside className="relative z-10 w-[272px] max-w-[85vw] bg-[#142B4A] text-white h-full p-3.5 flex flex-col shadow-2xl">
            <div className="flex justify-end mb-1">
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-hidden">
              {renderSidebarNav(false)}
            </div>
          </aside>
        </div>
      )}

      {/* Right Column: Clean Top Bar + Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Enterprise Top Header */}
        <header className="sticky top-0 z-30 bg-white dark:bg-[#111A2E] border-b border-[#E2E8F0] dark:border-slate-800 px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open Navigation Menu"
              className="lg:hidden p-2 rounded-lg text-[#172033] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="text-sm sm:text-base font-bold text-[#172033] dark:text-white truncate font-display">
                {currentNavMeta?.label || 'SafarIndiaCabs Admin'}
              </div>
              <div className="text-[11px] text-[#64748B] dark:text-slate-400 truncate hidden sm:block">
                SafarIndiaCabs Operations Console · GSTIN {OFFICIAL_GSTIN}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleHeaderCreateWhatsAppTemplates()}
              disabled={syncingTemplatesHeader}
              className="hidden xl:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#0F9D91] hover:bg-[#0c857b] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <MessageSquare
                className={`w-3.5 h-3.5 ${syncingTemplatesHeader ? 'animate-spin' : ''}`}
              />
              <span>
                {syncingTemplatesHeader
                  ? 'Syncing Templates...'
                  : 'Create / Sync All 6 WhatsApp Templates'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleSeedInitialOperationsData}
              disabled={seedingData}
              className="px-3 py-2 text-xs font-semibold text-[#172033] dark:text-slate-200 bg-[#F5F7FB] dark:bg-slate-800 hover:bg-slate-200/70 dark:hover:bg-slate-700 border border-[#E2E8F0] dark:border-slate-700 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-[#2463EB] ${seedingData ? 'animate-spin' : ''}`}
              />
              <span className="hidden sm:inline">
                {seedingData ? 'Syncing...' : 'Sync Bookings'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => selectModule('notifications')}
              title="Notifications & Alerts"
              className="relative p-2 rounded-lg text-[#64748B] dark:text-slate-300 hover:text-[#172033] dark:hover:text-white hover:bg-[#F5F7FB] dark:hover:bg-slate-800 border border-transparent hover:border-[#E2E8F0] dark:hover:border-slate-700 cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[10px] font-mono font-bold flex items-center justify-center">
                  {unreadNotificationsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              title="Toggle Light / Dark Theme"
              className="p-2 rounded-lg text-[#64748B] dark:text-slate-300 hover:text-[#172033] dark:hover:text-white hover:bg-[#F5F7FB] dark:hover:bg-slate-800 cursor-pointer"
            >
              {darkMode ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleSignOutAll()}
              title="Logout"
              className="p-2 rounded-lg text-[#64748B] dark:text-slate-300 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Main Workspace Container */}
        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto space-y-6 pb-20 lg:pb-8">
          {/* Toast feedback banner */}
          {toastMessage && (
            <div className="p-3.5 bg-[#142B4A] text-white rounded-xl flex items-center justify-between text-xs shadow-sm font-medium border border-slate-700">
              <span className="inline-flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#0F9D91] shrink-0" />
                <span>{toastMessage}</span>
              </span>
              <button
                type="button"
                onClick={() => setToastMessage(null)}
                className="text-slate-300 hover:text-white ml-4 cursor-pointer underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* VISIBLE SUPABASE FETCH ERROR BANNER (NEVER HIDE ERRORS BEHIND AN EMPTY LIST) */}
          {bookingsFetchError && (
            <div
              role="alert"
              className="p-4 rounded-xl bg-red-50 dark:bg-red-950/60 border-2 border-red-300 dark:border-red-800 text-red-900 dark:text-red-100 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                <div className="space-y-1 text-xs">
                  <div className="font-extrabold text-sm text-red-800 dark:text-red-200">
                    Unable to Load Live Bookings from Supabase
                  </div>
                  <p className="font-medium text-red-700 dark:text-red-300 break-words">
                    {bookingsFetchError}
                  </p>
                  <p className="text-[11px] text-red-600/90 dark:text-red-300/80">
                    Verify that <code className="font-mono font-bold">SUPABASE_URL</code> (or{' '}
                    <code className="font-mono font-bold">VITE_SUPABASE_URL</code>) and{' '}
                    <code className="font-mono font-bold">SUPABASE_SERVICE_ROLE_KEY</code> match
                    your Customer App&apos;s Supabase project in your server / Vercel environment
                    variables.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleSeedInitialOperationsData()}
                disabled={seedingData}
                className="px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer self-start sm:self-center disabled:opacity-60"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${seedingData ? 'animate-spin' : ''}`}
                />
                <span>{seedingData ? 'Retrying...' : 'Retry Supabase Sync'}</span>
              </button>
            </div>
          )}

          {/* LIVE WHATSAPP-SERVICE EDGE FUNCTION JSON VERIFICATION BOX */}
          {liveEdgeFunctionJson && (
            <section className="safar-card p-5 border-2 border-[#0F9D91] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-md text-[11px] font-mono font-semibold bg-teal-50 text-teal-800 border border-teal-200 dark:bg-teal-950 dark:text-teal-300 dark:border-teal-800">
                    whatsapp-service • {liveEdgeFunctionJson.action}
                  </span>
                  <span className="text-xs font-mono font-semibold text-[#172033] dark:text-white">
                    {liveEdgeFunctionJson.title}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setLiveEdgeFunctionJson(null)}
                  className="px-3 py-1 rounded-lg bg-[#F5F7FB] hover:bg-slate-200 text-xs font-semibold text-[#172033] border border-[#E2E8F0] cursor-pointer"
                >
                  Close JSON Response
                </button>
              </div>
              <pre className="p-3.5 rounded-lg bg-slate-950 border border-slate-800 text-xs font-mono text-emerald-300 overflow-x-auto max-h-72 whitespace-pre-wrap">
                {JSON.stringify(liveEdgeFunctionJson.response, null, 2)}
              </pre>
            </section>
          )}

          {/* DEDICATED BOOKING ID SEARCH BAR ON BOOKINGS TAB */}
          {activeModule === 'control-room' && (
            <BookingIdFirestoreSearchBar
              bookings={bookings}
              onBookingFoundAndSynced={(foundBooking) => {
                setBookings((prev) => {
                  const exists = prev.some(
                    (b) => b.bookingId === foundBooking.bookingId
                  );
                  const next = exists
                    ? prev.map((b) =>
                        b.bookingId === foundBooking.bookingId ? foundBooking : b
                      )
                    : [foundBooking, ...prev];
                  localStorage.setItem(
                    'safar_local_bookings',
                    JSON.stringify(next)
                  );
                  return next;
                });
              }}
              onOpenAssignDriver={(b) => setAssignDriverTarget(b)}
              onOpenBookingDetail={(b) => setBookingDetailTarget(b)}
              onOpenInvoice={(b) => setInvoiceTarget(b)}
              onOpenBillStudio={(b) => {
                setBillGeneratorBookingTarget(b);
                setActiveModule('bill-generator');
              }}
              onOpenWhatsAppDispatch={(b) => setWhatsAppTarget(b)}
              onOpenSyncCustomerModal={() => {
                setSyncBookingDraft((p) => ({
                  ...p,
                  bookingId: generateUniqueBookingId(
                    bookings.map((b) => b.bookingId)
                  ),
                }));
                setShowSyncIncomingModal(true);
              }}
              onQuickUpdateStatusAndTaxes={handleQuickUpdateStatusAndTaxes}
            />
          )}

          {/* TAB 0: ENTERPRISE BUSINESS OVERVIEW DASHBOARD */}
          {activeModule === 'overview-dashboard' && (
            <EnterpriseOverviewDashboard
              bookings={bookings}
              drivers={drivers}
              vehicles={vehicles}
              cashfreeTransactions={cashfreeTransactions}
              onSwitchModule={(mod) => setActiveModule(mod as ActiveModule)}
              onAssignDriver={(b) => setAssignDriverTarget(b)}
              onInspectBooking={(b) => setBookingDetailTarget(b)}
            />
          )}

          {/* TAB 1A: LIVE / UPCOMING RIDES QUEUE */}
          {activeModule === 'live-rides' && (
            <section className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl font-bold text-[#172033] dark:text-white font-display">
                    Live & Upcoming Rides Dispatch Board
                  </h1>
                  <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
                    Active and upcoming customer rides requiring driver assignment, pickup tracking, or trip completion
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSyncBookingDraft((p) => ({
                        ...p,
                        bookingId: generateUniqueBookingId(
                          bookings.map((b) => b.bookingId)
                        ),
                      }));
                      setShowSyncIncomingModal(true);
                    }}
                    className="px-3.5 py-2 rounded-lg text-xs font-semibold text-white bg-[#2463EB] hover:bg-blue-700 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>New Manual Booking</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveModule('control-room')}
                    className="px-3.5 py-2 rounded-lg text-xs font-semibold text-[#172033] dark:text-slate-200 bg-white dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 cursor-pointer"
                  >
                    View All Bookings
                  </button>
                </div>
              </div>

              {liveUpcomingBookings.length === 0 ? (
                <div className="safar-card p-10 text-center space-y-2">
                  <Navigation className="w-8 h-8 text-[#64748B] mx-auto" />
                  <h2 className="text-sm font-bold text-[#172033] dark:text-white">
                    No Active or Upcoming Rides Right Now
                  </h2>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">
                    New rides booked on safarindiacabs.com automatically appear here in real time from Supabase.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {liveUpcomingBookings.map((b) => {
                    const hasDriver = Boolean(b.driverName && b.vehicleNumber);
                    return (
                      <div key={b.bookingId} className="safar-card p-5 space-y-3.5">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold text-sm text-[#142B4A] dark:text-white">
                                {b.bookingId}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                                  hasDriver
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                                    : 'bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
                                }`}
                              >
                                {hasDriver ? b.status : 'Awaiting Driver'}
                              </span>
                            </div>
                            <div className="text-sm font-semibold text-[#172033] dark:text-slate-100 mt-1 flex items-center gap-1.5">
                              <MapPin className="w-3.5 h-3.5 text-[#2463EB] shrink-0" />
                              <span>
                                {b.pickupCity} → {b.dropCity}
                              </span>
                            </div>
                            <div className="text-xs text-[#64748B] dark:text-slate-400 font-mono mt-0.5">
                              {b.pickupDate} · {b.pickupTime} · {b.vehicleCategory} ({b.tripType})
                            </div>
                          </div>
                          <div className="text-right font-mono tabular-nums">
                            <div className="text-sm font-bold text-[#172033] dark:text-white">
                              {formatINR(b.totalFare)}
                            </div>
                            <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                              Paid: {formatINR(b.advancePaid)}
                            </div>
                            <div className="text-[11px] text-amber-700 dark:text-amber-400">
                              Due: {formatINR(b.balanceAmount)}
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-[#E2E8F0] dark:border-slate-800 text-xs">
                          <div>
                            <div className="text-[11px] text-[#64748B]">Customer</div>
                            <div className="font-semibold text-[#172033] dark:text-white">
                              {b.customerName}
                            </div>
                            <div className="font-mono text-[#64748B]">
                              {hasPerm('customers:read_full_pii')
                                ? b.customerPhone
                                : maskPhoneNumber(b.customerPhone)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[11px] text-[#64748B]">Assigned Driver</div>
                            {hasDriver ? (
                              <>
                                <div className="font-semibold text-[#172033] dark:text-white">
                                  {b.driverName} ({b.vehicleNumber})
                                </div>
                                <div className="font-mono text-[#64748B]">
                                  {b.driverPhone} · {b.vehicleModel}
                                </div>
                              </>
                            ) : (
                              <div className="font-medium text-amber-700 dark:text-amber-400">
                                Not assigned yet
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2">
                          <button
                            type="button"
                            onClick={() => setAssignDriverTarget(b)}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#142B4A] hover:bg-[#1d3c66] inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            <span>{hasDriver ? 'Update Driver' : 'Assign Driver'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setWhatsAppTarget(b)}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#0F9D91] hover:bg-teal-700 inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            <span>WhatsApp</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStatusChange(b, 'Active')}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#2463EB] hover:bg-blue-700 inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>
                              {b.status === 'Active'
                                ? 'Pickup Ready ✓'
                                : 'Verify Pickup OTP'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStatusChange(b, 'Completed')}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Complete &amp; Final Bill</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setBookingDetailTarget(b)}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold text-[#2463EB] hover:underline cursor-pointer ml-auto"
                          >
                            Full Details
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* TAB 1: BOOKINGS & DISPATCH TAB */}
          {activeModule === 'control-room' && (
            <section className="space-y-4">
              <div className="safar-glass-card flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-5">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h1 className="text-lg sm:text-xl font-extrabold text-[#0F172A] dark:text-white font-display">
                      Owner & Dispatch Control Center
                    </h1>
                    <span
                      title={
                        firestoreSyncDiag.lastErrorMessage
                          ? `Supabase Diagnostic: ${firestoreSyncDiag.lastErrorMessage}`
                          : `Listening in real-time to Supabase table "${firestoreSyncDiag.activeCollection}" (${firestoreSyncDiag.activeDatabase})`
                      }
                      className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-mono font-extrabold border ${
                        firestoreSyncDiag.status === 'live'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                          : firestoreSyncDiag.status === 'permission-error'
                            ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800'
                            : 'bg-[#E2E6EE] text-[#1E232A] border-[#C4CBD6]'
                      }`}
                    >
                      <span
                        className={`safar-pulse-ring w-2 h-2 rounded-full ${
                          firestoreSyncDiag.status === 'live'
                            ? 'bg-emerald-500 text-emerald-400'
                            : firestoreSyncDiag.status === 'permission-error'
                              ? 'bg-red-500 text-red-400'
                              : 'bg-[#272D37] text-[#64748B]'
                        }`}
                      />
                      <span>
                        Supabase: {firestoreSyncDiag.activeCollection} (
                        {firestoreSyncDiag.totalCloudDocs} live rows)
                      </span>
                      {firestoreSyncDiag.lastSyncedAt && (
                        <span className="opacity-75">
                          • {firestoreSyncDiag.lastSyncedAt}
                        </span>
                      )}
                    </span>
                  </div>
                  <p className="text-xs font-bold text-[#64748B] dark:text-slate-400 mt-1">
                    Supabase Real-Time Customer Bookings (`public:bookings`), 1-Tap WhatsApp Dispatch, Chauffeur Allotment & Post-Trip GST Billing ({OFFICIAL_GSTIN})
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveModule('abandoned-searches')}
                    className="px-3.5 py-2 text-xs font-extrabold text-white bg-gradient-to-r from-[#181C22] via-[#272D37] to-[#363E4B] hover:from-[#101318] hover:to-[#272D37] rounded-xl inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs transition-all"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>Leads / Incomplete Searches</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveModule('gateways-apis')}
                    className="px-3.5 py-2 text-xs font-extrabold text-[#1E232A] dark:text-[#64748B] bg-[#F1F3F7] border border-[#C4CBD6] hover:bg-[#E2E6EE] rounded-xl inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <MessageSquare className="w-3.5 h-3.5 text-[#272D37]" />
                    <span>WhatsApp API Settings (6 Templates)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveModule('bill-generator')}
                    className="px-3.5 py-2 text-xs font-extrabold text-[#0F172A] dark:text-slate-200 bg-white dark:bg-slate-800 border border-[#E2E8F0] hover:bg-[#F1F3F7] hover:border-[#94A3B8] rounded-xl inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <Stamp className="w-3.5 h-3.5 text-[#272D37]" />
                    <span>Tax Invoice Studio</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSeedInitialOperationsData}
                    disabled={seedingData}
                    className="px-3.5 py-2 text-xs font-bold text-[#0F172A] dark:text-slate-200 bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 hover:bg-[#F1F3F7] rounded-xl inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 text-[#272D37] ${seedingData ? 'animate-spin' : ''}`}
                    />
                    <span>{seedingData ? 'Refreshing...' : 'Refresh Live Bookings'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportBookingsCsv}
                    className="px-3.5 py-2 text-xs font-bold text-[#0F172A] dark:text-slate-200 bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 hover:bg-[#F1F3F7] rounded-xl inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <Download className="w-3.5 h-3.5 text-[#272D37]" />
                    <span>Export Excel / CSV</span>
                  </button>
                </div>
              </div>

              {/* Search, Date, Status Filters & Category Filters */}
              <div className="safar-glass-card p-4 sm:p-5 space-y-3.5">
                <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-4 h-4 text-[#272D37] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search Booking ID (SIC2601), Customer Phone, Name, City, or Vehicle Plate..."
                      className="w-full pl-10 pr-3.5 py-2.5 text-xs font-bold bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl text-[#0F172A] dark:text-slate-100 placeholder:text-[#64748B] focus:outline-none focus:border-[#64748B] focus:bg-white transition-colors"
                    />
                  </div>

                  {/* Category Filters: All, One-Way, Round-Trip, Local, Airport */}
                  <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] dark:bg-slate-800 rounded-xl overflow-x-auto border border-[#E2E8F0] dark:border-slate-700">
                    {(
                      [
                        'All',
                        'One-Way',
                        'Round-Trip',
                        'Local',
                        'Airport',
                      ] as const
                    ).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategoryFilter(cat)}
                        className={`px-3 py-1.5 text-xs font-extrabold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                          categoryFilter === cat
                            ? 'bg-gradient-to-r from-[#181C22] via-[#272D37] to-[#363E4B] text-white shadow-2xs'
                            : 'text-[#64748B] dark:text-slate-300 hover:text-[#0F172A]'
                        }`}
                      >
                        {cat === 'All' ? 'All Categories' : cat}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="pickup-date-filter"
                      className="text-xs font-extrabold text-[#64748B] dark:text-slate-300 whitespace-nowrap"
                    >
                      Pickup Date:
                    </label>
                    <input
                      id="pickup-date-filter"
                      type="date"
                      value={pickupDateFilter}
                      onChange={(e) => setPickupDateFilter(e.target.value)}
                      className="px-3 py-1.5 text-xs font-mono font-bold border border-[#E2E8F0] dark:border-slate-700 rounded-xl bg-[#F8FAFC] dark:bg-slate-950 text-[#0F172A] dark:text-slate-100 focus:outline-none focus:border-[#64748B]"
                    />
                    {pickupDateFilter && (
                      <button
                        type="button"
                        onClick={() => setPickupDateFilter('')}
                        className="text-xs font-extrabold text-red-600 hover:underline cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>

                {/* Status & Payment Filter Tabs */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2.5 border-t border-[#E2E8F0] dark:border-slate-800">
                  <div className="flex items-center gap-1.5 overflow-x-auto">
                    {(
                      [
                        'All',
                        'Pending Driver',
                        'Driver Allotted',
                        'Active',
                        'Completed',
                        'Cancelled',
                      ] as const
                    ).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setStatusFilter(st)}
                        className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          statusFilter === st
                            ? 'bg-[#142B4A] text-white'
                            : 'bg-[#F5F7FB] dark:bg-slate-800 text-[#64748B] dark:text-slate-300 border border-[#E2E8F0] dark:border-slate-700 hover:text-[#172033]'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-semibold text-[#64748B]">
                      Payment:
                    </span>
                    <select
                      value={paymentStatusFilter}
                      onChange={(e) =>
                        setPaymentStatusFilter(
                          e.target.value as typeof paymentStatusFilter
                        )
                      }
                      className="px-2.5 py-1.5 text-xs font-medium bg-[#F5F7FB] dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-[#172033] dark:text-slate-100"
                    >
                      <option value="All">All Payments</option>
                      <option value="Advance Paid">Advance Paid</option>
                      <option value="Full Paid">Full Paid</option>
                      <option value="Pending Balance">Pending Balance</option>
                    </select>
                    {hasPerm('bookings:cancel') && bookings.length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearAllBookingsFreshStart}
                        className="px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        Clear All
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Bookings Data Display (Mobile Cards + Desktop Table) */}
              {dataLoading ? (
                <div className="safar-glass-card p-6 space-y-3">
                  {[1, 2, 3].map((n) => (
                    <div
                      key={n}
                      className="h-12 bg-[#F1F5F9] dark:bg-slate-800 animate-pulse rounded-xl"
                    />
                  ))}
                </div>
              ) : bookingsFetchError && bookings.length === 0 ? (
                <div
                  role="alert"
                  className="safar-glass-card p-8 sm:p-10 text-center space-y-4 border-2 border-red-300 dark:border-red-800 bg-red-50/70 dark:bg-red-950/30"
                >
                  <div className="w-14 h-14 rounded-2xl bg-red-100 dark:bg-red-900/50 border border-red-300 dark:border-red-700 text-red-600 dark:text-red-300 flex items-center justify-center mx-auto">
                    <AlertTriangle className="w-6 h-6" />
                  </div>
                  <div className="space-y-1.5 max-w-xl mx-auto">
                    <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-red-100 dark:bg-red-900/60 text-red-800 dark:text-red-200 border border-red-300 dark:border-red-700 text-[11px] font-mono font-extrabold">
                      <span>SUPABASE CONNECTION ERROR</span>
                    </div>
                    <h3 className="text-base sm:text-lg font-extrabold text-red-900 dark:text-red-100 font-display">
                      Failed to Fetch Bookings from Supabase
                    </h3>
                    <p className="text-xs font-semibold text-red-700 dark:text-red-300 break-words">
                      {bookingsFetchError}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleSeedInitialOperationsData()}
                      disabled={seedingData}
                      className="px-4 py-2.5 text-xs font-extrabold text-white bg-red-600 hover:bg-red-700 rounded-xl inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${seedingData ? 'animate-spin' : ''}`}
                      />
                      <span>
                        {seedingData ? 'Retrying...' : 'Retry Supabase Fetch'}
                      </span>
                    </button>
                  </div>
                </div>
              ) : filteredBookings.length === 0 ? (
                <div className="safar-glass-card p-8 sm:p-10 text-center space-y-4">
                  <div className="w-14 h-14 rounded-2xl bg-[#E2E6EE] border border-[#C4CBD6] text-[#1E232A] dark:text-[#64748B] flex items-center justify-center mx-auto shadow-2xs">
                    <Car className="w-6 h-6 safar-cab-cruise" />
                  </div>
                  <div className="space-y-1.5">
                    <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#F1F3F7] text-[#1E232A] dark:text-[#64748B] border border-[#C4CBD6] text-[11px] font-mono font-extrabold">
                      <span className="relative flex h-2 w-2">
                        <span className="safar-pulse-ring bg-[#64748B]" />
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-[#272D37]" />
                      </span>
                      <span>
                        {bookings.length === 0
                          ? 'CONNECTED TO SUPABASE • 0 BOOKINGS'
                          : 'FILTER ACTIVE • NO MATCHING RIDES'}
                      </span>
                    </div>
                    <h3 className="text-base sm:text-lg font-extrabold text-[#0F172A] dark:text-slate-100 font-display">
                      {bookings.length === 0
                        ? 'No bookings found in Supabase public.bookings yet'
                        : 'No customer bookings match your current filter'}
                    </h3>
                    <p className="text-xs font-bold text-[#64748B] dark:text-slate-400 max-w-lg mx-auto">
                      Every new cab booking from{' '}
                      <strong className="text-[#0F172A] dark:text-white">
                        safarindiacabs.com
                      </strong>{' '}
                      or your Admin Dispatch Desk will sync here live via Supabase (
                      <code>public.bookings</code>) with automated WhatsApp alerts connected to{' '}
                      <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                        +91 9570571516
                      </strong>
                      .
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setSyncBookingDraft((p) => ({
                          ...p,
                          bookingId: generateUniqueBookingId(
                            bookings.map((b) => b.bookingId)
                          ),
                        }));
                        setShowSyncIncomingModal(true);
                      }}
                      className="px-4 py-2.5 text-xs font-extrabold text-white bg-gradient-to-r from-[#181C22] via-[#272D37] to-[#363E4B] hover:from-[#101318] hover:to-[#272D37] rounded-xl inline-flex items-center gap-1.5 cursor-pointer shadow-[0_4px_14px_-2px_rgba(24,28,34,0.4)] transition-all"
                    >
                      <Plus className="w-4 h-4 stroke-[2.5]" />
                      <span>+ Create First Live Booking</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSeedInitialOperationsData}
                      className="px-4 py-2.5 text-xs font-extrabold text-[#1E232A] bg-[#F1F3F7] hover:bg-[#E2E6EE] border border-[#C4CBD6] rounded-xl inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Check Supabase Live Bookings</span>
                    </button>
                    {(searchQuery ||
                      pickupDateFilter ||
                      statusFilter !== 'All' ||
                      categoryFilter !== 'All') && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setPickupDateFilter('');
                          setStatusFilter('All');
                          setCategoryFilter('All');
                        }}
                        className="px-4 py-2.5 text-xs font-extrabold text-[#64748B] bg-[#F1F5F9] hover:bg-[#E2E8F0] rounded-xl cursor-pointer transition-colors"
                      >
                        Reset All Filters
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  {/* MOBILE DISPATCH CARDS VIEW (md:hidden) — Full Customer Ride Details Matching safarindiacabs.com My Rides */}
                  <div className="md:hidden space-y-3.5">
                    {filteredBookings.map((booking) => {
                      const hasDriver = Boolean(
                        booking.driverName && booking.vehicleNumber
                      );
                      const isLiveActiveTrip =
                        booking.status === 'Driver Allotted' ||
                        booking.status === 'Active' ||
                        booking.status === 'Confirmed';
                      const voucherCode =
                        booking.voucherCode ||
                        `VCR-${booking.bookingCode || booking.bookingId}`;
                      const ridePin = booking.ridePin || '3551';
                      const shortTripCode = booking.tripType
                        .toLowerCase()
                        .includes('one')
                        ? 'ONEWAY'
                        : booking.tripType.toLowerCase().includes('local')
                          ? 'LOCAL'
                          : booking.tripType.toLowerCase().includes('airport')
                            ? 'AIRPORT'
                            : 'ROUNDTRIP';
                      const currentStep =
                        booking.status === 'Completed'
                          ? 4
                          : booking.status === 'Active'
                            ? 3
                            : hasDriver || booking.status === 'Driver Allotted'
                              ? 2
                              : 1;

                      return (
                        <div
                          key={booking.bookingId}
                          className="safar-glass-card safar-stat-lift p-4 space-y-3 relative overflow-hidden"
                        >
                          {/* Top Row: ID · Voucher Code · Boarding PIN Badge */}
                          <div className="space-y-1.5 pb-3 border-b border-slate-200 dark:border-slate-800">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono font-extrabold text-base text-slate-900 dark:text-white">
                                  {booking.bookingCode || booking.bookingId}
                                </span>
                                <span className="text-slate-400">·</span>
                                <span className="font-mono font-bold text-xs text-slate-600 dark:text-slate-300">
                                  {voucherCode}
                                </span>
                              </div>
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 font-mono font-extrabold text-xs">
                                <span>🔑 PIN {ridePin}</span>
                              </span>
                            </div>

                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-mono font-bold text-slate-500 dark:text-slate-400">
                                {booking.pickupDate} · {booking.pickupTime}
                              </span>
                              <span className="font-extrabold text-sky-800 dark:text-sky-300">
                                {booking.advancePaid <= 0 ||
                                (booking.rawStatus || '')
                                  .toUpperCase()
                                  .includes('UNPAID')
                                  ? 'Unpaid / Payment Pending'
                                  : booking.paymentMode === 'Full Paid'
                                    ? `100% Paid · ${formatINR(booking.advancePaid)}`
                                    : `20% Advance Paid · ${formatINR(booking.advancePaid)}`}
                              </span>
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-1">
                              <span
                                className={`inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-[11px] font-extrabold border ${
                                  booking.status === 'Completed'
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : booking.status === 'Cancelled'
                                      ? 'bg-red-50 text-red-800 border-red-200'
                                      : booking.status === 'Pending'
                                        ? 'bg-amber-50 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-200'
                                        : 'bg-sky-50 text-sky-900 border-sky-200 dark:bg-sky-950/60 dark:text-sky-200'
                                }`}
                              >
                                {isLiveActiveTrip && (
                                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                )}
                                <span>
                                  {booking.status === 'Completed'
                                    ? 'Completed · Bill Published'
                                    : booking.status === 'Cancelled'
                                      ? 'Cancelled'
                                      : booking.status === 'Active'
                                        ? 'Pickup Ready · OTP Verified'
                                        : booking.status === 'Pending'
                                          ? (booking.rawStatus || 'PENDING').toUpperCase()
                                          : hasDriver ||
                                              booking.status === 'Driver Allotted'
                                            ? 'Driver Assigned · Upcoming'
                                            : 'Confirmed · Upcoming'}
                                </span>
                              </span>

                              <button
                                type="button"
                                onClick={() => setMyRidesPreviewTarget(booking)}
                                className="text-[11px] font-extrabold text-amber-700 dark:text-amber-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Smartphone className="w-3.5 h-3.5" />
                                <span>Full My Rides View</span>
                              </button>
                            </div>
                          </div>

                          {/* 4-Step Progress Bar (1. Confirmed -> 2. Driver Assigned -> 3. Pickup Ready -> 4. Completed) */}
                          <div className="grid grid-cols-4 gap-1.5 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center">
                            {[
                              { step: 1, label: 'Confirmed' },
                              { step: 2, label: 'Driver Assigned' },
                              { step: 3, label: 'Pickup Ready' },
                              { step: 4, label: 'Completed' },
                            ].map((s) => {
                              const done =
                                currentStep > s.step ||
                                (s.step === 1 && currentStep >= 1) ||
                                (s.step === 4 &&
                                  booking.status === 'Completed');
                              const active =
                                (s.step === 2 && currentStep === 1) ||
                                (s.step === 3 && currentStep === 2) ||
                                (s.step === 4 && currentStep === 3);
                              return (
                                <div
                                  key={s.step}
                                  className="flex flex-col items-center gap-0.5"
                                >
                                  <span
                                    className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-extrabold ${
                                      done
                                        ? 'bg-emerald-600 text-white'
                                        : active
                                          ? 'bg-amber-500 text-slate-950'
                                          : 'bg-white dark:bg-slate-800 text-slate-400 border border-slate-300 dark:border-slate-700'
                                    }`}
                                  >
                                    {done ? '✓' : s.step}
                                  </span>
                                  <span className="text-[10px] font-bold text-slate-700 dark:text-slate-300 leading-tight">
                                    {s.label}
                                  </span>
                                </div>
                              );
                            })}
                          </div>

                          {/* Customer, Route, Vehicle & Billed Distance */}
                          <div className="space-y-1.5 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-extrabold text-sm text-slate-900 dark:text-white">
                                {booking.customerName}
                              </span>
                              <span className="font-mono font-extrabold text-slate-800 dark:text-amber-400">
                                {booking.customerPhone}
                              </span>
                            </div>
                            <div className="font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                              <span>{booking.pickupCity}</span>
                              <span className="text-slate-400">→</span>
                              <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                              <span>{booking.dropCity}</span>
                            </div>
                            <div className="pl-2.5 border-l-2 border-slate-200 dark:border-slate-800 space-y-0.5 text-[11px] text-slate-700 dark:text-slate-300">
                              <div>
                                <strong>Pickup Location:</strong>{' '}
                                {booking.pickupCity}
                              </div>
                              <div>
                                <strong>Drop Location:</strong>{' '}
                                {booking.dropCity}
                              </div>
                              <div>
                                <strong>Vehicle:</strong>{' '}
                                {booking.vehicleTypeRaw ||
                                  booking.vehicleCategory}{' '}
                                ({shortTripCode})
                              </div>
                              <div>
                                <strong>Billed Distance:</strong>{' '}
                                <span className="font-mono font-extrabold text-slate-900 dark:text-white">
                                  {booking.distanceKm} KM
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Itemized Fare Breakdown & Chauffeur Box */}
                          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                            <div className="grid grid-cols-2 gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                              <div className="flex justify-between col-span-2">
                                <span className="text-slate-600 dark:text-slate-400 font-bold">
                                  Base Cab Fare ({booking.distanceKm} KM):
                                </span>
                                <span className="font-mono font-extrabold text-slate-900 dark:text-white">
                                  {formatINR(booking.baseFare)}
                                </span>
                              </div>
                              <div className="flex justify-between col-span-2">
                                <span className="text-slate-600 dark:text-slate-400 font-bold">
                                  Driver Allowance ({booking.tripDays}{' '}
                                  {booking.tripDays > 1 ? 'Days' : 'Day'}):
                                </span>
                                <span className="font-mono font-extrabold text-emerald-700 dark:text-emerald-400">
                                  {formatINR(booking.driverAllowance)}
                                </span>
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <div className="text-[11px] font-bold text-slate-500">
                                  Total Fare ({booking.paymentMode})
                                </div>
                                <div className="font-mono font-extrabold text-sm text-slate-900 dark:text-white">
                                  {formatINR(booking.totalFare)}
                                </div>
                                <div className="font-mono font-bold text-[11px] text-emerald-700 dark:text-emerald-400">
                                  Adv: {formatINR(booking.advancePaid)} · Bal:{' '}
                                  {formatINR(booking.balanceAmount)}
                                </div>
                              </div>
                              <div>
                                <div className="text-[11px] font-bold text-slate-500">
                                  Chauffeur & Cab
                                </div>
                                {hasDriver ? (
                                  <>
                                    <div className="font-extrabold text-slate-900 dark:text-white truncate">
                                      {booking.driverName}
                                    </div>
                                    <div className="font-mono font-bold text-[11px] text-amber-700 dark:text-amber-400 truncate">
                                      {booking.vehicleNumber}
                                    </div>
                                  </>
                                ) : (
                                  <div className="font-extrabold text-amber-700 dark:text-amber-400 mt-0.5">
                                    Pending Driver
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Mobile 1-Tap Action Buttons */}
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setAssignDriverTarget(booking)}
                              className="flex-1 py-2 px-3 bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                            >
                              <UserPlus className="w-3.5 h-3.5" />
                              <span>Assign / Update Driver</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setWhatsAppTarget(booking)}
                              className="flex-1 py-2 px-3 bg-emerald-600 text-white rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                              <span>1-Tap WhatsApp</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setBillGeneratorBookingTarget(booking);
                                setActiveModule('bill-generator');
                              }}
                              className="py-2 px-3 bg-slate-100 border border-slate-300 text-slate-800 dark:bg-slate-800 dark:text-slate-200 rounded-xl text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Stamp className="w-3.5 h-3.5" />
                              <span>Custom Bill</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setBookingDetailTarget(booking)}
                              className="py-2 px-3 bg-white border border-slate-200 text-slate-900 dark:bg-slate-800 dark:text-white rounded-xl text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <ClipboardList className="w-3.5 h-3.5 text-slate-700" />
                              <span>Workflow</span>
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                booking.status === 'Completed'
                                  ? setInvoiceTarget(booking)
                                  : setMyRidesPreviewTarget(booking)
                              }
                              className={`py-2 px-3 rounded-xl text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer ${
                                booking.status === 'Completed'
                                  ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-300'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-200'
                              }`}
                            >
                              <FileText className="w-3.5 h-3.5" />
                              <span>
                                {booking.status === 'Completed'
                                  ? 'GST Invoice PDF'
                                  : 'My Rides Card'}
                              </span>
                            </button>

                            {booking.status !== 'Active' &&
                              booking.status !== 'Completed' &&
                              booking.status !== 'Cancelled' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleStatusChange(booking, 'Active')
                                  }
                                  className="py-2 px-3 bg-[#2463EB] hover:bg-blue-700 text-white rounded-xl text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer shadow-2xs"
                                >
                                  <KeyRound className="w-3.5 h-3.5" />
                                  <span>Pickup OTP</span>
                                </button>
                              )}

                            {booking.status !== 'Completed' &&
                              booking.status !== 'Cancelled' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleStatusChange(booking, 'Completed')
                                  }
                                  className="py-2 px-3 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer shadow-2xs"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>Complete &amp; Bill</span>
                                </button>
                              )}

                            <button
                              type="button"
                              onClick={() =>
                                handleDeleteBooking(booking.bookingId)
                              }
                              className="py-2 px-2.5 bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 rounded-xl text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Delete</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* DESKTOP TABLE VIEW (hidden md:block) — Complete Ride Details with Voucher Code, Boarding PIN, Billed Distance & Itemized Fare */}
                  <div className="hidden md:block safar-glass-card overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="bg-slate-100/90 dark:bg-slate-900 text-slate-900 dark:text-white border-b border-slate-200 dark:border-slate-800">
                            <th className="py-3.5 px-4 text-left font-extrabold uppercase tracking-wider text-[11px] text-slate-600 dark:text-slate-300">
                              Booking ID, Voucher & Boarding PIN
                            </th>
                            <th className="py-3.5 px-4 text-left font-extrabold uppercase tracking-wider text-[11px] text-slate-600 dark:text-slate-300">
                              Customer Details
                            </th>
                            <th className="py-3.5 px-4 text-left font-extrabold uppercase tracking-wider text-[11px] text-slate-600 dark:text-slate-300">
                              Pickup, Drop, Vehicle & Billed KM
                            </th>
                            <th className="py-3.5 px-4 text-left font-extrabold uppercase tracking-wider text-[11px] text-slate-600 dark:text-slate-300">
                              Assigned Chauffeur (My Rides)
                            </th>
                            <th className="py-3.5 px-4 text-right font-extrabold uppercase tracking-wider text-[11px] text-slate-600 dark:text-slate-300">
                              Itemized Fare & Advance Status
                            </th>
                            <th className="py-3.5 px-4 text-left font-extrabold uppercase tracking-wider text-[11px] text-slate-600 dark:text-slate-300">
                              4-Stage Ride Status
                            </th>
                            <th className="py-3.5 px-4 text-right font-extrabold uppercase tracking-wider text-[11px] text-slate-600 dark:text-slate-300">
                              1-Tap WhatsApp & Billing Actions
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {filteredBookings.map((booking) => {
                            const hasDriver = Boolean(
                              booking.driverName && booking.vehicleNumber
                            );
                            const isLiveActiveTrip =
                              booking.status === 'Driver Allotted' ||
                              booking.status === 'Active' ||
                              booking.status === 'Confirmed';
                            const voucherCode =
                              booking.voucherCode ||
                              `VCR-${booking.bookingCode || booking.bookingId}`;
                            const ridePin = booking.ridePin || '3551';
                            const shortTripCode = booking.tripType
                              .toLowerCase()
                              .includes('one')
                              ? 'ONEWAY'
                              : booking.tripType.toLowerCase().includes('local')
                                ? 'LOCAL'
                                : booking.tripType
                                      .toLowerCase()
                                      .includes('airport')
                                  ? 'AIRPORT'
                                  : 'ROUNDTRIP';
                            const currentStep =
                              booking.status === 'Completed'
                                ? 4
                                : booking.status === 'Active'
                                  ? 3
                                  : hasDriver ||
                                      booking.status === 'Driver Allotted'
                                    ? 2
                                    : 1;

                            return (
                              <tr
                                key={booking.bookingId}
                                className="hover:bg-slate-50/90 dark:hover:bg-slate-800/40 transition-colors group"
                              >
                                <td className="py-4 px-4 align-top space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-mono font-extrabold text-slate-900 dark:text-white text-sm">
                                      {booking.bookingCode || booking.bookingId}
                                    </span>
                                    <span className="text-slate-400">·</span>
                                    <span className="font-mono font-bold text-xs text-slate-600 dark:text-slate-300">
                                      {voucherCode}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 font-mono font-extrabold text-[11px]">
                                      <span>🔑 PIN {ridePin}</span>
                                    </span>
                                  </div>
                                  <div className="font-mono font-bold text-slate-600 dark:text-slate-300 pt-0.5">
                                    {booking.pickupDate} · {booking.pickupTime}
                                  </div>
                                  <div className="font-extrabold text-sky-800 dark:text-sky-300 text-[11px]">
                                    {booking.advancePaid <= 0 ||
                                    (booking.rawStatus || '')
                                      .toUpperCase()
                                      .includes('UNPAID')
                                      ? 'Unpaid / Payment Pending'
                                      : booking.paymentMode === 'Full Paid'
                                        ? `100% Full Paid · ${formatINR(booking.advancePaid)}`
                                        : `20% Advance Paid · ${formatINR(booking.advancePaid)}`}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setMyRidesPreviewTarget(booking)
                                    }
                                    className="pt-1 text-amber-700 dark:text-amber-400 hover:underline font-extrabold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Smartphone className="w-3.5 h-3.5" />
                                    <span>Customer My Rides Card</span>
                                  </button>
                                </td>

                                <td className="py-4 px-4 align-top space-y-1">
                                  <div className="font-extrabold text-slate-900 dark:text-white text-sm">
                                    {booking.customerName}
                                  </div>
                                  <div className="font-mono font-extrabold text-slate-800 dark:text-amber-400">
                                    {booking.customerPhone}
                                  </div>
                                  <div className="font-medium text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
                                    {booking.customerEmail}
                                  </div>
                                  <div className="flex items-center gap-1.5 pt-1">
                                    <a
                                      href={`tel:${booking.customerPhone.replace(/\s+/g, '')}`}
                                      className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-extrabold text-[10px]"
                                    >
                                      Call
                                    </a>
                                    <a
                                      href={`https://wa.me/${booking.customerPhone.replace(/\D/g, '')}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="px-2 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-extrabold text-[10px]"
                                    >
                                      WhatsApp
                                    </a>
                                  </div>
                                </td>

                                <td className="py-4 px-4 align-top space-y-1 max-w-[270px]">
                                  <div className="font-extrabold text-slate-900 dark:text-white text-sm flex items-center gap-1.5 flex-wrap">
                                    <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                                    <span>{booking.pickupCity}</span>
                                    <span className="text-slate-400">→</span>
                                    <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                                    <span>{booking.dropCity}</span>
                                  </div>
                                  <div className="text-[11px] text-slate-700 dark:text-slate-300 leading-snug">
                                    <div>
                                      <strong>Pickup:</strong>{' '}
                                      {booking.pickupCity}
                                    </div>
                                    <div>
                                      <strong>Drop:</strong> {booking.dropCity}
                                    </div>
                                    <div>
                                      <strong>Vehicle:</strong>{' '}
                                      {booking.vehicleTypeRaw ||
                                        booking.vehicleCategory}{' '}
                                      <span className="font-mono text-slate-500">
                                        ({shortTripCode})
                                      </span>
                                    </div>
                                  </div>
                                  <div className="font-mono font-extrabold text-slate-900 dark:text-amber-400 pt-0.5">
                                    Billed Distance: {booking.distanceKm} KM (
                                    {booking.tripDays}{' '}
                                    {booking.tripDays > 1 ? 'Days' : 'Day'})
                                  </div>
                                </td>

                                <td className="py-4 px-4 align-top">
                                  {hasDriver ? (
                                    <div>
                                      <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                                        <span className="w-2 h-2 rounded-full bg-emerald-500" />
                                        <span>{booking.driverName}</span>
                                      </div>
                                      <div className="font-mono font-bold text-slate-600 dark:text-slate-300 mt-0.5">
                                        {booking.driverPhone}
                                      </div>
                                      <div className="font-mono font-extrabold text-amber-700 dark:text-amber-400 mt-0.5">
                                        {booking.vehicleNumber} ·{' '}
                                        {booking.vehicleModel}
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setAssignDriverTarget(booking)
                                        }
                                        className="px-3 py-1.5 mt-1.5 rounded-xl bg-slate-100 hover:bg-slate-900 hover:text-white border border-slate-300 font-extrabold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer transition-all"
                                      >
                                        <UserPlus className="w-3 h-3" />
                                        <span>Assign / Update Driver</span>
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="space-y-1.5">
                                      <div className="text-amber-700 dark:text-amber-400 font-extrabold inline-flex items-center gap-1.5">
                                        <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                                        <span>2. Pending Driver Assignment</span>
                                      </div>
                                      <div>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setAssignDriverTarget(booking)
                                          }
                                          className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 dark:bg-amber-500 dark:text-slate-950 text-white rounded-xl font-extrabold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shadow-xs"
                                        >
                                          <UserPlus className="w-3.5 h-3.5" />
                                          <span>Assign / Update Driver</span>
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                </td>

                                <td className="py-4 px-4 align-top text-right font-mono tabular-nums space-y-0.5">
                                  <div className="text-[11px] text-slate-600 dark:text-slate-300 font-bold">
                                    Base ({booking.distanceKm} KM):{' '}
                                    <strong className="text-slate-900 dark:text-white">
                                      {formatINR(booking.baseFare)}
                                    </strong>
                                  </div>
                                  <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-bold">
                                    Driver Allowance ({booking.tripDays}d):{' '}
                                    <strong>
                                      {formatINR(booking.driverAllowance)}
                                    </strong>
                                  </div>
                                  <div className="font-extrabold text-slate-900 dark:text-white text-base pt-0.5">
                                    Total: {formatINR(booking.totalFare)}
                                  </div>
                                  <div className="font-bold text-emerald-700 dark:text-emerald-400">
                                    {booking.paymentMode} ·{' '}
                                    {formatINR(booking.advancePaid)}
                                  </div>
                                  <div className="font-extrabold text-amber-800 dark:text-amber-300">
                                    Collect: {formatINR(booking.balanceAmount)}
                                  </div>
                                  {/* Post-Trip Billing Inputs: toll_charges & state_tax */}
                                  <div className="flex items-center justify-end gap-1.5 pt-1">
                                    <label className="text-[10px] font-bold text-slate-500">
                                      Toll ₹
                                    </label>
                                    <input
                                      type="number"
                                      min={0}
                                      defaultValue={booking.tollTax || 0}
                                      key={`toll-${booking.bookingId}-${booking.tollTax || 0}`}
                                      onBlur={(e) => {
                                        const val = Number(e.target.value) || 0;
                                        if (val !== (booking.tollTax || 0)) {
                                          handleQuickUpdateStatusAndTaxes(booking, {
                                            tollTax: val,
                                          });
                                        }
                                      }}
                                      className="w-16 px-1.5 py-0.5 text-[11px] font-mono font-extrabold text-right bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                                      title="Post-trip Toll Charges (auto-saves on blur)"
                                    />
                                    <label className="text-[10px] font-bold text-slate-500">
                                      State ₹
                                    </label>
                                    <input
                                      type="number"
                                      min={0}
                                      defaultValue={booking.stateTax || 0}
                                      key={`state-${booking.bookingId}-${booking.stateTax || 0}`}
                                      onBlur={(e) => {
                                        const val = Number(e.target.value) || 0;
                                        if (val !== (booking.stateTax || 0)) {
                                          handleQuickUpdateStatusAndTaxes(booking, {
                                            stateTax: val,
                                          });
                                        }
                                      }}
                                      className="w-16 px-1.5 py-0.5 text-[11px] font-mono font-extrabold text-right bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                                      title="Post-trip State Permit Tax (auto-saves on blur)"
                                    />
                                  </div>
                                </td>

                                <td className="py-4 px-4 align-top space-y-2">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span
                                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-extrabold text-[11px] border ${
                                        booking.status === 'Completed'
                                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/70 dark:text-emerald-300'
                                          : booking.status === 'Cancelled'
                                            ? 'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/70 dark:text-red-300'
                                            : booking.status === 'Pending'
                                              ? 'bg-amber-50 text-amber-900 border-amber-300 dark:bg-amber-950/70 dark:text-amber-200'
                                              : 'bg-sky-50 text-sky-900 border-sky-200 dark:bg-sky-950/70 dark:text-sky-200'
                                      }`}
                                    >
                                      {isLiveActiveTrip && (
                                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                      )}
                                      {booking.status === 'Completed'
                                        ? 'Completed · Bill Published'
                                        : booking.status === 'Cancelled'
                                          ? 'Cancelled'
                                          : booking.status === 'Active'
                                            ? 'Pickup Ready · OTP Verified'
                                            : booking.status === 'Pending'
                                              ? (booking.rawStatus || 'PENDING').toUpperCase()
                                              : hasDriver ||
                                                  booking.status === 'Driver Allotted'
                                                ? 'Driver Assigned · Upcoming'
                                                : 'Confirmed · Upcoming'}
                                    </span>
                                  </div>

                                  {/* 4-Circle Stepper matching Customer My Rides View */}
                                  <div className="flex items-center gap-1.5">
                                    {[
                                      { step: 1, label: '1.Confirmed' },
                                      { step: 2, label: '2.Assigned' },
                                      { step: 3, label: '3.Pickup' },
                                      { step: 4, label: '4.Done' },
                                    ].map((s) => {
                                      const done =
                                        currentStep > s.step ||
                                        (s.step === 1 && currentStep >= 1) ||
                                        (s.step === 4 &&
                                          booking.status === 'Completed');
                                      const active =
                                        (s.step === 2 && currentStep === 1) ||
                                        (s.step === 3 && currentStep === 2) ||
                                        (s.step === 4 && currentStep === 3);
                                      return (
                                        <span
                                          key={s.step}
                                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                                            done
                                              ? 'bg-emerald-600 text-white'
                                              : active
                                                ? 'bg-amber-500 text-slate-950'
                                                : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                                          }`}
                                        >
                                          {done ? `✓ ${s.label.slice(2)}` : s.label}
                                        </span>
                                      );
                                    })}
                                  </div>

                                  {/* 1-Click Status Progression Bar */}
                                  <div className="flex flex-wrap items-center gap-1 max-w-[240px]">
                                    {(
                                      [
                                        { st: 'Confirmed', label: 'Confirmed' },
                                        {
                                          st: 'Driver Allotted',
                                          label: 'Driver Assigned',
                                        },
                                        {
                                          st: 'Active',
                                          label: 'Pickup Ready (OTP)',
                                        },
                                        {
                                          st: 'Completed',
                                          label: 'Completed (Bill)',
                                        },
                                        { st: 'Cancelled', label: 'Cancelled' },
                                      ] as const
                                    ).map((item) => (
                                      <button
                                        key={item.st}
                                        type="button"
                                        onClick={() =>
                                          handleStatusChange(booking, item.st)
                                        }
                                        className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border transition-all cursor-pointer ${
                                          booking.status === item.st
                                            ? 'bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 border-slate-900 dark:border-amber-500 shadow-2xs'
                                            : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-amber-500'
                                        }`}
                                      >
                                        {item.label}
                                      </button>
                                    ))}
                                  </div>
                                </td>

                                <td className="py-4 px-4 align-top text-right">
                                  <div className="flex flex-wrap items-center justify-end gap-1.5 max-w-[270px] ml-auto">
                                    {/* 1-Tap WhatsApp Dispatch Workflow */}
                                    <button
                                      type="button"
                                      onClick={() => setWhatsAppTarget(booking)}
                                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-extrabold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shadow-2xs"
                                    >
                                      <MessageSquare className="w-3.5 h-3.5" />
                                      <span>1-Tap WhatsApp</span>
                                    </button>

                                    {/* Custom Bill (Mohur & Sign) */}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setBillGeneratorBookingTarget(booking);
                                        setActiveModule('bill-generator');
                                      }}
                                      className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 rounded-xl font-extrabold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                                    >
                                      <Stamp className="w-3.5 h-3.5" />
                                      <span>Custom Bill</span>
                                    </button>

                                    {/* 9-Stage Workflow & Booking Detail */}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setBookingDetailTarget(booking)
                                      }
                                      className="px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-50 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 rounded-xl font-extrabold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                                    >
                                      <ClipboardList className="w-3.5 h-3.5 text-slate-700" />
                                      <span>9-Stage Workflow</span>
                                    </button>

                                    {/* PDF / Receipt View — Unlocks full GST Tax Invoice only when status === 'Completed' */}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        booking.status === 'Completed'
                                          ? setInvoiceTarget(booking)
                                          : setMyRidesPreviewTarget(booking)
                                      }
                                      className={`px-3 py-1.5 rounded-xl font-extrabold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                                        booking.status === 'Completed'
                                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                          : 'bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300'
                                      }`}
                                      title={
                                        booking.status === 'Completed'
                                          ? 'Download Unlocked GST Tax Invoice PDF'
                                          : 'View Customer My Rides Card & Booking Summary'
                                      }
                                    >
                                      <FileText className="w-3.5 h-3.5" />
                                      <span>
                                        {booking.status === 'Completed'
                                          ? 'GST Invoice PDF'
                                          : 'My Rides Card'}
                                      </span>
                                    </button>

                                    {booking.status !== 'Active' &&
                                      booking.status !== 'Completed' &&
                                      booking.status !== 'Cancelled' && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleStatusChange(booking, 'Active')
                                          }
                                          className="px-3 py-1.5 bg-[#2463EB] hover:bg-blue-700 text-white rounded-xl font-extrabold inline-flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap shadow-2xs"
                                        >
                                          <KeyRound className="w-3.5 h-3.5" />
                                          <span>Verify Pickup OTP</span>
                                        </button>
                                      )}

                                    {booking.status !== 'Completed' &&
                                      booking.status !== 'Cancelled' && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleStatusChange(
                                              booking,
                                              'Completed'
                                            )
                                          }
                                          className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-extrabold inline-flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap shadow-2xs"
                                        >
                                          <CheckCircle2 className="w-3.5 h-3.5" />
                                          <span>Complete &amp; Final Bill</span>
                                        </button>
                                      )}

                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleDeleteBooking(booking.bookingId)
                                      }
                                      className="font-bold text-red-600 hover:text-red-700 dark:text-red-400 inline-flex items-center gap-1 text-xs cursor-pointer pt-0.5 ml-1"
                                    >
                                      <XCircle className="w-3 h-3" />
                                      <span>Delete</span>
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </section>
          )}

          {/* TAB 2: BILL GENERATOR (MOHUR & SIGN) */}
          {activeModule === 'bill-generator' && (
            <BillGeneratorModule
              bookings={bookings}
              initialBooking={billGeneratorBookingTarget}
              onShowToast={showToast}
            />
          )}

          {/* TAB 3: CUSTOMERS DIRECTORY */}
          {activeModule === 'customers' && (
            <CustomersDirectoryModule
              bookings={bookings}
              canSeeFullPii={hasPerm('customers:read_full_pii')}
              onOpenBillForBooking={(b) => {
                setBillGeneratorBookingTarget(b);
                setActiveModule('bill-generator');
              }}
              onOpenWhatsAppForBooking={(b) => setWhatsAppTarget(b)}
              onExportCsv={handleExportBookingsCsv}
            />
          )}

          {/* TAB 4: OUTSTATION TARIFF & COMMISSION ENGINE */}
          {activeModule === 'tariff-engine' && (
            <section className="space-y-6">
              <div>
                <h1 className="text-xl font-extrabold text-slate-900 dark:text-white font-display">
                  Outstation Tariff, Toll Tax & Commission Engine
                </h1>
                <p className="text-xs font-bold text-slate-600 dark:text-slate-400 mt-0.5">
                  Configure per-KM outstation rates, state permit taxes, driver allowance (DA), night charges, platform commission %, and the ₹200 market discount
                </p>
              </div>

              {/* Competitive Market Discount Master Control Bar */}
              <div className="bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="space-y-1 max-w-xl">
                  <div className="text-sm font-extrabold text-slate-900 dark:text-white font-display">
                    Competitive Market Price Discount Logic (safarindiacabs.com)
                  </div>
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-400 leading-relaxed">
                    When enabled, customers booking outstation cabs on safarindiacabs.com automatically receive an instant flat promotional discount (default ₹200) deducted from their pre-GST fare.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="global-discount-amount"
                      className="text-xs font-extrabold text-slate-700 dark:text-slate-300 whitespace-nowrap"
                    >
                      Discount Rebate (INR):
                    </label>
                    <input
                      id="global-discount-amount"
                      type="number"
                      min={0}
                      max={5000}
                      value={
                        tariffDrafts[firstTariff.categoryId]
                          ?.marketDiscountAmount ??
                        firstTariff.marketDiscountAmount
                      }
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setTariffDrafts((prev) => {
                          const next = { ...prev };
                          Object.keys(next).forEach((k) => {
                            next[k] = {
                              ...next[k],
                              marketDiscountAmount: val,
                            };
                          });
                          return next;
                        });
                      }}
                      className="w-24 px-2.5 py-1.5 text-xs font-mono font-extrabold bg-slate-50 dark:bg-slate-950 border-2 border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <button
                    type="button"
                    disabled={globalDiscountToggleBusy}
                    onClick={() => {
                      const currentAmt =
                        tariffDrafts[firstTariff.categoryId]
                          ?.marketDiscountAmount ?? 200;
                      handleApplyGlobalMarketDiscount(
                        !firstTariff.marketDiscountEnabled,
                        currentAmt
                      );
                    }}
                    className={`px-4 py-2 text-xs font-extrabold rounded-xl transition-colors cursor-pointer whitespace-nowrap ${
                      firstTariff.marketDiscountEnabled
                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {firstTariff.marketDiscountEnabled
                      ? `Discount Active (-${formatINR(firstTariff.marketDiscountAmount)}) · Click to Disable`
                      : 'Discount Disabled · Click to Enable'}
                  </button>

                  <button
                    type="button"
                    disabled={globalDiscountToggleBusy}
                    onClick={() => {
                      const currentAmt =
                        tariffDrafts[firstTariff.categoryId]
                          ?.marketDiscountAmount ?? 200;
                      handleApplyGlobalMarketDiscount(true, currentAmt);
                    }}
                    className="px-3.5 py-2 text-xs font-extrabold text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl cursor-pointer whitespace-nowrap"
                  >
                    Apply Amount to All Fleet
                  </button>
                </div>
              </div>

              {/* 4 Vehicle Category Tariff Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {tariffs.map((plan) => {
                  const draft = tariffDrafts[plan.categoryId] || plan;
                  const isSaving = savingTariffId === plan.categoryId;

                  const updateDraftField = <K extends keyof TariffPlan>(
                    field: K,
                    value: TariffPlan[K]
                  ) => {
                    setTariffDrafts((prev) => ({
                      ...prev,
                      [plan.categoryId]: {
                        ...draft,
                        [field]: value,
                      },
                    }));
                  };

                  return (
                    <div
                      key={plan.categoryId}
                      className="bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
                    >
                      <div className="flex items-start justify-between gap-4 pb-3 border-b border-slate-200 dark:border-slate-800">
                        <div>
                          <h2 className="text-base font-extrabold text-slate-900 dark:text-white font-display">
                            {plan.vehicleCategory}
                          </h2>
                          <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                            {draft.sampleModels} · {draft.seatingCapacity}+1
                            Seating
                          </p>
                        </div>

                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => handleSaveTariff(plan.categoryId)}
                          className="px-3.5 py-1.5 text-xs font-extrabold text-slate-950 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 rounded-xl inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>
                            {isSaving ? 'Publishing...' : 'Save Rates'}
                          </span>
                        </button>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                        <div>
                          <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                            Round-Trip / KM (INR)
                          </label>
                          <input
                            type="number"
                            value={draft.baseRatePerKm}
                            onChange={(e) =>
                              updateDraftField(
                                'baseRatePerKm',
                                Number(e.target.value)
                              )
                            }
                            className="w-full px-2.5 py-1.5 font-mono font-extrabold bg-slate-50 dark:bg-slate-950 border-2 border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                          />
                        </div>

                        <div>
                          <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                            One-Way / KM (INR)
                          </label>
                          <input
                            type="number"
                            value={draft.oneWayRatePerKm}
                            onChange={(e) =>
                              updateDraftField(
                                'oneWayRatePerKm',
                                Number(e.target.value)
                              )
                            }
                            className="w-full px-2.5 py-1.5 font-mono font-extrabold bg-slate-50 dark:bg-slate-950 border-2 border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                          />
                        </div>

                        <div>
                          <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                            Min KM / Day
                          </label>
                          <input
                            type="number"
                            value={draft.minKmPerDay}
                            onChange={(e) =>
                              updateDraftField(
                                'minKmPerDay',
                                Number(e.target.value)
                              )
                            }
                            className="w-full px-2.5 py-1.5 font-mono font-bold bg-slate-50 dark:bg-slate-950 border-2 border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                          />
                        </div>

                        <div>
                          <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                            Driver Allowance (DA)
                          </label>
                          <input
                            type="number"
                            value={draft.driverAllowancePerDay}
                            onChange={(e) =>
                              updateDraftField(
                                'driverAllowancePerDay',
                                Number(e.target.value)
                              )
                            }
                            className="w-full px-2.5 py-1.5 font-mono font-bold bg-slate-50 dark:bg-slate-950 border-2 border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                          />
                        </div>

                        <div>
                          <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                            State Tax Default
                          </label>
                          <input
                            type="number"
                            value={draft.stateTaxDefault}
                            onChange={(e) =>
                              updateDraftField(
                                'stateTaxDefault',
                                Number(e.target.value)
                              )
                            }
                            className="w-full px-2.5 py-1.5 font-mono font-bold bg-slate-50 dark:bg-slate-950 border-2 border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                          />
                        </div>

                        <div>
                          <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                            Night Charge Default
                          </label>
                          <input
                            type="number"
                            value={draft.nightChargeDefault}
                            onChange={(e) =>
                              updateDraftField(
                                'nightChargeDefault',
                                Number(e.target.value)
                              )
                            }
                            className="w-full px-2.5 py-1.5 font-mono font-bold bg-slate-50 dark:bg-slate-950 border-2 border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Live Customer Quote & Commission Simulator */}
              <div className="bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <Calculator className="w-4 h-4 text-slate-700 dark:text-amber-400" />
                  <h2 className="text-sm font-extrabold text-slate-900 dark:text-white font-display">
                    Live Outstation Fare & Driver Commission Calculator
                  </h2>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                  <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                    <div>
                      <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                        Cab Class
                      </label>
                      <select
                        value={simCategory}
                        onChange={(e) =>
                          setSimCategory(
                            e.target.value as TariffPlan['categoryId']
                          )
                        }
                        className="w-full px-2.5 py-2 font-bold bg-slate-50 dark:bg-slate-950 border-2 border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                      >
                        <option value="hatchback">Hatchback</option>
                        <option value="sedan">Sedan</option>
                        <option value="suv">SUV</option>
                        <option value="innova_crysta">Innova Crysta</option>
                      </select>
                    </div>

                    <div>
                      <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                        Trip Type
                      </label>
                      <select
                        value={simTripMode}
                        onChange={(e) =>
                          setSimTripMode(e.target.value as 'round' | 'oneway')
                        }
                        className="w-full px-2.5 py-2 font-bold bg-slate-50 dark:bg-slate-950 border-2 border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                      >
                        <option value="round">Round Trip</option>
                        <option value="oneway">One Way</option>
                      </select>
                    </div>

                    <div>
                      <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                        Est. KM
                      </label>
                      <input
                        type="number"
                        value={simDistanceKm}
                        onChange={(e) =>
                          setSimDistanceKm(Number(e.target.value))
                        }
                        className="w-full px-2.5 py-2 font-mono font-bold bg-slate-50 dark:bg-slate-950 border-2 border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                        Days (1 = Same Day)
                      </label>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setSimDays(1)}
                          className={`px-2 py-2 rounded-lg font-extrabold text-[11px] cursor-pointer border ${
                            simDays === 1
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                          }`}
                        >
                          1d
                        </button>
                        <input
                          type="number"
                          min={1}
                          max={30}
                          value={simDays}
                          onChange={(e) => setSimDays(Math.max(1, Number(e.target.value) || 1))}
                          className="w-full px-2 py-2 font-mono font-bold bg-slate-50 dark:bg-slate-950 border-2 border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                        Platform Comm %
                      </label>
                      <input
                        type="number"
                        min={5}
                        max={30}
                        value={simCommissionPct}
                        onChange={(e) =>
                          setSimCommissionPct(Number(e.target.value))
                        }
                        className="w-full px-2.5 py-2 font-mono font-bold bg-slate-50 dark:bg-slate-950 border-2 border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>

                  <div className="lg:col-span-5 p-4 rounded-xl bg-gradient-to-br from-slate-100 via-white to-slate-200 dark:from-slate-900 dark:to-slate-900 text-slate-900 dark:text-white border-2 border-slate-300 dark:border-slate-800 flex flex-col gap-3 text-xs font-mono">
                    <div className="flex items-center justify-between gap-2">
                      <div className="space-y-1 text-slate-700 dark:text-slate-300 font-bold">
                        <div>
                          1. Base Cab ({simulatedQuote.billableKm} KM @ ₹
                          {simulatedQuote.rate}):{' '}
                          {formatINR(simulatedQuote.baseFare)}
                        </div>
                        <div>
                          2. Driver Allowance ({simDays}d):{' '}
                          {formatINR(simulatedQuote.da)}
                        </div>
                        <div>
                          3. State Permit / Toll Tax:{' '}
                          {formatINR(simulatedQuote.tax)}
                        </div>
                        <div>
                          Safar Commission ({simCommissionPct}%):{' '}
                          <span className="text-amber-700 dark:text-amber-400 font-extrabold">
                            {formatINR(simulatedQuote.operatorCommission)}
                          </span>
                        </div>
                        <div>
                          Chauffeur Net Earning:{' '}
                          <span className="text-emerald-700 dark:text-emerald-400 font-extrabold">
                            {formatINR(simulatedQuote.driverNetTakeHome)}
                          </span>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-amber-700 dark:text-amber-300 font-sans font-extrabold">
                          Customer Quote
                        </div>
                        <div className="text-xl font-extrabold text-slate-950 dark:text-white mt-0.5">
                          {formatINR(simulatedQuote.total)}
                        </div>
                        <div className="text-slate-600 dark:text-slate-300 font-bold mt-0.5">
                          20% Adv: {formatINR(simulatedQuote.total * 0.2)}
                        </div>
                      </div>
                    </div>

                    {/* Instant WhatsApp Fare Proposal Dispatcher */}
                    <div className="pt-2.5 border-t border-slate-300 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-2 font-sans">
                      <input
                        type="text"
                        value={simQuoteRoute}
                        onChange={(e) => setSimQuoteRoute(e.target.value)}
                        placeholder="Route (e.g. Delhi → Jaipur)"
                        className="px-2.5 py-1.5 text-xs font-bold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                      />
                      <input
                        type="tel"
                        value={simQuotePhone}
                        onChange={(e) => setSimQuotePhone(e.target.value)}
                        placeholder="Customer WhatsApp (+91...)"
                        className="px-2.5 py-1.5 text-xs font-mono font-bold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                      />
                      <a
                        href={`https://wa.me/${simQuotePhone.replace(/\D/g, '') || '919570571516'}?text=${encodeURIComponent(
                          `*SAFAR INDIA CABS - OFFICIAL FARE PROPOSAL*\n*GSTIN:* ${OFFICIAL_GSTIN}\n--------------------------------\n*Route:* ${simQuoteRoute}\n*Cab Class:* ${simulatedQuote.plan.vehicleCategory} (${simulatedQuote.plan.sampleModels})\n*Trip Type:* ${simTripMode === 'round' ? 'Round-Trip Outstation' : 'One-Way Outstation'}\n*Billable Distance:* ${simulatedQuote.billableKm} KM (${simDays} Day(s))\n--------------------------------\n*All-Inclusive GST Fare:* ${formatINR(simulatedQuote.total)}\n*20% Advance to Confirm:* ${formatINR(Math.round(simulatedQuote.total * 0.2))}\n--------------------------------\nBook instantly with Aman Mishra (+91 9570571516) · SafarIndiaCabs`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Send WhatsApp Quote</span>
                      </a>
                    </div>
                  </div>
                </div>
              </div>

              {/* Server-Backed Fare & Tariff Change History */}
              <FareChangeHistoryPanel history={fareHistory} />
            </section>
          )}

          {/* TAB 5: DRIVER & FLEET OPERATIONS */}
          {activeModule === 'driver-fleet' && (
            <section className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h1 className="text-xl font-extrabold text-slate-900 dark:text-white font-display">
                    Driver & Fleet Operations (KYC, Active Duty & Payout Ledger)
                  </h1>
                  <p className="text-xs font-bold text-slate-600 dark:text-slate-400 mt-0.5">
                    Verify commercial DL, RC & Insurance documents, monitor live chauffeur availability, and settle pending commission payouts
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setShowAddDriverModal(true)}
                  className="px-4 py-2 text-xs font-extrabold text-slate-950 bg-amber-500 hover:bg-amber-400 rounded-xl inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>Onboard Chauffeur & Vehicle</span>
                </button>
              </div>

              {/* Driver Filter Bar */}
              <div className="bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={driverSearchQuery}
                    onChange={(e) => setDriverSearchQuery(e.target.value)}
                    placeholder="Search by Driver ID (DRV101), Chauffeur Name, Mobile, Vehicle Plate, or Hub City..."
                    className="w-full pl-9 pr-3 py-2 text-xs font-bold bg-slate-50 dark:bg-slate-950 border-2 border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl overflow-x-auto">
                  {(['All', 'Available', 'On Trip', 'Off Duty'] as const).map(
                    (duty) => (
                      <button
                        key={duty}
                        type="button"
                        onClick={() => setDriverDutyFilter(duty)}
                        className={`px-3 py-1.5 text-xs font-extrabold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                          driverDutyFilter === duty
                            ? 'bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {duty}
                      </button>
                    )
                  )}
                </div>
              </div>

              {/* Fleet Drivers Table */}
              {filteredDrivers.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 border-2 border-slate-300 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3 shadow-xs">
                  <Car className="w-9 h-9 text-slate-400 mx-auto" />
                  <div className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                    No sample drivers — Chauffeur & Fleet Directory is ready for your real vehicles
                  </div>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    All sample/demo drivers have been cleared. Click below to onboard your verified SafarIndiaCabs chauffeurs and commercial vehicles.
                  </p>
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => setShowAddDriverModal(true)}
                      className="px-4 py-2.5 text-xs font-extrabold text-slate-950 bg-amber-500 hover:bg-amber-400 rounded-xl inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
                    >
                      <Plus className="w-4 h-4 stroke-[2.5]" />
                      <span>+ Onboard Chauffeur & Vehicle</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="bg-white dark:bg-slate-900 border-2 border-slate-300 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="bg-gradient-to-r from-slate-200/90 via-slate-100 to-slate-200/90 dark:from-slate-900 dark:to-slate-900 text-slate-900 dark:text-white border-b-2 border-slate-300 dark:border-slate-800">
                          <th className="py-3.5 px-4 text-left font-extrabold">
                            Chauffeur ID & Profile
                          </th>
                          <th className="py-3.5 px-4 text-left font-extrabold">
                            Assigned Vehicle & Base Hub
                          </th>
                          <th className="py-3.5 px-4 text-left font-extrabold">
                            Document & KYC Verification
                          </th>
                          <th className="py-3.5 px-4 text-left font-extrabold">
                            Duty Status & Performance
                          </th>
                          <th className="py-3.5 px-4 text-right font-extrabold">
                            Earnings & Commission
                          </th>
                          <th className="py-3.5 px-4 text-right font-extrabold">
                            Pending Payout
                          </th>
                          <th className="py-3.5 px-4 text-right font-extrabold">
                            Fleet Actions
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {filteredDrivers.map((drv) => (
                          <tr
                            key={drv.driverId}
                            className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                          >
                            <td className="py-3.5 px-4 align-top">
                              <div className="font-mono font-extrabold text-slate-900 dark:text-white">
                                {drv.driverId}
                              </div>
                              <div className="font-extrabold text-slate-900 dark:text-white mt-0.5">
                                {drv.driverName}
                              </div>
                              <div className="font-mono font-bold text-slate-600 dark:text-slate-400 mt-0.5">
                                {drv.driverPhone}
                              </div>
                            </td>

                            <td className="py-3.5 px-4 align-top">
                              <div className="font-mono font-extrabold text-slate-900 dark:text-amber-300">
                                {drv.vehicleNumber}
                              </div>
                              <div className="font-bold text-slate-700 dark:text-slate-300 mt-0.5">
                                {drv.vehicleCategory} · {drv.vehicleModel}
                              </div>
                              <div className="font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                                Hub: {drv.homeBaseCity}
                              </div>
                            </td>

                            <td className="py-3.5 px-4 align-top">
                              <div
                                className={`font-extrabold ${
                                  drv.kycStatus === 'Verified'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-amber-700 dark:text-amber-400'
                                }`}
                              >
                                KYC: {drv.kycStatus}
                              </div>
                              <div className="font-mono font-bold text-slate-600 dark:text-slate-400 mt-0.5">
                                DL: {drv.dlNumber}
                              </div>
                              <div className="font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                                RC: {drv.rcVerified ? 'Verified' : 'Pending'} ·
                                Ins: {drv.insuranceVerified ? 'Active' : 'Review'}
                              </div>
                            </td>

                            <td className="py-3.5 px-4 align-top">
                              <div
                                className={`font-extrabold ${
                                  drv.dutyStatus === 'Available'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : drv.dutyStatus === 'On Trip'
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-slate-500'
                                }`}
                              >
                                {drv.dutyStatus}
                              </div>
                              <div className="font-mono font-bold text-slate-700 dark:text-slate-300 mt-0.5">
                                {drv.rating.toFixed(1)} ★ · {drv.completedTrips}{' '}
                                Trips
                              </div>
                              <button
                                type="button"
                                onClick={() => handleCycleDriverDuty(drv)}
                                className="font-bold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white underline mt-1 cursor-pointer"
                              >
                                Switch Duty Status
                              </button>
                            </td>

                            <td className="py-3.5 px-4 align-top text-right font-mono tabular-nums">
                              <div className="font-extrabold text-slate-900 dark:text-white">
                                Gross: {formatINR(drv.totalEarnings)}
                              </div>
                              <div className="font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                                Safar Comm: {formatINR(drv.commissionDeducted)}
                              </div>
                            </td>

                            <td className="py-3.5 px-4 align-top text-right font-mono tabular-nums">
                              <div
                                className={`font-extrabold text-sm ${
                                  drv.pendingPayout > 0
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-emerald-700 dark:text-emerald-400'
                                }`}
                              >
                                {formatINR(drv.pendingPayout)}
                              </div>
                              <div className="font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                                {drv.pendingPayout > 0 ? 'Unsettled' : 'Settled'}
                              </div>
                            </td>

                            <td className="py-3.5 px-4 align-top text-right">
                              <div className="flex flex-col items-end gap-1.5">
                                <div className="flex items-center gap-1">
                                  <a
                                    href={`tel:${drv.driverPhone.replace(/\s+/g, '')}`}
                                    title="Call Chauffeur"
                                    className="px-2 py-1 bg-slate-900 dark:bg-slate-800 text-white rounded-lg font-extrabold inline-flex items-center gap-1 text-[11px]"
                                  >
                                    <Phone className="w-3 h-3 text-amber-400" />
                                    <span>Call</span>
                                  </a>
                                  <a
                                    href={`https://wa.me/${drv.driverPhone.replace(/\D/g, '')}?text=${encodeURIComponent(
                                      `Hello ${drv.driverName} (${drv.vehicleNumber}), SafarIndiaCabs Dispatch Control Room here.`
                                    )}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title="WhatsApp Chauffeur"
                                    className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-extrabold inline-flex items-center gap-1 text-[11px]"
                                  >
                                    <MessageSquare className="w-3 h-3" />
                                    <span>WhatsApp</span>
                                  </a>
                                </div>

                                {drv.kycStatus !== 'Verified' && (
                                  <button
                                    type="button"
                                    onClick={() => handleApproveDriverKyc(drv)}
                                    className="px-2.5 py-1.5 bg-slate-900 dark:bg-slate-800 text-white rounded-lg font-extrabold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                  >
                                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                                    <span>Approve KYC</span>
                                  </button>
                                )}

                                {drv.pendingPayout > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => handleSettleDriverPayout(drv)}
                                    className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-extrabold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                  >
                                    <Wallet className="w-3.5 h-3.5" />
                                    <span>Settle Payout</span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() =>
                                    handleDeleteDriver(drv.driverId)
                                  }
                                  className="font-bold text-red-600 hover:text-red-700 dark:text-red-400 inline-flex items-center gap-1 text-xs cursor-pointer pt-0.5"
                                >
                                  <XCircle className="w-3 h-3" />
                                  <span>Remove</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* TAB 5B: COMMERCIAL VEHICLE & FLEET PERMIT MANAGEMENT */}
          {activeModule === 'vehicle-fleet' && (
            <VehicleFleetManagementModule
              vehicles={vehicles}
              drivers={drivers}
              onSaveVehicles={(nextVehicles) => {
                setVehicles(nextVehicles);
                localStorage.setItem(
                  'safar_fleet_vehicles',
                  JSON.stringify(nextVehicles)
                );
              }}
              onShowToast={showToast}
            />
          )}

          {/* TAB 5C: CUSTOMER SUPPORT & COMPLAINTS DESK */}
          {activeModule === 'support-desk' && (
            <SupportAndComplaintsModule
              tickets={supportTickets}
              bookings={bookings}
              onSaveTickets={(nextTickets) => {
                setSupportTickets(nextTickets);
                localStorage.setItem(
                  'safar_support_tickets',
                  JSON.stringify(nextTickets)
                );
              }}
              onShowToast={showToast}
            />
          )}

          {/* TAB 5D: WEBSITE & CUSTOMER APP CMS + NOTIFICATION TEMPLATES */}
          {activeModule === 'cms-portal' && (
            <WebsiteAppCmsAndNotificationsModule onShowToast={showToast} />
          )}

          {/* TAB 5E: BUSINESS REPORTS & TAX ANALYTICS */}
          {activeModule === 'reports-analytics' && (
            <BusinessReportsAndAnalyticsModule
              bookings={bookings}
              drivers={drivers}
              vehicles={vehicles}
              onExportBookingsCsv={handleExportBookingsCsv}
              onShowToast={showToast}
            />
          )}

          {/* TAB 1B: INCOMPLETE SEARCHES (LEADS) — ABANDONED RIDE SEARCHES RECOVERY */}
          {activeModule === 'abandoned-searches' && (
            <AbandonedRideSearchesModule onShowToast={showToast} />
          )}

          {/* TAB 6: GATEWAYS & APIS TAB (+ WHATSAPP API SETTINGS) */}
          {activeModule === 'gateways-apis' && (
            <GatewaysAndApisModule onShowToast={showToast} />
          )}

          {/* TAB 6B: CASHFREE PAYMENTS & SERVER VERIFICATION */}
          {activeModule === 'cashfree-payments' && (
            <CashfreePaymentsModule
              bookings={bookings}
              admin={currentAdmin}
              onTransactionsUpdated={setCashfreeTransactions}
              onShowToast={showToast}
            />
          )}

          {/* TAB 6C: NOTIFICATIONS & ALERTS CENTER */}
          {activeModule === 'notifications' && (
            <NotificationsCenterModule
              bookings={bookings}
              notifications={notifications}
              onRefreshNotifications={async () => {
                try {
                  const res = await adminApi.getNotifications();
                  setNotifications(res.notifications || []);
                } catch {
                  // ignore
                }
              }}
              onSwitchModule={(mod) => setActiveModule(mod as ActiveModule)}
            />
          )}

          {/* TAB 6D: ADMIN USERS & ROLE-BASED ACCESS CONTROL (RBAC) */}
          {activeModule === 'admin-users' && (
            <AdminUsersAndRolesModule
              currentAdmin={currentAdmin}
              onShowToast={showToast}
            />
          )}

          {/* TAB 6E: SECURITY & ACTIVITY AUDIT LOGS */}
          {activeModule === 'security-logs' && (
            <SecurityAuditLogsModule onShowToast={showToast} />
          )}

          {/* TAB 6F: ENTERPRISE SECURITY SETTINGS & 2FA */}
          {activeModule === 'settings' && (
            <EnterpriseSettingsModule
              admin={currentAdmin}
              activeSessions={activeSessions}
              darkMode={darkMode}
              onToggleDarkMode={() => setDarkMode((d) => !d)}
              onAdminUpdated={(updated) => {
                setCurrentAdmin(updated);
                void refreshServerSession();
              }}
              onRefreshSession={refreshServerSession}
              onShowToast={showToast}
            />
          )}

          {/* TAB 7: ANDROID APP FILES (AAB / APK) TAB */}
          {activeModule === 'security-apk' && (
            <SecurityAndApkModule onShowToast={showToast} />
          )}

          {/* TAB 8: GST BILLING & CORPORATE ACCOUNTING LOGS */}
          {activeModule === 'billing-logs' && (
            <section className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h1 className="text-xl font-extrabold text-slate-900 dark:text-white font-display">
                    GST Billing, Corporate Accounting & Invoice Register ({OFFICIAL_GSTIN})
                  </h1>
                  <p className="text-xs font-bold text-slate-600 dark:text-slate-400 mt-0.5">
                    Audit customer trip history, 20% Advance vs Full Paid settlement status, and download duplicate SAC 996412 GST invoices
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleExportBookingsCsv}
                  className="px-4 py-2 text-xs font-extrabold text-white dark:text-slate-950 bg-slate-900 dark:bg-amber-500 hover:bg-slate-800 dark:hover:bg-amber-400 rounded-xl inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export Corporate Accounting CSV</span>
                </button>
              </div>

              {/* Filter Bar */}
              <div className="bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={billingCustomerSearch}
                    onChange={(e) => setBillingCustomerSearch(e.target.value)}
                    placeholder="Filter by Customer Name, Phone Number, Booking ID, Customer GSTIN, or Invoice Number..."
                    className="w-full pl-9 pr-3 py-2 text-xs font-bold bg-slate-50 dark:bg-slate-950 border-2 border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                  {(['All', '20% Advance', 'Full Paid'] as const).map(
                    (mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setBillingPaymentFilter(mode)}
                        className={`px-3 py-1.5 text-xs font-extrabold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                          billingPaymentFilter === mode
                            ? 'bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {mode}
                      </button>
                    )
                  )}
                </div>
              </div>

              {/* Billing Ledger Table */}
              <div className="bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-gradient-to-r from-slate-200/90 via-slate-100 to-slate-200/90 dark:from-slate-900 dark:to-slate-900 text-slate-900 dark:text-white border-b-2 border-slate-300 dark:border-slate-800">
                        <th className="py-3.5 px-4 text-left font-extrabold">
                          Invoice & Booking ID
                        </th>
                        <th className="py-3.5 px-4 text-left font-extrabold">
                          Customer & GSTIN
                        </th>
                        <th className="py-3.5 px-4 text-left font-extrabold">
                          Trip Route & Chauffeur
                        </th>
                        <th className="py-3.5 px-4 text-right font-extrabold">
                          Taxable + 5% GST
                        </th>
                        <th className="py-3.5 px-4 text-right font-extrabold">
                          Total Fare Paid
                        </th>
                        <th className="py-3.5 px-4 text-left font-extrabold">
                          Advance Payment Status
                        </th>
                        <th className="py-3.5 px-4 text-right font-extrabold">
                          Certified GST Invoice
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {filteredBillingLogs.map((b) => {
                        const invoiceRef =
                          b.invoiceNumber ||
                          `INV-SIC-2026-${b.bookingId.replace('SIC', '')}`;
                        const taxable = Math.max(
                          0,
                          b.baseFare +
                            b.driverAllowance +
                            b.stateTax +
                            b.nightCharges -
                            b.marketDiscount
                        );
                        return (
                          <tr
                            key={b.bookingId}
                            className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                          >
                            <td className="py-3.5 px-4 align-top font-mono">
                              <div className="font-extrabold text-slate-900 dark:text-white">
                                {b.bookingId}
                              </div>
                              <div className="font-bold text-slate-600 dark:text-slate-400 mt-0.5">
                                {invoiceRef}
                              </div>
                              <div className="font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                                {b.pickupDate}
                              </div>
                            </td>

                            <td className="py-3.5 px-4 align-top">
                              <div className="font-extrabold text-slate-900 dark:text-white">
                                {b.customerName}
                              </div>
                              <div className="font-mono font-bold text-slate-600 dark:text-slate-300 mt-0.5">
                                {b.customerPhone}
                              </div>
                              <div className="font-mono font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                                GSTIN: {b.customerGstin || 'B2C Consumer'}
                              </div>
                            </td>

                            <td className="py-3.5 px-4 align-top">
                              <div className="font-extrabold text-slate-900 dark:text-white">
                                {b.pickupCity} → {b.dropCity}
                              </div>
                              <div className="font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                                {b.vehicleCategory} · {b.distanceKm} KM (
                                {b.tripDays}d)
                              </div>
                              <div className="font-mono font-bold text-slate-600 dark:text-slate-300 mt-0.5">
                                {b.driverName
                                  ? `${b.driverName} (${b.vehicleNumber})`
                                  : 'Driver Pending'}
                              </div>
                            </td>

                            <td className="py-3.5 px-4 align-top text-right font-mono tabular-nums">
                              <div className="font-bold text-slate-900 dark:text-white">
                                Taxable: {formatINR(taxable)}
                              </div>
                              <div className="font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                                5% GST: +{formatINR(b.gstAmount)}
                              </div>
                              {b.marketDiscount > 0 && (
                                <div className="font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                                  Disc: -{formatINR(b.marketDiscount)}
                                </div>
                              )}
                            </td>

                            <td className="py-3.5 px-4 align-top text-right font-mono tabular-nums">
                              <div className="font-extrabold text-slate-900 dark:text-white text-sm">
                                {formatINR(b.totalFare)}
                              </div>
                              <div className="font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                                {b.status}
                              </div>
                            </td>

                            <td className="py-3.5 px-4 align-top">
                              <div className="font-extrabold text-slate-900 dark:text-white">
                                {b.paymentMode}
                              </div>
                              <div className="font-mono font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                                Paid: {formatINR(b.advancePaid)}
                              </div>
                              <div className="font-mono font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                                Balance: {formatINR(b.balanceAmount)}
                              </div>
                            </td>

                            <td className="py-3.5 px-4 align-top text-right">
                              <div className="flex flex-col items-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setInvoiceTarget(b)}
                                  className="px-3 py-1.5 bg-slate-900 dark:bg-slate-800 text-white rounded-lg font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                                >
                                  <FileText className="w-3.5 h-3.5" />
                                  <span>Certified GST Invoice</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setBillGeneratorBookingTarget(b);
                                    setActiveModule('bill-generator');
                                  }}
                                  className="text-amber-700 dark:text-amber-400 hover:underline font-extrabold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Stamp className="w-3 h-3" />
                                  <span>Open in Invoice Studio</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          )}

          {/* Official Footer with Correct GSTIN 07DQHPA3025F1ZD */}
          <footer className="pt-6 pb-4 border-t border-[#E2E8F0] dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs font-bold text-[#64748B] dark:text-slate-400">
            <div className="flex items-center gap-2 text-center sm:text-left">
              <img
                src={OFFICIAL_LOGO_URL}
                alt="SafarIndiaCabs Logo"
                className="w-7 h-7 object-contain rounded-lg bg-white border border-[#E2E8F0] p-0.5 shrink-0"
              />
              <span className="text-[#0F172A] dark:text-slate-200 font-extrabold">
                Safar India Cabs · A1 Cab Services • N. India (admin.safarindiacabs.com)
              </span>
            </div>
            <div className="font-mono font-extrabold text-[#1E232A] dark:text-[#64748B] text-center sm:text-right">
              Proprietor: Aman Mishra · GSTIN: {OFFICIAL_GSTIN} · SAC: 996412 · Helpline & WhatsApp: +91 9570571516 · H NO 143 STREET 4 JHARODA MAJRA NORTH DELHI BURARI 110084
            </div>
          </footer>
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white dark:bg-[#111A2E] text-[#172033] dark:text-white border-t border-[#E2E8F0] dark:border-slate-800 grid grid-cols-5 py-2 px-1 text-xs shadow-sm">
        <button
          type="button"
          onClick={() => selectModule('overview-dashboard')}
          className={`flex flex-col items-center gap-1 py-1 rounded-lg ${
            activeModule === 'overview-dashboard'
              ? 'text-[#2463EB] font-semibold bg-blue-50 dark:bg-blue-950/40'
              : 'text-[#64748B] dark:text-slate-400 font-medium'
          }`}
        >
          <BarChart3 className="w-4 h-4" />
          <span className="text-[10px] whitespace-nowrap">Overview</span>
        </button>
        <button
          type="button"
          onClick={() => selectModule('control-room')}
          className={`flex flex-col items-center gap-1 py-1 rounded-lg ${
            activeModule === 'control-room'
              ? 'text-[#2463EB] font-semibold bg-blue-50 dark:bg-blue-950/40'
              : 'text-[#64748B] dark:text-slate-400 font-medium'
          }`}
        >
          <LayoutGrid className="w-4 h-4" />
          <span className="text-[10px] whitespace-nowrap">Bookings</span>
        </button>
        <button
          type="button"
          onClick={() => selectModule('live-rides')}
          className={`flex flex-col items-center gap-1 py-1 rounded-lg ${
            activeModule === 'live-rides'
              ? 'text-[#2463EB] font-semibold bg-blue-50 dark:bg-blue-950/40'
              : 'text-[#64748B] dark:text-slate-400 font-medium'
          }`}
        >
          <Navigation className="w-4 h-4" />
          <span className="text-[10px] whitespace-nowrap">Live Rides</span>
        </button>
        <button
          type="button"
          onClick={() => selectModule('cashfree-payments')}
          className={`flex flex-col items-center gap-1 py-1 rounded-lg ${
            activeModule === 'cashfree-payments'
              ? 'text-[#2463EB] font-semibold bg-blue-50 dark:bg-blue-950/40'
              : 'text-[#64748B] dark:text-slate-400 font-medium'
          }`}
        >
          <CreditCard className="w-4 h-4" />
          <span className="text-[10px] whitespace-nowrap">Cashfree</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileDrawerOpen(true)}
          className="flex flex-col items-center gap-1 py-1 rounded-lg text-[#64748B] dark:text-slate-400 font-medium"
        >
          <Menu className="w-4 h-4" />
          <span className="text-[10px] whitespace-nowrap">Menu</span>
        </button>
      </nav>

      {/* Modals & Drawers */}
      {assignDriverTarget && (
        <AssignDriverModal
          booking={assignDriverTarget}
          fleetDrivers={drivers}
          allBookings={bookings}
          onClose={() => setAssignDriverTarget(null)}
          onSave={handleAssignDriver}
          onWhatsAppResponse={(responseJson) =>
            setLiveEdgeFunctionJson({
              action: 'DRIVER_ASSIGNED',
              title:
                "supabase.functions.invoke('whatsapp-service', { body: { action: 'DRIVER_ASSIGNED', payload: updatedBookingObject } })",
              response: responseJson,
            })
          }
        />
      )}

      {bookingDetailTarget && (
        <BookingDetailAndWorkflowModal
          booking={bookingDetailTarget}
          onClose={() => setBookingDetailTarget(null)}
          onSaveUpdatedBooking={handleSaveUpdatedBooking}
          onOpenAssignDriver={(b) => {
            setBookingDetailTarget(null);
            setAssignDriverTarget(b);
          }}
          onOpenInvoice={(b) => {
            setBookingDetailTarget(null);
            setInvoiceTarget(b);
          }}
        />
      )}

      {invoiceTarget && (
        <GstInvoiceModal
          booking={invoiceTarget}
          onClose={() => setInvoiceTarget(null)}
        />
      )}

      {whatsAppTarget && (
        <WhatsAppDispatchModal
          booking={whatsAppTarget}
          onClose={() => setWhatsAppTarget(null)}
          onOpenAssignDriver={(b) => setAssignDriverTarget(b)}
        />
      )}

      {myRidesPreviewTarget && (
        <CustomerMyRidesDrawer
          booking={myRidesPreviewTarget}
          onClose={() => setMyRidesPreviewTarget(null)}
          onOpenAssignDriver={(b) => {
            setAssignDriverTarget(b);
          }}
          onOpenPickupOtp={(b) => {
            setPickupOtpTarget(b);
          }}
          onOpenCompleteBilling={(b) => {
            setCompleteBillingTarget(b);
          }}
          onMarkCompleted={async (b, finalTaxes) => {
            await handleQuickUpdateStatusAndTaxes(b, {
              status: 'Completed',
              tollTax: finalTaxes?.tollTax,
              stateTax: finalTaxes?.stateTax,
            });
          }}
          onOpenInvoice={(b) => {
            setInvoiceTarget(b);
          }}
        />
      )}

      {pickupOtpTarget && (
        <PickupOtpVerifyModal
          booking={pickupOtpTarget}
          onClose={() => setPickupOtpTarget(null)}
          onOpenAssignDriver={(b) => {
            setAssignDriverTarget(b);
          }}
          onConfirmPickupOtp={handleConfirmPickupOtp}
        />
      )}

      {completeBillingTarget && (
        <CompleteRideBillingModal
          booking={completeBillingTarget}
          onClose={() => setCompleteBillingTarget(null)}
          onCompleteRideWithBill={handleCompleteRideWithBill}
        />
      )}

      {showAddDriverModal && (
        <AddDriverModal
          existingDriverIds={drivers.map((d) => d.driverId)}
          onClose={() => setShowAddDriverModal(false)}
          onAddDriver={handleAddFleetDriver}
        />
      )}

      {showSyncIncomingModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="safar-modal-content bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl my-6">
            <div className="flex items-center justify-between px-5 py-4 bg-gradient-to-r from-[#F1F3F7] via-white to-[#F8FAFC] dark:from-slate-900 dark:to-slate-900 border-b border-[#E2E8F0] dark:border-slate-800">
              <div>
                <h2 className="text-base font-extrabold text-[#0F172A] dark:text-white font-display">
                  Sync Incoming Customer Booking (Website / WhatsApp / App)
                </h2>
                <p className="text-xs font-bold text-[#64748B] dark:text-slate-400">
                  Sync a live customer booking from safarindiacabs.com or WhatsApp notification directly into Control Room & Supabase
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSyncIncomingModal(false)}
                className="p-1.5 text-[#64748B] hover:text-[#0F172A] dark:hover:text-white rounded-lg cursor-pointer"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto text-xs">
              {/* Paste WhatsApp / Website Booking Alert to Auto-Parse */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border-2 border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="font-extrabold text-slate-800 dark:text-slate-200">
                    Option A: Paste WhatsApp / Website Booking Confirmation Text (Optional)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      if (!syncRawText.trim()) return;
                      const txt = syncRawText;
                      const idMatch = txt.match(/SIC[-_]?(\d{4,8})/i);
                      const phoneMatch = txt.match(/(?:\+?91[\s-]?)?([6-9]\d{9})/);
                      const nameMatch = txt.match(/(?:Name|Customer|Passenger|Traveller)\s*[:\-]\s*([^\n\r*]+)/i);
                      const pickupMatch = txt.match(/(?:Pickup|From|Origin)\s*[:\-]\s*([^\n\r*→]+)/i);
                      const dropMatch = txt.match(/(?:Drop|To|Destination)\s*[:\-]\s*([^\n\r*]+)/i);
                      const kmMatch = txt.match(/(\d{2,5})\s*KM/i);
                      const fareMatch = txt.match(/(?:Total|Fare|Amount)\s*[:\-₹Rs.\s]*([\d,]+)/i);

                      setSyncBookingDraft((prev) => ({
                        ...prev,
                        bookingId: idMatch ? `SIC${idMatch[1]}` : prev.bookingId,
                        customerName: nameMatch ? nameMatch[1].trim() : prev.customerName,
                        customerPhone: phoneMatch ? `+91 ${phoneMatch[1]}` : prev.customerPhone,
                        pickupCity: pickupMatch ? pickupMatch[1].trim() : prev.pickupCity,
                        dropCity: dropMatch ? dropMatch[1].trim() : prev.dropCity,
                        distanceKm: kmMatch ? Number(kmMatch[1]) : prev.distanceKm,
                        baseFare: fareMatch
                          ? Number(fareMatch[1].replace(/,/g, ''))
                          : prev.baseFare,
                      }));
                      showToast('Extracted customer booking details from text.');
                    }}
                    className="px-3 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold rounded-lg cursor-pointer shrink-0"
                  >
                    Auto-Fill Details
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={syncRawText}
                  onChange={(e) => setSyncRawText(e.target.value)}
                  placeholder="Paste WhatsApp booking message or website alert here to auto-fill customer name, phone, route, and fare..."
                  className="w-full px-3 py-2 font-medium bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
                />
              </div>

              {/* Customer & Route Details */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-extrabold text-slate-700 dark:text-slate-300 mb-1">
                    Unique Booking ID (SICXXXX)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={syncBookingDraft.bookingId}
                      onChange={(e) =>
                        setSyncBookingDraft((p) => ({
                          ...p,
                          bookingId: e.target.value.toUpperCase(),
                        }))
                      }
                      className="w-full px-3 py-2 font-mono font-extrabold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setSyncBookingDraft((p) => ({
                          ...p,
                          bookingId: generateUniqueBookingId(
                            bookings.map((b) => b.bookingId)
                          ),
                        }))
                      }
                      className="px-2.5 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 font-extrabold text-[11px] whitespace-nowrap cursor-pointer"
                    >
                      Auto ID
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block font-extrabold text-slate-700 dark:text-slate-300 mb-1">
                    Customer Name *
                  </label>
                  <input
                    type="text"
                    value={syncBookingDraft.customerName}
                    onChange={(e) =>
                      setSyncBookingDraft((p) => ({
                        ...p,
                        customerName: e.target.value,
                      }))
                    }
                    placeholder="e.g. Rohit Kumar"
                    className="w-full px-3 py-2 font-bold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-extrabold text-slate-700 dark:text-slate-300 mb-1">
                    Customer Mobile *
                  </label>
                  <input
                    type="tel"
                    value={syncBookingDraft.customerPhone}
                    onChange={(e) =>
                      setSyncBookingDraft((p) => ({
                        ...p,
                        customerPhone: e.target.value,
                      }))
                    }
                    placeholder="+91 9990710871"
                    className="w-full px-3 py-2 font-mono font-bold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-extrabold text-slate-700 dark:text-slate-300 mb-1">
                    Pickup City / Address *
                  </label>
                  <input
                    type="text"
                    value={syncBookingDraft.pickupCity}
                    onChange={(e) =>
                      setSyncBookingDraft((p) => ({
                        ...p,
                        pickupCity: e.target.value,
                      }))
                    }
                    placeholder="e.g. Nathupura Burari 110084"
                    className="w-full px-3 py-2 font-bold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-extrabold text-slate-700 dark:text-slate-300 mb-1">
                    Drop City / Destination *
                  </label>
                  <input
                    type="text"
                    value={syncBookingDraft.dropCity}
                    onChange={(e) =>
                      setSyncBookingDraft((p) => ({
                        ...p,
                        dropCity: e.target.value,
                      }))
                    }
                    placeholder="e.g. Dera Bassi Punjab"
                    className="w-full px-3 py-2 font-bold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-extrabold text-slate-700 dark:text-slate-300 mb-1">
                    Trip Type
                  </label>
                  <select
                    value={syncBookingDraft.tripType}
                    onChange={(e) =>
                      setSyncBookingDraft((p) => ({
                        ...p,
                        tripType: e.target.value as Booking['tripType'],
                      }))
                    }
                    className="w-full px-3 py-2 font-bold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                  >
                    <option value="Round Trip Outstation">Round Trip Outstation</option>
                    <option value="One Way Outstation">One Way Outstation</option>
                    <option value="Local 8Hr/80Km">Local 8Hr/80Km</option>
                    <option value="Airport Transfer">Airport Transfer</option>
                  </select>
                </div>
                <div>
                  <label className="block font-extrabold text-slate-700 dark:text-slate-300 mb-1">
                    Cab Category
                  </label>
                  <select
                    value={syncBookingDraft.vehicleCategory}
                    onChange={(e) =>
                      setSyncBookingDraft((p) => ({
                        ...p,
                        vehicleCategory: e.target.value as Booking['vehicleCategory'],
                      }))
                    }
                    className="w-full px-3 py-2 font-bold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                  >
                    <option value="Sedan">Sedan</option>
                    <option value="SUV">SUV</option>
                    <option value="Innova Crysta">Innova Crysta</option>
                    <option value="Hatchback">Hatchback</option>
                  </select>
                </div>
                <div>
                  <label className="block font-extrabold text-slate-700 dark:text-slate-300 mb-1">
                    Pickup Date & Time
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="date"
                      value={syncBookingDraft.pickupDate}
                      onChange={(e) =>
                        setSyncBookingDraft((p) => ({
                          ...p,
                          pickupDate: e.target.value,
                        }))
                      }
                      className="w-full px-2 py-2 font-mono font-bold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-extrabold text-slate-700 dark:text-slate-300 mb-1">
                    Duration (Same Day = 1d)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setSyncBookingDraft((p) => ({
                          ...p,
                          tripDays: 1,
                          sameDayReturn: true,
                        }))
                      }
                      className={`px-2.5 py-2 rounded-xl font-extrabold cursor-pointer border ${
                        syncBookingDraft.tripDays === 1
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300'
                      }`}
                    >
                      Same Day (1d)
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={syncBookingDraft.tripDays}
                      onChange={(e) => {
                        const d = Math.max(1, Number(e.target.value) || 1);
                        setSyncBookingDraft((p) => ({
                          ...p,
                          tripDays: d,
                          sameDayReturn: d === 1,
                        }));
                      }}
                      className="w-full px-2.5 py-2 font-mono font-bold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                    />
                  </div>
                </div>
              </div>

              {/* Separate Itemized Fare Breakup */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border-2 border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="font-extrabold text-slate-800 dark:text-slate-200">
                  Itemized Fare Breakup (Shown Separately on Bill & Control Room)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                      Distance (KM)
                    </label>
                    <input
                      type="number"
                      value={syncBookingDraft.distanceKm}
                      onChange={(e) =>
                        setSyncBookingDraft((p) => ({
                          ...p,
                          distanceKm: Number(e.target.value),
                        }))
                      }
                      className="w-full px-2.5 py-1.5 font-mono font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                      1. Base Cab Fare (₹)
                    </label>
                    <input
                      type="number"
                      value={syncBookingDraft.baseFare}
                      onChange={(e) =>
                        setSyncBookingDraft((p) => ({
                          ...p,
                          baseFare: Number(e.target.value),
                        }))
                      }
                      className="w-full px-2.5 py-1.5 font-mono font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                      2. Driver Allowance (₹)
                    </label>
                    <input
                      type="number"
                      value={syncBookingDraft.driverAllowance}
                      onChange={(e) =>
                        setSyncBookingDraft((p) => ({
                          ...p,
                          driverAllowance: Number(e.target.value),
                        }))
                      }
                      className="w-full px-2.5 py-1.5 font-mono font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                      3. Highway Toll Tax (₹)
                    </label>
                    <input
                      type="number"
                      value={syncBookingDraft.tollTax}
                      onChange={(e) =>
                        setSyncBookingDraft((p) => ({
                          ...p,
                          tollTax: Number(e.target.value),
                        }))
                      }
                      className="w-full px-2.5 py-1.5 font-mono font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                      4. State Permit Tax (₹)
                    </label>
                    <input
                      type="number"
                      value={syncBookingDraft.stateTax}
                      onChange={(e) =>
                        setSyncBookingDraft((p) => ({
                          ...p,
                          stateTax: Number(e.target.value),
                        }))
                      }
                      className="w-full px-2.5 py-1.5 font-mono font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                      Advance Received (₹)
                    </label>
                    <input
                      type="number"
                      value={syncBookingDraft.advancePaid}
                      onChange={(e) =>
                        setSyncBookingDraft((p) => ({
                          ...p,
                          advancePaid: Number(e.target.value),
                        }))
                      }
                      className="w-full px-2.5 py-1.5 font-mono font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowSyncIncomingModal(false)}
                  className="px-4 py-2 text-xs font-extrabold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (!syncBookingDraft.customerName.trim() || !syncBookingDraft.dropCity.trim()) {
                      showToast('Please enter Customer Name and Drop City to sync booking.');
                      return;
                    }
                    const cleanId =
                      normalizeBookingIdInput(syncBookingDraft.bookingId) ||
                      generateUniqueBookingId(bookings.map((b) => b.bookingId));

                    const normalized = normalizeIncomingBooking(cleanId, {
                      ...syncBookingDraft,
                      bookingId: cleanId,
                      status: 'Pending',
                      bookingSource: 'Customer Android App',
                      createdBy: currentAdmin.username || 'admin-manual-sync',
                    });
                    if (!normalized) return;

                    const { booking: savedBooking, syncedToCloud } =
                      await persistBookingToFirestore(normalized, bookings);

                    const nextList = [
                      savedBooking,
                      ...bookings.filter(
                        (b) => b.bookingId !== savedBooking.bookingId
                      ),
                    ];
                    setBookings(nextList);
                    setShowSyncIncomingModal(false);
                    void adminApi.logAuditEvent({
                      action: 'BOOKING_CREATED_MANUAL',
                      category: 'BOOKING',
                      recordRef: savedBooking.bookingId,
                      details: `Created/synced booking ${savedBooking.bookingId} (${savedBooking.pickupCity} → ${savedBooking.dropCity}).`,
                    });
                    showToast(
                      `Synced customer booking ${savedBooking.bookingId} (${savedBooking.customerName}) to Control Room${
                        syncedToCloud ? ' & Supabase (public.bookings)' : ''
                      }.`
                    );
                  }}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#2463EB] hover:bg-blue-700 rounded-lg cursor-pointer shadow-xs"
                >
                  Sync Booking to Control Room & Supabase
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Dialog for Sensitive Operations */}
      {pendingConfirmAction && (
        <SensitiveActionConfirmModal
          title={pendingConfirmAction.title}
          description={pendingConfirmAction.description}
          confirmLabel={pendingConfirmAction.confirmLabel}
          danger={pendingConfirmAction.danger}
          onCancel={() => setPendingConfirmAction(null)}
          onConfirm={() => {
            const fn = pendingConfirmAction.onConfirm;
            setPendingConfirmAction(null);
            void fn();
          }}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <FirestoreErrorBoundary>
      <AdminDashboard />
    </FirestoreErrorBoundary>
  );
}
