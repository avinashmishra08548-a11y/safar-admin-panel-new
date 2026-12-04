// Supabase Edge Function: whatsapp-service
// Unified handler for:
//   action: 'CREATE_TEMPLATES' | 'DRIVER_ASSIGNED' | 'ABANDONED_REMINDER'
// Deploy: supabase functions deploy whatsapp-service --no-verify-jwt

import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.7';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface MetaTemplatePayload {
  name: string;
  language: string;
  category: 'AUTHENTICATION' | 'UTILITY' | 'MARKETING';
  components: Array<Record<string, unknown>>;
}

const SAFAR_WHATSAPP_TEMPLATES: MetaTemplatePayload[] = [
  // 1. safarindiacabs_otp (AUTHENTICATION)
  {
    name: 'safarindiacabs_otp',
    language: 'en',
    category: 'AUTHENTICATION',
    components: [
      { type: 'BODY', add_security_recommendation: true },
      { type: 'FOOTER', code_expiration_minutes: 10 },
      {
        type: 'BUTTONS',
        buttons: [{ type: 'OTP', otp_type: 'COPY_CODE', text: 'Copy OTP' }],
      },
    ],
  },
  // 2. booking_confirmed_customer (UTILITY - 10 body params)
  {
    name: 'booking_confirmed_customer',
    language: 'en',
    category: 'UTILITY',
    components: [
      {
        type: 'BODY',
        text: 'Hello {{1}}, your SafarIndiaCabs booking {{2}} is CONFIRMED!\n\nTrip Type: {{3}}\nPickup: {{4}}\nDrop: {{5}}\nPickup Date & Time: {{6}}\nCab Category: {{7}}\nTotal Fare: Rs. {{8}}\nAdvance Paid: Rs. {{9}}\nBalance Payable to Driver: Rs. {{10}}\n\nDriver details will be shared prior to pickup. Helpline: +91 9570571516.',
        example: {
          body_text: [
            [
              'Rahul Sharma',
              'SIC2625',
              'Round Trip Outstation',
              'New Delhi',
              'Agra',
              '15 Dec 2026, 07:00 AM',
              'Maruti Dzire (Sedan)',
              '5950',
              '1190',
              '4760',
            ],
          ],
        },
      },
    ],
  },
  // 3. new_booking_admin (UTILITY - 10 body params)
  {
    name: 'new_booking_admin',
    language: 'en',
    category: 'UTILITY',
    components: [
      {
        type: 'BODY',
        text: 'NEW BOOKING ALERT ({{1}})\n\nCustomer: {{2}}\nPhone: {{3}}\nTrip Type: {{4}}\nPickup: {{5}}\nDrop: {{6}}\nDate & Time: {{7}}\nVehicle: {{8}}\nTotal Fare: Rs. {{9}}\nAdvance Received: Rs. {{10}}\n\nPlease assign a driver in Safarindiacabs Admin Panel.',
        example: {
          body_text: [
            [
              'SIC2625',
              'Rahul Sharma',
              '+91 9811234567',
              'Round Trip Outstation',
              'New Delhi',
              'Agra',
              '15 Dec 2026, 07:00 AM',
              'Maruti Dzire (Sedan)',
              '5950',
              '1190',
            ],
          ],
        },
      },
    ],
  },
  // 4. driver_assigned_customer (UTILITY - 7 body params)
  {
    name: 'driver_assigned_customer',
    language: 'en',
    category: 'UTILITY',
    components: [
      {
        type: 'BODY',
        text: 'Hello {{1}}, a chauffeur has been assigned for your SafarIndiaCabs booking {{2}}.\n\nDriver Name: {{3}}\nDriver Phone: {{4}}\nVehicle Model: {{5}}\nVehicle Number: {{6}}\nPickup Date & Time: {{7}}\n\nWishing you a safe and pleasant journey! Helpline: +91 9570571516.',
        example: {
          body_text: [
            [
              'Rahul Sharma',
              'SIC2625',
              'Rajesh Kumar',
              '9818944089',
              'Maruti Dzire',
              'RJ14 XX 1234',
              '15 Dec 2026, 07:00 AM',
            ],
          ],
        },
      },
    ],
  },
  // 5. driver_pickup_alert (UTILITY - 8 body params)
  {
    name: 'driver_pickup_alert',
    language: 'en',
    category: 'UTILITY',
    components: [
      {
        type: 'BODY',
        text: 'SAFARINDIACABS PICKUP DUTY ALERT\n\nBooking ID: {{1}}\nCustomer Name: {{2}}\nCustomer Phone: {{3}}\nPickup Location: {{4}}\nDrop Location: {{5}}\nPickup Date & Time: {{6}}\nAssigned Vehicle: {{7}}\nCollect Balance from Customer: Rs. {{8}}\n\nPlease report 15 mins before pickup time.',
        example: {
          body_text: [
            [
              'SIC2625',
              'Rahul Sharma',
              '9811234567',
              'Connaught Place, New Delhi',
              'Tajganj, Agra',
              '15 Dec 2026, 07:00 AM',
              'RJ14 XX 1234',
              '4760',
            ],
          ],
        },
      },
    ],
  },
  // 6. abandoned_search_reminder (MARKETING - 4 body params)
  {
    name: 'abandoned_search_reminder',
    language: 'en',
    category: 'MARKETING',
    components: [
      {
        type: 'BODY',
        text: 'Hello {{1}}, still planning your cab trip from {{2}} to {{3}}?\n\nBook your clean AC cab with SafarIndiaCabs at a special all-inclusive fare starting at Rs. {{4}} with verified chauffeurs!\n\nComplete your booking on safarindiacabs.com or call +91 9570571516.',
        example: {
          body_text: [['Rahul Sharma', 'New Delhi', 'Jaipur', '3499']],
        },
      },
    ],
  },
];

function formatWhatsAppRecipient(rawPhone: string): string {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) {
    return `91${digits.slice(1)}`;
  }
  return digits;
}

async function sendWhatsAppTemplateMessage(params: {
  endpoint: string;
  accessToken: string;
  to: string;
  templateName: string;
  languageCode: string;
  bodyVariables: string[];
}) {
  const payload = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: params.to,
    type: 'template',
    template: {
      name: params.templateName,
      language: { code: params.languageCode },
      components: [
        {
          type: 'body',
          parameters: params.bodyVariables.map((val) => ({
            type: 'text',
            text: String(val ?? '-'),
          })),
        },
      ],
    },
  };

  const response = await fetch(params.endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const json = await response.json();
  return {
    ok: response.ok,
    status: response.status,
    to: params.to,
    template: params.templateName,
    response: json,
  };
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const accessToken = Deno.env.get('WHATSAPP_ACCESS_TOKEN') || '';
    const phoneNumberId = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID') || '';
    const wabaId = Deno.env.get('WHATSAPP_WABA_ID') || '';
    const graphVersion = Deno.env.get('WHATSAPP_GRAPH_VERSION') || 'v21.0';
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const supabaseServiceKey =
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ||
      Deno.env.get('SUPABASE_ANON_KEY') ||
      '';

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || '');
    const payload = (body.payload || body || {}) as Record<string, unknown>;

    // 1. CREATE_TEMPLATES
    if (action === 'CREATE_TEMPLATES') {
      const endpoint = `https://graph.facebook.com/${graphVersion}/${wabaId}/message_templates`;
      const results: Array<Record<string, unknown>> = [];

      for (const template of SAFAR_WHATSAPP_TEMPLATES) {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(template),
        });
        const data = await res.json();
        results.push({
          template_name: template.name,
          category: template.category,
          language: template.language,
          http_status: res.status,
          ok: res.ok,
          response: data,
        });
      }

      return new Response(
        JSON.stringify({
          success: true,
          action: 'CREATE_TEMPLATES',
          waba_id: wabaId,
          graph_version: graphVersion,
          synced_at: new Date().toISOString(),
          templates: results,
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const messagesEndpoint = `https://graph.facebook.com/${graphVersion}/${phoneNumberId}/messages`;

    // 2. DRIVER_ASSIGNED
    if (action === 'DRIVER_ASSIGNED') {
      const bookingCode = String(
        payload.booking_code || payload.booking_id || 'SIC0000'
      );
      const customerName = String(payload.customer_name || 'Customer');
      const customerPhone = formatWhatsAppRecipient(
        String(payload.customer_phone || '')
      );
      const driverName = String(payload.driver_name || 'Chauffeur');
      const driverPhoneRaw = String(payload.driver_phone || '');
      const driverPhone10 =
        driverPhoneRaw.replace(/\D/g, '').slice(-10) || driverPhoneRaw;
      const driverRecipient = formatWhatsAppRecipient(driverPhoneRaw);
      const vehicleModel = String(payload.vehicle_model || 'Maruti Dzire');
      const vehicleNumber = String(payload.vehicle_number || '');
      const pickup = String(payload.pickup || payload.pickup_location || '');
      const drop = String(payload.drop || payload.drop_location || '');
      const pickupDatetime = String(payload.pickup_datetime || '');
      const balanceDue = String(
        payload.balance_due ?? payload.remaining_balance ?? '0'
      );

      const customerResult = await sendWhatsAppTemplateMessage({
        endpoint: messagesEndpoint,
        accessToken,
        to: customerPhone,
        templateName: 'driver_assigned_customer',
        languageCode: 'en',
        bodyVariables: [
          customerName,
          bookingCode,
          driverName,
          driverPhone10,
          vehicleModel,
          vehicleNumber,
          pickupDatetime,
        ],
      });

      const driverResult = await sendWhatsAppTemplateMessage({
        endpoint: messagesEndpoint,
        accessToken,
        to: driverRecipient,
        templateName: 'driver_pickup_alert',
        languageCode: 'en',
        bodyVariables: [
          bookingCode,
          customerName,
          customerPhone,
          pickup,
          drop,
          pickupDatetime,
          vehicleNumber,
          balanceDue,
        ],
      });

      return new Response(
        JSON.stringify({
          success: customerResult.ok && driverResult.ok,
          action: 'DRIVER_ASSIGNED',
          booking_code: bookingCode,
          customer_whatsapp: customerResult,
          driver_whatsapp: driverResult,
          dispatched_at: new Date().toISOString(),
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 3. ABANDONED_REMINDER
    if (action === 'ABANDONED_REMINDER') {
      const supabase = createClient(supabaseUrl, supabaseServiceKey);

      if (payload.customer_phone || payload.lead_id || payload.id) {
        const leadId = String(payload.lead_id || payload.id || '');
        const customerName = String(payload.customer_name || 'Traveller');
        const customerPhone = formatWhatsAppRecipient(
          String(payload.customer_phone || '')
        );
        const pickup = String(payload.pickup || 'New Delhi');
        const drop = String(payload.drop || 'Outstation');
        const estimatedFare = String(payload.estimated_fare ?? '2999');

        const waResult = await sendWhatsAppTemplateMessage({
          endpoint: messagesEndpoint,
          accessToken,
          to: customerPhone,
          templateName: 'abandoned_search_reminder',
          languageCode: 'en',
          bodyVariables: [customerName, pickup, drop, estimatedFare],
        });

        if (leadId && supabaseUrl && supabaseServiceKey) {
          await supabase
            .from('ride_searches')
            .update({ status: 'REMINDED' })
            .eq('id', leadId);
        }

        return new Response(
          JSON.stringify({
            success: waResult.ok,
            action: 'ABANDONED_REMINDER',
            lead_id: leadId,
            whatsapp: waResult,
            reminded_at: new Date().toISOString(),
          }),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      // Cron batch fallback for searches > 15m old
      const fifteenMinutesAgo = new Date(
        Date.now() - 15 * 60 * 1000
      ).toISOString();

      const { data: leads } = await supabase
        .from('ride_searches')
        .select('*')
        .eq('status', 'SEARCHED')
        .lte('created_at', fifteenMinutesAgo)
        .limit(50);

      const processed: Array<Record<string, unknown>> = [];
      for (const row of leads || []) {
        const customerPhone = formatWhatsAppRecipient(
          String(row.customer_phone || row.phone || '')
        );
        if (!customerPhone) continue;

        const waResult = await sendWhatsAppTemplateMessage({
          endpoint: messagesEndpoint,
          accessToken,
          to: customerPhone,
          templateName: 'abandoned_search_reminder',
          languageCode: 'en',
          bodyVariables: [
            String(row.customer_name || 'Traveller'),
            String(row.pickup || 'New Delhi'),
            String(row.drop || 'Outstation'),
            String(row.estimated_fare ?? '2999'),
          ],
        });

        if (waResult.ok && row.id) {
          await supabase
            .from('ride_searches')
            .update({ status: 'REMINDED' })
            .eq('id', row.id);
        }
        processed.push({ id: row.id, ok: waResult.ok, response: waResult.response });
      }

      return new Response(
        JSON.stringify({
          success: true,
          action: 'ABANDONED_REMINDER',
          processed_count: processed.length,
          results: processed,
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({
        success: false,
        error: `Unsupported action: ${action}`,
      }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    return new Response(
      JSON.stringify({
        success: false,
        error: error instanceof Error ? error.message : String(error),
      }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
