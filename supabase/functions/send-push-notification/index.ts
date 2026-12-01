// Supabase Edge Function: send-push-notification
// Triggered via Supabase Database Webhook on INSERT into public.tc_notifications.
// Sends background FCM push notifications to Android devices without exposing
// Firebase Service Account credentials in client-side code.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface NotificationRecord {
  id: string;
  recipient_id: string;
  title: string;
  body: string;
  type: string;
  entity_type: string;
  entity_id: string | null;
}

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function getFirebaseAccessToken(serviceAccount: {
  client_email: string;
  private_key: string;
  token_uri?: string;
}): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: serviceAccount.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: serviceAccount.token_uri || 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    })
  );

  const signingInput = `${header}.${claim}`;
  const pemBody = serviceAccount.private_key
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const binaryDer = Uint8Array.from(atob(pemBody), (c) => c.charCodeAt(0));

  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    binaryDer,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    new TextEncoder().encode(signingInput)
  );

  const jwt = `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;

  const tokenRes = await fetch(
    serviceAccount.token_uri || 'https://oauth2.googleapis.com/token',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: jwt,
      }),
    }
  );

  const tokenData = await tokenRes.json();
  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(`OAuth token error: ${JSON.stringify(tokenData)}`);
  }
  return tokenData.access_token;
}

Deno.serve(async (req) => {
  try {
    const webhookSecret = Deno.env.get('TC_WEBHOOK_SECRET');
    if (webhookSecret && req.headers.get('x-webhook-secret') !== webhookSecret) {
      return new Response('Unauthorized', { status: 401 });
    }

    const payload = await req.json();
    const record: NotificationRecord | undefined = payload?.record;
    if (!record || !record.recipient_id) {
      return new Response(JSON.stringify({ skipped: true }), { status: 200 });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const firebaseJsonRaw = Deno.env.get('FIREBASE_SERVICE_ACCOUNT_JSON');

    if (!firebaseJsonRaw) {
      return new Response(
        JSON.stringify({ skipped: true, reason: 'FIREBASE_SERVICE_ACCOUNT_JSON not configured' }),
        { status: 200 }
      );
    }

    const serviceAccount = JSON.parse(firebaseJsonRaw);
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

    const { data: tokens, error } = await supabaseAdmin
      .from('tc_push_tokens')
      .select('id, platform, token')
      .eq('user_id', record.recipient_id);

    if (error || !tokens || tokens.length === 0) {
      return new Response(JSON.stringify({ sent: 0 }), { status: 200 });
    }

    const fcmTokens = tokens.filter((t) => t.platform === 'android_fcm');
    if (fcmTokens.length === 0) {
      return new Response(JSON.stringify({ sent: 0 }), { status: 200 });
    }

    const accessToken = await getFirebaseAccessToken(serviceAccount);
    const fcmEndpoint = `https://fcm.googleapis.com/v1/projects/${serviceAccount.project_id}/messages:send`;

    const deepLinkRoute =
      record.entity_type === 'conversation'
        ? `/task-connect?tab=messenger&id=${record.entity_id || ''}`
        : record.entity_type === 'connection'
        ? `/task-connect?tab=connections`
        : `/task-connect?tab=notifications&entity=${record.entity_type}&id=${record.entity_id || ''}`;

    let sent = 0;
    for (const row of fcmTokens) {
      const fcmRes = await fetch(fcmEndpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            token: row.token,
            notification: {
              title: record.title,
              body: record.body,
            },
            data: {
              notificationId: record.id,
              type: record.type,
              entityType: record.entity_type,
              entityId: record.entity_id || '',
              route: deepLinkRoute,
            },
            android: {
              priority: 'HIGH',
              notification: {
                channel_id: 'task_connect_alerts',
                tag: `${record.type}_${record.entity_id || record.id}`,
              },
            },
          },
        }),
      });

      if (fcmRes.ok) {
        sent += 1;
      } else {
        const errBody = await fcmRes.text();
        // Clean up unregistered / invalid FCM tokens automatically
        if (fcmRes.status === 404 || errBody.includes('UNREGISTERED')) {
          await supabaseAdmin.from('tc_push_tokens').delete().eq('id', row.id);
        }
      }
    }

    return new Response(JSON.stringify({ sent }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), { status: 500 });
  }
});
