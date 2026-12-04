// Supabase Edge Function: notify-driver-assigned
// Deploy with: supabase functions deploy notify-driver-assigned --no-verify-jwt
// Required Secrets: WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_WABA_ID, WHATSAPP_GRAPH_VERSION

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

async function sendMetaTemplateMessage(options: {
  endpoint: string;
  accessToken: string;
  to: string;
  templateName: string;
  languageCode: string;
  bodyParams: string[];
}) {
  const payload = {
    messaging_product: 'whatsapp',
    to: formatWhatsAppRecipient(options.to),
    type: 'template',
    template: {
      name: options.templateName,
      language: { code: options.languageCode },
      components: [
        {
          type: 'body',
          parameters: options.bodyParams.map((val) => ({
            type: 'text',
            text: String(val ?? '-'),
          })),
        },
      ],
    },
  };

  const res = await fetch(options.endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${options.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json();
  return {
    http_status: res.status,
    ok: res.ok,
    to: payload.to,
    template: options.templateName,
    response: data,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const accessToken = Deno.env.get('WHATSAPP_ACCESS_TOKEN') || '';
    const phoneNumberId = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID') || '';
    const graphVersion = Deno.env.get('WHATSAPP_GRAPH_VERSION') || 'v21.0';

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

    const body = await req.json();
    const {
      booking_code,
      customer_name,
      customer_phone,
      driver_name,
      driver_phone,
      vehicle_model,
      vehicle_number,
      pickup,
      drop,
      pickup_datetime,
      balance_due,
    } = body;

    const endpoint = `https://graph.facebook.com/${graphVersion}/${phoneNumberId}/messages`;

    // 1. Send `driver_assigned_customer` (en) to Customer:
    // {{1}} customer_name, {{2}} booking_code, {{3}} driver_name, {{4}} driver_phone,
    // {{5}} vehicle_model, {{6}} vehicle_number, {{7}} pickup_datetime
    const customerNotification = await sendMetaTemplateMessage({
      endpoint,
      accessToken,
      to: String(customer_phone || ''),
      templateName: 'driver_assigned_customer',
      languageCode: 'en',
      bodyParams: [
        String(customer_name || 'Valued Customer'),
        String(booking_code || 'SIC2625'),
        String(driver_name || 'Assigned Chauffeur'),
        String(driver_phone || ''),
        String(vehicle_model || 'AC Cab'),
        String(vehicle_number || ''),
        String(pickup_datetime || ''),
      ],
    });

    // 2. Send `driver_pickup_alert` (en) to Driver:
    // {{1}} booking_code, {{2}} customer_name, {{3}} customer_phone, {{4}} pickup,
    // {{5}} drop, {{6}} pickup_datetime, {{7}} vehicle_number, {{8}} balance_due
    const driverNotification = await sendMetaTemplateMessage({
      endpoint,
      accessToken,
      to: String(driver_phone || ''),
      templateName: 'driver_pickup_alert',
      languageCode: 'en',
      bodyParams: [
        String(booking_code || 'SIC2625'),
        String(customer_name || 'Valued Customer'),
        String(customer_phone || ''),
        String(pickup || ''),
        String(drop || ''),
        String(pickup_datetime || ''),
        String(vehicle_number || ''),
        String(balance_due ?? '0'),
      ],
    });

    return new Response(
      JSON.stringify({
        success: customerNotification.ok && driverNotification.ok,
        booking_code,
        customer_whatsapp: customerNotification,
        driver_whatsapp: driverNotification,
        dispatched_at: new Date().toISOString(),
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
