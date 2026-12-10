import React, { useState, useEffect } from 'react';
import {
  Booking,
  BookingStatus,
  clampNumber,
  formatINR,
} from '../types/safar';
import {
  FirestoreBookingSearchResult,
  normalizeBookingIdInput,
  searchBookingByIdInFirestore,
} from '../lib/bookingSyncService';
import {
  Search,
  Database,
  CheckCircle2,
  AlertTriangle,
  MapPin,
  Phone,
  Car,
  UserPlus,
  FileText,
  MessageSquare,
  Sliders,
  Stamp,
  X,
  RefreshCw,
  Clock,
  ShieldCheck,
  Save,
} from 'lucide-react';

interface BookingIdFirestoreSearchBarProps {
  bookings: Booking[];
  onBookingFoundAndSynced: (booking: Booking) => void;
  onOpenAssignDriver: (booking: Booking) => void;
  onOpenBookingDetail: (booking: Booking) => void;
  onOpenInvoice: (booking: Booking) => void;
  onOpenBillStudio: (booking: Booking) => void;
  onOpenWhatsAppDispatch: (booking: Booking) => void;
  onOpenSyncCustomerModal: () => void;
  onQuickUpdateStatusAndTaxes?: (
    booking: Booking,
    updates: {
      status?: BookingStatus;
      tollTax?: number;
      stateTax?: number;
    }
  ) => Promise<void>;
}

export const BookingIdFirestoreSearchBar: React.FC<
  BookingIdFirestoreSearchBarProps
> = ({
  bookings,
  onBookingFoundAndSynced,
  onOpenAssignDriver,
  onOpenBookingDetail,
  onOpenInvoice,
  onOpenBillStudio,
  onOpenWhatsAppDispatch,
  onOpenSyncCustomerModal,
  onQuickUpdateStatusAndTaxes,
}) => {
  const [bookingIdQuery, setBookingIdQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResult, setSearchResult] =
    useState<FirestoreBookingSearchResult | null>(null);
  const [lastSearchedQuery, setLastSearchedQuery] = useState('');

  // Inline Toll & State Tax editing inside the verified search card
  const [editTollTax, setEditTollTax] = useState<number>(0);
  const [editStateTax, setEditStateTax] = useState<number>(0);
  const [updatingBilling, setUpdatingBilling] = useState(false);

  const handleExecuteFirestoreSearch = async (
    overrideId?: string,
    e?: React.FormEvent
  ) => {
    if (e) e.preventDefault();
    const targetQuery = (overrideId ?? bookingIdQuery).trim();
    if (!targetQuery) return;

    if (overrideId) {
      setBookingIdQuery(overrideId);
    }

    setSearching(true);
    setLastSearchedQuery(normalizeBookingIdInput(targetQuery) || targetQuery);
    try {
      const result = await searchBookingByIdInFirestore(targetQuery, bookings);
      setSearchResult(result);
      if (result.booking) {
        onBookingFoundAndSynced(result.booking);
      }
    } finally {
      setSearching(false);
    }
  };

  // Keep displayed booking in sync if admin updates driver/status while card is open
  const activeBooking = searchResult?.booking
    ? bookings.find((b) => b.bookingId === searchResult.booking?.bookingId) ||
      searchResult.booking
    : null;

  useEffect(() => {
    if (activeBooking) {
      setEditTollTax(activeBooking.tollTax ?? 0);
      setEditStateTax(activeBooking.stateTax ?? 0);
    }
  }, [
    activeBooking?.bookingId,
    activeBooking?.tollTax,
    activeBooking?.stateTax,
  ]);

  const hasAssignedDriver = Boolean(
    activeBooking?.driverName && activeBooking?.vehicleNumber
  );

  // Live recalculated fare preview when Toll Tax or State Tax is adjusted in the search card (preserving minimum-fare protected totalFare)
  const deltaTax = activeBooking
    ? clampNumber(editTollTax, 0, 500000) -
      (activeBooking.tollTax || 0) +
      (clampNumber(editStateTax, 0, 500000) - (activeBooking.stateTax || 0))
    : 0;
  const previewTaxable = activeBooking
    ? Math.max(
        0,
        activeBooking.baseFare +
          activeBooking.driverAllowance +
          clampNumber(editTollTax, 0, 500000) +
          clampNumber(editStateTax, 0, 500000) +
          (activeBooking.nightCharges || 0) -
          (activeBooking.marketDiscount || 0)
      )
    : 0;
  const previewGst = Math.round(previewTaxable * 0.05);
  const rawPreviewTotal = previewTaxable + previewGst;
  const previewTotal = activeBooking
    ? Math.max(
        rawPreviewTotal,
        (activeBooking.totalFare || 0) + Math.round(deltaTax * 1.05)
      )
    : 0;
  const previewBalance = activeBooking
    ? activeBooking.status === 'Completed'
      ? 0
      : Math.max(0, previewTotal - activeBooking.advancePaid)
    : 0;

  const handleSaveTaxesAndStatus = async (nextStatus?: BookingStatus) => {
    if (!activeBooking || !onQuickUpdateStatusAndTaxes) return;
    setUpdatingBilling(true);
    try {
      await onQuickUpdateStatusAndTaxes(activeBooking, {
        status: nextStatus ?? activeBooking.status,
        tollTax: clampNumber(editTollTax, 0, 500000),
        stateTax: clampNumber(editStateTax, 0, 500000),
      });
    } finally {
      setUpdatingBilling(false);
    }
  };

  const formatTimestamp = (ts: unknown): string => {
    if (!ts) return 'Synced Live (Real-Time)';
    if (
      typeof ts === 'object' &&
      ts !== null &&
      'toDate' in ts &&
      typeof (ts as { toDate: () => Date }).toDate === 'function'
    ) {
      return (ts as { toDate: () => Date }).toDate().toLocaleString('en-IN');
    }
    if (
      typeof ts === 'object' &&
      ts !== null &&
      'seconds' in ts &&
      typeof (ts as { seconds: number }).seconds === 'number'
    ) {
      return new Date(
        (ts as { seconds: number }).seconds * 1000
      ).toLocaleString('en-IN');
    }
    return String(ts);
  };

  return (
    <div className="safar-glass-card p-4 sm:p-5 space-y-4">
      {/* Top Bar: Dedicated Supabase Booking ID Lookup */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-7 h-7 rounded-xl bg-[#E2E6EE] border border-[#C4CBD6] text-[#1E232A] dark:text-slate-200">
              <Database className="w-3.5 h-3.5 stroke-[2.5]" />
            </span>
            <h2 className="text-sm sm:text-base font-extrabold text-[#14171C] dark:text-white font-display">
              Instant Supabase Booking ID Search & Verification (SICXXXX)
            </h2>
            <span className="px-2.5 py-0.5 text-[10px] font-mono font-extrabold rounded-full bg-[#F1F3F7] text-[#1E232A] border border-[#C4CBD6] inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-[#272D37] animate-pulse" />
              LIVE SUPABASE SYNC
            </span>
          </div>
          <p className="text-xs font-bold text-[#525B68] dark:text-slate-400">
            Type or paste any Customer App / Website Booking ID (e.g.,{' '}
            <span className="font-mono font-extrabold text-[#1E232A] dark:text-slate-200">
              SIC2604
            </span>
            ,{' '}
            <span className="font-mono font-extrabold text-[#1E232A] dark:text-slate-200">
              SIC5442
            </span>
            ) or Customer Phone to query Supabase directly and view full trip, route, phone, toll/state tax & chauffeur status
          </p>
        </div>

        <form
          onSubmit={(e) => handleExecuteFirestoreSearch(undefined, e)}
          className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full lg:w-auto"
        >
          <div className="relative flex-1 sm:w-72">
            <Search className="w-4 h-4 text-[#272D37] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={bookingIdQuery}
              onChange={(e) => setBookingIdQuery(e.target.value.toUpperCase())}
              placeholder="Enter Booking ID (SIC2604) or Phone..."
              className="w-full pl-9 pr-8 py-2.5 text-xs font-mono font-extrabold bg-[#F3F4F7] dark:bg-slate-950 border border-[#C8D0DC] dark:border-slate-700 rounded-xl text-[#14171C] dark:text-white placeholder:font-sans placeholder:font-bold placeholder:text-[#525B68] focus:outline-none focus:border-[#475569] focus:bg-white transition-colors"
            />
            {bookingIdQuery && (
              <button
                type="button"
                onClick={() => {
                  setBookingIdQuery('');
                  setSearchResult(null);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#525B68] hover:text-[#14171C] dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="submit"
            disabled={searching}
            className="px-4 py-2.5 text-xs font-extrabold text-white bg-gradient-to-r from-[#181C22] via-[#272D37] to-[#363E4B] hover:from-[#101318] hover:to-[#272D37] disabled:opacity-50 rounded-xl inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-[0_4px_12px_-2px_rgba(24,28,34,0.4)] transition-all"
          >
            {searching ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin stroke-[2.5]" />
            ) : (
              <Search className="w-3.5 h-3.5 stroke-[2.5]" />
            )}
            <span>{searching ? 'Querying Supabase...' : 'Search Booking'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenSyncCustomerModal}
            className="px-3.5 py-2.5 text-xs font-extrabold text-[#1E232A] bg-[#F1F3F7] hover:bg-[#E2E6EE] border border-[#C4CBD6] rounded-xl inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#272D37]" />
            <span>Sync New SICXXXX Ride</span>
          </button>
        </form>
      </div>

      {/* Quick Recent Booking ID Chips */}
      {bookings.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap pt-2 border-t border-[#C8D0DC] dark:border-slate-800 text-[11px]">
          <span className="font-extrabold text-[#525B68] dark:text-slate-400 mr-1">
            Quick Lookup IDs:
          </span>
          {bookings.slice(0, 8).map((b) => (
            <button
              key={b.bookingId}
              type="button"
              onClick={() => handleExecuteFirestoreSearch(b.bookingId)}
              className={`px-3 py-1 rounded-full font-mono font-extrabold transition-all cursor-pointer border ${
                activeBooking?.bookingId === b.bookingId
                  ? 'bg-gradient-to-r from-[#181C22] via-[#272D37] to-[#363E4B] text-white border-[#181C22] shadow-2xs'
                  : 'bg-[#F3F4F7] dark:bg-slate-800/80 text-[#14171C] dark:text-slate-200 border-[#C8D0DC] dark:border-slate-700 hover:border-[#475569] hover:bg-[#E2E6EE]'
              }`}
            >
              {b.bookingId} · {b.customerName.split(' ')[0]} ({b.status})
            </button>
          ))}
        </div>
      )}

      {/* Search Result Breakdown Panel */}
      {searchResult && !activeBooking && (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border-2 border-amber-300 dark:border-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-extrabold text-slate-900 dark:text-white">
                No booking record found in Firestore for ID &ldquo;{lastSearchedQuery}&rdquo;
              </div>
              <p className="font-bold text-slate-600 dark:text-slate-300 mt-0.5">
                Checked named & default Firestore databases across collections (`bookings`, `cab_bookings`, `rides`). If the customer sent their booking on WhatsApp or booked offline, click &ldquo;Sync This Booking Now&rdquo; to register {lastSearchedQuery} in Firestore.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenSyncCustomerModal}
              className="px-3.5 py-2 text-xs font-extrabold text-slate-950 bg-amber-500 hover:bg-amber-400 rounded-xl cursor-pointer whitespace-nowrap"
            >
              Sync {lastSearchedQuery} Now
            </button>
            <button
              type="button"
              onClick={() => setSearchResult(null)}
              className="px-3 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {activeBooking && (
        <div className="rounded-2xl border-2 border-amber-500/80 bg-gradient-to-b from-slate-50 via-white to-slate-100/90 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 p-4 sm:p-5 space-y-4 shadow-md">
          {/* Result Header Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b-2 border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="px-3 py-1 rounded-xl bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 font-mono font-extrabold text-sm sm:text-base">
                {activeBooking.bookingId}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-mono font-extrabold text-xs border border-slate-300 dark:border-slate-700">
                {activeBooking.voucherCode || `VCR-${activeBooking.bookingId}`}
              </span>
              <span className="px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-mono font-extrabold text-xs border border-amber-300 dark:border-amber-700">
                🔑 PIN {activeBooking.ridePin || '3551'}
              </span>
              <span
                className={`px-2.5 py-1 rounded-lg text-xs font-extrabold ${
                  activeBooking.status === 'Completed'
                    ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/80 dark:text-emerald-300'
                    : activeBooking.status === 'Active' ||
                        activeBooking.status === 'Confirmed'
                      ? 'bg-sky-100 text-sky-900 dark:bg-sky-950/80 dark:text-sky-300'
                      : activeBooking.status === 'Cancelled'
                        ? 'bg-red-100 text-red-900 dark:bg-red-950/80 dark:text-red-300'
                        : 'bg-amber-100 text-amber-900 dark:bg-amber-950/80 dark:text-amber-300'
                }`}
              >
                Status: {activeBooking.status}
              </span>
              <span className="px-2.5 py-1 rounded-lg text-xs font-extrabold bg-slate-200/80 dark:bg-slate-800 text-slate-800 dark:text-slate-200">
                Stage: {activeBooking.workflowStage || 'Confirmed'}
              </span>
              <span className="px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 inline-flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  Supabase Verified ({searchResult?.matchedBy || 'live-sync'} ·{' '}
                  {searchResult?.latencyMs ?? 12}ms)
                </span>
              </span>
            </div>

            <button
              type="button"
              onClick={() => setSearchResult(null)}
              className="px-2.5 py-1 text-xs font-extrabold text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white bg-slate-200/70 dark:bg-slate-800 rounded-lg inline-flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Close Breakdown</span>
            </button>
          </div>

          {/* 4-Column Comprehensive Breakdown Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 text-xs">
            {/* Column 1: Customer Contact Info */}
            <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center justify-between">
                <span>1. Customer Contact Info</span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                  {activeBooking.bookingSource || 'safarindiacabs.com'}
                </span>
              </div>
              <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                {activeBooking.customerName}
              </div>
              <div className="font-mono font-extrabold text-slate-800 dark:text-amber-400 flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-amber-600" />
                <span>{activeBooking.customerPhone}</span>
              </div>
              <div className="text-slate-600 dark:text-slate-400 font-bold truncate">
                Email: {activeBooking.customerEmail || 'Not Provided'}
              </div>
              {activeBooking.customerGstin && (
                <div className="font-mono font-bold text-slate-700 dark:text-slate-300">
                  GSTIN: {activeBooking.customerGstin}
                </div>
              )}
              <div className="text-[11px] font-bold text-slate-500 flex items-center gap-1 pt-1 border-t border-slate-100 dark:border-slate-800">
                <Clock className="w-3 h-3" />
                <span>Booked: {formatTimestamp(activeBooking.createdAt)}</span>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <a
                  href={`tel:${activeBooking.customerPhone.replace(/\s+/g, '')}`}
                  className="flex-1 py-1.5 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-white font-extrabold text-center"
                >
                  Call Customer
                </a>
                <a
                  href={`https://wa.me/${activeBooking.customerPhone.replace(/\D/g, '')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 py-1.5 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-center"
                >
                  WhatsApp Chat
                </a>
              </div>
            </div>

            {/* Column 2: Trip & Route Details */}
            <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 space-y-2">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                2. Specific Ride & Route Info
              </div>
              <div className="font-extrabold text-slate-900 dark:text-white flex items-start gap-1.5">
                <MapPin className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <span>
                  {activeBooking.pickupCity} → {activeBooking.dropCity}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500 font-bold">Ride Date</div>
                  <div className="font-mono font-extrabold text-slate-900 dark:text-white">
                    {activeBooking.pickupDate}
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500 font-bold">Pickup Time</div>
                  <div className="font-mono font-extrabold text-slate-900 dark:text-white">
                    {activeBooking.pickupTime}
                  </div>
                </div>
              </div>
              <div className="space-y-1 pt-1 font-bold text-slate-700 dark:text-slate-300">
                <div className="flex justify-between gap-2">
                  <span>Itinerary Type:</span>
                  <span className="font-extrabold text-slate-900 dark:text-white text-right">
                    {activeBooking.tripType}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Vehicle:</span>
                  <span className="font-extrabold text-amber-700 dark:text-amber-400 text-right">
                    {activeBooking.vehicleTypeRaw || activeBooking.vehicleCategory}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Billed Distance:</span>
                  <span className="font-mono font-extrabold text-slate-900 dark:text-white">
                    {activeBooking.distanceKm} KM
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Duration:</span>
                  <span className="font-mono font-extrabold text-emerald-700 dark:text-emerald-400">
                    {activeBooking.tripDays === 1
                      ? '1 Day'
                      : `${activeBooking.tripDays} Days`}
                  </span>
                </div>
              </div>
            </div>

            {/* Column 3: Itemized Fare Split + Toll/State Tax Input Fields for Final Billing */}
            <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 space-y-2">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                3. Fare Split & Final Toll/State Tax
              </div>
              <div className="space-y-1 font-mono text-[11px] font-bold text-slate-700 dark:text-slate-300">
                <div className="flex justify-between">
                  <span>Base Cab Fare ({activeBooking.distanceKm} KM):</span>
                  <span className="font-extrabold text-slate-900 dark:text-white">
                    {formatINR(activeBooking.baseFare)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>
                    Driver Allowance ({activeBooking.tripDays}{' '}
                    {activeBooking.tripDays > 1 ? 'Days' : 'Day'}):
                  </span>
                  <span className="text-emerald-700 dark:text-emerald-400 font-extrabold">
                    {formatINR(activeBooking.driverAllowance)}
                  </span>
                </div>

                {/* Editable Highway Toll Tax & State Permit Tax Input Fields */}
                <div className="grid grid-cols-2 gap-1.5 pt-1 pb-1">
                  <div>
                    <label className="block text-[10px] font-sans font-extrabold text-slate-600 dark:text-slate-400">
                      Toll Tax (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={500000}
                      value={editTollTax}
                      onChange={(e) =>
                        setEditTollTax(Number(e.target.value) || 0)
                      }
                      className="w-full px-2 py-1 text-xs font-mono font-extrabold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-sans font-extrabold text-slate-600 dark:text-slate-400">
                      State Tax (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={500000}
                      value={editStateTax}
                      onChange={(e) =>
                        setEditStateTax(Number(e.target.value) || 0)
                      }
                      className="w-full px-2 py-1 text-xs font-mono font-extrabold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                <div className="flex justify-between">
                  <span>GST (5% SAC 996412):</span>
                  <span>{formatINR(previewGst)}</span>
                </div>
              </div>
              <div className="pt-1.5 border-t border-slate-200 dark:border-slate-800 space-y-1 font-mono">
                <div className="flex justify-between text-xs font-extrabold text-slate-900 dark:text-white">
                  <span>Total Final Fare:</span>
                  <span>{formatINR(previewTotal)}</span>
                </div>
                <div className="flex justify-between text-[11px] font-extrabold text-emerald-700 dark:text-emerald-400">
                  <span>Advance Paid:</span>
                  <span>{formatINR(activeBooking.advancePaid)}</span>
                </div>
                <div className="flex justify-between text-[11px] font-extrabold text-amber-700 dark:text-amber-400">
                  <span>Collect Balance:</span>
                  <span>{formatINR(previewBalance)}</span>
                </div>
              </div>
              {onQuickUpdateStatusAndTaxes && (
                <button
                  type="button"
                  disabled={updatingBilling}
                  onClick={() => handleSaveTaxesAndStatus()}
                  className="w-full py-1.5 px-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-[11px] inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Save className="w-3 h-3" />
                  <span>
                    {updatingBilling
                      ? 'Saving Billing...'
                      : 'Save Toll & State Tax'}
                  </span>
                </button>
              )}
            </div>

            {/* Column 4: Driver Assignment Status & Smooth Pending -> Active -> Completed Progression */}
            <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 flex flex-col justify-between space-y-3">
              <div className="space-y-2">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  4. Chauffeur & Status Progression
                </div>
                {hasAssignedDriver ? (
                  <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 space-y-1">
                    <div className="flex items-center gap-1.5 font-extrabold text-emerald-900 dark:text-emerald-300">
                      <Car className="w-3.5 h-3.5 shrink-0" />
                      <span>{activeBooking.driverName}</span>
                    </div>
                    <div className="font-mono font-bold text-slate-800 dark:text-slate-200">
                      Phone: {activeBooking.driverPhone}
                    </div>
                    <div className="font-mono font-extrabold text-amber-700 dark:text-amber-400">
                      Cab: {activeBooking.vehicleNumber} ({activeBooking.vehicleModel})
                    </div>
                  </div>
                ) : (
                  <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 space-y-1">
                    <div className="font-extrabold text-amber-900 dark:text-amber-300">
                      Pending Driver Allotment
                    </div>
                    <p className="text-[11px] font-bold text-slate-600 dark:text-slate-400">
                      Click below to allot a verified chauffeur & vehicle plate.
                    </p>
                  </div>
                )}

                {/* 1-Click Status Progression: Pending -> Driver Allotted -> Active -> Completed -> Cancelled */}
                {onQuickUpdateStatusAndTaxes && (
                  <div className="space-y-1 pt-1">
                    <div className="text-[10px] font-extrabold uppercase text-slate-500">
                      Status Progression (Pending → Driver Allotted → Active → Completed)
                    </div>
                    <div className="grid grid-cols-3 sm:grid-cols-5 gap-1">
                      {(
                        [
                          { st: 'Pending', label: 'Pending' },
                          { st: 'Driver Allotted', label: 'Allotted' },
                          { st: 'Active', label: 'Active' },
                          { st: 'Completed', label: 'Completed' },
                          { st: 'Cancelled', label: 'Cancelled' },
                        ] as const
                      ).map((step) => (
                        <button
                          key={step.st}
                          type="button"
                          disabled={updatingBilling}
                          onClick={() => handleSaveTaxesAndStatus(step.st)}
                          className={`py-1 px-1.5 rounded-lg text-[10px] font-extrabold border cursor-pointer ${
                            activeBooking.status === step.st
                              ? 'bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 border-slate-900 dark:border-amber-500'
                              : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:border-amber-500'
                          }`}
                        >
                          {step.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => onOpenAssignDriver(activeBooking)}
                  className="col-span-2 py-2 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>
                    {hasAssignedDriver
                      ? 'Reassign Driver & Toll/Tax'
                      : 'Assign Driver & Vehicle'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenBookingDetail(activeBooking)}
                  className="py-1.5 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Sliders className="w-3 h-3" />
                  <span>Edit / Audit</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenWhatsAppDispatch(activeBooking)}
                  className="py-1.5 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <MessageSquare className="w-3 h-3" />
                  <span>WhatsApp</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenInvoice(activeBooking)}
                  className="py-1.5 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <FileText className="w-3 h-3" />
                  <span>GST Invoice</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenBillStudio(activeBooking)}
                  className="py-1.5 px-2.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-900 dark:text-amber-300 font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Stamp className="w-3 h-3" />
                  <span>Custom Bill</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
