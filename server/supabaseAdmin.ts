import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedClient: SupabaseClient | null = null;
let cachedKeySignature = '';

export interface SupabaseAdminResolution {
  client: SupabaseClient | null;
  url: string;
  projectHost: string;
  configured: boolean;
  error: string | null;
  errorCode: string | null;
}

export function getSupabaseAdminConfigStatus(): {
  urlConfigured: boolean;
  serviceRoleConfigured: boolean;
  projectHost: string;
} {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  let projectHost = '';
  try {
    if (url) projectHost = new URL(url).host;
  } catch {
    projectHost = '';
  }
  return {
    urlConfigured: Boolean(url && /^https?:\/\//i.test(url)),
    serviceRoleConfigured: Boolean(serviceRoleKey),
    projectHost,
  };
}

export function getServerSupabaseAdmin(): SupabaseAdminResolution {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  if (!url || !/^https?:\/\//i.test(url)) {
    return {
      client: null,
      url: '',
      projectHost: '',
      configured: false,
      error:
        'Supabase project URL is missing on the server. Set SUPABASE_URL (or VITE_SUPABASE_URL) to the exact same Supabase project URL used by the Customer App.',
      errorCode: 'SUPABASE_URL_MISSING',
    };
  }

  let projectHost = url.replace(/^https?:\/\//i, '');
  try {
    projectHost = new URL(url).host;
  } catch {
    // keep stripped url
  }

  if (!serviceRoleKey) {
    return {
      client: null,
      url,
      projectHost,
      configured: false,
      error:
        'SUPABASE_SERVICE_ROLE_KEY is not configured on the server. Add SUPABASE_SERVICE_ROLE_KEY in your server / Vercel environment variables so the Admin Panel can bypass RLS and read/update all bookings.',
      errorCode: 'SUPABASE_SERVICE_ROLE_KEY_MISSING',
    };
  }

  const sig = `${url}|${serviceRoleKey.slice(0, 12)}|${serviceRoleKey.length}`;
  if (!cachedClient || cachedKeySignature !== sig) {
    cachedClient = createClient(url, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    cachedKeySignature = sig;
  }

  return {
    client: cachedClient,
    url,
    projectHost,
    configured: true,
    error: null,
    errorCode: null,
  };
}

export function sanitizePostgrestSearchTerm(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/[,()*%\\'"`]/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 80);
}

const ALLOWED_BOOKING_COLUMNS = new Set<string>([
  'booking_id',
  'booking_code',
  'customer_name',
  'customer_phone',
  'customer_email',
  'customer_gstin',
  'pickup',
  'drop',
  'pickup_location',
  'drop_location',
  'pickup_datetime',
  'trip_date',
  'trip_time',
  'trip_type',
  'vehicle_type',
  'vehicle_model',
  'vehicle_number',
  'driver_name',
  'driver_phone',
  'total_fare',
  'advance_paid',
  'remaining_balance',
  'balance_due',
  'toll_charges',
  'state_tax',
  'base_fare',
  'driver_allowance',
  'night_charges',
  'market_discount',
  'gst_amount',
  'distance_km',
  'booked_distance_km',
  'extra_km',
  'extra_km_rate',
  'extra_km_charge',
  'parking_charges',
  'start_odometer_km',
  'end_odometer_km',
  'trip_days',
  'per_km_rate',
  'payment_mode',
  'payment_status',
  'payment_settlement_mode',
  'status',
  'workflow_stage',
  'booking_source',
  'special_instructions',
  'internal_notes',
  'notes',
  'voucher_code',
  'ride_pin',
  'otp_verified',
  'otp_verified_at',
  'completed_at',
  'invoice_number',
  'invoice_ready',
]);

function filterToAllowedColumns(
  source: Record<string, unknown>,
  existingRowKeys?: Set<string>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(source)) {
    if (!ALLOWED_BOOKING_COLUMNS.has(key)) continue;
    if (val === undefined) continue;
    if (existingRowKeys && !existingRowKeys.has(key)) continue;
    out[key] = val;
  }
  return out;
}

export async function fetchAllBookingsAdmin(): Promise<{
  bookings: Record<string, unknown>[];
  projectHost: string;
  error: string | null;
  errorCode: string | null;
  httpStatus: number;
}> {
  const resolved = getServerSupabaseAdmin();
  if (!resolved.client) {
    return {
      bookings: [],
      projectHost: resolved.projectHost,
      error: resolved.error || 'Supabase Admin client is not configured.',
      errorCode: resolved.errorCode || 'SUPABASE_NOT_CONFIGURED',
      httpStatus: 503,
    };
  }

  try {
    // Strictly fetch ALL rows from `bookings` ordered by `created_at` DESC with ZERO status filters
    const { data, error } = await resolved.client
      .from('bookings')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      return {
        bookings: [],
        projectHost: resolved.projectHost,
        error: `Supabase query on public.bookings failed: ${error.message}`,
        errorCode: error.code || 'SUPABASE_QUERY_ERROR',
        httpStatus: 502,
      };
    }

    return {
      bookings: Array.isArray(data) ? (data as Record<string, unknown>[]) : [],
      projectHost: resolved.projectHost,
      error: null,
      errorCode: null,
      httpStatus: 200,
    };
  } catch (err) {
    return {
      bookings: [],
      projectHost: resolved.projectHost,
      error:
        err instanceof Error
          ? `Unable to reach Supabase (${resolved.projectHost}): ${err.message}`
          : 'Unable to reach Supabase.',
      errorCode: 'SUPABASE_NETWORK_ERROR',
      httpStatus: 502,
    };
  }
}

export async function searchBookingsAdmin(rawQuery: string): Promise<{
  bookings: Record<string, unknown>[];
  matchedBy: string;
  projectHost: string;
  error: string | null;
  httpStatus: number;
}> {
  const resolved = getServerSupabaseAdmin();
  if (!resolved.client) {
    return {
      bookings: [],
      matchedBy: 'error',
      projectHost: resolved.projectHost,
      error: resolved.error || 'Supabase Admin client is not configured.',
      httpStatus: 503,
    };
  }

  const clean = sanitizePostgrestSearchTerm(rawQuery);
  if (!clean) {
    return {
      bookings: [],
      matchedBy: 'empty',
      projectHost: resolved.projectHost,
      error: null,
      httpStatus: 200,
    };
  }

  const upper = clean.toUpperCase();
  const digits = clean.replace(/\D/g, '');
  const candidateIds = Array.from(
    new Set([clean, upper, digits.length >= 3 ? `SIC${digits.slice(0, 10)}` : ''].filter(Boolean))
  );

  try {
    // 1. Exact match on booking_code
    const byCode = await resolved.client
      .from('bookings')
      .select('*')
      .in('booking_code', candidateIds)
      .order('created_at', { ascending: false })
      .limit(10);

    if (!byCode.error && Array.isArray(byCode.data) && byCode.data.length > 0) {
      return {
        bookings: byCode.data as Record<string, unknown>[],
        matchedBy: 'booking_code',
        projectHost: resolved.projectHost,
        error: null,
        httpStatus: 200,
      };
    }

    // 2. Exact match on booking_id
    const byId = await resolved.client
      .from('bookings')
      .select('*')
      .in('booking_id', candidateIds)
      .order('created_at', { ascending: false })
      .limit(10);

    if (!byId.error && Array.isArray(byId.data) && byId.data.length > 0) {
      return {
        bookings: byId.data as Record<string, unknown>[],
        matchedBy: 'booking_id',
        projectHost: resolved.projectHost,
        error: null,
        httpStatus: 200,
      };
    }

    // 3. Flexible search across available columns (try with booking_code, fallback without if schema lacks column)
    const pattern = `%${clean}%`;
    let fuzzy = await resolved.client
      .from('bookings')
      .select('*')
      .or(
        `booking_code.ilike.${pattern},booking_id.ilike.${pattern},customer_phone.ilike.${pattern},customer_name.ilike.${pattern}`
      )
      .order('created_at', { ascending: false })
      .limit(15);

    if (fuzzy.error) {
      fuzzy = await resolved.client
        .from('bookings')
        .select('*')
        .or(`customer_phone.ilike.${pattern},customer_name.ilike.${pattern}`)
        .order('created_at', { ascending: false })
        .limit(15);
    }

    if (fuzzy.error) {
      return {
        bookings: [],
        matchedBy: 'error',
        projectHost: resolved.projectHost,
        error: `Supabase search failed: ${fuzzy.error.message}`,
        httpStatus: 502,
      };
    }

    return {
      bookings: Array.isArray(fuzzy.data) ? (fuzzy.data as Record<string, unknown>[]) : [],
      matchedBy: 'field-query',
      projectHost: resolved.projectHost,
      error: null,
      httpStatus: 200,
    };
  } catch (err) {
    return {
      bookings: [],
      matchedBy: 'error',
      projectHost: resolved.projectHost,
      error: err instanceof Error ? err.message : 'Supabase search failed.',
      httpStatus: 502,
    };
  }
}

export async function upsertBookingAdmin(input: {
  rawRowId?: string | number | null;
  canonicalId: string;
  fields: Record<string, unknown>;
  insertCustomerAppRow?: Record<string, unknown>;
  insertLegacyRow?: Record<string, unknown>;
}): Promise<{
  booking: Record<string, unknown> | null;
  operation: 'updated' | 'inserted' | 'failed';
  error: string | null;
  httpStatus: number;
}> {
  const resolved = getServerSupabaseAdmin();
  if (!resolved.client) {
    return {
      booking: null,
      operation: 'failed',
      error: resolved.error || 'Supabase Admin client is not configured.',
      httpStatus: 503,
    };
  }

  const client = resolved.client;
  const canonicalId = String(input.canonicalId || '').trim();
  const safeFields = filterToAllowedColumns(input.fields || {});

  try {
    // Helper to update a found row using only columns that exist on that row
    const updateMatchedRow = async (
      matchColumn: 'id' | 'booking_code' | 'booking_id',
      matchValue: string | number,
      existingRow: Record<string, unknown>
    ) => {
      const existingCols = new Set(Object.keys(existingRow));
      const dynamicPatch = filterToAllowedColumns(safeFields, existingCols);
      if (Object.keys(dynamicPatch).length === 0) {
        return { data: existingRow, error: null };
      }
      const { data, error } = await client
        .from('bookings')
        .update(dynamicPatch)
        .eq(matchColumn, matchValue)
        .select('*')
        .limit(1);
      if (error) return { data: null, error };
      return {
        data: Array.isArray(data) && data.length > 0 ? (data[0] as Record<string, unknown>) : existingRow,
        error: null,
      };
    };

    // A. Match by primary key `id`
    if (input.rawRowId !== undefined && input.rawRowId !== null && String(input.rawRowId).trim() !== '') {
      const { data: byPk, error: pkErr } = await client
        .from('bookings')
        .select('*')
        .eq('id', input.rawRowId)
        .limit(1);

      if (!pkErr && Array.isArray(byPk) && byPk.length > 0) {
        const res = await updateMatchedRow('id', input.rawRowId, byPk[0] as Record<string, unknown>);
        if (res.error) {
          return {
            booking: null,
            operation: 'failed',
            error: `Failed to update booking in Supabase: ${res.error.message}`,
            httpStatus: 502,
          };
        }
        return { booking: res.data, operation: 'updated', error: null, httpStatus: 200 };
      }
    }

    // B. Match by `booking_code`
    if (canonicalId) {
      const { data: byCode, error: codeErr } = await client
        .from('bookings')
        .select('*')
        .eq('booking_code', canonicalId)
        .limit(1);

      if (!codeErr && Array.isArray(byCode) && byCode.length > 0) {
        const res = await updateMatchedRow(
          'booking_code',
          canonicalId,
          byCode[0] as Record<string, unknown>
        );
        if (res.error) {
          return {
            booking: null,
            operation: 'failed',
            error: `Failed to update booking (${canonicalId}) in Supabase: ${res.error.message}`,
            httpStatus: 502,
          };
        }
        return { booking: res.data, operation: 'updated', error: null, httpStatus: 200 };
      }

      // C. Match by `booking_id`
      const { data: byBookingId, error: idErr } = await client
        .from('bookings')
        .select('*')
        .eq('booking_id', canonicalId)
        .limit(1);

      if (!idErr && Array.isArray(byBookingId) && byBookingId.length > 0) {
        const res = await updateMatchedRow(
          'booking_id',
          canonicalId,
          byBookingId[0] as Record<string, unknown>
        );
        if (res.error) {
          return {
            booking: null,
            operation: 'failed',
            error: `Failed to update booking (${canonicalId}) in Supabase: ${res.error.message}`,
            httpStatus: 502,
          };
        }
        return { booking: res.data, operation: 'updated', error: null, httpStatus: 200 };
      }
    }

    // D. Insert new row (Customer App schema first, then legacy schema fallback)
    const primaryInsert = filterToAllowedColumns(input.insertCustomerAppRow || safeFields);
    const { data: ins1, error: ins1Err } = await client
      .from('bookings')
      .insert([primaryInsert])
      .select('*')
      .limit(1);

    if (!ins1Err) {
      return {
        booking: Array.isArray(ins1) && ins1.length > 0 ? (ins1[0] as Record<string, unknown>) : primaryInsert,
        operation: 'inserted',
        error: null,
        httpStatus: 201,
      };
    }

    if (input.insertLegacyRow) {
      const fallbackInsert = filterToAllowedColumns(input.insertLegacyRow);
      const { data: ins2, error: ins2Err } = await client
        .from('bookings')
        .insert([fallbackInsert])
        .select('*')
        .limit(1);

      if (!ins2Err) {
        return {
          booking: Array.isArray(ins2) && ins2.length > 0 ? (ins2[0] as Record<string, unknown>) : fallbackInsert,
          operation: 'inserted',
          error: null,
          httpStatus: 201,
        };
      }

      return {
        booking: null,
        operation: 'failed',
        error: `Failed to insert booking into Supabase: ${ins2Err.message}`,
        httpStatus: 502,
      };
    }

    return {
      booking: null,
      operation: 'failed',
      error: `Failed to insert booking into Supabase: ${ins1Err.message}`,
      httpStatus: 502,
    };
  } catch (err) {
    return {
      booking: null,
      operation: 'failed',
      error: err instanceof Error ? err.message : 'Supabase write failed.',
      httpStatus: 502,
    };
  }
}

export async function deleteBookingAdmin(identifier: string): Promise<{
  deleted: boolean;
  error: string | null;
  httpStatus: number;
}> {
  const resolved = getServerSupabaseAdmin();
  if (!resolved.client) {
    return {
      deleted: false,
      error: resolved.error || 'Supabase Admin client is not configured.',
      httpStatus: 503,
    };
  }

  const trimmed = String(identifier || '').trim();
  if (!trimmed) {
    return { deleted: false, error: 'Booking identifier is required.', httpStatus: 400 };
  }

  try {
    // Try booking_code, then booking_id, then primary key id
    const tryColumns: Array<'booking_code' | 'booking_id' | 'id'> = [
      'booking_code',
      'booking_id',
      'id',
    ];
    let lastError: string | null = null;
    for (const col of tryColumns) {
      const { data, error } = await resolved.client
        .from('bookings')
        .delete()
        .eq(col, trimmed)
        .select('*');
      if (!error && Array.isArray(data) && data.length > 0) {
        return { deleted: true, error: null, httpStatus: 200 };
      }
      if (error && !/column .* does not exist|invalid input syntax/i.test(error.message)) {
        lastError = error.message;
      }
    }

    if (lastError) {
      return {
        deleted: false,
        error: `Failed to delete booking in Supabase: ${lastError}`,
        httpStatus: 502,
      };
    }

    return { deleted: true, error: null, httpStatus: 200 };
  } catch (err) {
    return {
      deleted: false,
      error: err instanceof Error ? err.message : 'Supabase delete failed.',
      httpStatus: 502,
    };
  }
}

export async function clearAllBookingsAdmin(): Promise<{
  deletedCount: number;
  error: string | null;
  httpStatus: number;
}> {
  const resolved = getServerSupabaseAdmin();
  if (!resolved.client) {
    return {
      deletedCount: 0,
      error: resolved.error || 'Supabase Admin client is not configured.',
      httpStatus: 503,
    };
  }

  try {
    const { data: rows, error: fetchErr } = await resolved.client
      .from('bookings')
      .select('id, booking_code, booking_id');

    if (fetchErr) {
      // Fallback select('*') if one of the columns doesn't exist
      const fallback = await resolved.client.from('bookings').select('*');
      if (fallback.error) {
        return {
          deletedCount: 0,
          error: `Failed to read bookings before clearing: ${fallback.error.message}`,
          httpStatus: 502,
        };
      }
      const list = Array.isArray(fallback.data) ? (fallback.data as Record<string, unknown>[]) : [];
      for (const r of list) {
        if (r.id !== undefined && r.id !== null) {
          await resolved.client.from('bookings').delete().eq('id', r.id);
        } else if (r.booking_code) {
          await resolved.client.from('bookings').delete().eq('booking_code', String(r.booking_code));
        } else if (r.booking_id) {
          await resolved.client.from('bookings').delete().eq('booking_id', String(r.booking_id));
        }
      }
      return { deletedCount: list.length, error: null, httpStatus: 200 };
    }

    const list = Array.isArray(rows) ? (rows as Record<string, unknown>[]) : [];
    for (const r of list) {
      if (r.id !== undefined && r.id !== null) {
        await resolved.client.from('bookings').delete().eq('id', r.id);
      } else if (r.booking_code) {
        await resolved.client.from('bookings').delete().eq('booking_code', String(r.booking_code));
      } else if (r.booking_id) {
        await resolved.client.from('bookings').delete().eq('booking_id', String(r.booking_id));
      }
    }
    return { deletedCount: list.length, error: null, httpStatus: 200 };
  } catch (err) {
    return {
      deletedCount: 0,
      error: err instanceof Error ? err.message : 'Failed to clear bookings in Supabase.',
      httpStatus: 502,
    };
  }
}
