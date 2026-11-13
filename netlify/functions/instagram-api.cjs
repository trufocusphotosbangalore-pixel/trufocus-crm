const https = require('https');
const { readCloudDoc, writeCloudDoc } = require('./_firestore.cjs');

function httpsRequest(urlStr, options = {}, postData = null) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const reqOptions = {
      hostname: parsed.hostname,
      port: parsed.port || 443,
      path: parsed.pathname + parsed.search,
      method: options.method || 'GET',
      headers: options.headers || {},
    };

    const req = https.request(reqOptions, (res) => {
      let raw = '';
      res.on('data', (chunk) => {
        raw += chunk;
      });
      res.on('end', () => {
        let json = null;
        try {
          json = JSON.parse(raw);
        } catch {}
        resolve({ statusCode: res.statusCode, headers: res.headers, body: raw, json });
      });
    });

    req.on('error', (err) => reject(err));
    if (postData) req.write(postData);
    req.end();
  });
}

const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const MAX_REQUESTS_PER_MINUTE = 45;
let requestTimestamps = [];

function checkRateLimit() {
  const now = Date.now();
  requestTimestamps = requestTimestamps.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (requestTimestamps.length >= MAX_REQUESTS_PER_MINUTE) {
    return false;
  }
  requestTimestamps.push(now);
  return true;
}

async function getServerCredentials() {
  let cloudVault = null;
  try {
    cloudVault = await readCloudDoc('instagram_server_credentials', 'vault');
  } catch {}

  return {
    appId:
      process.env.INSTAGRAM_APP_ID ||
      process.env.META_APP_ID ||
      cloudVault?.appId ||
      '',
    accessToken:
      process.env.INSTAGRAM_ACCESS_TOKEN ||
      process.env.META_PAGE_ACCESS_TOKEN ||
      cloudVault?.pageAccessToken ||
      cloudVault?.accessToken ||
      '',
    apiHost: cloudVault?.apiHost || 'graph.instagram.com',
    igBusinessId:
      process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID ||
      cloudVault?.igBusinessId ||
      '',
    igUserId:
      process.env.INSTAGRAM_USER_ID ||
      cloudVault?.igUserId ||
      '',
    facebookPageId: cloudVault?.facebookPageId || null,
    username: cloudVault?.username || '',
    displayName: cloudVault?.displayName || '',
    rawVault: cloudVault || {},
  };
}

exports.handler = async (event) => {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Content-Type': 'application/json',
  };

  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers, body: '' };
  }

  if (!checkRateLimit()) {
    return {
      statusCode: 429,
      headers,
      body: JSON.stringify({
        success: false,
        error_code: 'RATE_LIMIT_EXCEEDED',
        error:
          'Meta Instagram Messaging API rate limit reached. Please wait a moment before sending more requests.',
      }),
    };
  }

  const query = event.queryStringParameters || {};
  let body = {};
  if (event.body) {
    try {
      body = JSON.parse(event.body);
    } catch {}
  }

  const path = event.path || '';
  const action =
    query.action ||
    body.action ||
    (path.endsWith('/send') ? 'send' : path.endsWith('/sync') ? 'sync' : 'status');

  try {
    const creds = await getServerCredentials();

    // 1. SEND GENUINE OUTGOING INSTAGRAM DM VIA META GRAPH API
    if (action === 'send' && event.httpMethod === 'POST') {
      const recipientIgId = body.recipient_ig_id;
      const textContent = (body.text_content || '').trim();
      const mediaUrl = body.media_url || null;
      const mediaType = body.message_type || 'text';
      const lastIncomingAt = body.last_incoming_message_at;

      if (!recipientIgId) {
        return {
          statusCode: 400,
          headers,
          body: JSON.stringify({
            success: false,
            error_code: 'MISSING_RECIPIENT',
            error: 'Recipient Instagram User ID (IGSID) is required.',
          }),
        };
      }

      if (!textContent && !mediaUrl) {
        return {
          statusCode: 400,
          headers,
          body: JSON.stringify({
            success: false,
            error_code: 'EMPTY_MESSAGE',
            error: 'Message text or media attachment is required.',
          }),
        };
      }

      if (!creds.accessToken) {
        return {
          statusCode: 401,
          headers,
          body: JSON.stringify({
            success: false,
            error_code: 'NOT_AUTHENTICATED_WITH_META',
            error:
              'Instagram account @trufocus.photos is not authenticated with Meta yet. Please connect your Meta account in Settings → Integrations → Instagram.',
          }),
        };
      }

      if (lastIncomingAt) {
        const elapsedMs = Date.now() - new Date(lastIncomingAt).getTime();
        const hoursElapsed = elapsedMs / (1000 * 60 * 60);
        if (hoursElapsed > 168 && !body.bypass_window_check) {
          return {
            statusCode: 400,
            headers,
            body: JSON.stringify({
              success: false,
              error_code: 'OUTSIDE_MESSAGING_WINDOW',
              error:
                'Meta Messaging Policy: Cannot send message because the customer has not messaged @trufocus.photos within the active messaging window.',
            }),
          };
        }
      }

      const messagePayload = mediaUrl
        ? {
            recipient: { id: recipientIgId },
            message: {
              attachment: {
                type: mediaType === 'video' || mediaType === 'audio' ? mediaType : 'image',
                payload: { url: mediaUrl, is_reusable: true },
              },
            },
          }
        : {
            recipient: { id: recipientIgId },
            message: { text: textContent },
          };

      const postStr = JSON.stringify(messagePayload);
      const host = creds.apiHost || 'graph.instagram.com';
      const senderNode =
        host === 'graph.facebook.com' && creds.facebookPageId ? creds.facebookPageId : 'me';

      const graphRes = await httpsRequest(
        `https://${host}/v21.0/${encodeURIComponent(
          senderNode
        )}/messages?access_token=${encodeURIComponent(creds.accessToken)}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(postStr),
          },
        },
        postStr
      );

      if (graphRes.statusCode !== 200 || graphRes.json?.error || !graphRes.json?.message_id) {
        const metaErr = graphRes.json?.error || {};
        return {
          statusCode: graphRes.statusCode && graphRes.statusCode !== 200 ? graphRes.statusCode : 400,
          headers,
          body: JSON.stringify({
            success: false,
            error_code: `META_${metaErr.code || graphRes.statusCode || 'API_ERROR'}`,
            error:
              metaErr.message ||
              'Meta Instagram Messaging API rejected the outgoing message. Verify permissions and messaging window.',
          }),
        };
      }

      const nowIso = new Date().toISOString();
      try {
        const vault = creds.rawVault;
        vault.lastSuccessfulOutgoingAt = nowIso;
        await writeCloudDoc('instagram_server_credentials', 'vault', vault);

        const pubInt = (await readCloudDoc('instagram_integrations', 'main')) || {};
        pubInt.last_successful_outgoing_message_at = nowIso;
        await writeCloudDoc('instagram_integrations', 'main', pubInt);
      } catch {}

      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({
          success: true,
          message_id: graphRes.json.message_id,
          recipient_id: graphRes.json.recipient_id || recipientIgId,
          delivery_status: 'delivered',
          sent_at: nowIso,
          via: 'meta_graph_api',
        }),
      };
    }

    // 2. SYNC REAL CONVERSATIONS & MESSAGES FROM OFFICIAL META GRAPH API
    if (action === 'sync') {
      if (!creds.accessToken) {
        return {
          statusCode: 401,
          headers,
          body: JSON.stringify({
            success: false,
            error_code: 'NOT_AUTHENTICATED_WITH_META',
            error:
              'Cannot sync conversations: @trufocus.photos is not authenticated with a valid Meta access token.',
          }),
        };
      }

      const host = creds.apiHost || 'graph.instagram.com';
      const targetNode =
        host === 'graph.facebook.com' && creds.facebookPageId ? creds.facebookPageId : 'me';

      const convRes = await httpsRequest(
        `https://${host}/v21.0/${encodeURIComponent(
          targetNode
        )}/conversations?platform=instagram&fields=id,updated_time,participants,messages.limit(25){id,created_time,from,to,message,attachments,story}&access_token=${encodeURIComponent(
          creds.accessToken
        )}`
      );

      if (convRes.statusCode !== 200 || convRes.json?.error) {
        const metaErr = convRes.json?.error || {};
        return {
          statusCode: convRes.statusCode || 400,
          headers,
          body: JSON.stringify({
            success: false,
            error_code: `META_${metaErr.code || convRes.statusCode}`,
            error:
              metaErr.message ||
              'Failed to fetch conversations from Meta Instagram Messaging API.',
          }),
        };
      }

      const graphThreads = Array.isArray(convRes.json?.data) ? convRes.json.data : [];
      const existingConvsRaw = await readCloudDoc('instagram_conversations', 'main');
      const existingMsgsRaw = await readCloudDoc('instagram_messages', 'main');

      const convMap = new Map();
      if (Array.isArray(existingConvsRaw)) {
        existingConvsRaw.forEach((c) => {
          if (c && c.id) convMap.set(c.id, c);
        });
      }

      const msgMap = new Map();
      if (Array.isArray(existingMsgsRaw)) {
        existingMsgsRaw.forEach((m) => {
          if (m && m.instagram_message_id) msgMap.set(m.instagram_message_id, m);
        });
      }

      const selfUsername = (creds.username || 'trufocus.photos').toLowerCase();
      const selfIds = new Set(
        [creds.igBusinessId, creds.igUserId].filter(Boolean).map((v) => String(v))
      );

      const nowIso = new Date().toISOString();
      let latestRealIncomingAt = creds.rawVault?.lastRealIncomingAt || null;

      for (const thread of graphThreads) {
        const threadId = String(thread.id);
        const participants = Array.isArray(thread.participants?.data)
          ? thread.participants.data
          : [];
        const customerParticipant =
          participants.find(
            (p) =>
              !selfIds.has(String(p.id)) &&
              (p.username || '').toLowerCase() !== selfUsername
          ) || participants[0];

        if (!customerParticipant) continue;

        const customerIgId = String(customerParticipant.id);
        const customerUsername = customerParticipant.username || customerIgId;
        const customerName = customerParticipant.name || customerUsername;

        const rawMsgs = Array.isArray(thread.messages?.data)
          ? [...thread.messages.data].reverse()
          : [];

        let firstIncomingText = '';
        let firstMsgAt = thread.updated_time || nowIso;
        let lastMsgText = '';
        let lastMsgAt = thread.updated_time || nowIso;
        let lastIncomingAt = thread.updated_time || nowIso;
        let detectedMobile = null;
        let detectedEmail = null;

        for (const gm of rawMsgs) {
          const mid = String(gm.id);
          const fromId = String(gm.from?.id || '');
          const fromUser = (gm.from?.username || '').toLowerCase();
          const isOutgoing = selfIds.has(fromId) || fromUser === selfUsername;
          const createdIso = gm.created_time
            ? new Date(gm.created_time).toISOString()
            : nowIso;

          const attachments = Array.isArray(gm.attachments?.data)
            ? gm.attachments.data
            : [];
          const firstAtt = attachments[0] || null;
          let msgType = 'text';
          let mediaUrl = null;
          if (firstAtt) {
            msgType = firstAtt.image_data
              ? 'image'
              : firstAtt.video_data
              ? 'video'
              : 'image';
            mediaUrl =
              firstAtt.image_data?.url ||
              firstAtt.video_data?.url ||
              firstAtt.file_url ||
              null;
          } else if (gm.story) {
            msgType = 'story_reply';
            mediaUrl = gm.story?.link || null;
          }

          const text = gm.message || (mediaUrl ? `[${msgType.toUpperCase()}]` : '');
          if (!firstIncomingText && !isOutgoing && text) {
            firstIncomingText = text;
            firstMsgAt = createdIso;
          }
          lastMsgText = text;
          lastMsgAt = createdIso;
          if (!isOutgoing) {
            lastIncomingAt = createdIso;
            if (!latestRealIncomingAt || new Date(createdIso) > new Date(latestRealIncomingAt)) {
              latestRealIncomingAt = createdIso;
            }
            const phoneMatch = text.match(/(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}/);
            if (phoneMatch && !detectedMobile) detectedMobile = phoneMatch[0].trim();
            const emailMatch = text.match(
              /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/
            );
            if (emailMatch && !detectedEmail) detectedEmail = emailMatch[0].trim().toLowerCase();
          }

          msgMap.set(mid, {
            id: mid,
            conversation_id: threadId,
            instagram_message_id: mid,
            instagram_conversation_id: threadId,
            sender_ig_id: fromId || (isOutgoing ? creds.igBusinessId : customerIgId),
            sender_username:
              gm.from?.username || (isOutgoing ? creds.username : customerUsername),
            sender_name:
              gm.from?.name || (isOutgoing ? creds.displayName : customerName),
            recipient_ig_id: isOutgoing ? customerIgId : creds.igBusinessId,
            direction: isOutgoing ? 'outgoing' : 'incoming',
            message_type: msgType,
            text_content: text,
            media_url: mediaUrl,
            delivery_status: 'delivered',
            sent_at: createdIso,
            delivered_at: createdIso,
            created_at: createdIso,
          });
        }

        const existingConv =
          convMap.get(threadId) ||
          Array.from(convMap.values()).find((c) => c.instagram_user_id === customerIgId);

        const convId = existingConv?.id || threadId;
        convMap.set(convId, {
          id: convId,
          instagram_conversation_id: threadId,
          instagram_user_id: customerIgId,
          participant_username: customerUsername,
          participant_name: existingConv?.participant_name || customerName,
          participant_avatar_url: existingConv?.participant_avatar_url || '',
          participant_bio: existingConv?.participant_bio || null,
          participant_followers_count: existingConv?.participant_followers_count || null,
          participant_is_verified: Boolean(existingConv?.participant_is_verified),
          customer_mobile: existingConv?.customer_mobile || detectedMobile || null,
          customer_email: existingConv?.customer_email || detectedEmail || null,
          customer_event_type: existingConv?.customer_event_type || null,
          customer_event_date: existingConv?.customer_event_date || null,
          customer_venue: existingConv?.customer_venue || null,
          customer_budget: existingConv?.customer_budget || null,
          first_incoming_message:
            existingConv?.first_incoming_message || firstIncomingText || lastMsgText,
          first_message_at: existingConv?.first_message_at || firstMsgAt,
          last_message_text: lastMsgText || existingConv?.last_message_text || '',
          last_message_at: lastMsgAt,
          last_incoming_message_at: lastIncomingAt,
          unread_count: existingConv?.unread_count || 0,
          is_unread: Boolean(existingConv?.is_unread),
          status: existingConv?.status || 'open',
          assigned_to_user_id: existingConv?.assigned_to_user_id || null,
          assigned_to_user_name: existingConv?.assigned_to_user_name || null,
          assigned_at: existingConv?.assigned_at || null,
          linked_enquiry_id: existingConv?.linked_enquiry_id || null,
          linked_enquiry_number: existingConv?.linked_enquiry_number || null,
          linked_enquiry_ids: existingConv?.linked_enquiry_ids || [],
          linked_customer_id: customerIgId,
          lead_source: 'instagram',
          last_delivery_error: null,
          created_at: existingConv?.created_at || firstMsgAt,
          updated_at: nowIso,
        });
      }

      const mergedConvs = Array.from(convMap.values()).sort(
        (a, b) => new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime()
      );
      const mergedMsgs = Array.from(msgMap.values()).sort(
        (a, b) => new Date(a.sent_at).getTime() - new Date(b.sent_at).getTime()
      );

      await writeCloudDoc('instagram_conversations', 'main', mergedConvs);
      await writeCloudDoc('instagram_messages', 'main', mergedMsgs);

      const vault = creds.rawVault;
      vault.lastSyncedAt = nowIso;
      if (latestRealIncomingAt) vault.lastRealIncomingAt = latestRealIncomingAt;
      await writeCloudDoc('instagram_server_credentials', 'vault', vault);

      const pubInt = (await readCloudDoc('instagram_integrations', 'main')) || {};
      pubInt.last_synced_at = nowIso;
      if (latestRealIncomingAt) pubInt.last_real_incoming_message_at = latestRealIncomingAt;
      await writeCloudDoc('instagram_integrations', 'main', pubInt);

      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({
          success: true,
          synced_at: nowIso,
          conversations_count: mergedConvs.length,
          messages_count: mergedMsgs.length,
          conversations: mergedConvs,
          messages: mergedMsgs,
          source: 'meta_graph_api',
        }),
      };
    }

    // 3. STATUS CHECK
    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({
        success: true,
        meta_account_authenticated: Boolean(creds.accessToken && creds.igBusinessId),
        account_handle: creds.username ? `@${creds.username}` : '@trufocus.photos',
        instagram_business_account_id: creds.igBusinessId || '',
        meta_app_configured: Boolean(creds.appId),
        has_live_access_token: Boolean(creds.accessToken),
        rate_limit_remaining: Math.max(0, MAX_REQUESTS_PER_MINUTE - requestTimestamps.length),
        checked_at: new Date().toISOString(),
      }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({
        success: false,
        error_code: 'INTERNAL_SERVER_ERROR',
        error: err.message || 'Unexpected error in Instagram Messaging API function.',
      }),
    };
  }
};
