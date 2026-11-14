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

  const envAppId = process.env.INSTAGRAM_APP_ID || process.env.META_APP_ID || '';
  const envAppSecret = process.env.INSTAGRAM_APP_SECRET || process.env.META_APP_SECRET || '';
  const envAccessToken =
    process.env.INSTAGRAM_ACCESS_TOKEN || process.env.META_PAGE_ACCESS_TOKEN || '';

  return {
    appId: envAppId || cloudVault?.appId || '',
    appSecret: envAppSecret || cloudVault?.appSecret || '',
    accessToken: envAccessToken || cloudVault?.accessToken || '',
    pageAccessToken: cloudVault?.pageAccessToken || envAccessToken || '',
    credentialSource:
      envAppId || envAccessToken
        ? 'environment_variables'
        : cloudVault?.appId || cloudVault?.accessToken
        ? 'server_vault'
        : 'unconfigured',
    customRedirectUri: process.env.INSTAGRAM_REDIRECT_URI || cloudVault?.customRedirectUri || '',
    apiHost: cloudVault?.apiHost || 'graph.instagram.com',
    tokenExpiresAt: cloudVault?.tokenExpiresAt || null,
    igBusinessId:
      process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID || cloudVault?.igBusinessId || '',
    igUserId: process.env.INSTAGRAM_USER_ID || cloudVault?.igUserId || '',
    username: cloudVault?.username || '',
    displayName: cloudVault?.displayName || '',
    accountType: cloudVault?.accountType || '',
    profilePictureUrl: cloudVault?.profilePictureUrl || '',
    facebookPageId: cloudVault?.facebookPageId || null,
    facebookPageName: cloudVault?.facebookPageName || null,
    messagingPermissionStatus: cloudVault?.messagingPermissionStatus || 'pending',
    permissionsGranted: Array.isArray(cloudVault?.permissionsGranted)
      ? cloudVault.permissionsGranted
      : [],
    webhookVerified: Boolean(cloudVault?.webhookVerified),
    webhookVerifiedAt: cloudVault?.webhookVerifiedAt || null,
    webhookSubscribed: Boolean(cloudVault?.webhookSubscribed),
    webhookSubscribedFields: Array.isArray(cloudVault?.webhookSubscribedFields)
      ? cloudVault.webhookSubscribedFields
      : ['messages', 'messaging_postbacks', 'messaging_seen'],
    lastRealIncomingAt: cloudVault?.lastRealIncomingAt || null,
    lastSuccessfulOutgoingAt: cloudVault?.lastSuccessfulOutgoingAt || null,
    lastSyncedAt: cloudVault?.lastSyncedAt || null,
  };
}

async function saveServerCredentials(nextCreds) {
  const toStore = { ...nextCreds };
  delete toStore.credentialSource;
  await writeCloudDoc('instagram_server_credentials', 'vault', toStore);
}

/**
 * Queries Meta Graph API to determine the ACTUAL permissions granted to the token
 * and tests live access to the Instagram Conversations API endpoint.
 */
async function inspectActualGrantedPermissions(
  verified,
  appId = '',
  appSecret = '',
  oauthPermissions = []
) {
  const grantedSet = new Set(
    Array.isArray(oauthPermissions) ? oauthPermissions.filter(Boolean) : []
  );
  let tokenExpiresAt = null;
  let messagingEndpointAccessible = false;

  const host = verified.apiHost || 'graph.instagram.com';
  const token = verified.pageAccessToken || verified.accessToken;

  if (host === 'graph.instagram.com') {
    // 1. Account profile succeeded, so instagram_business_basic is confirmed
    grantedSet.add('instagram_business_basic');

    // 2. Test live messaging endpoint access on graph.instagram.com
    try {
      const convTest = await httpsRequest(
        `https://graph.instagram.com/v21.0/me/conversations?platform=instagram&limit=1&access_token=${encodeURIComponent(
          token
        )}`
      );
      if (convTest.statusCode === 200 && convTest.json && !convTest.json.error) {
        grantedSet.add('instagram_business_manage_messages');
        messagingEndpointAccessible = true;
      }
    } catch {}
  } else {
    // Facebook Graph API (graph.facebook.com)
    // 1. Check /me/permissions on the user/page token
    try {
      const permRes = await httpsRequest(
        `https://graph.facebook.com/v21.0/me/permissions?access_token=${encodeURIComponent(
          verified.userAccessToken || token
        )}`
      );
      if (permRes.statusCode === 200 && Array.isArray(permRes.json?.data)) {
        for (const item of permRes.json.data) {
          if (item && item.status === 'granted' && item.permission) {
            grantedSet.add(item.permission);
          }
        }
      }
    } catch {}

    // 2. If appId & appSecret are available, inspect token via /debug_token for exact scopes & expiry
    if (appId && appSecret) {
      try {
        const appToken = `${appId}|${appSecret}`;
        const debugRes = await httpsRequest(
          `https://graph.facebook.com/v21.0/debug_token?input_token=${encodeURIComponent(
            token
          )}&access_token=${encodeURIComponent(appToken)}`
        );
        const debugData = debugRes.json?.data;
        if (debugData) {
          if (Array.isArray(debugData.scopes)) {
            debugData.scopes.forEach((s) => grantedSet.add(s));
          }
          if (debugData.expires_at && Number(debugData.expires_at) > 0) {
            tokenExpiresAt = new Date(Number(debugData.expires_at) * 1000).toISOString();
          }
        }
      } catch {}
    }

    // 3. Verify live messaging endpoint access on the Page / IG Business node
    try {
      const targetNode = verified.facebookPageId || verified.igBusinessId;
      const convTest = await httpsRequest(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(
          targetNode
        )}/conversations?platform=instagram&limit=1&access_token=${encodeURIComponent(token)}`
      );
      if (convTest.statusCode === 200 && convTest.json && !convTest.json.error) {
        grantedSet.add('instagram_manage_messages');
        grantedSet.add('pages_messaging');
        messagingEndpointAccessible = true;
      }
    } catch {}
  }

  const permissionsGranted = Array.from(grantedSet);
  const hasMessagingScope =
    messagingEndpointAccessible ||
    grantedSet.has('instagram_business_manage_messages') ||
    grantedSet.has('instagram_manage_messages');

  return {
    permissionsGranted,
    messagingPermissionStatus: hasMessagingScope ? 'granted' : 'denied',
    tokenExpiresAt,
  };
}

/**
 * Verifies a live Meta Access Token against the official Meta Graph API
 * (supports both Instagram Login tokens on graph.instagram.com and Facebook Login for Business tokens on graph.facebook.com).
 */
async function verifyTokenWithMetaGraph(
  accessToken,
  appId = '',
  appSecret = '',
  oauthPermissions = []
) {
  // 1. Try Instagram Graph API (Instagram API with Instagram Login)
  try {
    const igMeRes = await httpsRequest(
      `https://graph.instagram.com/v21.0/me?fields=id,user_id,username,name,account_type,profile_picture_url&access_token=${encodeURIComponent(
        accessToken
      )}`
    );
    if (igMeRes.statusCode === 200 && igMeRes.json && (igMeRes.json.id || igMeRes.json.username)) {
      const data = igMeRes.json;
      const baseVerified = {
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
        accessToken,
        pageAccessToken: accessToken,
      };
      const permCheck = await inspectActualGrantedPermissions(
        baseVerified,
        appId,
        appSecret,
        oauthPermissions
      );
      return {
        ...baseVerified,
        permissionsGranted: permCheck.permissionsGranted,
        messagingPermissionStatus: permCheck.messagingPermissionStatus,
        tokenExpiresAt: permCheck.tokenExpiresAt,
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
        const baseVerified = {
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
          userAccessToken: accessToken,
          accessToken: targetPage.access_token || accessToken,
          pageAccessToken: targetPage.access_token || accessToken,
        };
        const permCheck = await inspectActualGrantedPermissions(
          baseVerified,
          appId,
          appSecret,
          oauthPermissions
        );
        return {
          ...baseVerified,
          permissionsGranted: permCheck.permissionsGranted,
          messagingPermissionStatus: permCheck.messagingPermissionStatus,
          tokenExpiresAt: permCheck.tokenExpiresAt,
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
      const baseVerified = {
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
        userAccessToken: accessToken,
        accessToken,
        pageAccessToken: accessToken,
      };
      const permCheck = await inspectActualGrantedPermissions(
        baseVerified,
        appId,
        appSecret,
        oauthPermissions
      );
      return {
        ...baseVerified,
        permissionsGranted: permCheck.permissionsGranted,
        messagingPermissionStatus: permCheck.messagingPermissionStatus,
        tokenExpiresAt: permCheck.tokenExpiresAt,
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

/**
 * Subscribes the authorized Instagram Business / Facebook Page node to Meta Webhooks
 * AND verifies the subscription state directly from Meta's `/subscribed_apps` endpoint.
 * Never claims webhook subscription without confirmation from Meta.
 */
async function subscribeAndConfirmWebhooks(verified) {
  try {
    const host = verified.apiHost || 'graph.instagram.com';
    const targetId =
      host === 'graph.facebook.com' && verified.facebookPageId
        ? verified.facebookPageId
        : verified.igBusinessId;
    const token = verified.pageAccessToken || verified.accessToken;
    const desiredFields = 'messages,messaging_postbacks,messaging_seen';

    // 1. Request subscription via POST /<targetId>/subscribed_apps
    const postRes = await httpsRequest(
      `https://${host}/v21.0/${encodeURIComponent(
        targetId
      )}/subscribed_apps?subscribed_fields=${encodeURIComponent(
        desiredFields
      )}&access_token=${encodeURIComponent(token)}`,
      { method: 'POST' }
    );

    const postSuccess = postRes.statusCode === 200 && Boolean(postRes.json?.success);

    // 2. Confirm active subscription via GET /<targetId>/subscribed_apps
    const getRes = await httpsRequest(
      `https://${host}/v21.0/${encodeURIComponent(
        targetId
      )}/subscribed_apps?access_token=${encodeURIComponent(token)}`
    );

    const activeApps = Array.isArray(getRes.json?.data) ? getRes.json.data : [];
    const confirmedByList = activeApps.length > 0;
    const confirmedFields =
      activeApps[0]?.subscribed_fields && Array.isArray(activeApps[0].subscribed_fields)
        ? activeApps[0].subscribed_fields
        : ['messages', 'messaging_postbacks', 'messaging_seen'];

    return {
      subscribed: Boolean(postSuccess || confirmedByList),
      subscribedFields: confirmedFields,
    };
  } catch {
    return {
      subscribed: false,
      subscribedFields: ['messages', 'messaging_postbacks', 'messaging_seen'],
    };
  }
}

function buildSanitizedPublicConfig(
  creds,
  siteOrigin,
  redirectUri,
  verifyToken,
  errorCode = null,
  errorMessage = null
) {
  const isAuthenticated = Boolean(creds.accessToken && creds.igBusinessId && creds.username);
  let daysRemaining = null;
  if (creds.tokenExpiresAt) {
    daysRemaining = Math.max(
      0,
      Math.ceil((new Date(creds.tokenExpiresAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
    );
  }

  const actualPermissions = Array.isArray(creds.permissionsGranted)
    ? creds.permissionsGranted
    : [];
  const messagingStatus = isAuthenticated
    ? creds.messagingPermissionStatus === 'granted' ||
      actualPermissions.includes('instagram_business_manage_messages') ||
      actualPermissions.includes('instagram_manage_messages')
      ? 'granted'
      : creds.messagingPermissionStatus || 'pending'
    : 'pending';

  return {
    id: 'ig_int_trufocus_photos',
    account_handle: creds.username ? `@${creds.username.replace(/^@/, '')}` : '@trufocus.photos',
    instagram_business_account_id: isAuthenticated ? creds.igBusinessId : '',
    instagram_user_id: isAuthenticated ? creds.igUserId : '',
    username: isAuthenticated ? creds.username : '',
    display_name: isAuthenticated ? creds.displayName : '',
    account_type: isAuthenticated ? creds.accountType || 'PROFESSIONAL' : 'PROFESSIONAL',
    profile_picture_url: isAuthenticated ? creds.profilePictureUrl || '' : '',
    facebook_page_id: isAuthenticated ? creds.facebookPageId || null : null,
    facebook_page_name: isAuthenticated ? creds.facebookPageName || null : null,
    connection_status: isAuthenticated ? 'connected' : errorMessage ? 'error' : 'disconnected',
    meta_account_authenticated: isAuthenticated,
    token_type: 'long_lived',
    token_expires_at: isAuthenticated ? creds.tokenExpiresAt || null : null,
    token_days_remaining: isAuthenticated ? daysRemaining : null,
    messaging_permission_status: messagingStatus,
    permissions_granted: isAuthenticated ? actualPermissions : [],
    webhook_verified: Boolean(creds.webhookVerified),
    webhook_verified_at: creds.webhookVerifiedAt || null,
    webhook_subscribed: Boolean(isAuthenticated && creds.webhookSubscribed),
    webhook_fields: creds.webhookSubscribedFields || [
      'messages',
      'messaging_postbacks',
      'messaging_seen',
    ],
    webhook_callback_url: `${siteOrigin}/api/instagram/webhook`,
    webhook_verify_token: verifyToken,
    oauth_redirect_uri: redirectUri,
    credential_source: creds.credentialSource || 'unconfigured',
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

  const action =
    query.action ||
    body.action ||
    (query.code || query.error || query.error_reason ? 'callback' : 'status');

  const siteOrigin = (
    body.origin ||
    query.origin ||
    (event.headers &&
      (event.headers.origin ||
        (event.headers.host ? `https://${event.headers.host}` : ''))) ||
    'https://trufocus-crm-netlify.netlify.app'
  ).replace(/\/$/, '');

  const verifyToken =
    process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN || 'trufocus_ig_verify_2026';

  try {
    const creds = await getServerCredentials();

    // Canonical OAuth Redirect URI that matches the Meta Developer App configuration
    const redirectUri = (
      body.redirect_uri ||
      query.redirect_uri ||
      creds.customRedirectUri ||
      `${siteOrigin}/api/instagram/oauth/callback`
    ).trim();

    // 1. GENERATE GENUINE META OAUTH AUTHORIZATION URL
    if (action === 'authorize') {
      if (!creds.appId || !creds.appSecret) {
        const pubConfig = buildSanitizedPublicConfig(
          creds,
          siteOrigin,
          redirectUri,
          verifyToken,
          null,
          null
        );
        return {
          statusCode: 200,
          headers,
          body: JSON.stringify({
            success: false,
            requires_configuration: true,
            meta_app_configured: false,
            redirect_uri: redirectUri,
            integration: pubConfig,
            message:
              'Meta App ID and App Secret are required before launching Meta OAuth. Please enter your Meta App credentials in Step 1 below.',
          }),
        };
      }

      const state = `trufocus_ig_${Date.now()}`;
      const igScopes = [
        'instagram_business_basic',
        'instagram_business_manage_messages',
      ].join(',');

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
          meta_app_configured: true,
          oauth_url: instagramOAuthUrl,
          fb_business_oauth_url: facebookBusinessOAuthUrl,
          redirect_uri: redirectUri,
          webhook_callback_url: `${siteOrigin}/api/instagram/webhook`,
          webhook_verify_token: verifyToken,
          requested_scopes: {
            instagram_login: igScopes.split(','),
            facebook_business_login: fbScopes.split(','),
          },
          state,
        }),
      };
    }

    // 2. SAVE META APP CREDENTIALS OR VERIFY LIVE ACCESS TOKEN AGAINST META GRAPH API
    if (action === 'save_credentials' && event.httpMethod === 'POST') {
      const nextAppId = (
        body.app_id !== undefined && String(body.app_id).trim() !== ''
          ? String(body.app_id)
          : creds.appId
      ).trim();
      const nextAppSecret = (
        body.app_secret !== undefined && String(body.app_secret).trim() !== ''
          ? String(body.app_secret)
          : creds.appSecret
      ).trim();
      const nextCustomRedirectUri =
        body.redirect_uri !== undefined
          ? String(body.redirect_uri).trim()
          : creds.customRedirectUri;
      const inputAccessToken = (body.access_token || '').trim();

      const updatedCreds = {
        ...creds,
        appId: nextAppId,
        appSecret: nextAppSecret,
        customRedirectUri: nextCustomRedirectUri,
      };

      const effectiveRedirectUri =
        nextCustomRedirectUri || `${siteOrigin}/api/instagram/oauth/callback`;

      // If an access token was provided, genuinely verify it with Meta's Graph API servers
      if (inputAccessToken) {
        const verified = await verifyTokenWithMetaGraph(
          inputAccessToken,
          nextAppId,
          nextAppSecret
        );
        if (!verified.valid) {
          await saveServerCredentials(updatedCreds);
          const errConfig = buildSanitizedPublicConfig(
            updatedCreds,
            siteOrigin,
            effectiveRedirectUri,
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

        // Subscribe and confirm webhook subscription with Meta
        const subResult = await subscribeAndConfirmWebhooks(verified);
        const expiresAt =
          verified.tokenExpiresAt ||
          new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString();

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
        updatedCreds.messagingPermissionStatus = verified.messagingPermissionStatus;
        updatedCreds.permissionsGranted = verified.permissionsGranted;
        updatedCreds.webhookSubscribed = subResult.subscribed;
        updatedCreds.webhookSubscribedFields = subResult.subscribedFields;
        updatedCreds.lastSyncedAt = new Date().toISOString();
        updatedCreds.credentialSource = 'server_vault';

        await saveServerCredentials(updatedCreds);
        const pubConfig = buildSanitizedPublicConfig(
          updatedCreds,
          siteOrigin,
          effectiveRedirectUri,
          verifyToken
        );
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

      // App ID & App Secret saved to server vault
      updatedCreds.credentialSource = 'server_vault';
      await saveServerCredentials(updatedCreds);
      const pubConfig = buildSanitizedPublicConfig(
        updatedCreds,
        siteOrigin,
        effectiveRedirectUri,
        verifyToken
      );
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

    // 3. GENUINE META OAUTH CALLBACK (Authorization Code Exchange)
    if (action === 'callback') {
      const code = query.code || body.code;
      if (query.error || query.error_reason) {
        const errDesc =
          query.error_description ||
          query.error ||
          'Meta OAuth authorization was cancelled or denied.';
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
        const msg =
          'Meta App ID and App Secret must be configured on the server before exchanging OAuth codes.';
        if (event.httpMethod === 'GET') {
          return {
            statusCode: 302,
            headers: {
              Location: `${siteOrigin}/settings?tab=instagram_integration&ig_error=${encodeURIComponent(
                msg
              )}`,
            },
            body: '',
          };
        }
        return {
          statusCode: 400,
          headers,
          body: JSON.stringify({ success: false, error: msg }),
        };
      }

      // Determine exact redirect_uri that Meta called so token exchange matches 100%
      let callbackRedirectUri = redirectUri;
      if (event.rawUrl) {
        try {
          const parsedRaw = new URL(event.rawUrl);
          if (parsedRaw.pathname.includes('/api/instagram/oauth')) {
            callbackRedirectUri = `${parsedRaw.origin}${parsedRaw.pathname}`;
          }
        } catch {}
      }

      let accessToken = '';
      let expiresInSeconds = 5184000;
      let oauthPermissions = [];

      const formParams = new URLSearchParams({
        client_id: creds.appId,
        client_secret: creds.appSecret,
        grant_type: 'authorization_code',
        redirect_uri: callbackRedirectUri,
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

      const igTokenData = Array.isArray(igTokenRes.json?.data)
        ? igTokenRes.json.data[0]
        : igTokenRes.json;

      if (igTokenRes.statusCode === 200 && igTokenData?.access_token) {
        accessToken = igTokenData.access_token;
        if (Array.isArray(igTokenData.permissions)) {
          oauthPermissions = igTokenData.permissions;
        } else if (typeof igTokenData.permissions === 'string') {
          oauthPermissions = igTokenData.permissions.split(',').map((s) => s.trim());
        }

        // Exchange short-lived Instagram User token for 60-day long-lived token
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
        // Fallback: Try Facebook Login for Business token exchange
        const fbTokenRes = await httpsRequest(
          `https://graph.facebook.com/v21.0/oauth/access_token?client_id=${encodeURIComponent(
            creds.appId
          )}&redirect_uri=${encodeURIComponent(
            callbackRedirectUri
          )}&client_secret=${encodeURIComponent(creds.appSecret)}&code=${encodeURIComponent(
            String(code)
          )}`
        );
        if (fbTokenRes.statusCode === 200 && fbTokenRes.json?.access_token) {
          accessToken = fbTokenRes.json.access_token;
          expiresInSeconds = fbTokenRes.json.expires_in || 5184000;

          // Exchange for long-lived Facebook token
          try {
            const fbLongRes = await httpsRequest(
              `https://graph.facebook.com/v21.0/oauth/access_token?grant_type=fb_exchange_token&client_id=${encodeURIComponent(
                creds.appId
              )}&client_secret=${encodeURIComponent(
                creds.appSecret
              )}&fb_exchange_token=${encodeURIComponent(accessToken)}`
            );
            if (fbLongRes.statusCode === 200 && fbLongRes.json?.access_token) {
              accessToken = fbLongRes.json.access_token;
              expiresInSeconds = fbLongRes.json.expires_in || 5184000;
            }
          } catch {}
        } else {
          const errMsg =
            igTokenRes.json?.error_message ||
            igTokenData?.error_message ||
            fbTokenRes.json?.error?.message ||
            'Failed to exchange authorization code with Meta OAuth. Verify your App ID, App Secret, and Redirect URI.';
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

      // Verify identity & actual permissions against Meta Graph API
      const verified = await verifyTokenWithMetaGraph(
        accessToken,
        creds.appId,
        creds.appSecret,
        oauthPermissions
      );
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

      // Subscribe and confirm webhooks with Meta
      const subResult = await subscribeAndConfirmWebhooks(verified);
      const expiresAt =
        verified.tokenExpiresAt ||
        new Date(Date.now() + expiresInSeconds * 1000).toISOString();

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
        messagingPermissionStatus: verified.messagingPermissionStatus,
        permissionsGranted: verified.permissionsGranted,
        webhookSubscribed: subResult.subscribed,
        webhookSubscribedFields: subResult.subscribedFields,
        lastSyncedAt: new Date().toISOString(),
      };

      await saveServerCredentials(updatedCreds);
      const pubConfig = buildSanitizedPublicConfig(
        updatedCreds,
        siteOrigin,
        redirectUri,
        verifyToken
      );
      await writeCloudDoc('instagram_integrations', 'main', pubConfig);

      if (event.httpMethod === 'GET') {
        return {
          statusCode: 302,
          headers: {
            Location: `${siteOrigin}/settings?tab=instagram_integration&ig_oauth=connected&ig_username=${encodeURIComponent(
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
        messagingPermissionStatus: 'pending',
        permissionsGranted: [],
        webhookSubscribed: false,
      };
      await saveServerCredentials(cleared);
      const pubConfig = buildSanitizedPublicConfig(
        cleared,
        siteOrigin,
        redirectUri,
        verifyToken
      );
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

    // 5. DEFAULT ('status'): RETURN REAL VERIFIED STATUS
    // If an accessToken is present (e.g., via environment variables) but not yet verified against Meta Graph API,
    // or if live verification was explicitly requested (?verify=1), verify against Meta now.
    if (
      creds.accessToken &&
      (!creds.igBusinessId || !creds.username || query.verify === '1')
    ) {
      const verified = await verifyTokenWithMetaGraph(
        creds.accessToken,
        creds.appId,
        creds.appSecret,
        creds.permissionsGranted
      );
      if (verified.valid) {
        const subResult = await subscribeAndConfirmWebhooks(verified);
        creds.accessToken = verified.pageAccessToken || creds.accessToken;
        creds.pageAccessToken = verified.pageAccessToken || creds.accessToken;
        creds.apiHost = verified.apiHost;
        creds.tokenExpiresAt =
          verified.tokenExpiresAt ||
          creds.tokenExpiresAt ||
          new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString();
        creds.igBusinessId = verified.igBusinessId;
        creds.igUserId = verified.igUserId;
        creds.username = verified.username;
        creds.displayName = verified.displayName;
        creds.accountType = verified.accountType;
        creds.profilePictureUrl = verified.profilePictureUrl;
        creds.facebookPageId = verified.facebookPageId;
        creds.facebookPageName = verified.facebookPageName;
        creds.messagingPermissionStatus = verified.messagingPermissionStatus;
        creds.permissionsGranted = verified.permissionsGranted;
        creds.webhookSubscribed = subResult.subscribed;
        creds.webhookSubscribedFields = subResult.subscribedFields;
        await saveServerCredentials(creds);
      }
    }

    const pubConfig = buildSanitizedPublicConfig(
      creds,
      siteOrigin,
      redirectUri,
      verifyToken
    );
    await writeCloudDoc('instagram_integrations', 'main', pubConfig);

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
