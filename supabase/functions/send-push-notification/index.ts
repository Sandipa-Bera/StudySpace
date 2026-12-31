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

function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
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
    .replace(/\\n/g, '')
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
    // 1. Fail-closed webhook authentication (required because JWT gateway verification is disabled for Database Webhooks)
    const webhookSecret = Deno.env.get('TC_WEBHOOK_SECRET');
    if (!webhookSecret) {
      return new Response(
        JSON.stringify({ error: 'TC_WEBHOOK_SECRET is not configured' }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const providedSecret = req.headers.get('x-webhook-secret') ?? '';
    if (!providedSecret || !constantTimeEqual(providedSecret, webhookSecret)) {
      return new Response('Unauthorized', { status: 401 });
    }

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return new Response(JSON.stringify({ skipped: true, reason: 'invalid_json_body' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const payload = (Array.isArray(rawBody) ? rawBody[0] : rawBody) as Record<string, unknown> | null;

    if (typeof payload?.type === 'string' && payload.type !== 'INSERT') {
      return new Response(JSON.stringify({ skipped: true, reason: 'non_insert_event' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (typeof payload?.table === 'string' && payload.table !== 'tc_notifications') {
      return new Response(JSON.stringify({ skipped: true, reason: 'unexpected_table' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Standard Supabase Database Webhooks send { type, table, schema, record: { id, ... }, old_record }
    const nestedData = payload?.data as Record<string, unknown> | undefined;
    const recordObj =
      (payload?.record as Record<string, unknown> | undefined) ??
      (nestedData?.record as Record<string, unknown> | undefined) ??
      payload;
    const webhookRecordId =
      (typeof recordObj?.id === 'string' && recordObj.id.trim()) ||
      (typeof payload?.notificationId === 'string' && payload.notificationId.trim()) ||
      undefined;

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

    // 4. Verify connection authorization & enrich payloads by notification category
    let pushTitle = record.title;
    let pushBody = record.body;
    let channelId = 'task_connect_alerts';
    let pushCategory = 'general';
    let deepLinkRoute = `/task-connect?tab=notifications&entity=${record.entity_type}&id=${record.entity_id || ''}`;

    const areAcceptedFriends = async (userA: string, userB: string): Promise<boolean> => {
      const [u1, u2] = userA < userB ? [userA, userB] : [userB, userA];
      const { data: conn } = await supabaseAdmin
        .from('tc_connections')
        .select('id, status')
        .eq('status', 'accepted')
        .or(
          `and(requester_id.eq.${u1},receiver_id.eq.${u2}),and(requester_id.eq.${u2},receiver_id.eq.${u1})`
        )
        .limit(1)
        .maybeSingle();
      return Boolean(conn);
    };

    const getDisplayName = async (uid: string | null): Promise<string> => {
      if (!uid) return 'Friend';
      const { data } = await supabaseAdmin
        .from('profiles')
        .select('display_name')
        .eq('id', uid)
        .maybeSingle();
      return (data?.display_name || '').trim() || 'Friend';
    };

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

      if (!(await areAcceptedFriends(record.recipient_id, expectedSender))) {
        await supabaseAdmin
          .from('tc_notifications')
          .update({ push_status: 'skipped' })
          .eq('id', record.id);
        return new Response(JSON.stringify({ skipped: true, reason: 'not_connected' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const senderName = await getDisplayName(expectedSender);
      pushTitle = `New message from ${senderName}`;
      pushBody = showPreview ? record.body : 'Sent you a new message';
      channelId = 'tc_messages';
      pushCategory = 'new_message';
      deepLinkRoute = `/task-connect?tab=messenger&id=${record.entity_id}`;
    } else if (record.entity_type === 'assignment' && record.entity_id) {
      const { data: asg } = await supabaseAdmin
        .from('tc_task_assignments')
        .select('id, task_id, assigned_by, assigned_to, status, task_title, task_description')
        .eq('id', record.entity_id)
        .maybeSingle();

      if (
        !asg ||
        (asg.assigned_to !== record.recipient_id && asg.assigned_by !== record.recipient_id)
      ) {
        await supabaseAdmin
          .from('tc_notifications')
          .update({ push_status: 'skipped' })
          .eq('id', record.id);
        return new Response(JSON.stringify({ skipped: true, reason: 'unauthorized_assignment' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const peerId = asg.assigned_to === record.recipient_id ? asg.assigned_by : asg.assigned_to;
      if (!(await areAcceptedFriends(record.recipient_id, peerId))) {
        await supabaseAdmin
          .from('tc_notifications')
          .update({ push_status: 'skipped' })
          .eq('id', record.id);
        return new Response(JSON.stringify({ skipped: true, reason: 'not_connected' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const { data: taskRow } = await supabaseAdmin
        .from('tc_tasks')
        .select('title, description')
        .eq('id', asg.task_id)
        .maybeSingle();

      const actorName = await getDisplayName(record.actor_id || peerId);
      const taskTitle =
        (taskRow?.title || asg.task_title || '').trim() || 'Assigned Task';
      const taskDesc = (taskRow?.description || asg.task_description || '').trim();
      const shortDesc = taskDesc.length > 100 ? `${taskDesc.slice(0, 97)}...` : taskDesc;

      if (record.type === 'task_assigned') {
        pushTitle = `New task from ${actorName}`;
        pushBody =
          showPreview && shortDesc ? `${taskTitle} — ${shortDesc}` : taskTitle;
        channelId = 'tc_tasks';
        pushCategory = 'new_task';
      } else {
        pushTitle = `Task update from ${actorName}`;
        pushBody = showPreview ? record.body || taskTitle : `${taskTitle} updated`;
        channelId = 'tc_task_updates';
        pushCategory = 'task_update';
      }

      deepLinkRoute =
        record.recipient_id === asg.assigned_to
          ? `/task-connect?tab=assigned_to_me&id=${asg.id}`
          : `/task-connect?tab=assigned_by_me&id=${asg.id}`;
    } else if (record.entity_type === 'task' && record.entity_id) {
      const { data: shareRow } = await supabaseAdmin
        .from('tc_task_shares')
        .select('id, owner_id, shared_with_id')
        .eq('task_id', record.entity_id)
        .eq('shared_with_id', record.recipient_id)
        .maybeSingle();

      if (!shareRow || !(await areAcceptedFriends(record.recipient_id, shareRow.owner_id))) {
        await supabaseAdmin
          .from('tc_notifications')
          .update({ push_status: 'skipped' })
          .eq('id', record.id);
        return new Response(JSON.stringify({ skipped: true, reason: 'unauthorized_task_share' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const { data: taskRow } = await supabaseAdmin
        .from('tc_tasks')
        .select('title, description')
        .eq('id', record.entity_id)
        .maybeSingle();

      const ownerName = await getDisplayName(shareRow.owner_id);
      const taskTitle = (taskRow?.title || '').trim() || 'Shared Task';
      const taskDesc = (taskRow?.description || '').trim();
      const shortDesc = taskDesc.length > 100 ? `${taskDesc.slice(0, 97)}...` : taskDesc;

      pushTitle = `Task shared by ${ownerName}`;
      pushBody =
        showPreview && shortDesc ? `${taskTitle} — ${shortDesc}` : taskTitle;
      channelId = 'tc_tasks';
      pushCategory = 'new_task';
      deepLinkRoute = `/task-connect?tab=shared_tasks&section=shared_with_me&id=${record.entity_id}`;
    } else if (record.entity_type === 'connection') {
      if (record.entity_id) {
        const { data: connRow } = await supabaseAdmin
          .from('tc_connections')
          .select('id, requester_id, receiver_id, status')
          .eq('id', record.entity_id)
          .maybeSingle();

        if (
          !connRow ||
          (connRow.requester_id !== record.recipient_id && connRow.receiver_id !== record.recipient_id) ||
          connRow.status === 'cancelled' ||
          connRow.status === 'rejected'
        ) {
          await supabaseAdmin
            .from('tc_notifications')
            .update({ push_status: 'skipped' })
            .eq('id', record.id);
          return new Response(JSON.stringify({ skipped: true, reason: 'stale_connection_event' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
      }
      channelId = 'task_connect_alerts';
      pushCategory = 'connection';
      deepLinkRoute = '/task-connect?tab=connections';
    }

    // 5. Fetch active Android FCM tokens for the verified recipient
    const { data: tokens, error: tokensErr } = await supabaseAdmin
      .from('tc_push_tokens')
      .select('id, platform, token')
      .eq('user_id', record.recipient_id)
      .eq('platform', 'android_fcm')
      .eq('is_active', true);

    if (tokensErr) {
      await supabaseAdmin
        .from('tc_notifications')
        .update({ push_status: 'failed' })
        .eq('id', record.id);
      throw tokensErr;
    }

    if (!tokens || tokens.length === 0) {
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
              category: pushCategory,
              channelId,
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
                channel_id: channelId,
                // Unique per notification row so multiple messages/tasks never overwrite each other
                tag: `tc_${record.id}`,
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
