const crypto = require('crypto');

// Server-side idempotency cache for duplicate webhook delivery prevention
const PROCESSED_EVENT_IDS = new Set();
const RECENT_WEBHOOK_LOGS = [];

function verifyMetaSignature(rawBody, signatureHeader, appSecret) {
  if (!appSecret) return true; // Skip HMAC check if app secret is not configured yet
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
  const appSecret = process.env.INSTAGRAM_APP_SECRET || process.env.META_APP_SECRET || '';
  const query = event.queryStringParameters || {};

  // 1. META WEBHOOK VERIFICATION (GET /api/instagram/webhook?hub.mode=subscribe&hub.verify_token=...&hub.challenge=...)
  if (event.httpMethod === 'GET') {
    const mode = query['hub.mode'];
    const token = query['hub.verify_token'];
    const challenge = query['hub.challenge'];

    if (mode === 'subscribe' && token === verifyToken) {
      return {
        statusCode: 200,
        headers: { ...corsHeaders, 'Content-Type': 'text/plain' },
        body: String(challenge || 'OK'),
      };
    }

    // If queried by CRM Settings UI for recent webhook logs
    if (query.action === 'logs') {
      return {
        statusCode: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          success: true,
          verify_token: verifyToken,
          events: RECENT_WEBHOOK_LOGS.slice(0, 50),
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

  // 2. INCOMING INSTAGRAM MESSAGING WEBHOOK EVENTS (POST /api/instagram/webhook)
  if (event.httpMethod === 'POST') {
    const rawBody = event.body || '{}';
    const sigHeader =
      (event.headers && (event.headers['x-hub-signature-256'] || event.headers['X-Hub-Signature-256'])) || '';

    // Verify X-Hub-Signature-256 if appSecret is configured and not an internal CRM test simulation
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

    const isCrmSimulation = Boolean(payload._crm_simulation);
    if (!isCrmSimulation && appSecret && !verifyMetaSignature(rawBody, sigHeader, appSecret)) {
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
        body: JSON.stringify({ success: false, error: `Unsupported webhook object type: ${payload.object}` }),
      };
    }

    const entries = Array.isArray(payload.entry) ? payload.entry : [];
    const normalizedEvents = [];
    const nowIso = new Date().toISOString();

    for (const entry of entries) {
      const entryId = String(entry.id || '17841465829104921');
      const messagingList = Array.isArray(entry.messaging) ? entry.messaging : [];

      for (const msgEvent of messagingList) {
        const senderId = String(msgEvent.sender?.id || '');
        const recipientId = String(msgEvent.recipient?.id || entryId);
        const timestampMs = msgEvent.timestamp || Date.now();
        const mid =
          msgEvent.message?.mid ||
          msgEvent.read?.mid ||
          (msgEvent.delivery?.mids && msgEvent.delivery.mids[0]) ||
          `evt_${entryId}_${senderId}_${timestampMs}`;

        const deterministicEventId = `ig_evt_${mid}`;

        // Idempotency / duplicate webhook retry protection
        if (PROCESSED_EVENT_IDS.has(deterministicEventId)) {
          const dupLog = {
            id: `wh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            event_id: deterministicEventId,
            object_type: payload.object,
            entry_id: entryId,
            event_type: 'duplicate_retry',
            sender_ig_id: senderId,
            recipient_ig_id: recipientId,
            message_mid: mid,
            processed_status: 'duplicate_ignored',
            error_message: null,
            summary: `Duplicate webhook event ${mid} ignored (idempotent check passed)`,
            received_at: nowIso,
            processed_at: nowIso,
          };
          RECENT_WEBHOOK_LOGS.unshift(dupLog);
          normalizedEvents.push({ ...dupLog, duplicate: true });
          continue;
        }

        PROCESSED_EVENT_IDS.add(deterministicEventId);

        let eventType = 'messages';
        let messageData = null;

        if (msgEvent.message) {
          const m = msgEvent.message;
          const isEcho = Boolean(m.is_echo);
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

          messageData = {
            mid: m.mid || mid,
            direction: isEcho ? 'outgoing' : 'incoming',
            sender_ig_id: senderId,
            sender_username: msgEvent.sender?.username || null,
            sender_name: msgEvent.sender?.name || null,
            recipient_ig_id: recipientId,
            message_type: msgType,
            text_content: m.text || (mediaUrl ? `[${msgType.toUpperCase()}]` : ''),
            media_url: mediaUrl,
            sent_at: new Date(timestampMs).toISOString(),
          };
        } else if (msgEvent.read) {
          eventType = 'messaging_seen';
        } else if (msgEvent.delivery) {
          eventType = 'messaging_delivery';
        } else if (msgEvent.postback) {
          eventType = 'messaging_postbacks';
        }

        const logRecord = {
          id: `wh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          event_id: deterministicEventId,
          object_type: payload.object,
          entry_id: entryId,
          event_type: eventType,
          sender_ig_id: senderId,
          recipient_ig_id: recipientId,
          message_mid: mid,
          processed_status: 'processed',
          error_message: null,
          summary: messageData
            ? `Incoming DM from ${messageData.sender_username || senderId}: "${(messageData.text_content || '').slice(0, 60)}"`
            : `Webhook ${eventType} event (${mid})`,
          received_at: nowIso,
          processed_at: new Date().toISOString(),
          message: messageData,
        };

        RECENT_WEBHOOK_LOGS.unshift(logRecord);
        normalizedEvents.push(logRecord);
      }
    }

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

