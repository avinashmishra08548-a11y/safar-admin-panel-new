import { supabase, SUPABASE_URL, SupabaseBookingRow } from './supabase';
import {
  Booking,
  BLUEPRINT_CONSTRAINTS,
  clampNumber,
  isSampleDemoBooking,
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
 * Fetches all bookings from Supabase `bookings` table ordered by `created_at` descending.
 */
export async function fetchAllBookingsFromSupabase(): Promise<{
  bookings: Booking[];
  error: string | null;
}> {
  try {
    const { data, error } = await supabase
      .from('bookings')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.warn('[SafarIndiaCabs Supabase] Fetch warning:', error.message);
      return { bookings: [], error: error.message };
    }

    const list: Booking[] = [];
    if (Array.isArray(data)) {
      data.forEach((row: Record<string, unknown>, idx: number) => {
        const docId = String(
          row.booking_code || row.booking_id || row.id || `SIC${2625 + idx}`
        );
        const norm = normalizeIncomingBooking(
          docId,
          row,
          'supabase:public.bookings'
        );
        if (norm) {
          if (isSampleDemoBooking(norm)) {
            deleteBookingFromSupabase(norm.bookingId).catch(() => {});
          } else {
            list.push(norm);
          }
        }
      });
    }

    return {
      bookings: sortBookingsNewestFirst(list),
      error: null,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('[SafarIndiaCabs Supabase] Network/fetch error:', msg);
    return { bookings: [], error: msg };
  }
}

/**
 * Subscribes in real time to Supabase `public:bookings` (`postgres_changes`) and fetches initial
 * rows ordered by `created_at` descending so new customer bookings, driver allotments, toll/state tax
 * updates, and status changes reflect immediately without page reload.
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
  onDiagnosticChange?: (diag: FirestoreSyncDiagnosticState) => void;
}): () => void {
  const liveBookingsById = new Map<string, Booking>();
  let isDisposed = false;

  let diagState: FirestoreSyncDiagnosticState = {
    status: 'connecting',
    activeCollection: PRIMARY_BOOKINGS_COLLECTION,
    activeDatabase: SUPABASE_URL.replace('https://', ''),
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

  // 1. Initial Fetch from Supabase `bookings` ordered by `created_at` descending
  (async () => {
    const { bookings: initialRows, error } =
      await fetchAllBookingsFromSupabase();

    if (isDisposed) return;

    if (error) {
      emitDiagnostics({
        status: 'permission-error',
        lastErrorCode: 'SUPABASE_QUERY_ERROR',
        lastErrorMessage: error,
      });
      return;
    }

    initialRows.forEach((b) => {
      if (!isSampleDemoBooking(b)) {
        liveBookingsById.set(b.bookingId, b);
      }
    });
    emitCurrentSnapshot('supabase-initial-fetch', [], [], true);
  })();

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
            oldRecord.booking_id || oldRecord.bookingId || oldRecord.id || ''
          );
          const canonicalOldId = normalizeBookingIdInput(rawOldId) || rawOldId;
          let removedId = canonicalOldId;

          if (liveBookingsById.has(canonicalOldId)) {
            liveBookingsById.delete(canonicalOldId);
          } else {
            // Also check by row `id` in case Supabase DELETE payload only includes primary key `id`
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
          return;
        }

        const newRecord = (payload.new || {}) as Record<string, unknown>;
        const docId = String(
          newRecord.booking_id || newRecord.bookingId || newRecord.id || ''
        );
        const normalized = normalizeIncomingBooking(
          docId,
          newRecord,
          'supabase:public.bookings'
        );

        if (!normalized || isSampleDemoBooking(normalized)) return;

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
    )
    .subscribe((status, err) => {
      if (isDisposed) return;
      if (status === 'SUBSCRIBED') {
        emitDiagnostics({
          status: 'live',
          lastSyncedAt: new Date().toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          }),
        });
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        emitDiagnostics({
          lastErrorCode: status,
          lastErrorMessage: err?.message || `Realtime channel ${status}`,
        });
      }
    });

  return () => {
    isDisposed = true;
    try {
      supabase.removeChannel(channel);
    } catch {
      // ignore cleanup errors
    }
  };
}

/**
 * Persists a booking (insert or update) to Supabase `bookings` table,
 * updates `localStorage`, and broadcasts across open Admin & Customer tabs.
 */
export async function persistBookingToSupabase(
  bookingInput: Booking,
  existingBookings: Booking[] = []
): Promise<{
  booking: Booking;
  syncedToCloud: boolean;
}> {
  const exactCode = String(
    bookingInput.bookingCode || bookingInput.bookingId || ''
  ).trim();
  const canonicalId =
    exactCode.length >= 3
      ? exactCode
      : normalizeBookingIdInput(bookingInput.bookingId) ||
        generateUniqueBookingId(existingBookings.map((b) => b.bookingId));

  const dbStatusValue =
    bookingInput.rawStatus === 'DRIVER_ASSIGNED' ||
    bookingInput.status === 'Driver Allotted'
      ? 'DRIVER_ASSIGNED'
      : bookingInput.status === 'Confirmed' ||
          bookingInput.status === 'Pending'
        ? 'CONFIRMED'
        : bookingInput.status === 'Completed'
          ? 'COMPLETED'
          : bookingInput.status;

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
    const merged = sortBookingsNewestFirst(
      [
        normalizedBooking,
        ...existingBookings.filter((b) => b.bookingId !== canonicalId),
      ].filter((b) => !isSampleDemoBooking(b))
    );
    localStorage.setItem('safar_local_bookings', JSON.stringify(merged));

    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel(BOOKING_BROADCAST_CHANNEL);
      bc.postMessage({ type: 'BOOKING_UPSERT', booking: normalizedBooking });
      bc.close();
    }
  } catch {
    // ignore local storage issues
  }

  // 2. Sync to Supabase `bookings` table (supporting `booking_code`, `id`, and `booking_id` schemas)
  let syncedToCloud = false;
  const rowPayload = buildSupabaseBookingRow(normalizedBooking);
  const cleanVehicleModel = sanitizeString(
    normalizedBooking.vehicleModel ||
      `${normalizedBooking.vehicleCategory} AC Cab`,
    BLUEPRINT_CONSTRAINTS.MAX_VEHICLE_MODEL
  );

  try {
    const { created_at: _omitCreatedAt, ...updateFields } = rowPayload;
    const rawRowId = normalizedBooking.rawSupabaseRow?.id;

    // Helper to build an update object matching the columns present on an existing row
    const buildDynamicUpdateForExistingRow = (
      existingRow: Record<string, unknown>
    ): Record<string, unknown> => {
      const patch: Record<string, unknown> = {
        driver_name: rowPayload.driver_name,
        driver_phone: rowPayload.driver_phone,
        vehicle_number: rowPayload.vehicle_number,
        status: dbStatusValue,
      };
      if ('vehicle_model' in existingRow) {
        patch.vehicle_model = cleanVehicleModel;
      }
      if ('toll_charges' in existingRow) {
        patch.toll_charges = rowPayload.toll_charges;
      }
      if ('state_tax' in existingRow) {
        patch.state_tax = rowPayload.state_tax;
      }
      if ('total_fare' in existingRow) {
        patch.total_fare = rowPayload.total_fare;
      }
      if ('advance_paid' in existingRow) {
        patch.advance_paid = rowPayload.advance_paid;
      }
      if ('remaining_balance' in existingRow) {
        patch.remaining_balance = rowPayload.remaining_balance;
      }
      if ('balance_due' in existingRow) {
        patch.balance_due = rowPayload.remaining_balance;
      }
      return patch;
    };

    // A. Try matching by primary key `id` if present from rawSupabaseRow
    if (rawRowId !== undefined && rawRowId !== null && rawRowId !== '') {
      const { data: existingByPk, error: pkCheckErr } = await supabase
        .from('bookings')
        .select('*')
        .eq('id', rawRowId)
        .limit(1);

      if (!pkCheckErr && Array.isArray(existingByPk) && existingByPk.length > 0) {
        const existingRow = existingByPk[0] as Record<string, unknown>;
        const patch = buildDynamicUpdateForExistingRow(existingRow);
        const { error: pkUpdateErr } = await supabase
          .from('bookings')
          .update(patch)
          .eq('id', rawRowId);
        if (!pkUpdateErr) {
          syncedToCloud = true;
          return { booking: normalizedBooking, syncedToCloud };
        }
      }
    }

    // B. Try matching by `booking_code`
    const { data: existingByCode, error: checkCodeErr } = await supabase
      .from('bookings')
      .select('*')
      .eq('booking_code', canonicalId)
      .limit(1);

    if (
      !checkCodeErr &&
      Array.isArray(existingByCode) &&
      existingByCode.length > 0
    ) {
      const existingRow = existingByCode[0] as Record<string, unknown>;
      const patch = buildDynamicUpdateForExistingRow(existingRow);
      const { error: updateCodeErr } = await supabase
        .from('bookings')
        .update(patch)
        .eq('booking_code', canonicalId);

      if (!updateCodeErr) {
        syncedToCloud = true;
        return { booking: normalizedBooking, syncedToCloud };
      }
    }

    // C. Try matching by `booking_id`
    const { data: existingById, error: checkIdErr } = await supabase
      .from('bookings')
      .select('*')
      .eq('booking_id', canonicalId)
      .limit(1);

    if (!checkIdErr && Array.isArray(existingById) && existingById.length > 0) {
      const existingRow = existingById[0] as Record<string, unknown>;
      const patch = {
        ...updateFields,
        ...buildDynamicUpdateForExistingRow(existingRow),
      };
      const { error: updateErr } = await supabase
        .from('bookings')
        .update(patch)
        .eq('booking_id', canonicalId);

      if (!updateErr) {
        syncedToCloud = true;
        return { booking: normalizedBooking, syncedToCloud };
      }
    }

    // D. Insert new row (try `booking_code` schema first, then `booking_id` schema)
    const bookingCodeInsertRow = {
      booking_code: canonicalId,
      customer_name: rowPayload.customer_name,
      customer_phone: rowPayload.customer_phone,
      pickup: rowPayload.pickup_location,
      drop: rowPayload.drop_location,
      pickup_datetime:
        normalizedBooking.pickupDatetime ||
        `${rowPayload.trip_date} ${rowPayload.trip_time}`,
      trip_type: rowPayload.trip_type,
      vehicle_type:
        normalizedBooking.vehicleTypeRaw || rowPayload.vehicle_type,
      total_fare: rowPayload.total_fare,
      advance_paid: rowPayload.advance_paid,
      balance_due: rowPayload.remaining_balance,
      driver_name: rowPayload.driver_name,
      driver_phone: rowPayload.driver_phone,
      vehicle_model: cleanVehicleModel,
      vehicle_number: rowPayload.vehicle_number,
      status: dbStatusValue,
    };

    const { error: insertCodeErr } = await supabase
      .from('bookings')
      .insert([bookingCodeInsertRow]);

    if (!insertCodeErr) {
      syncedToCloud = true;
    } else {
      const { error: insertIdErr } = await supabase
        .from('bookings')
        .insert([rowPayload]);
      if (!insertIdErr) {
        syncedToCloud = true;
      }
    }
  } catch (err) {
    console.warn('[SafarIndiaCabs Supabase] Persist error:', err);
  }

  return {
    booking: normalizedBooking,
    syncedToCloud,
  };
}

// Alias for existing callers
export const persistBookingToFirestore = persistBookingToSupabase;

/**
 * Deletes a booking from Supabase `bookings` table by `booking_code` or `booking_id`.
 */
export async function deleteBookingFromSupabase(
  bookingId: string
): Promise<boolean> {
  const trimmed = String(bookingId || '').trim();
  const canonicalId = normalizeBookingIdInput(trimmed) || trimmed;
  try {
    const { error: codeErr } = await supabase
      .from('bookings')
      .delete()
      .eq('booking_code', trimmed);
    if (!codeErr) return true;
    const { error } = await supabase
      .from('bookings')
      .delete()
      .eq('booking_id', canonicalId);
    return !error;
  } catch {
    return false;
  }
}

/**
 * Completely clears all bookings from Supabase `public.bookings` and local storage
 * so the Admin Platform starts with a 100% clean slate ready for new live bookings.
 */
export async function clearAllBookingsFreshStart(): Promise<{
  deletedCount: number;
  success: boolean;
}> {
  let deletedCount = 0;
  try {
    localStorage.setItem('safar_local_bookings', JSON.stringify([]));
    localStorage.setItem('safar_ride_searches_leads', JSON.stringify([]));

    const { data: rows } = await supabase.from('bookings').select('*');
    if (Array.isArray(rows) && rows.length > 0) {
      deletedCount = rows.length;
      for (const r of rows) {
        const rowObj = r as Record<string, unknown>;
        if (rowObj.booking_id) {
          await supabase
            .from('bookings')
            .delete()
            .eq('booking_id', String(rowObj.booking_id));
        } else if (rowObj.booking_code) {
          await supabase
            .from('bookings')
            .delete()
            .eq('booking_code', String(rowObj.booking_code));
        } else if (rowObj.id !== undefined) {
          await supabase.from('bookings').delete().eq('id', rowObj.id);
        }
      }
    }

    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel(BOOKING_BROADCAST_CHANNEL);
      bc.postMessage({ type: 'BOOKINGS_CLEARED' });
      bc.close();
    }
    return { deletedCount, success: true };
  } catch {
    return { deletedCount, success: false };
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
 * Queries the Supabase `bookings` table directly for a Booking ID / Booking Code (`SICXXXX`),
 * Customer Phone, or Customer Name.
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

  // STEP 1: Direct exact match on `booking_id` or `booking_code` in Supabase `bookings` table
  try {
    const candidateIds = Array.from(
      new Set([canonicalId, trimmed, trimmed.toUpperCase()].filter(Boolean))
    );
    const { data: exactRows, error: exactErr } = await supabase
      .from('bookings')
      .select('*')
      .in('booking_id', candidateIds)
      .order('created_at', { ascending: false })
      .limit(1);

    if (!exactErr && Array.isArray(exactRows) && exactRows.length > 0) {
      const row = exactRows[0] as Record<string, unknown>;
      const norm = normalizeIncomingBooking(
        String(row.booking_code || row.booking_id || canonicalId),
        row,
        'supabase:public.bookings'
      );
      if (norm) {
        return {
          booking: norm,
          matchedCollection: `supabase:public.bookings (${norm.bookingId})`,
          matchedBy: 'document-id',
          latencyMs: Math.round(performance.now() - startTime),
        };
      }
    }

    const { data: codeRows, error: codeErr } = await supabase
      .from('bookings')
      .select('*')
      .in('booking_code', candidateIds)
      .order('created_at', { ascending: false })
      .limit(1);

    if (!codeErr && Array.isArray(codeRows) && codeRows.length > 0) {
      const row = codeRows[0] as Record<string, unknown>;
      const norm = normalizeIncomingBooking(
        String(row.booking_code || row.booking_id || canonicalId),
        row,
        'supabase:public.bookings'
      );
      if (norm) {
        return {
          booking: norm,
          matchedCollection: `supabase:public.bookings (${norm.bookingId})`,
          matchedBy: 'document-id',
          latencyMs: Math.round(performance.now() - startTime),
        };
      }
    }
  } catch {
    // continue to flexible query
  }

  // STEP 2: Case-insensitive / partial search on `booking_id`, `customer_phone`, or `customer_name` in Supabase
  try {
    const searchPattern = `%${trimmed}%`;
    const idPattern = canonicalId ? `%${canonicalId}%` : searchPattern;
    const { data: matchedRows, error: searchErr } = await supabase
      .from('bookings')
      .select('*')
      .or(
        `booking_id.ilike.${idPattern},customer_phone.ilike.${searchPattern},customer_name.ilike.${searchPattern}`
      )
      .order('created_at', { ascending: false })
      .limit(5);

    if (!searchErr && Array.isArray(matchedRows) && matchedRows.length > 0) {
      const row = matchedRows[0] as Record<string, unknown>;
      const norm = normalizeIncomingBooking(
        String(row.booking_code || row.booking_id || canonicalId),
        row,
        'supabase:public.bookings'
      );
      if (norm) {
        return {
          booking: norm,
          matchedCollection: `supabase:public.bookings (${norm.bookingId})`,
          matchedBy: 'field-query',
          latencyMs: Math.round(performance.now() - startTime),
        };
      }
    }
  } catch {
    // continue to local fallback
  }

  // STEP 3: Check local synchronized bookings state & sync to Supabase if found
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
    persistBookingToSupabase(localMatch, localBookings).catch(() => {});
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
 * Invokes the Supabase Edge Function `create-whatsapp-templates` to create/sync all 6
 * Meta WhatsApp Cloud API templates (`en`) with sample values and returns live JSON status.
 */
export async function invokeCreateWhatsAppTemplates(): Promise<WhatsAppTemplatesSyncResponse> {
  const nowIso = new Date().toISOString();
  try {
    const { data, error } = await supabase.functions.invoke(
      'whatsapp-service',
      {
        body: {
          action: 'CREATE_TEMPLATES',
          payload: {},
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

