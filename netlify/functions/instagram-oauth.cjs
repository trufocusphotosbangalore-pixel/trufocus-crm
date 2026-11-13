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
    appSecret:
      process.env.INSTAGRAM_APP_SECRET ||
      process.env.META_APP_SECRET ||
      cloudVault?.appSecret ||
      '',
    accessToken:
      process.env.INSTAGRAM_ACCESS_TOKEN ||
      process.env.META_PAGE_ACCESS_TOKEN ||
      cloudVault?.accessToken ||
      '',
    pageAccessToken: cloudVault?.pageAccessToken || '',
    apiHost: cloudVault?.apiHost || 'graph.instagram.com',
    tokenExpiresAt: cloudVault?.tokenExpiresAt || null,
    igBusinessId:
      process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID ||
      cloudVault?.igBusinessId ||
      '',
    igUserId:
      process.env.INSTAGRAM_USER_ID ||
      cloudVault?.igUserId ||
      '',
    username: cloudVault?.username || '',
    displayName: cloudVault?.displayName || '',
    accountType: cloudVault?.accountType || '',
    profilePictureUrl: cloudVault?.profilePictureUrl || '',
    facebookPageId: cloudVault?.facebookPageId || null,
    facebookPageName: cloudVault?.facebookPageName || null,
    webhookVerified: Boolean(cloudVault?.webhookVerified),
    webhookVerifiedAt: cloudVault?.webhookVerifiedAt || null,
    webhookSubscribed: Boolean(cloudVault?.webhookSubscribed),
    permissionsGranted: Array.isArray(cloudVault?.permissionsGranted)
      ? cloudVault.permissionsGranted
      : [],
    lastRealIncomingAt: cloudVault?.lastRealIncomingAt || null,
    lastSuccessfulOutgoingAt: cloudVault?.lastSuccessfulOutgoingAt || null,
    lastSyncedAt: cloudVault?.lastSyncedAt || null,
  };
}

async function saveServerCredentials(nextCreds) {
  await writeCloudDoc('instagram_server_credentials', 'vault', nextCreds);
}

/**
 * Verifies a live Meta Access Token against the official Meta Graph API
 * (supports both Instagram Login tokens on graph.instagram.com and Facebook Login for Business tokens on graph.facebook.com).
 */
async function verifyTokenWithMetaGraph(accessToken) {
  // 1. Try Instagram Graph API (Instagram API with Instagram Login)
  try {
    const igMeRes = await httpsRequest(
      `https://graph.instagram.com/v21.0/me?fields=id,user_id,username,name,account_type,profile_picture_url&access_token=${encodeURIComponent(
        accessToken
      )}`
    );
    if (igMeRes.statusCode === 200 && igMeRes.json && (igMeRes.json.id || igMeRes.json.username)) {
      const data = igMeRes.json;
      return {
        valid: true,
        apiHost: 'graph.instagram.com',
        igBusinessId: String(data.id),
        igUserId: String(data.user_id || data.id),
        username: data.username || '',
        displayName: data.name || data.username || '',
        accountType: data.account_type || 'PROFESSIONAL',
        profilePictureUrl: data.profile_picture_url || '',
        facebookPageId: null,
        facebookPageName: null,
        pageAccessToken: accessToken,
      };
    }
  } catch {}

  // 2. Try Facebook Graph API (Instagram API with Facebook Login for Business)
  try {
    const fbPagesRes = await httpsRequest(
      `https://graph.facebook.com/v21.0/me/accounts?fields=id,name,access_token,instagram_business_account{id,username,name,profile_picture_url}&access_token=${encodeURIComponent(
        accessToken
      )}`
    );
    if (fbPagesRes.statusCode === 200 && Array.isArray(fbPagesRes.json?.data)) {
      const pagesWithIg = fbPagesRes.json.data.filter((p) => p.instagram_business_account?.id);
      const targetPage =
        pagesWithIg.find(
          (p) =>
            (p.instagram_business_account?.username || '').toLowerCase() === 'trufocus.photos'
        ) || pagesWithIg[0];

      if (targetPage && targetPage.instagram_business_account) {
        const ig = targetPage.instagram_business_account;
        return {
          valid: true,
          apiHost: 'graph.facebook.com',
          igBusinessId: String(ig.id),
          igUserId: String(ig.id),
          username: ig.username || '',
          displayName: ig.name || targetPage.name || ig.username || '',
          accountType: 'BUSINESS',
          profilePictureUrl: ig.profile_picture_url || '',
          facebookPageId: String(targetPage.id),
          facebookPageName: targetPage.name || null,
          pageAccessToken: targetPage.access_token || accessToken,
        };
      }
    }

    // Also check if token is already a Page Access Token or direct IG node token on graph.facebook.com
    const fbMeRes = await httpsRequest(
      `https://graph.facebook.com/v21.0/me?fields=id,name,instagram_business_account{id,username,name,profile_picture_url}&access_token=${encodeURIComponent(
        accessToken
      )}`
    );
    if (fbMeRes.statusCode === 200 && fbMeRes.json?.instagram_business_account?.id) {
      const ig = fbMeRes.json.instagram_business_account;
      return {
        valid: true,
        apiHost: 'graph.facebook.com',
        igBusinessId: String(ig.id),
        igUserId: String(ig.id),
        username: ig.username || '',
        displayName: ig.name || fbMeRes.json.name || '',
        accountType: 'BUSINESS',
        profilePictureUrl: ig.profile_picture_url || '',
        facebookPageId: String(fbMeRes.json.id),
        facebookPageName: fbMeRes.json.name || null,
        pageAccessToken: accessToken,
      };
    }

    const errObj = fbMeRes.json?.error || fbPagesRes.json?.error || {};
    return {
      valid: false,
      errorCode: errObj.code ? `OAuthException (#${errObj.code})` : 'INVALID_META_TOKEN',
      errorMessage:
        errObj.message ||
        'The provided access token could not be verified with Meta Graph API or has no linked Instagram Professional account.',
    };
  } catch (err) {
    return {
      valid: false,
      errorCode: 'META_NETWORK_ERROR',
      errorMessage: err.message || 'Failed to connect to Meta Graph API.',
    };
  }
}

async function subscribeAccountToWebhooks(verified) {
  try {
    const host = verified.apiHost || 'graph.instagram.com';
    const targetId =
      host === 'graph.facebook.com' && verified.facebookPageId
        ? verified.facebookPageId
        : verified.igBusinessId;
    const token = verified.pageAccessToken;

    const subRes = await httpsRequest(
      `https://${host}/v21.0/${encodeURIComponent(
        targetId
      )}/subscribed_apps?subscribed_fields=messages,messaging_postbacks,messaging_seen&access_token=${encodeURIComponent(
        token
      )}`,
      { method: 'POST' }
    );
    return subRes.statusCode === 200 && Boolean(subRes.json?.success);
  } catch {
    return false;
  }
}

function buildSanitizedPublicConfig(creds, siteOrigin, verifyToken, errorCode = null, errorMessage = null) {
  const isAuthenticated = Boolean(creds.accessToken && creds.igBusinessId && creds.username);
  let daysRemaining = null;
  if (creds.tokenExpiresAt) {
    daysRemaining = Math.max(
      0,
      Math.ceil((new Date(creds.tokenExpiresAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
    );
  }

  return {
    id: 'ig_int_trufocus_photos',
    account_handle: creds.username ? `@${creds.username.replace(/^@/, '')}` : '@trufocus.photos',
    instagram_business_account_id: creds.igBusinessId || '',
    instagram_user_id: creds.igUserId || '',
    username: creds.username || '',
    display_name: creds.displayName || '',
    account_type: creds.accountType || 'PROFESSIONAL',
    profile_picture_url: creds.profilePictureUrl || '',
    facebook_page_id: creds.facebookPageId || null,
    facebook_page_name: creds.facebookPageName || null,
    connection_status: isAuthenticated ? 'connected' : errorMessage ? 'error' : 'disconnected',
    meta_account_authenticated: isAuthenticated,
    token_type: 'long_lived',
    token_expires_at: creds.tokenExpiresAt || null,
    token_days_remaining: daysRemaining,
    messaging_permission_status: isAuthenticated ? 'granted' : 'pending',
    permissions_granted: isAuthenticated
      ? [
          'instagram_business_basic',
          'instagram_business_manage_messages',
          'pages_show_list',
          'pages_messaging',
        ]
      : [],
    webhook_verified: Boolean(creds.webhookVerified),
    webhook_verified_at: creds.webhookVerifiedAt || null,
    webhook_subscribed: Boolean(creds.webhookSubscribed),
    webhook_fields: ['messages', 'messaging_postbacks', 'messaging_seen'],
    webhook_callback_url: `${siteOrigin}/api/instagram/webhook`,
    webhook_verify_token: verifyToken,
    last_real_incoming_message_at: creds.lastRealIncomingAt || null,
    last_successful_outgoing_message_at: creds.lastSuccessfulOutgoingAt || null,
    last_synced_at: creds.lastSyncedAt || null,
    last_error_code: errorCode,
    last_error_message: errorMessage,
    meta_app_configured: Boolean(creds.appId && creds.appSecret),
    meta_app_id_masked: creds.appId
      ? `${String(creds.appId).slice(0, 4)}••••${String(creds.appId).slice(-4)}`
      : null,
    updated_at: new Date().toISOString(),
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

  const query = event.queryStringParameters || {};
  let body = {};
  if (event.body) {
    try {
      body = JSON.parse(event.body);
    } catch {}
  }

  const action = query.action || body.action || (query.code ? 'callback' : 'status');
  const siteOrigin =
    body.origin ||
    query.origin ||
    (event.headers && (event.headers.origin || `https://${event.headers.host}`)) ||
    'https://trufocus-crm-netlify.netlify.app';
  const redirectUri = process.env.INSTAGRAM_REDIRECT_URI || `${siteOrigin}/api/instagram/oauth`;
  const verifyToken = process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN || 'trufocus_ig_verify_2026';

  try {
    const creds = await getServerCredentials();

    // 1. GENERATE GENUINE META OAUTH AUTHORIZATION URL
    if (action === 'authorize') {
      if (!creds.appId) {
        return {
          statusCode: 400,
          headers,
          body: JSON.stringify({
            success: false,
            meta_app_configured: false,
            error_code: 'META_APP_ID_MISSING',
            error:
              'Meta App ID is not configured yet. Please enter your Meta App ID & App Secret (or paste a live Meta Access Token) in the configuration panel below to authenticate @trufocus.photos.',
          }),
        };
      }

      const state = `trufocus_ig_${Date.now()}`;
      const igScopes = 'instagram_business_basic,instagram_business_manage_messages';
      const fbScopes = [
        'instagram_basic',
        'instagram_manage_messages',
        'pages_show_list',
        'pages_messaging',
        'pages_manage_metadata',
        'business_management',
      ].join(',');

      const instagramOAuthUrl =
        `https://www.instagram.com/oauth/authorize` +
        `?enable_fb_login=0` +
        `&force_authentication=1` +
        `&client_id=${encodeURIComponent(creds.appId)}` +
        `&redirect_uri=${encodeURIComponent(redirectUri)}` +
        `&response_type=code` +
        `&scope=${encodeURIComponent(igScopes)}` +
        `&state=${encodeURIComponent(state)}`;

      const facebookBusinessOAuthUrl =
        `https://www.facebook.com/v21.0/dialog/oauth` +
        `?client_id=${encodeURIComponent(creds.appId)}` +
        `&redirect_uri=${encodeURIComponent(redirectUri)}` +
        `&response_type=code` +
        `&scope=${encodeURIComponent(fbScopes)}` +
        `&state=${encodeURIComponent(state)}`;

      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({
          success: true,
          meta_app_configured: Boolean(creds.appId && creds.appSecret),
          oauth_url: instagramOAuthUrl,
          fb_business_oauth_url: facebookBusinessOAuthUrl,
          redirect_uri: redirectUri,
          webhook_callback_url: `${siteOrigin}/api/instagram/webhook`,
          webhook_verify_token: verifyToken,
          state,
        }),
      };
    }

    // 2. SAVE META APP CREDENTIALS OR VERIFY LIVE ACCESS TOKEN AGAINST META GRAPH API
    if (action === 'save_credentials' && event.httpMethod === 'POST') {
      const nextAppId = (body.app_id !== undefined ? String(body.app_id) : creds.appId).trim();
      const nextAppSecret = (
        body.app_secret !== undefined ? String(body.app_secret) : creds.appSecret
      ).trim();
      const inputAccessToken = (body.access_token || '').trim();

      const updatedCreds = {
        ...creds,
        appId: nextAppId,
        appSecret: nextAppSecret,
      };

      // If an access token was provided, genuinely verify it with Meta's Graph API servers
      if (inputAccessToken) {
        const verified = await verifyTokenWithMetaGraph(inputAccessToken);
        if (!verified.valid) {
          await saveServerCredentials(updatedCreds);
          const errConfig = buildSanitizedPublicConfig(
            updatedCreds,
            siteOrigin,
            verifyToken,
            verified.errorCode,
            verified.errorMessage
          );
          await writeCloudDoc('instagram_integrations', 'main', errConfig);
          return {
            statusCode: 400,
            headers,
            body: JSON.stringify({
              success: false,
              error_code: verified.errorCode,
              error: verified.errorMessage,
              integration: errConfig,
            }),
          };
        }

        // Subscribe to Meta webhooks
        const subOk = await subscribeAccountToWebhooks(verified);
        const expiresAt = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString();

        updatedCreds.accessToken = verified.pageAccessToken || inputAccessToken;
        updatedCreds.pageAccessToken = verified.pageAccessToken || inputAccessToken;
        updatedCreds.apiHost = verified.apiHost;
        updatedCreds.tokenExpiresAt = expiresAt;
        updatedCreds.igBusinessId = verified.igBusinessId;
        updatedCreds.igUserId = verified.igUserId;
        updatedCreds.username = verified.username;
        updatedCreds.displayName = verified.displayName;
        updatedCreds.accountType = verified.accountType;
        updatedCreds.profilePictureUrl = verified.profilePictureUrl;
        updatedCreds.facebookPageId = verified.facebookPageId;
        updatedCreds.facebookPageName = verified.facebookPageName;
        updatedCreds.webhookSubscribed = subOk;
        updatedCreds.lastSyncedAt = new Date().toISOString();

        await saveServerCredentials(updatedCreds);
        const pubConfig = buildSanitizedPublicConfig(updatedCreds, siteOrigin, verifyToken);
        await writeCloudDoc('instagram_integrations', 'main', pubConfig);

        return {
          statusCode: 200,
          headers,
          body: JSON.stringify({
            success: true,
            integration: pubConfig,
          }),
        };
      }

      // Only App ID & App Secret saved
      await saveServerCredentials(updatedCreds);
      const pubConfig = buildSanitizedPublicConfig(updatedCreds, siteOrigin, verifyToken);
      await writeCloudDoc('instagram_integrations', 'main', pubConfig);

      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({
          success: true,
          integration: pubConfig,
        }),
      };
    }

    // 3. GENUINE META OAUTH CALLBACK (Code Exchange)
    if (action === 'callback') {
      const code = query.code || body.code;
      if (query.error || query.error_reason) {
        const errDesc =
          query.error_description || query.error || 'Meta OAuth authorization was cancelled or denied.';
        if (event.httpMethod === 'GET') {
          return {
            statusCode: 302,
            headers: {
              Location: `${siteOrigin}/settings?tab=instagram_integration&ig_error=${encodeURIComponent(
                errDesc
              )}`,
            },
            body: '',
          };
        }
        return {
          statusCode: 400,
          headers,
          body: JSON.stringify({ success: false, error: errDesc }),
        };
      }

      if (!code) {
        return {
          statusCode: 400,
          headers,
          body: JSON.stringify({
            success: false,
            error: 'Missing authorization code from Meta OAuth callback.',
          }),
        };
      }

      if (!creds.appId || !creds.appSecret) {
        return {
          statusCode: 400,
          headers,
          body: JSON.stringify({
            success: false,
            error:
              'Meta App ID and App Secret must be configured on the server before exchanging OAuth codes.',
          }),
        };
      }

      // Try exchanging authorization code via Instagram OAuth endpoint first, then Facebook Graph OAuth endpoint
      let accessToken = '';
      let expiresInSeconds = 5184000;

      const formParams = new URLSearchParams({
        client_id: creds.appId,
        client_secret: creds.appSecret,
        grant_type: 'authorization_code',
        redirect_uri: redirectUri,
        code: String(code),
      }).toString();

      const igTokenRes = await httpsRequest(
        'https://api.instagram.com/oauth/access_token',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Content-Length': Buffer.byteLength(formParams),
          },
        },
        formParams
      );

      if (igTokenRes.statusCode === 200 && igTokenRes.json?.access_token) {
        accessToken = igTokenRes.json.access_token;
        try {
          const longLivedRes = await httpsRequest(
            `https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=${encodeURIComponent(
              creds.appSecret
            )}&access_token=${encodeURIComponent(accessToken)}`
          );
          if (longLivedRes.statusCode === 200 && longLivedRes.json?.access_token) {
            accessToken = longLivedRes.json.access_token;
            expiresInSeconds = longLivedRes.json.expires_in || 5184000;
          }
        } catch {}
      } else {
        // Try Facebook Login for Business token exchange
        const fbTokenRes = await httpsRequest(
          `https://graph.facebook.com/v21.0/oauth/access_token?client_id=${encodeURIComponent(
            creds.appId
          )}&redirect_uri=${encodeURIComponent(redirectUri)}&client_secret=${encodeURIComponent(
            creds.appSecret
          )}&code=${encodeURIComponent(String(code))}`
        );
        if (fbTokenRes.statusCode === 200 && fbTokenRes.json?.access_token) {
          accessToken = fbTokenRes.json.access_token;
          expiresInSeconds = fbTokenRes.json.expires_in || 5184000;
        } else {
          const errMsg =
            igTokenRes.json?.error_message ||
            fbTokenRes.json?.error?.message ||
            'Failed to exchange authorization code with Meta OAuth.';
          if (event.httpMethod === 'GET') {
            return {
              statusCode: 302,
              headers: {
                Location: `${siteOrigin}/settings?tab=instagram_integration&ig_error=${encodeURIComponent(
                  errMsg
                )}`,
              },
              body: '',
            };
          }
          return {
            statusCode: 400,
            headers,
            body: JSON.stringify({ success: false, error: errMsg }),
          };
        }
      }

      // Verify identity against Meta Graph API
      const verified = await verifyTokenWithMetaGraph(accessToken);
      if (!verified.valid) {
        if (event.httpMethod === 'GET') {
          return {
            statusCode: 302,
            headers: {
              Location: `${siteOrigin}/settings?tab=instagram_integration&ig_error=${encodeURIComponent(
                verified.errorMessage
              )}`,
            },
            body: '',
          };
        }
        return {
          statusCode: 400,
          headers,
          body: JSON.stringify({ success: false, error: verified.errorMessage }),
        };
      }

      const subOk = await subscribeAccountToWebhooks(verified);
      const expiresAt = new Date(Date.now() + expiresInSeconds * 1000).toISOString();

      const updatedCreds = {
        ...creds,
        accessToken: verified.pageAccessToken || accessToken,
        pageAccessToken: verified.pageAccessToken || accessToken,
        apiHost: verified.apiHost,
        tokenExpiresAt: expiresAt,
        igBusinessId: verified.igBusinessId,
        igUserId: verified.igUserId,
        username: verified.username,
        displayName: verified.displayName,
        accountType: verified.accountType,
        profilePictureUrl: verified.profilePictureUrl,
        facebookPageId: verified.facebookPageId,
        facebookPageName: verified.facebookPageName,
        webhookSubscribed: subOk,
        lastSyncedAt: new Date().toISOString(),
      };

      await saveServerCredentials(updatedCreds);
      const pubConfig = buildSanitizedPublicConfig(updatedCreds, siteOrigin, verifyToken);
      await writeCloudDoc('instagram_integrations', 'main', pubConfig);

      if (event.httpMethod === 'GET') {
        return {
          statusCode: 302,
          headers: {
            Location: `${siteOrigin}/settings?tab=instagram_integration&ig_connected=1&username=${encodeURIComponent(
              verified.username
            )}`,
          },
          body: '',
        };
      }

      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({
          success: true,
          integration: pubConfig,
        }),
      };
    }

    // 4. DISCONNECT ACCOUNT
    if (action === 'disconnect') {
      const cleared = {
        ...creds,
        accessToken: '',
        pageAccessToken: '',
        tokenExpiresAt: null,
        igBusinessId: '',
        igUserId: '',
        username: '',
        displayName: '',
        profilePictureUrl: '',
        webhookSubscribed: false,
      };
      await saveServerCredentials(cleared);
      const pubConfig = buildSanitizedPublicConfig(cleared, siteOrigin, verifyToken);
      await writeCloudDoc('instagram_integrations', 'main', pubConfig);

      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({
          success: true,
          integration: pubConfig,
        }),
      };
    }

    // DEFAULT: RETURN REAL VERIFIED STATUS
    const pubConfig = buildSanitizedPublicConfig(creds, siteOrigin, verifyToken);
    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({
        success: true,
        integration: pubConfig,
      }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({
        success: false,
        error: err.message || 'Internal server error in Instagram OAuth handler.',
      }),
    };
  }
};
