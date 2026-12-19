import { supabase, SUPABASE_URL, SupabaseBookingRow } from './supabase';
import { adminApi, formatErrorMessage } from './adminApi';
import {
  Booking,
  BLUEPRINT_CONSTRAINTS,
  clampNumber,
  normalizeIncomingBooking,
  sanitizeString,
  sortBookingsNewestFirst,
} from '../types/safar';

const SEQ_STORAGE_KEY = 'safar_booking_seq_counter';
export const BOOKING_BROADCAST_CHANNEL = 'safar_live_bookings_channel';
export const PRIMARY_BOOKINGS_COLLECTION = 'public.bookings';

export interface FirestoreSyncDiagnosticState {
  status:
    | 'connecting'
    | 'live'
    | 'permission-error'
    | 'index-fallback'
    | 'collection-mismatch-warning';
  activeCollection: string;
  activeDatabase: string;
  totalCloudDocs: number;
  lastSyncedAt: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  collectionCounts: Record<string, number>;
}

/**
 * Normalizes any user-entered or pasted Booking ID string (e.g. "sic2604", "#SIC-2604", "2604")
 * into canonical "SICXXXX" format.
 */
export function normalizeBookingIdInput(rawInput: string): string {
  const cleaned = String(rawInput || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!cleaned) return '';
  const digits = cleaned.replace(/\D/g, '');
  if (cleaned.startsWith('SIC') && digits.length >= 3) {
    return `SIC${digits.slice(0, 10)}`;
  }
  if (digits.length >= 3) {
    return `SIC${digits.slice(0, 10)}`;
  }
  return cleaned;
}

/**
 * Generates a unique, human-readable Booking ID in SICXXXX format using a
 * persistent sequential counter combined with timestamp entropy.
 */
export function generateUniqueBookingId(existingIds: string[] = []): string {
  const existingSet = new Set(
    existingIds.map((id) => normalizeBookingIdInput(id))
  );

  let nextSeq = 2625;
  try {
    const savedSeq = Number(localStorage.getItem(SEQ_STORAGE_KEY) || '0');
    let maxExisting = 2624;
    existingSet.forEach((id) => {
      const m = id.match(/^SIC(\d{4,6})$/);
      if (m) {
        const val = Number(m[1]);
        if (val > maxExisting && val < 99999) {
          maxExisting = val;
        }
      }
    });
    nextSeq = Math.max(savedSeq + 1, maxExisting + 1, 2625);
  } catch {
    nextSeq = Math.floor(2625 + (Date.now() % 7000));
  }

  let candidate = `SIC${nextSeq}`;
  let attempts = 0;
  while (existingSet.has(candidate) && attempts < 50) {
    nextSeq += 1;
    candidate = `SIC${nextSeq}`;
    attempts += 1;
  }

  try {
    localStorage.setItem(SEQ_STORAGE_KEY, String(nextSeq));
  } catch {
    // ignore storage quota errors
  }

  return candidate;
}

/**
 * Builds the exact Supabase `bookings` table row payload matching the Customer Website & Admin schema:
 * `booking_id`, `customer_name`, `customer_phone`, `pickup_location`, `drop_location`,
 * `trip_type`, `vehicle_type`, `trip_date`, `trip_time`, `total_fare`, `advance_paid`,
 * `remaining_balance`, `toll_charges`, `state_tax`, `driver_name`, `driver_phone`,
 * `vehicle_number`, `status`, and `created_at`.
 */
export function buildSupabaseBookingRow(booking: Booking): SupabaseBookingRow {
  const canonicalId =
    normalizeBookingIdInput(booking.bookingId) || generateUniqueBookingId();
  const cleanCustomerName = sanitizeString(
    booking.customerName || 'Safar Customer',
    BLUEPRINT_CONSTRAINTS.MAX_CUSTOMER_NAME
  );
  const cleanPhone = sanitizeString(
    booking.customerPhone || '+91 9999999999',
    BLUEPRINT_CONSTRAINTS.MAX_PHONE
  );
  const cleanPickup = sanitizeString(
    booking.pickupCity || 'New Delhi',
    BLUEPRINT_CONSTRAINTS.MAX_CITY
  );
  const cleanDrop = sanitizeString(
    booking.dropCity || 'Outstation Destination',
    BLUEPRINT_CONSTRAINTS.MAX_CITY
  );

  const todayIso = new Date().toISOString().slice(0, 10);
  const cleanDate = /^\d{4}-\d{2}-\d{2}/.test(booking.pickupDate || '')
    ? booking.pickupDate.slice(0, 10)
    : todayIso;
  const cleanTime = sanitizeString(booking.pickupTime || '08:30 AM', 16);

  const tollCharges = clampNumber(booking.tollTax || 0, 0, 500000);
  const stateTax = clampNumber(booking.stateTax || 0, 0, 500000);
  const totalFare = clampNumber(booking.totalFare || 0, 0, 6000000);
  const advancePaid = clampNumber(booking.advancePaid || 0, 0, 6000000);
  const remainingBalance = clampNumber(
    booking.balanceAmount ?? Math.max(0, totalFare - advancePaid),
    0,
    6000000
  );

  const createdIso =
    typeof booking.createdAt === 'string' && booking.createdAt
      ? booking.createdAt
      : booking.timestampMs
        ? new Date(booking.timestampMs).toISOString()
        : new Date().toISOString();

  return {
    booking_id: canonicalId,
    customer_name:
      cleanCustomerName.length >= 2 ? cleanCustomerName : 'Safar Customer',
    customer_phone: cleanPhone.length >= 10 ? cleanPhone : '+91 9999999999',
    pickup_location: cleanPickup.length >= 2 ? cleanPickup : 'New Delhi',
    drop_location: cleanDrop.length >= 2 ? cleanDrop : 'Outstation',
    trip_type: booking.tripType || 'Round Trip Outstation',
    vehicle_type: booking.vehicleCategory || 'Sedan',
    trip_date: cleanDate,
    trip_time: cleanTime.length >= 4 ? cleanTime : '08:30 AM',
    total_fare: totalFare,
    advance_paid: advancePaid,
    remaining_balance: remainingBalance,
    toll_charges: tollCharges,
    state_tax: stateTax,
    driver_name: sanitizeString(
      booking.driverName || '',
      BLUEPRINT_CONSTRAINTS.MAX_DRIVER_NAME
    ),
    driver_phone: sanitizeString(
      booking.driverPhone || '',
      BLUEPRINT_CONSTRAINTS.MAX_PHONE
    ),
    vehicle_number: sanitizeString(
      booking.vehicleNumber || '',
      BLUEPRINT_CONSTRAINTS.MAX_VEHICLE_NUMBER
    ),
    status: booking.status || 'Pending',
    created_at: createdIso,
  };
}

/**
 * Fetches ALL bookings from the Supabase `bookings` table ordered by `created_at` DESC
 * via the authenticated server-side service-role API route (`/api/admin/bookings`)
 * so RLS never blocks reading bookings and NO hidden status filters are applied.
 */
export async function fetchAllBookingsFromSupabase(): Promise<{
  bookings: Booking[];
  error: string | null;
  projectHost?: string;
}> {
  try {
    const res = await adminApi.getBookings();
    const rawRows = Array.isArray(res.bookings) ? res.bookings : [];

    const list: Booking[] = [];
    rawRows.forEach((row: Record<string, unknown>, idx: number) => {
      const docId = String(
        row.booking_code || row.booking_id || row.id || `SIC${2625 + idx}`
      );
      const norm = normalizeIncomingBooking(
        docId,
        row,
        'supabase:public.bookings'
      );
      if (norm) {
        list.push(norm);
      }
    });

    return {
      bookings: sortBookingsNewestFirst(list),
      error: null,
      projectHost: res.projectHost,
    };
  } catch (err) {
    const msg = formatErrorMessage(
      err,
      'Failed to fetch bookings from Supabase.'
    );
    console.warn('[SafarIndiaCabs Supabase] Service-role fetch error:', msg);
    return { bookings: [], error: msg };
  }
}

/**
 * Subscribes in real time to Supabase `public:bookings` (`postgres_changes`) and fetches initial
 * rows via the service-role API ordered by `created_at` DESC so every new ride (including
 * `PENDING` and `UNPAID`) pops up automatically without manual refresh.
 */
export function subscribeToRealtimeCustomerBookings(options: {
  onBookingsSnapshot: (
    allCloudBookings: Booking[],
    meta: {
      source: string;
      addedBookings: Booking[];
      removedBookingIds: string[];
      isInitialLoad: boolean;
    }
  ) => void;
  onError?: (errorMessage: string | null) => void;
  onDiagnosticChange?: (diag: FirestoreSyncDiagnosticState) => void;
}): () => void {
  const liveBookingsById = new Map<string, Booking>();
  let isDisposed = false;
  let hasCompletedInitialLoad = false;
  let refetchTimer: ReturnType<typeof setTimeout> | null = null;

  let diagState: FirestoreSyncDiagnosticState = {
    status: 'connecting',
    activeCollection: PRIMARY_BOOKINGS_COLLECTION,
    activeDatabase: SUPABASE_URL.replace(/^https?:\/\//, ''),
    totalCloudDocs: 0,
    lastSyncedAt: null,
    lastErrorCode: null,
    lastErrorMessage: null,
    collectionCounts: {},
  };

  const emitDiagnostics = (patch: Partial<FirestoreSyncDiagnosticState>) => {
    if (isDisposed) return;
    diagState = {
      ...diagState,
      ...patch,
      collectionCounts: {
        [PRIMARY_BOOKINGS_COLLECTION]: liveBookingsById.size,
      },
    };
    options.onDiagnosticChange?.(diagState);
  };

  const emitCurrentSnapshot = (
    source: string,
    addedBookings: Booking[],
    removedBookingIds: string[],
    isInitialLoad: boolean
  ) => {
    if (isDisposed) return;
    const sorted = sortBookingsNewestFirst(
      Array.from(liveBookingsById.values())
    );
    options.onError?.(null);
    emitDiagnostics({
      status: 'live',
      totalCloudDocs: sorted.length,
      lastSyncedAt: new Date().toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
      lastErrorCode: null,
      lastErrorMessage: null,
    });
    options.onBookingsSnapshot(sorted, {
      source,
      addedBookings,
      removedBookingIds,
      isInitialLoad,
    });
  };

  const syncFromServiceRoleApi = async (
    source: string,
    isInitialLoad: boolean
  ) => {
    const { bookings: freshRows, error, projectHost } =
      await fetchAllBookingsFromSupabase();

    if (isDisposed) return;

    if (projectHost) {
      diagState.activeDatabase = projectHost;
    }

    if (error) {
      options.onError?.(error);
      emitDiagnostics({
        status: 'permission-error',
        lastErrorCode: 'SUPABASE_FETCH_ERROR',
        lastErrorMessage: error,
      });
      return;
    }

    const previousIds = new Set(liveBookingsById.keys());
    const freshIds = new Set<string>();
    const newlyAdded: Booking[] = [];

    freshRows.forEach((b) => {
      freshIds.add(b.bookingId);
      if (hasCompletedInitialLoad && !previousIds.has(b.bookingId)) {
        newlyAdded.push(b);
      }
    });

    const removedIds: string[] = [];
    previousIds.forEach((oldId) => {
      if (!freshIds.has(oldId)) {
        removedIds.push(oldId);
      }
    });

    liveBookingsById.clear();
    freshRows.forEach((b) => {
      liveBookingsById.set(b.bookingId, b);
    });

    hasCompletedInitialLoad = true;
    emitCurrentSnapshot(source, newlyAdded, removedIds, isInitialLoad);
  };

  const scheduleServiceRoleRefetch = (source: string) => {
    if (isDisposed) return;
    if (refetchTimer) clearTimeout(refetchTimer);
    refetchTimer = setTimeout(() => {
      refetchTimer = null;
      void syncFromServiceRoleApi(source, false);
    }, 350);
  };

  // 1. Initial Fetch from Supabase `bookings` via service-role API ordered by `created_at` DESC
  void syncFromServiceRoleApi('supabase-initial-fetch', true);

  // 2. Real-time Subscription to `postgres_changes` on `public:bookings`
  const channel = supabase
    .channel('public:bookings')
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'bookings',
      },
      (payload) => {
        if (isDisposed) return;

        const eventType = payload.eventType;
        if (eventType === 'DELETE') {
          const oldRecord = (payload.old || {}) as Record<string, unknown>;
          const rawOldId = String(
            oldRecord.booking_code ||
              oldRecord.booking_id ||
              oldRecord.bookingId ||
              oldRecord.id ||
              ''
          );
          const canonicalOldId = normalizeBookingIdInput(rawOldId) || rawOldId;
          let removedId = canonicalOldId;

          if (liveBookingsById.has(rawOldId)) {
            removedId = rawOldId;
            liveBookingsById.delete(rawOldId);
          } else if (liveBookingsById.has(canonicalOldId)) {
            liveBookingsById.delete(canonicalOldId);
          } else {
            liveBookingsById.forEach((val, key) => {
              if (String(val.firestoreDocId) === String(oldRecord.id)) {
                removedId = key;
                liveBookingsById.delete(key);
              }
            });
          }

          emitCurrentSnapshot(
            'supabase-realtime-delete',
            [],
            removedId ? [removedId] : [],
            false
          );
          scheduleServiceRoleRefetch('supabase-realtime-delete-reconcile');
          return;
        }

        const newRecord = (payload.new || {}) as Record<string, unknown>;
        const docId = String(
          newRecord.booking_code ||
            newRecord.booking_id ||
            newRecord.bookingId ||
            newRecord.id ||
            ''
        );
        const normalized = normalizeIncomingBooking(
          docId,
          newRecord,
          'supabase:public.bookings'
        );

        if (normalized) {
          const isNewInsert =
            eventType === 'INSERT' && !liveBookingsById.has(normalized.bookingId);
          liveBookingsById.set(normalized.bookingId, normalized);

          emitCurrentSnapshot(
            `supabase-realtime-${eventType.toLowerCase()}`,
            isNewInsert ? [normalized] : [],
            [],
            false
          );
        }

        // Also reconcile via service-role API to ensure complete row fidelity
        scheduleServiceRoleRefetch(`supabase-realtime-${eventType.toLowerCase()}-reconcile`);
      }
    )
    .subscribe((status, err) => {
      if (isDisposed) return;
      if (status === 'SUBSCRIBED') {
        emitDiagnostics({
          status: diagState.status === 'permission-error' ? 'permission-error' : 'live',
          lastSyncedAt: new Date().toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          }),
        });
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        emitDiagnostics({
          lastErrorCode: status,
          lastErrorMessage:
            diagState.lastErrorMessage ||
            err?.message ||
            `Realtime channel ${status} (auto-sync active)`,
        });
      }
    });

  // 3. Background auto-sync safety net (20s while tab visible) in case RLS restricts anon Realtime packets
  const pollInterval = setInterval(() => {
    if (isDisposed) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      return;
    }
    void syncFromServiceRoleApi('supabase-auto-sync', false);
  }, 20_000);

  return () => {
    isDisposed = true;
    if (refetchTimer) clearTimeout(refetchTimer);
    clearInterval(pollInterval);
    try {
      supabase.removeChannel(channel);
    } catch {
      // ignore cleanup errors
    }
  };
}

/**
 * Persists a booking (insert or update) to Supabase `bookings` table via the
 * server-side service-role API route (`/api/admin/bookings`) so RLS never blocks updates.
 */
export async function persistBookingToSupabase(
  bookingInput: Booking,
  existingBookings: Booking[] = []
): Promise<{
  booking: Booking;
  syncedToCloud: boolean;
  error?: string | null;
}> {
  const exactCode = String(
    bookingInput.bookingCode || bookingInput.bookingId || ''
  ).trim();
  const canonicalId =
    exactCode.length >= 3
      ? exactCode
      : normalizeBookingIdInput(bookingInput.bookingId) ||
        generateUniqueBookingId(existingBookings.map((b) => b.bookingId));

  // Preserve exact status including PENDING / UNPAID — map Active to PICKUP_READY for Customer App 4-stage stepper
  const dbStatusValue =
    bookingInput.rawStatus && bookingInput.rawStatus.trim().length > 0
      ? bookingInput.rawStatus.trim()
      : bookingInput.status === 'Driver Allotted'
        ? 'DRIVER_ASSIGNED'
        : bookingInput.status === 'Confirmed'
          ? 'CONFIRMED'
          : bookingInput.status === 'Completed'
            ? 'COMPLETED'
            : bookingInput.status === 'Cancelled'
              ? 'CANCELLED'
              : bookingInput.status === 'Active'
                ? 'PICKUP_READY'
                : 'PENDING';

  const normalizedBooking: Booking = {
    ...bookingInput,
    bookingId: canonicalId,
    bookingCode: canonicalId,
    rawStatus: dbStatusValue,
    firestoreDocId: bookingInput.firestoreDocId || canonicalId,
    timestampMs: bookingInput.timestampMs || Date.now(),
  };

  // 1. Update local storage & broadcast immediately for zero-latency UI
  try {
    const merged = sortBookingsNewestFirst([
      normalizedBooking,
      ...existingBookings.filter((b) => b.bookingId !== canonicalId),
    ]);
    localStorage.setItem('safar_local_bookings', JSON.stringify(merged));

    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel(BOOKING_BROADCAST_CHANNEL);
      bc.postMessage({ type: 'BOOKING_UPSERT', booking: normalizedBooking });
      bc.close();
    }
  } catch {
    // ignore local storage issues
  }

  // 2. Sync to Supabase `bookings` table via authenticated service-role API
  let syncedToCloud = false;
  let syncError: string | null = null;
  const rowPayload = buildSupabaseBookingRow(normalizedBooking);
  const cleanVehicleModel = sanitizeString(
    normalizedBooking.vehicleModel ||
      `${normalizedBooking.vehicleCategory} AC Cab`,
    BLUEPRINT_CONSTRAINTS.MAX_VEHICLE_MODEL
  );

  try {
    const rawRow = normalizedBooking.rawSupabaseRow || {};
    const rawRowId =
      rawRow.id !== undefined ? (rawRow.id as string | number) : null;

    const extraKmVal = Math.max(0, Math.round(normalizedBooking.extraKm || 0));
    const extraKmRateVal = Math.max(
      5,
      Math.round(normalizedBooking.extraKmRate || normalizedBooking.perKmRate || 13)
    );
    const extraKmChargeVal = Math.max(
      0,
      Math.round(
        normalizedBooking.extraKmCharge ??
          (extraKmVal > 0 ? extraKmVal * extraKmRateVal : 0)
      )
    );
    const parkingChargesVal = Math.max(
      0,
      Math.round(normalizedBooking.parkingCharges || 0)
    );

    // If Supabase row doesn't have dedicated extra_km_charge / parking_charges columns,
    // roll them into base_fare so the Customer App My Rides itemized summary adds up exactly to total_fare.
    const hasExtraKmCol = Object.prototype.hasOwnProperty.call(
      rawRow,
      'extra_km_charge'
    );
    const hasParkingCol = Object.prototype.hasOwnProperty.call(
      rawRow,
      'parking_charges'
    );
    const syncedBaseFare = Math.round(
      (normalizedBooking.baseFare || 0) +
        (hasExtraKmCol ? 0 : extraKmChargeVal) +
        (hasParkingCol ? 0 : parkingChargesVal)
    );

    const updateFields: Record<string, unknown> = {
      customer_name: rowPayload.customer_name,
      customer_phone: rowPayload.customer_phone,
      pickup: rowPayload.pickup_location,
      drop: rowPayload.drop_location,
      pickup_location: rowPayload.pickup_location,
      drop_location: rowPayload.drop_location,
      pickup_datetime:
        normalizedBooking.pickupDatetime ||
        `${rowPayload.trip_date} ${rowPayload.trip_time}`,
      trip_date: rowPayload.trip_date,
      trip_time: rowPayload.trip_time,
      trip_type: rowPayload.trip_type,
      vehicle_type: normalizedBooking.vehicleTypeRaw || rowPayload.vehicle_type,
      vehicle_model: cleanVehicleModel,
      driver_name: rowPayload.driver_name,
      driver_phone: rowPayload.driver_phone,
      vehicle_number: rowPayload.vehicle_number,
      distance_km: Math.max(1, Math.round(normalizedBooking.distanceKm || 1)),
      booked_distance_km: Math.max(
        1,
        Math.round(
          normalizedBooking.bookedDistanceKm || normalizedBooking.distanceKm || 1
        )
      ),
      extra_km: extraKmVal,
      extra_km_rate: extraKmRateVal,
      extra_km_charge: extraKmChargeVal,
      base_fare: syncedBaseFare,
      driver_allowance: Math.max(
        0,
        Math.round(normalizedBooking.driverAllowance || 0)
      ),
      night_charges: Math.max(
        0,
        Math.round(normalizedBooking.nightCharges || 0)
      ),
      market_discount: Math.max(
        0,
        Math.round(normalizedBooking.marketDiscount || 0)
      ),
      parking_charges: parkingChargesVal,
      gst_amount: Math.max(0, Math.round(normalizedBooking.gstAmount || 0)),
      total_fare: rowPayload.total_fare,
      advance_paid: rowPayload.advance_paid,
      remaining_balance: rowPayload.remaining_balance,
      balance_due: rowPayload.remaining_balance,
      toll_charges: rowPayload.toll_charges,
      state_tax: rowPayload.state_tax,
      payment_mode: normalizedBooking.paymentMode,
      payment_settlement_mode: normalizedBooking.paymentSettlementMode || '',
      invoice_number: normalizedBooking.invoiceNumber || '',
      invoice_ready: Boolean(normalizedBooking.invoiceReady),
      workflow_stage: normalizedBooking.workflowStage || '',
      ride_pin: normalizedBooking.ridePin || '',
      otp_verified: Boolean(normalizedBooking.pickupOtpVerified),
      otp_verified_at: normalizedBooking.pickupOtpVerifiedAt || null,
      start_odometer_km: normalizedBooking.startOdometerKm ?? null,
      end_odometer_km: normalizedBooking.endOdometerKm ?? null,
      completed_at: normalizedBooking.completedAt || null,
      internal_notes: normalizedBooking.internalNotes || '',
      notes: normalizedBooking.specialInstructions || '',
      status: dbStatusValue,
    };

    const insertCustomerAppRow: Record<string, unknown> = {
      booking_code: canonicalId,
      customer_name: rowPayload.customer_name,
      customer_phone: rowPayload.customer_phone,
      pickup: rowPayload.pickup_location,
      drop: rowPayload.drop_location,
      pickup_datetime:
        normalizedBooking.pickupDatetime ||
        `${rowPayload.trip_date} ${rowPayload.trip_time}`,
      trip_type: rowPayload.trip_type,
      vehicle_type: normalizedBooking.vehicleTypeRaw || rowPayload.vehicle_type,
      total_fare: rowPayload.total_fare,
      advance_paid: rowPayload.advance_paid,
      balance_due: rowPayload.remaining_balance,
      driver_name: rowPayload.driver_name,
      driver_phone: rowPayload.driver_phone,
      vehicle_model: cleanVehicleModel,
      vehicle_number: rowPayload.vehicle_number,
      status: dbStatusValue,
    };

    const { created_at: _omitCreatedAt, ...legacyRow } = rowPayload;
    const insertLegacyRow: Record<string, unknown> = {
      ...legacyRow,
      status: dbStatusValue,
    };

    const res = await adminApi.upsertBooking({
      rawRowId,
      canonicalId,
      fields: updateFields,
      insertCustomerAppRow,
      insertLegacyRow,
    });

    if (res.ok) {
      syncedToCloud = true;
      if (res.booking) {
        normalizedBooking.rawSupabaseRow = { ...res.booking };
        if (res.booking.id !== undefined) {
          normalizedBooking.firestoreDocId = String(res.booking.id);
        }
      }
    }
  } catch (err) {
    syncError = formatErrorMessage(err, 'Failed to sync booking update to Supabase.');
    console.warn('[SafarIndiaCabs Supabase] Service-role persist error:', syncError);
  }

  return {
    booking: normalizedBooking,
    syncedToCloud,
    error: syncError,
  };
}

// Alias for existing callers
export const persistBookingToFirestore = persistBookingToSupabase;

/**
 * Deletes a booking from Supabase `bookings` table via the service-role API route.
 */
export async function deleteBookingFromSupabase(
  bookingId: string
): Promise<boolean> {
  const trimmed = String(bookingId || '').trim();
  if (!trimmed) return false;
  try {
    const res = await adminApi.deleteBooking(trimmed);
    return Boolean(res.ok);
  } catch (err) {
    console.warn('[SafarIndiaCabs Supabase] Service-role delete error:', err);
    return false;
  }
}

/**
 * Completely clears all bookings from Supabase `public.bookings` via the service-role API route.
 */
export async function clearAllBookingsFreshStart(): Promise<{
  deletedCount: number;
  success: boolean;
}> {
  try {
    localStorage.setItem('safar_local_bookings', JSON.stringify([]));
    localStorage.setItem('safar_ride_searches_leads', JSON.stringify([]));

    const res = await adminApi.clearAllBookings();

    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel(BOOKING_BROADCAST_CHANNEL);
      bc.postMessage({ type: 'BOOKINGS_CLEARED' });
      bc.close();
    }
    return { deletedCount: res.deletedCount || 0, success: Boolean(res.ok) };
  } catch (err) {
    console.warn('[SafarIndiaCabs Supabase] Service-role clear-all error:', err);
    return { deletedCount: 0, success: false };
  }
}

export interface FirestoreBookingSearchResult {
  booking: Booking | null;
  matchedCollection: string;
  matchedBy:
    | 'document-id'
    | 'field-query'
    | 'collection-scan'
    | 'local-cache'
    | 'not-found';
  latencyMs: number;
}

/**
 * Queries the Supabase `bookings` table via the service-role API route for a Booking ID /
 * Booking Code (`SICXXXX`), Customer Phone, or Customer Name.
 */
export async function searchBookingByIdInSupabase(
  rawQuery: string,
  localBookings: Booking[] = []
): Promise<FirestoreBookingSearchResult> {
  const startTime = performance.now();
  const trimmed = String(rawQuery || '').trim();
  const canonicalId = normalizeBookingIdInput(trimmed);
  const digitsOnly = trimmed.replace(/\D/g, '');

  if (!canonicalId && !trimmed) {
    return {
      booking: null,
      matchedCollection: 'none',
      matchedBy: 'not-found',
      latencyMs: 0,
    };
  }

  // STEP 1: Server-side service-role query on Supabase `bookings` table
  try {
    const res = await adminApi.searchBookings(trimmed);
    if (Array.isArray(res.bookings) && res.bookings.length > 0) {
      const row = res.bookings[0] as Record<string, unknown>;
      const norm = normalizeIncomingBooking(
        String(row.booking_code || row.booking_id || canonicalId || row.id),
        row,
        'supabase:public.bookings'
      );
      if (norm) {
        return {
          booking: norm,
          matchedCollection: `supabase:public.bookings (${norm.bookingId})`,
          matchedBy:
            res.matchedBy === 'booking_code' || res.matchedBy === 'booking_id'
              ? 'document-id'
              : 'field-query',
          latencyMs: Math.round(performance.now() - startTime),
        };
      }
    }
  } catch (err) {
    console.warn('[SafarIndiaCabs Supabase] Service-role search error:', err);
  }

  // STEP 2: Check local synchronized bookings state
  const allLocal: Booking[] = [...localBookings];
  try {
    const rawLocal = localStorage.getItem('safar_local_bookings');
    if (rawLocal) {
      const parsed = JSON.parse(rawLocal);
      if (Array.isArray(parsed)) {
        parsed.forEach((item: Record<string, unknown>, idx: number) => {
          const norm = normalizeIncomingBooking(
            String(
              item?.booking_code ||
                item?.bookingId ||
                item?.booking_id ||
                `SIC${2800 + idx}`
            ),
            item,
            'local-cache'
          );
          if (norm) allLocal.push(norm);
        });
      }
    }
  } catch {
    // ignore
  }

  const localMatch = allLocal.find((b) => {
    const idUp = (b.bookingId || '').toUpperCase();
    const phoneDigits = (b.customerPhone || '').replace(/\D/g, '');
    const nameUp = (b.customerName || '').toUpperCase();
    return (
      idUp === canonicalId ||
      idUp === trimmed.toUpperCase() ||
      (digitsOnly.length >= 4 && idUp.endsWith(digitsOnly)) ||
      (digitsOnly.length >= 6 && phoneDigits.includes(digitsOnly)) ||
      (trimmed.length >= 3 && nameUp.includes(trimmed.toUpperCase()))
    );
  });

  if (localMatch) {
    return {
      booking: localMatch,
      matchedCollection: 'supabase-local-sync-cache',
      matchedBy: 'local-cache',
      latencyMs: Math.round(performance.now() - startTime),
    };
  }

  return {
    booking: null,
    matchedCollection: 'none',
    matchedBy: 'not-found',
    latencyMs: Math.round(performance.now() - startTime),
  };
}

export const searchBookingByIdInFirestore = searchBookingByIdInSupabase;

/* ============================================================================
 * FEATURE 1: ONE-CLICK WHATSAPP TEMPLATE SETUP (`create-whatsapp-templates`)
 * ========================================================================== */
export interface WhatsAppTemplateSyncItem {
  template_name: string;
  category: 'AUTHENTICATION' | 'UTILITY' | 'MARKETING';
  language: string;
  body_params_count: number;
  http_status: number;
  ok: boolean;
  response: unknown;
}

export interface WhatsAppTemplatesSyncResponse {
  success: boolean;
  invoked_function: string;
  waba_id?: string;
  graph_version?: string;
  synced_at: string;
  templates: WhatsAppTemplateSyncItem[];
  raw_payload: unknown;
  error?: string;
}

export const SAFAR_6_WHATSAPP_TEMPLATE_SPECS: Array<{
  name: string;
  category: 'AUTHENTICATION' | 'UTILITY' | 'MARKETING';
  language: 'en';
  paramsCount: number;
  paramLabels: string[];
  samplePreview: string;
}> = [
  {
    name: 'safarindiacabs_otp',
    category: 'AUTHENTICATION',
    language: 'en',
    paramsCount: 1,
    paramLabels: ['otp_code'],
    samplePreview:
      '{{1}} is your verification code. For your security, do not share this code. Expires in 10 minutes.',
  },
  {
    name: 'booking_confirmed_customer',
    category: 'UTILITY',
    language: 'en',
    paramsCount: 10,
    paramLabels: [
      'customer_name',
      'booking_code',
      'trip_type',
      'pickup',
      'drop',
      'pickup_datetime',
      'vehicle_type',
      'total_fare',
      'advance_paid',
      'balance_due',
    ],
    samplePreview:
      'Hello {{1}}, your SafarIndiaCabs booking {{2}} is CONFIRMED! Trip: {{3}}, {{4}} → {{5}} on {{6}} ({{7}}). Total: Rs. {{8}}, Adv: Rs. {{9}}, Balance: Rs. {{10}}.',
  },
  {
    name: 'new_booking_admin',
    category: 'UTILITY',
    language: 'en',
    paramsCount: 10,
    paramLabels: [
      'booking_code',
      'customer_name',
      'customer_phone',
      'trip_type',
      'pickup',
      'drop',
      'pickup_datetime',
      'vehicle_type',
      'total_fare',
      'advance_paid',
    ],
    samplePreview:
      'NEW BOOKING ALERT ({{1}}): Customer {{2}} ({{3}}), {{4}} from {{5}} to {{6}} at {{7}} ({{8}}). Total: Rs. {{9}}, Advance: Rs. {{10}}.',
  },
  {
    name: 'driver_assigned_customer',
    category: 'UTILITY',
    language: 'en',
    paramsCount: 7,
    paramLabels: [
      'customer_name',
      'booking_code',
      'driver_name',
      'driver_phone',
      'vehicle_model',
      'vehicle_number',
      'pickup_datetime',
    ],
    samplePreview:
      'Hello {{1}}, driver assigned for booking {{2}}. Driver: {{3}} ({{4}}), Cab: {{5}} ({{6}}), Pickup: {{7}}.',
  },
  {
    name: 'driver_pickup_alert',
    category: 'UTILITY',
    language: 'en',
    paramsCount: 8,
    paramLabels: [
      'booking_code',
      'customer_name',
      'customer_phone',
      'pickup',
      'drop',
      'pickup_datetime',
      'vehicle_number',
      'balance_due',
    ],
    samplePreview:
      'PICKUP DUTY ALERT: Booking {{1}}, Customer {{2}} ({{3}}), {{4}} → {{5}} at {{6}}, Vehicle {{7}}, Collect Balance Rs. {{8}}.',
  },
  {
    name: 'abandoned_search_reminder',
    category: 'MARKETING',
    language: 'en',
    paramsCount: 4,
    paramLabels: ['customer_name', 'pickup', 'drop', 'estimated_fare'],
    samplePreview:
      'Hello {{1}}, still planning your cab trip from {{2}} to {{3}}? Book your clean AC cab with SafarIndiaCabs starting at Rs. {{4}}!',
  },
];

/**
 * Invokes the Supabase Edge Function `whatsapp-service` in a single request with
 * `{ body: { action: 'CREATE_TEMPLATES' } }` to create/sync all 6 Meta WhatsApp Cloud API templates (`en`).
 */
export async function invokeCreateWhatsAppTemplates(): Promise<WhatsAppTemplatesSyncResponse> {
  const nowIso = new Date().toISOString();
  try {
    const { data, error } = await supabase.functions.invoke(
      'whatsapp-service',
      {
        body: {
          action: 'CREATE_TEMPLATES',
        },
      }
    );

    if (error) {
      return {
        success: false,
        invoked_function: 'whatsapp-service (CREATE_TEMPLATES)',
        synced_at: nowIso,
        error: error.message || String(error),
        templates: SAFAR_6_WHATSAPP_TEMPLATE_SPECS.map((spec) => ({
          template_name: spec.name,
          category: spec.category,
          language: spec.language,
          body_params_count: spec.paramsCount,
          http_status: 502,
          ok: false,
          response: {
            edge_function_error: error.message || String(error),
            hint: 'Deploy `supabase functions deploy whatsapp-service --no-verify-jwt` with WHATSAPP_ACCESS_TOKEN, WHATSAPP_WABA_ID, WHATSAPP_PHONE_NUMBER_ID, and WHATSAPP_GRAPH_VERSION=v21.0.',
          },
        })),
        raw_payload: { error: error.message || String(error) },
      };
    }

    const rawTemplates = Array.isArray(data?.templates)
      ? data.templates
      : Array.isArray(data?.results)
        ? data.results
        : [];
    const normalizedTemplates: WhatsAppTemplateSyncItem[] =
      SAFAR_6_WHATSAPP_TEMPLATE_SPECS.map((spec) => {
        const match = rawTemplates.find(
          (r: Record<string, unknown>) =>
            r.template_name === spec.name || r.name === spec.name
        ) as Record<string, unknown> | undefined;

        return {
          template_name: spec.name,
          category: spec.category,
          language: spec.language,
          body_params_count: spec.paramsCount,
          http_status: Number(
            match?.http_status || match?.status || (match?.ok ? 200 : 200)
          ),
          ok: match ? Boolean(match.ok ?? true) : Boolean(data?.success ?? true),
          response: match?.response ?? match ?? data,
        };
      });

    return {
      success: Boolean(data?.success ?? true),
      invoked_function: 'whatsapp-service (CREATE_TEMPLATES)',
      waba_id: data?.waba_id,
      graph_version: data?.graph_version || 'v21.0',
      synced_at: data?.synced_at || nowIso,
      templates: normalizedTemplates,
      raw_payload: data,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      invoked_function: 'whatsapp-service (CREATE_TEMPLATES)',
      synced_at: nowIso,
      error: msg,
      templates: SAFAR_6_WHATSAPP_TEMPLATE_SPECS.map((spec) => ({
        template_name: spec.name,
        category: spec.category,
        language: spec.language,
        body_params_count: spec.paramsCount,
        http_status: 500,
        ok: false,
        response: { error: msg },
      })),
      raw_payload: { error: msg },
    };
  }
}

/* ============================================================================
 * FEATURE 2: ASSIGN DRIVER & NOTIFY (`whatsapp-service` -> `DRIVER_ASSIGNED`)
 * ========================================================================== */
export interface NotifyDriverAssignedResponse {
  success: boolean;
  booking_code: string;
  customer_whatsapp?: unknown;
  driver_whatsapp?: unknown;
  raw_response?: unknown;
  dispatched_at: string;
  error?: string;
}

/**
 * Invokes Supabase Edge Function `whatsapp-service` with:
 * `supabase.functions.invoke('whatsapp-service', { body: { action: 'DRIVER_ASSIGNED', payload: updatedBookingObject } })`
 * so both the customer and the driver receive instant WhatsApp notifications.
 */
export async function invokeNotifyDriverAssigned(
  updatedBookingObject: Record<string, unknown> & {
    booking_code: string;
    customer_name: string;
    customer_phone: string;
    driver_name: string;
    driver_phone: string;
    vehicle_model: string;
    vehicle_number: string;
    pickup: string;
    drop: string;
    pickup_datetime: string;
    balance_due: number | string;
  }
): Promise<NotifyDriverAssignedResponse> {
  const nowIso = new Date().toISOString();
  try {
    const { data, error } = await supabase.functions.invoke(
      'whatsapp-service',
      {
        body: {
          action: 'DRIVER_ASSIGNED',
          payload: updatedBookingObject,
        },
      }
    );

    if (error) {
      return {
        success: false,
        booking_code: updatedBookingObject.booking_code,
        raw_response: { error: error.message || String(error) },
        dispatched_at: nowIso,
        error: error.message || String(error),
      };
    }

    return {
      success: Boolean(data?.success ?? true),
      booking_code: updatedBookingObject.booking_code,
      customer_whatsapp: data?.customer_whatsapp ?? data?.customer,
      driver_whatsapp: data?.driver_whatsapp ?? data?.driver,
      raw_response: data,
      dispatched_at: data?.dispatched_at || nowIso,
      error: data?.error,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      booking_code: updatedBookingObject.booking_code,
      raw_response: { error: msg },
      dispatched_at: nowIso,
      error: msg,
    };
  }
}

/* ============================================================================
 * FEATURE 3: ABANDONED RIDE SEARCHES LEAD RECOVERY (`whatsapp-service` -> `ABANDONED_REMINDER`)
 * ========================================================================== */
export interface RideSearchLead {
  id: string;
  customer_name: string;
  customer_phone: string;
  pickup: string;
  drop: string;
  trip_type: string;
  vehicle_type: string;
  pickup_datetime: string;
  distance_km: number;
  estimated_fare: number;
  status: 'SEARCHED' | 'REMINDED' | 'CONVERTED';
  created_at: string;
  last_reminded_at?: string;
  raw_row?: Record<string, unknown>;
}

const INITIAL_SAMPLE_RIDE_SEARCH_LEADS: RideSearchLead[] = [];

export function normalizeRideSearchLead(
  raw: Record<string, unknown>,
  fallbackIdx = 0
): RideSearchLead {
  const rawStatus = String(raw.status || 'SEARCHED').toUpperCase();
  const status: RideSearchLead['status'] =
    rawStatus === 'REMINDED'
      ? 'REMINDED'
      : rawStatus === 'CONVERTED' || rawStatus === 'BOOKED'
        ? 'CONVERTED'
        : 'SEARCHED';

  return {
    id: String(raw.id || raw.search_id || `LEAD-SIC-${900 + fallbackIdx}`),
    customer_name: String(
      raw.customer_name || raw.name || raw.user_name || 'Website Visitor'
    ).trim(),
    customer_phone: String(
      raw.customer_phone || raw.phone || raw.mobile || ''
    ).trim(),
    pickup: String(
      raw.pickup ||
        raw.pickup_location ||
        raw.pickup_city ||
        raw.from_city ||
        'New Delhi'
    ).trim(),
    drop: String(
      raw.drop ||
        raw.drop_location ||
        raw.drop_city ||
        raw.to_city ||
        'Outstation'
    ).trim(),
    trip_type: String(
      raw.trip_type || raw.tripType || 'Round Trip Outstation'
    ).trim(),
    vehicle_type: String(
      raw.vehicle_type || raw.vehicleCategory || raw.cab_type || 'Sedan'
    ).trim(),
    pickup_datetime: String(
      raw.pickup_datetime ||
        (raw.trip_date
          ? `${raw.trip_date} ${raw.trip_time || '08:00 AM'}`
          : new Date().toISOString().slice(0, 10))
    ).trim(),
    distance_km: Math.max(
      1,
      Number(raw.distance_km || raw.distanceKm || raw.distance || 250)
    ),
    estimated_fare: Math.max(
      0,
      Number(
        raw.estimated_fare ||
          raw.total_fare ||
          raw.fare ||
          raw.estimatedFare ||
          3200
      )
    ),
    status,
    created_at: String(raw.created_at || new Date().toISOString()),
    last_reminded_at: raw.last_reminded_at
      ? String(raw.last_reminded_at)
      : undefined,
    raw_row: { ...raw },
  };
}

/**
 * Fetches abandoned ride searches from Supabase `ride_searches` table ordered by `created_at` descending.
 */
export async function fetchRideSearchesFromSupabase(): Promise<{
  leads: RideSearchLead[];
  fromSupabaseTable: boolean;
  error: string | null;
}> {
  try {
    const { data, error } = await supabase
      .from('ride_searches')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      const saved = localStorage.getItem('safar_ride_searches_leads');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return {
            leads: parsed,
            fromSupabaseTable: false,
            error: error.message,
          };
        }
      }
      localStorage.setItem(
        'safar_ride_searches_leads',
        JSON.stringify(INITIAL_SAMPLE_RIDE_SEARCH_LEADS)
      );
      return {
        leads: INITIAL_SAMPLE_RIDE_SEARCH_LEADS,
        fromSupabaseTable: false,
        error: error.message,
      };
    }

    const list = Array.isArray(data)
      ? data.map((row, idx) =>
          normalizeRideSearchLead(row as Record<string, unknown>, idx)
        )
      : [];

    if (list.length > 0) {
      localStorage.setItem('safar_ride_searches_leads', JSON.stringify(list));
      return { leads: list, fromSupabaseTable: true, error: null };
    }

    return { leads: [], fromSupabaseTable: true, error: null };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      leads: INITIAL_SAMPLE_RIDE_SEARCH_LEADS,
      fromSupabaseTable: false,
      error: msg,
    };
  }
}

/**
 * Sends template `abandoned_search_reminder` (`en`) via:
 * `supabase.functions.invoke('whatsapp-service', { body: { action: 'ABANDONED_REMINDER', payload: leadRow } })`
 * and updates `status = 'REMINDED'` in `ride_searches`.
 */
export async function invokeSendAbandonedSearchOffer(
  lead: RideSearchLead
): Promise<{
  success: boolean;
  updatedLead: RideSearchLead;
  response: unknown;
  error?: string;
}> {
  const nowIso = new Date().toISOString();

  // 1. Update status = 'REMINDED' in Supabase `ride_searches` table
  try {
    await supabase
      .from('ride_searches')
      .update({ status: 'REMINDED' })
      .eq('id', lead.id);
  } catch {
    // ignore if local-only lead
  }

  // 2. Build full leadRow payload and invoke Edge Function `whatsapp-service` with action: 'ABANDONED_REMINDER'
  const leadRow: Record<string, unknown> = {
    ...(lead.raw_row || {}),
    id: lead.id,
    lead_id: lead.id,
    customer_name: lead.customer_name,
    customer_phone: lead.customer_phone,
    pickup: lead.pickup,
    drop: lead.drop,
    trip_type: lead.trip_type,
    vehicle_type: lead.vehicle_type,
    pickup_datetime: lead.pickup_datetime,
    distance_km: lead.distance_km,
    estimated_fare: lead.estimated_fare,
    status: 'REMINDED',
    created_at: lead.created_at,
  };

  try {
    const { data, error } = await supabase.functions.invoke(
      'whatsapp-service',
      {
        body: {
          action: 'ABANDONED_REMINDER',
          payload: leadRow,
        },
      }
    );

    const updatedLead: RideSearchLead = {
      ...lead,
      status: 'REMINDED',
      last_reminded_at: nowIso,
    };

    if (error) {
      return {
        success: false,
        updatedLead,
        response: { error: error.message || String(error) },
        error: error.message || String(error),
      };
    }

    return {
      success: Boolean(data?.success ?? true),
      updatedLead,
      response: data,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      updatedLead: {
        ...lead,
        status: 'REMINDED',
        last_reminded_at: nowIso,
      },
      response: { error: msg },
      error: msg,
    };
  }
}

/**
 * Triggers the cron-ready batch execution of `whatsapp-service` (`action: 'ABANDONED_REMINDER'`)
 * for all `ride_searches` where `status = 'SEARCHED'` older than 15 minutes.
 */
export async function invokeAbandonedSearchesCronBatch(): Promise<{
  success: boolean;
  processed_count: number;
  response: unknown;
  error?: string;
}> {
  try {
    const { data, error } = await supabase.functions.invoke(
      'whatsapp-service',
      {
        body: {
          action: 'ABANDONED_REMINDER',
          payload: { mode: 'cron_batch_15m' },
        },
      }
    );

    if (error) {
      return {
        success: false,
        processed_count: 0,
        response: { error: error.message || String(error) },
        error: error.message || String(error),
      };
    }

    return {
      success: Boolean(data?.success ?? true),
      processed_count: Number(data?.processed_count || 0),
      response: data,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      processed_count: 0,
      response: { error: msg },
      error: msg,
    };
  }
}

