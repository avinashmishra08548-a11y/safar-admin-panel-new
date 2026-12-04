// Supabase Edge Function: create-whatsapp-templates
// Deploy with: supabase functions deploy create-whatsapp-templates --no-verify-jwt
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
      {
        type: 'BODY',
        add_security_recommendation: true,
      },
      {
        type: 'FOOTER',
        code_expiration_minutes: 10,
      },
      {
        type: 'BUTTONS',
        buttons: [
          {
            type: 'OTP',
            otp_type: 'COPY_CODE',
            text: 'Copy OTP',
          },
        ],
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
        text: 'Hello {{1}}, your SafarIndiaCabs booking {{2}} is CONFIRMED!\n\nTrip Type: {{3}}\nPickup: {{4}}\nDrop: {{5}}\nPickup Date & Time: {{6}}\nCab Category: {{7}}\nTotal Fare: Rs. {{8}}\nAdvance Paid: Rs. {{9}}\nBalance Payable to Driver: Rs. {{10}}\n\nDriver details will be shared shortly before pickup. Helpline: +91 9570571516.',
        example: {
          body_text: [
            [
              'Rahul Sharma',
              'SIC2625',
              'Round Trip Outstation',
              'Connaught Place, New Delhi',
              'Jaipur, Rajasthan',
              '15 Dec 2026, 07:00 AM',
              'Sedan (Dzire/Etios)',
              '6800',
              '1360',
              '5440',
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
        text: 'NEW BOOKING ALERT ({{1}})\n\nCustomer: {{2}}\nPhone: {{3}}\nTrip Type: {{4}}\nPickup: {{5}}\nDrop: {{6}}\nPickup Time: {{7}}\nVehicle: {{8}}\nTotal Fare: Rs. {{9}}\nAdvance Paid: Rs. {{10}}\n\nPlease assign a driver from SafarIndiaCabs Admin Panel.',
        example: {
          body_text: [
            [
              'SIC2625',
              'Rahul Sharma',
              '+91 9876543210',
              'Round Trip Outstation',
              'Connaught Place, New Delhi',
              'Jaipur, Rajasthan',
              '15 Dec 2026, 07:00 AM',
              'Sedan',
              '6800',
              '1360',
            ],
          ],
        },
      },
    ],
  },

  // 4. driver_assigned_customer (UTILITY - 7 body params: customer_name, booking_code, driver_name, driver_phone, vehicle_model, vehicle_number, pickup_datetime)
  {
    name: 'driver_assigned_customer',
    language: 'en',
    category: 'UTILITY',
    components: [
      {
        type: 'BODY',
        text: 'Hello {{1}}, driver and cab details have been assigned for your SafarIndiaCabs booking {{2}}.\n\nDriver Name: {{3}}\nDriver Phone: {{4}}\nVehicle Model: {{5}}\nVehicle Number: {{6}}\nPickup Date & Time: {{7}}\n\nWishing you a safe and comfortable journey with SafarIndiaCabs!',
        example: {
          body_text: [
            [
              'Rahul Sharma',
              'SIC2625',
              'Vikram Singh',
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

  // 5. driver_pickup_alert (UTILITY - 8 body params: booking_code, customer_name, customer_phone, pickup, drop, pickup_datetime, vehicle_number, balance_due)
  {
    name: 'driver_pickup_alert',
    language: 'en',
    category: 'UTILITY',
    components: [
      {
        type: 'BODY',
        text: 'SAFARINDIACABS PICKUP DUTY ALERT\n\nBooking Code: {{1}}\nCustomer Name: {{2}}\nCustomer Phone: {{3}}\nPickup Location: {{4}}\nDrop Location: {{5}}\nPickup Date & Time: {{6}}\nAssigned Vehicle: {{7}}\nBalance to Collect from Customer: Rs. {{8}}\n\nPlease reach pickup location 15 minutes early.',
        example: {
          body_text: [
            [
              'SIC2625',
              'Rahul Sharma',
              '9876543210',
              'Connaught Place, New Delhi',
              'Jaipur, Rajasthan',
              '15 Dec 2026, 07:00 AM',
              'RJ14 XX 1234',
              '5440',
            ],
          ],
        },
      },
    ],
  },

  // 6. abandoned_search_reminder (MARKETING - 4 body params: customer_name, pickup, drop, estimated_fare)
  {
    name: 'abandoned_search_reminder',
    language: 'en',
    category: 'MARKETING',
    components: [
      {
        type: 'BODY',
        text: 'Hello {{1}}, still planning your cab trip from {{2}} to {{3}}? Book your clean, verified AC cab with SafarIndiaCabs starting at just Rs. {{4}} with flat Rs. 200 discount! Reply to this message or visit safarindiacabs.com to confirm your ride.',
        example: {
          body_text: [
            [
              'Rahul Sharma',
              'New Delhi',
              'Agra',
              '2899',
            ],
          ],
        },
      },
    ],
  },
];

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const accessToken = Deno.env.get('WHATSAPP_ACCESS_TOKEN') || '';
    const wabaId = Deno.env.get('WHATSAPP_WABA_ID') || '';
    const graphVersion = Deno.env.get('WHATSAPP_GRAPH_VERSION') || 'v21.0';

    if (!accessToken || !wabaId) {
      return new Response(
        JSON.stringify({
          success: false,
          error:
            'Missing WHATSAPP_ACCESS_TOKEN or WHATSAPP_WABA_ID in Supabase Edge Function Secrets.',
        }),
        {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    const endpoint = `https://graph.facebook.com/${graphVersion}/${wabaId}/message_templates`;
    const results: Array<{
      template_name: string;
      category: string;
      http_status: number;
      ok: boolean;
      response: unknown;
    }> = [];

    for (const tpl of SAFAR_WHATSAPP_TEMPLATES) {
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(tpl),
        });

        const data = await res.json();
        results.push({
          template_name: tpl.name,
          category: tpl.category,
          http_status: res.status,
          ok: res.ok,
          response: data,
        });
      } catch (err) {
        results.push({
          template_name: tpl.name,
          category: tpl.category,
          http_status: 500,
          ok: false,
          response: {
            error: err instanceof Error ? err.message : String(err),
          },
        });
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        waba_id: wabaId,
        graph_version: graphVersion,
        synced_at: new Date().toISOString(),
        templates: results,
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
