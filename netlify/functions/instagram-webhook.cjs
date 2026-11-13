const crypto = require('crypto');
const https = require('https');
const { readCloudDoc, writeCloudDoc } = require('./_firestore.cjs');

function httpsGetJson(urlStr) {
  return new Promise((resolve) => {
    https
      .get(urlStr, (res) => {
        let raw = '';
        res.on('data', (c) => {
          raw += c;
        });
        res.on('end', () => {
          try {
            resolve({ statusCode: res.statusCode, json: JSON.parse(raw) });
          } catch {
            resolve({ statusCode: res.statusCode, json: null });
          }
        });
      })
      .on('error', () => resolve({ statusCode: 0, json: null }));
  });
}

function verifyMetaSignature(rawBody, signatureHeader, appSecret) {
  if (!appSecret) return true;
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) return false;
  const expectedSig =
    'sha256=' +
    crypto.createHmac('sha256', appSecret).update(rawBody || '', 'utf8').digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(signatureHeader), Buffer.from(expectedSig));
  } catch {
    return false;
  }
}

async function resolveInstagramSenderProfile(senderId, creds) {
  const token =
    process.env.INSTAGRAM_ACCESS_TOKEN ||
    process.env.META_PAGE_ACCESS_TOKEN ||
    creds?.pageAccessToken ||
    creds?.accessToken ||
    '';

  if (!token || !senderId) {
    return { username: senderId, name: `Instagram User (${senderId})`, avatarUrl: '' };
  }

  const hosts = creds?.apiHost === 'graph.facebook.com'
    ? ['graph.facebook.com', 'graph.instagram.com']
    : ['graph.instagram.com', 'graph.facebook.com'];

  for (const host of hosts) {
    try {
      const res = await httpsGetJson(
        `https://${host}/v21.0/${encodeURIComponent(
          senderId
        )}?fields=name,username,profile_pic&access_token=${encodeURIComponent(token)}`
      );
      if (res.statusCode === 200 && res.json && (res.json.username || res.json.name)) {
        return {
          username: res.json.username || senderId,
          name: res.json.name || res.json.username || senderId,
          avatarUrl: res.json.profile_pic || '',
        };
      }
    } catch {}
  }

  return { username: senderId, name: `Instagram User (${senderId})`, avatarUrl: '' };
}

exports.handler = async (event) => {
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, X-Hub-Signature-256, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  };

  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: corsHeaders, body: '' };
  }

  const verifyToken = process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN || 'trufocus_ig_verify_2026';
  const query = event.queryStringParameters || {};

  // 1. META WEBHOOK VERIFICATION (GET /api/instagram/webhook?hub.mode=subscribe&hub.verify_token=...&hub.challenge=...)
  if (event.httpMethod === 'GET') {
    const mode = query['hub.mode'];
    const token = query['hub.verify_token'];
    const challenge = query['hub.challenge'];

    if (mode === 'subscribe' && token === verifyToken) {
      const nowIso = new Date().toISOString();
      try {
        const creds = (await readCloudDoc('instagram_server_credentials', 'vault')) || {};
        creds.webhookVerified = true;
        creds.webhookVerifiedAt = nowIso;
        await writeCloudDoc('instagram_server_credentials', 'vault', creds);

        const pubInt = (await readCloudDoc('instagram_integrations', 'main')) || {};
        pubInt.webhook_verified = true;
        pubInt.webhook_verified_at = nowIso;
        await writeCloudDoc('instagram_integrations', 'main', pubInt);
      } catch {}

      return {
        statusCode: 200,
        headers: { ...corsHeaders, 'Content-Type': 'text/plain' },
        body: String(challenge || 'OK'),
      };
    }

    if (query.action === 'logs') {
      const logs = (await readCloudDoc('instagram_webhook_events', 'main')) || [];
      return {
        statusCode: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          success: true,
          verify_token: verifyToken,
          events: Array.isArray(logs) ? logs.slice(0, 50) : [],
        }),
      };
    }

    return {
      statusCode: 403,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        success: false,
        error: 'Webhook verification failed: hub.verify_token mismatch.',
      }),
    };
  }

  // 2. INCOMING META INSTAGRAM WEBHOOK EVENTS (POST /api/instagram/webhook)
  if (event.httpMethod === 'POST') {
    const rawBody = event.body || '{}';
    let payload = {};
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return {
        statusCode: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ success: false, error: 'Invalid JSON webhook payload.' }),
      };
    }

    const creds = (await readCloudDoc('instagram_server_credentials', 'vault')) || {};
    const appSecret =
      process.env.INSTAGRAM_APP_SECRET ||
      process.env.META_APP_SECRET ||
      creds.appSecret ||
      '';

    const sigHeader =
      (event.headers &&
        (event.headers['x-hub-signature-256'] || event.headers['X-Hub-Signature-256'])) ||
      '';

    if (appSecret && !verifyMetaSignature(rawBody, sigHeader, appSecret)) {
      return {
        statusCode: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ success: false, error: 'Invalid X-Hub-Signature-256 header.' }),
      };
    }

    if (payload.object !== 'instagram' && payload.object !== 'page') {
      return {
        statusCode: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          success: false,
          error: `Unsupported webhook object type: ${payload.object}`,
        }),
      };
    }

    // Load current genuine cloud collections
    const existingConvsRaw = await readCloudDoc('instagram_conversations', 'main');
    const existingMsgsRaw = await readCloudDoc('instagram_messages', 'main');
    const existingLogsRaw = await readCloudDoc('instagram_webhook_events', 'main');

    const conversations = Array.isArray(existingConvsRaw) ? existingConvsRaw : [];
    const messages = Array.isArray(existingMsgsRaw) ? existingMsgsRaw : [];
    const webhookLogs = Array.isArray(existingLogsRaw) ? existingLogsRaw : [];

    const entries = Array.isArray(payload.entry) ? payload.entry : [];
    const normalizedEvents = [];
    const nowIso = new Date().toISOString();
    let conversationsChanged = false;
    let messagesChanged = false;
    let lastRealIncomingAt = null;

    for (const entry of entries) {
      const entryId = String(entry.id || creds.igBusinessId || '');
      const messagingList = Array.isArray(entry.messaging) ? entry.messaging : [];

      for (const msgEvent of messagingList) {
        const senderId = String(msgEvent.sender?.id || '');
        const recipientId = String(msgEvent.recipient?.id || entryId);
        const timestampMs = msgEvent.timestamp || Date.now();
        const sentAtIso = new Date(timestampMs).toISOString();

        const mid =
          msgEvent.message?.mid ||
          msgEvent.read?.mid ||
          (msgEvent.delivery?.mids && msgEvent.delivery.mids[0]) ||
          `evt_${entryId}_${senderId}_${timestampMs}`;

        const deterministicEventId = `ig_evt_${mid}`;

        // Idempotency check against existing webhook logs & messages
        const alreadyExists =
          webhookLogs.some(
            (l) => l.event_id === deterministicEventId && l.processed_status === 'processed'
          ) || messages.some((m) => m.instagram_message_id === mid);

        if (alreadyExists) {
          const dupLog = {
            id: `wh_dup_${Date.now()}`,
            event_id: deterministicEventId,
            object_type: payload.object,
            entry_id: entryId,
            event_type: 'duplicate_retry',
            sender_ig_id: senderId,
            recipient_ig_id: recipientId,
            message_mid: mid,
            processed_status: 'duplicate_ignored',
            error_message: null,
            summary: `Duplicate webhook event ${mid} ignored`,
            received_at: nowIso,
            processed_at: nowIso,
          };
          webhookLogs.unshift(dupLog);
          normalizedEvents.push({ ...dupLog, duplicate: true });
          continue;
        }

        if (msgEvent.message) {
          const m = msgEvent.message;
          const isEcho =
            Boolean(m.is_echo) ||
            (creds.igBusinessId && senderId === String(creds.igBusinessId)) ||
            (creds.igUserId && senderId === String(creds.igUserId));

          const customerIgId = isEcho ? recipientId : senderId;
          const attachments = Array.isArray(m.attachments) ? m.attachments : [];
          const firstAttachment = attachments[0] || null;
          let msgType = 'text';
          let mediaUrl = null;

          if (firstAttachment) {
            msgType = firstAttachment.type || 'image';
            mediaUrl = firstAttachment.payload?.url || null;
          } else if (m.reply_to?.story) {
            msgType = 'story_reply';
            mediaUrl = m.reply_to.story.url || null;
          }

          const textContent = m.text || (mediaUrl ? `[${msgType.toUpperCase()}]` : '');

          // Resolve sender profile from Meta Graph API if needed
          let conv = conversations.find((c) => c.instagram_user_id === customerIgId);
          let resolvedProfile = null;
          if (!conv || conv.participant_username === customerIgId) {
            resolvedProfile = await resolveInstagramSenderProfile(customerIgId, creds);
          }

          // Extract phone/email only if genuinely present in customer's message text
          let detectedMobile = null;
          let detectedEmail = null;
          if (!isEcho && textContent) {
            const phoneMatch = textContent.match(/(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}/);
            if (phoneMatch) detectedMobile = phoneMatch[0].trim();
            const emailMatch = textContent.match(
              /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/
            );
            if (emailMatch) detectedEmail = emailMatch[0].trim().toLowerCase();
          }

          if (!conv) {
            const extConvId = `ig_thread_${entryId}_${customerIgId}`;
            conv = {
              id: extConvId,
              instagram_conversation_id: extConvId,
              instagram_user_id: customerIgId,
              participant_username: resolvedProfile?.username || customerIgId,
              participant_name: resolvedProfile?.name || customerIgId,
              participant_avatar_url: resolvedProfile?.avatarUrl || '',
              participant_bio: null,
              participant_followers_count: null,
              participant_is_verified: false,
              customer_mobile: detectedMobile,
              customer_email: detectedEmail,
              customer_event_type: null,
              customer_event_date: null,
              customer_venue: null,
              customer_budget: null,
              first_incoming_message: textContent,
              first_message_at: sentAtIso,
              last_message_text: textContent,
              last_message_at: sentAtIso,
              last_incoming_message_at: isEcho ? nowIso : sentAtIso,
              unread_count: isEcho ? 0 : 1,
              is_unread: !isEcho,
              status: 'open',
              assigned_to_user_id: null,
              assigned_to_user_name: null,
              assigned_at: null,
              linked_enquiry_id: null,
              linked_enquiry_number: null,
              linked_enquiry_ids: [],
              linked_customer_id: customerIgId,
              lead_source: 'instagram',
              last_delivery_error: null,
              created_at: sentAtIso,
              updated_at: nowIso,
            };
            conversations.unshift(conv);
          } else {
            conv.last_message_text = textContent;
            conv.last_message_at = sentAtIso;
            if (!isEcho) {
              conv.last_incoming_message_at = sentAtIso;
              conv.unread_count = (conv.unread_count || 0) + 1;
              conv.is_unread = true;
              if (conv.status === 'resolved') conv.status = 'open';
            }
            if (resolvedProfile?.username && conv.participant_username === customerIgId) {
              conv.participant_username = resolvedProfile.username;
              conv.participant_name = resolvedProfile.name;
              conv.participant_avatar_url = resolvedProfile.avatarUrl;
            }
            if (detectedMobile && !conv.customer_mobile) conv.customer_mobile = detectedMobile;
            if (detectedEmail && !conv.customer_email) conv.customer_email = detectedEmail;
            conv.updated_at = nowIso;
          }
          conversationsChanged = true;

          const msgRecord = {
            id: mid,
            conversation_id: conv.id,
            instagram_message_id: mid,
            instagram_conversation_id: conv.instagram_conversation_id,
            sender_ig_id: senderId,
            sender_username: isEcho
              ? creds.username || 'trufocus.photos'
              : conv.participant_username,
            sender_name: isEcho
              ? creds.displayName || 'Trufocus Photography'
              : conv.participant_name,
            recipient_ig_id: recipientId,
            direction: isEcho ? 'outgoing' : 'incoming',
            message_type: msgType,
            text_content: textContent,
            media_url: mediaUrl,
            delivery_status: 'delivered',
            sent_at: sentAtIso,
            delivered_at: nowIso,
            created_at: nowIso,
          };
          messages.push(msgRecord);
          messagesChanged = true;

          if (!isEcho) {
            lastRealIncomingAt = sentAtIso;
          }

          const logRecord = {
            id: `wh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            event_id: deterministicEventId,
            object_type: payload.object,
            entry_id: entryId,
            event_type: 'messages',
            sender_ig_id: senderId,
            recipient_ig_id: recipientId,
            message_mid: mid,
            processed_status: 'processed',
            error_message: null,
            summary: `${isEcho ? 'Echo' : 'Incoming'} DM (${mid}) from @${
              conv.participant_username
            }: "${textContent.slice(0, 60)}"`,
            received_at: nowIso,
            processed_at: nowIso,
          };
          webhookLogs.unshift(logRecord);
          normalizedEvents.push(logRecord);
        } else if (msgEvent.read) {
          const logRecord = {
            id: `wh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            event_id: deterministicEventId,
            object_type: payload.object,
            entry_id: entryId,
            event_type: 'messaging_seen',
            sender_ig_id: senderId,
            recipient_ig_id: recipientId,
            message_mid: mid,
            processed_status: 'processed',
            error_message: null,
            summary: `Message read receipt (${mid})`,
            received_at: nowIso,
            processed_at: nowIso,
          };
          webhookLogs.unshift(logRecord);
          normalizedEvents.push(logRecord);
        }
      }
    }

    // Persist updated genuine records to Firestore
    try {
      if (conversationsChanged) {
        await writeCloudDoc('instagram_conversations', 'main', conversations);
      }
      if (messagesChanged) {
        await writeCloudDoc('instagram_messages', 'main', messages);
      }
      await writeCloudDoc('instagram_webhook_events', 'main', webhookLogs.slice(0, 100));

      if (lastRealIncomingAt) {
        creds.lastRealIncomingAt = lastRealIncomingAt;
        creds.webhookVerified = true;
        creds.webhookSubscribed = true;
        await writeCloudDoc('instagram_server_credentials', 'vault', creds);

        const pubInt = (await readCloudDoc('instagram_integrations', 'main')) || {};
        pubInt.last_real_incoming_message_at = lastRealIncomingAt;
        pubInt.webhook_verified = true;
        pubInt.webhook_subscribed = true;
        await writeCloudDoc('instagram_integrations', 'main', pubInt);
      }
    } catch {}

    return {
      statusCode: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: 'EVENT_RECEIVED',
        success: true,
        processed_count: normalizedEvents.filter((e) => !e.duplicate).length,
        duplicate_count: normalizedEvents.filter((e) => e.duplicate).length,
        events: normalizedEvents,
      }),
    };
  }

  return {
    statusCode: 405,
    headers: corsHeaders,
    body: JSON.stringify({ error: 'Method Not Allowed' }),
  };
};
