// Supabase Edge Function: send-push-notification
// Triggered via Supabase Database Webhook on INSERT into public.tc_notifications.
// Verifies webhook secret, re-validates database records & connection authorization,
// deduplicates webhook retries, enforces user preview privacy preferences, and delivers
// Android background/closed-app notifications via Firebase Cloud Messaging HTTP v1 API.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface DbNotificationRow {
  id: string;
  recipient_id: string;
  actor_id: string | null;
  type: string;
  title: string;
  body: string;
  entity_type: string;
  entity_id: string | null;
  push_dispatched_at: string | null;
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
    throw new Error(`Firebase OAuth error (${tokenRes.status})`);
  }
  return tokenData.access_token;
}

function isPermanentTokenError(status: number, errBody: string): boolean {
  if (status === 404 || status === 410) return true;
  return (
    errBody.includes('UNREGISTERED') ||
    errBody.includes('SENDER_ID_MISMATCH') ||
    errBody.includes('INVALID_ARGUMENT') ||
    errBody.includes('registration-token-not-registered')
  );
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  try {
    // 1. Fail-closed webhook authentication (never accept unauthenticated invocations)
    const webhookSecret = Deno.env.get('TC_WEBHOOK_SECRET');
    if (!webhookSecret) {
      return new Response(
        JSON.stringify({ error: 'TC_WEBHOOK_SECRET is not configured' }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const providedSecret = req.headers.get('x-webhook-secret');
    if (providedSecret !== webhookSecret) {
      return new Response('Unauthorized', { status: 401 });
    }

    const payload = await req.json();
    const webhookRecordId = payload?.record?.id as string | undefined;
    if (!webhookRecordId) {
      return new Response(JSON.stringify({ skipped: true, reason: 'missing_record_id' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const firebaseJsonRaw = Deno.env.get('FIREBASE_SERVICE_ACCOUNT_JSON');

    if (!firebaseJsonRaw) {
      return new Response(
        JSON.stringify({ skipped: true, reason: 'FIREBASE_SERVICE_ACCOUNT_JSON_not_configured' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

    // 2. Atomically claim dispatch slot from DB (prevents duplicate pushes on retries)
    const { data: claimed, error: claimError } = await supabaseAdmin
      .from('tc_notifications')
      .update({
        push_dispatched_at: new Date().toISOString(),
        push_status: 'sending',
      })
      .eq('id', webhookRecordId)
      .is('push_dispatched_at', null)
      .select(
        'id, recipient_id, actor_id, type, title, body, entity_type, entity_id, push_dispatched_at'
      )
      .maybeSingle();

    if (claimError) {
      throw claimError;
    }

    const record = claimed as DbNotificationRow | null;
    if (!record || !record.recipient_id) {
      return new Response(
        JSON.stringify({ skipped: true, reason: 'not_found_or_already_dispatched' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Never send a notification to the sender of an action
    if (record.actor_id && record.actor_id === record.recipient_id) {
      await supabaseAdmin
        .from('tc_notifications')
        .update({ push_status: 'skipped' })
        .eq('id', record.id);
      return new Response(
        JSON.stringify({ skipped: true, reason: 'self_notification_blocked' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 3. Re-verify recipient notification preferences
    const { data: prefs } = await supabaseAdmin
      .from('tc_notification_preferences')
      .select('push_enabled, show_message_preview')
      .eq('user_id', record.recipient_id)
      .maybeSingle();

    const pushEnabled = prefs?.push_enabled ?? true;
    const showPreview = prefs?.show_message_preview ?? true;

    if (!pushEnabled) {
      await supabaseAdmin
        .from('tc_notifications')
        .update({ push_status: 'skipped' })
        .eq('id', record.id);
      return new Response(JSON.stringify({ skipped: true, reason: 'user_disabled_push' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // 4. Verify conversation membership & active accepted connection for chat notifications
    let pushTitle = record.title;
    let pushBody = showPreview ? record.body : 'Sent you a new message';

    if (record.entity_type === 'conversation' && record.entity_id) {
      const { data: conv } = await supabaseAdmin
        .from('tc_conversations')
        .select('id, participant_a, participant_b')
        .eq('id', record.entity_id)
        .maybeSingle();

      if (
        !conv ||
        (conv.participant_a !== record.recipient_id && conv.participant_b !== record.recipient_id)
      ) {
        await supabaseAdmin
          .from('tc_notifications')
          .update({ push_status: 'skipped' })
          .eq('id', record.id);
        return new Response(
          JSON.stringify({ skipped: true, reason: 'unauthorized_conversation' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const expectedSender =
        conv.participant_a === record.recipient_id ? conv.participant_b : conv.participant_a;

      if (record.actor_id && record.actor_id !== expectedSender) {
        await supabaseAdmin
          .from('tc_notifications')
          .update({ push_status: 'skipped' })
          .eq('id', record.id);
        return new Response(JSON.stringify({ skipped: true, reason: 'sender_mismatch' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const [u1, u2] =
        record.recipient_id < expectedSender
          ? [record.recipient_id, expectedSender]
          : [expectedSender, record.recipient_id];

      const { data: conn } = await supabaseAdmin
        .from('tc_connections')
        .select('id, status')
        .eq('status', 'accepted')
        .or(
          `and(requester_id.eq.${u1},receiver_id.eq.${u2}),and(requester_id.eq.${u2},receiver_id.eq.${u1})`
        )
        .limit(1)
        .maybeSingle();

      if (!conn) {
        await supabaseAdmin
          .from('tc_notifications')
          .update({ push_status: 'skipped' })
          .eq('id', record.id);
        return new Response(JSON.stringify({ skipped: true, reason: 'not_connected' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const { data: senderProfile } = await supabaseAdmin
        .from('profiles')
        .select('display_name')
        .eq('id', expectedSender)
        .maybeSingle();

      const senderName = (senderProfile?.display_name || '').trim() || 'Friend';
      pushTitle = `New message from ${senderName}`;
      if (!showPreview) {
        pushBody = 'Sent you a new message';
      }
    }

    // 5. Fetch active Android FCM tokens for the verified recipient
    const { data: tokens, error: tokensErr } = await supabaseAdmin
      .from('tc_push_tokens')
      .select('id, platform, token')
      .eq('user_id', record.recipient_id)
      .eq('platform', 'android_fcm')
      .eq('is_active', true);

    if (tokensErr || !tokens || tokens.length === 0) {
      await supabaseAdmin
        .from('tc_notifications')
        .update({ push_status: 'skipped' })
        .eq('id', record.id);
      return new Response(JSON.stringify({ sent: 0, reason: 'no_active_tokens' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const serviceAccount = JSON.parse(firebaseJsonRaw);
    const accessToken = await getFirebaseAccessToken(serviceAccount);
    const fcmEndpoint = `https://fcm.googleapis.com/v1/projects/${serviceAccount.project_id}/messages:send`;

    const deepLinkRoute =
      record.entity_type === 'conversation'
        ? `/task-connect?tab=messenger&id=${record.entity_id || ''}`
        : record.entity_type === 'connection'
        ? `/task-connect?tab=connections`
        : record.entity_type === 'assignment'
        ? record.type === 'task_assigned' || record.type === 'task_updated'
          ? `/task-connect?tab=assigned_to_me`
          : `/task-connect?tab=assigned_by_me`
        : `/task-connect?tab=notifications&entity=${record.entity_type}&id=${record.entity_id || ''}`;

    let sent = 0;
    let removedInvalid = 0;

    for (const row of tokens) {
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
              title: pushTitle,
              body: pushBody,
            },
            data: {
              notificationId: record.id,
              type: record.type,
              entityType: record.entity_type,
              entityId: record.entity_id || '',
              conversationId: record.entity_type === 'conversation' ? record.entity_id || '' : '',
              route: deepLinkRoute,
              title: pushTitle,
              body: pushBody,
            },
            android: {
              priority: 'HIGH',
              notification: {
                channel_id: 'task_connect_alerts',
                tag: `tc_${record.type}_${record.entity_id || record.id}`,
                sound: 'default',
                visibility: 'PRIVATE',
                event_time: new Date().toISOString(),
                click_action: 'OPEN_TASK_CONNECT',
              },
            },
          },
        }),
      });

      if (fcmRes.ok) {
        sent += 1;
      } else {
        const errBody = await fcmRes.text();
        if (isPermanentTokenError(fcmRes.status, errBody)) {
          await supabaseAdmin.from('tc_push_tokens').delete().eq('id', row.id);
          removedInvalid += 1;
        }
      }
    }

    await supabaseAdmin
      .from('tc_notifications')
      .update({ push_status: sent > 0 ? 'sent' : 'failed' })
      .eq('id', record.id);

    return new Response(JSON.stringify({ sent, removedInvalid }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Push dispatch error' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
});
