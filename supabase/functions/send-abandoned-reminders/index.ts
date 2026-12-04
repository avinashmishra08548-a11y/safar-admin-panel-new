// Supabase Edge Function: send-abandoned-reminders
// Deploy with: supabase functions deploy send-abandoned-reminders --no-verify-jwt
// Required Secrets: WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_WABA_ID, WHATSAPP_GRAPH_VERSION, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

declare const Deno: {
  env: { get(key: string): string | undefined };
  serve(handler: (req: Request) => Promise<Response> | Response): void;
};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function formatWhatsAppRecipient(rawPhone: string): string {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.length === 10) {
    return `91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return `91${digits.slice(1)}`;
  }
  return digits;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const accessToken = Deno.env.get('WHATSAPP_ACCESS_TOKEN') || '';
    const phoneNumberId = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID') || '';
    const graphVersion = Deno.env.get('WHATSAPP_GRAPH_VERSION') || 'v21.0';
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const supabaseKey =
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ||
      Deno.env.get('SUPABASE_ANON_KEY') ||
      '';

    if (!accessToken || !phoneNumberId) {
      return new Response(
        JSON.stringify({
          success: false,
          error:
            'Missing WHATSAPP_ACCESS_TOKEN or WHATSAPP_PHONE_NUMBER_ID in Supabase Secrets.',
        }),
        {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    const supabase =
      supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;

    let bodyPayload: Record<string, unknown> = {};
    try {
      bodyPayload = await req.json();
    } catch {
      bodyPayload = {};
    }

    const endpoint = `https://graph.facebook.com/${graphVersion}/${phoneNumberId}/messages`;

    // Mode A: Single lead triggered manually from Admin Panel ("Send WhatsApp Offer")
    if (bodyPayload.lead_id || bodyPayload.customer_phone) {
      const leadId = bodyPayload.lead_id;
      const customerName = String(
        bodyPayload.customer_name || 'Traveller'
      ).trim();
      const customerPhone = String(bodyPayload.customer_phone || '').trim();
      const pickup = String(bodyPayload.pickup || 'Pickup City').trim();
      const drop = String(bodyPayload.drop || 'Destination').trim();
      const estimatedFare = String(bodyPayload.estimated_fare ?? '2499');

      const waRes = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: formatWhatsAppRecipient(customerPhone),
          type: 'template',
          template: {
            name: 'abandoned_search_reminder',
            language: { code: 'en' },
            components: [
              {
                type: 'body',
                parameters: [
                  { type: 'text', text: customerName },
                  { type: 'text', text: pickup },
                  { type: 'text', text: drop },
                  { type: 'text', text: estimatedFare },
                ],
              },
            ],
          },
        }),
      });

      const waData = await waRes.json();

      if (supabase && leadId) {
        await supabase
          .from('ride_searches')
          .update({ status: 'REMINDED' })
          .eq('id', leadId);
      }

      return new Response(
        JSON.stringify({
          success: waRes.ok,
          mode: 'single_lead',
          lead_id: leadId,
          http_status: waRes.status,
          response: waData,
        }),
        {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    // Mode B: Automated Cron / Batch mode — query `ride_searches` where status = 'SEARCHED' and created_at <= 15 minutes ago
    if (!supabase) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Supabase client could not be initialized for batch cron.',
        }),
        {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    const cutoffIso = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const { data: leads, error: fetchErr } = await supabase
      .from('ride_searches')
      .select('*')
      .eq('status', 'SEARCHED')
      .lte('created_at', cutoffIso)
      .order('created_at', { ascending: false })
      .limit(50);

    if (fetchErr) {
      return new Response(
        JSON.stringify({
          success: false,
          error: fetchErr.message,
        }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    const processed: Array<Record<string, unknown>> = [];

    for (const row of leads || []) {
      const leadId = row.id;
      const customerName = String(
        row.customer_name || row.name || 'Traveller'
      ).trim();
      const customerPhone = String(
        row.customer_phone || row.phone || row.mobile || ''
      ).trim();
      const pickup = String(
        row.pickup || row.pickup_location || row.pickup_city || 'Origin'
      ).trim();
      const drop = String(
        row.drop || row.drop_location || row.drop_city || 'Destination'
      ).trim();
      const estimatedFare = String(
        row.estimated_fare || row.total_fare || row.fare || '2499'
      );

      if (!customerPhone) continue;

      const waRes = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: formatWhatsAppRecipient(customerPhone),
          type: 'template',
          template: {
            name: 'abandoned_search_reminder',
            language: { code: 'en' },
            components: [
              {
                type: 'body',
                parameters: [
                  { type: 'text', text: customerName },
                  { type: 'text', text: pickup },
                  { type: 'text', text: drop },
                  { type: 'text', text: estimatedFare },
                ],
              },
            ],
          },
        }),
      });

      const waData = await waRes.json();

      if (waRes.ok && leadId) {
        await supabase
          .from('ride_searches')
          .update({ status: 'REMINDED' })
          .eq('id', leadId);
      }

      processed.push({
        id: leadId,
        customer_phone: customerPhone,
        ok: waRes.ok,
        http_status: waRes.status,
        response: waData,
      });
    }

    return new Response(
      JSON.stringify({
        success: true,
        mode: 'cron_batch_15m',
        cutoff_iso: cutoffIso,
        processed_count: processed.length,
        results: processed,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err instanceof Error ? err.message : String(err),
      }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }
});
