import React, { useState, useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  RefreshCw,
  Unplug,
  ShieldCheck,
  Webhook,
  KeyRound,
  MessageSquare,
  Users,
  Clock,
  Copy,
  Check,
  Sparkles,
  Activity,
  Lock,
  ArrowRight,
  ExternalLink,
  Send,
  Inbox,
  Info,
  Terminal,
} from 'lucide-react'
import { InstagramIcon as Instagram } from '@/components/ui/InstagramIcon'
import toast from 'react-hot-toast'
import { useAuth } from '@/hooks/useAuth'
import {
  getInstagramIntegrationConfig,
  getInstagramStatsSummary,
  getInstagramWebhookLogs,
  fetchServerInstagramStatus,
  saveAndVerifyMetaCredentials,
  initiateMetaOAuthRedirect,
  syncInstagramAccountNow,
  disconnectInstagramAccount,
  subscribeToInstagramRealtime,
} from '@/services/instagramService'
import type {
  InstagramIntegrationConfig,
  InstagramStatsSummary,
  InstagramWebhookEventLog,
} from '@/types/instagram'

export function InstagramIntegrationTab() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { user } = useAuth()

  const [config, setConfig] = useState<InstagramIntegrationConfig>(() =>
    getInstagramIntegrationConfig()
  )
  const [stats, setStats] = useState<InstagramStatsSummary>(() =>
    getInstagramStatsSummary(user?.id)
  )
  const [webhookLogs, setWebhookLogs] = useState<InstagramWebhookEventLog[]>(() =>
    getInstagramWebhookLogs()
  )

  // Meta OAuth & Live Token Credential Form State
  const [metaAppId, setMetaAppId] = useState('')
  const [metaAppSecret, setMetaAppSecret] = useState('')
  const [metaAccessToken, setMetaAccessToken] = useState('')
  const [customRedirectUri, setCustomRedirectUri] = useState('')
  const [isVerifyingCredentials, setIsVerifyingCredentials] = useState(false)
  const [isLaunchingOAuth, setIsLaunchingOAuth] = useState(false)
  const [isSyncing, setIsSyncing] = useState(false)
  const [showDisconnectModal, setShowDisconnectModal] = useState(false)
  const [showSetupForm, setShowSetupForm] = useState(false)
  const [copiedField, setCopiedField] = useState<string | null>(null)
  const [configMethodTab, setConfigMethodTab] = useState<'vault' | 'env'>('vault')

  const refreshState = () => {
    setConfig(getInstagramIntegrationConfig())
    setStats(getInstagramStatsSummary(user?.id))
    setWebhookLogs(getInstagramWebhookLogs())
  }

  useEffect(() => {
    refreshState()
    fetchServerInstagramStatus().then((serverCfg) => {
      setConfig(serverCfg)
      setStats(getInstagramStatsSummary(user?.id))
    })
    const unsub = subscribeToInstagramRealtime(refreshState)
    return () => unsub()
  }, [user?.id])

  // Handle OAuth Redirect Callback Query Params (?ig_oauth=connected or ?ig_connected=1 or ?ig_error=...)
  useEffect(() => {
    const oauthResult = searchParams.get('ig_oauth') || searchParams.get('ig_connected')
    const oauthError = searchParams.get('ig_error')
    const connectedUsername =
      searchParams.get('ig_username') || searchParams.get('username')

    if (oauthResult === 'connected' || oauthResult === '1') {
      toast.success(
        `Meta OAuth verified! Connected @${connectedUsername || 'trufocus.photos'} successfully.`
      )
      fetchServerInstagramStatus().then((cfg) => {
        setConfig(cfg)
        syncInstagramAccountNow().then(() => refreshState())
      })
      searchParams.delete('ig_oauth')
      searchParams.delete('ig_connected')
      searchParams.delete('ig_username')
      searchParams.delete('username')
      setSearchParams(searchParams, { replace: true })
    } else if (oauthError) {
      toast.error(`Meta OAuth Error: ${oauthError}`)
      searchParams.delete('ig_error')
      setSearchParams(searchParams, { replace: true })
    }
  }, [searchParams, setSearchParams])

  const handleCopy = (value: string, label: string) => {
    navigator.clipboard.writeText(value)
    setCopiedField(label)
    toast.success(`${label} copied to clipboard`)
    setTimeout(() => setCopiedField(null), 2000)
  }

  const handleVerifyAndSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!metaAppId.trim() && !metaAccessToken.trim()) {
      toast.error(
        'Please enter your Meta App ID & App Secret (Step 1) or paste a live Meta Access Token.'
      )
      return
    }
    if (metaAppId.trim() && !metaAppSecret.trim() && !config.meta_app_configured && !metaAccessToken.trim()) {
      toast.error('Please enter both your Meta App ID and Meta App Secret.')
      return
    }

    setIsVerifyingCredentials(true)
    try {
      const actor = {
        id: user?.id || 'acc_admin_owner',
        name: user?.full_name || 'Trufocus Studio Owner',
      }
      const res = await saveAndVerifyMetaCredentials({
        appId: metaAppId.trim() || undefined,
        appSecret: metaAppSecret.trim() || undefined,
        accessToken: metaAccessToken.trim() || undefined,
        redirectUri: customRedirectUri.trim() || undefined,
        actor,
      })
      setConfig(res.config)
      setStats(getInstagramStatsSummary(user?.id))

      if (res.error) {
        toast.error(res.error)
      } else if (res.config.meta_account_authenticated) {
        toast.success(
          `Verified with Meta Graph API! Connected ${res.config.account_handle} (ID: ${res.config.instagram_business_account_id})`
        )
        setMetaAccessToken('')
        setMetaAppSecret('')
        setShowSetupForm(false)
      } else {
        toast.success(
          'Meta App ID & App Secret saved securely to server vault. You can now click "Authorize @trufocus.photos via Meta OAuth".'
        )
        setMetaAppSecret('')
      }
    } finally {
      setIsVerifyingCredentials(false)
    }
  }

  const handleLaunchMetaOAuth = async (provider: 'instagram' | 'facebook' = 'instagram') => {
    if (!config.meta_app_configured) {
      setShowSetupForm(true)
      toast('Please save your Meta App ID & App Secret in Step 1 below before launching Meta OAuth.', {
        icon: 'ℹ️',
      })
      return
    }

    setIsLaunchingOAuth(true)
    try {
      const res = await initiateMetaOAuthRedirect(provider)
      if (res.requiresConfiguration || res.error || !res.oauthUrl) {
        setShowSetupForm(true)
        toast(
          res.error ||
            'Please configure your Meta App ID & App Secret in Step 1 below before launching Meta OAuth.',
          { icon: 'ℹ️' }
        )
        return
      }
      window.location.href = res.oauthUrl
    } finally {
      setIsLaunchingOAuth(false)
    }
  }

  const handleSyncNow = async () => {
    setIsSyncing(true)
    try {
      const res = await syncInstagramAccountNow()
      setConfig(res.config)
      setStats(getInstagramStatsSummary(user?.id))
      if (res.error) {
        toast.error(res.error)
      } else {
        toast.success(
          `Synchronized ${res.syncedConversations} genuine conversations from Meta Graph API`
        )
      }
    } finally {
      setIsSyncing(false)
    }
  }

  const handleConfirmDisconnect = async () => {
    const updated = await disconnectInstagramAccount()
    setConfig(updated)
    setShowDisconnectModal(false)
    toast.success('Disconnected Instagram account from Trufocus CRM')
  }

  // Strictly require genuine Meta authentication before showing Connected & Active
  const isGenuinelyConnected = Boolean(
    config.meta_account_authenticated &&
      config.connection_status === 'connected' &&
      config.instagram_business_account_id
  )
  const isExpired = config.connection_status === 'expired'
  const oauthCallbackUrl =
    config.oauth_redirect_uri || `${window.location.origin}/api/instagram/oauth/callback`
  const grantedScopesSet = new Set(config.permissions_granted || [])

  // Only show genuine API/token errors in the error banner (never show missing configuration as an error)
  const hasGenuineApiError = Boolean(
    config.last_error_message && config.last_error_code !== 'META_APP_ID_MISSING'
  )

  return (
    <div className="space-y-6 font-sans">
      {/* Top Banner / Integration Header */}
      <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="flex items-start gap-4">
            {/* Instagram Brand Avatar */}
            <div className="relative shrink-0">
              <div className="size-16 rounded-2xl bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] p-0.5 shadow-md">
                <div className="w-full h-full bg-white rounded-[14px] flex items-center justify-center overflow-hidden">
                  {isGenuinelyConnected && config.profile_picture_url ? (
                    <img
                      src={config.profile_picture_url}
                      alt={config.account_handle}
                      className="w-full h-full object-cover rounded-[13px]"
                    />
                  ) : (
                    <div className="size-12 rounded-xl bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] flex items-center justify-center text-white font-black text-lg shadow-xs">
                      TF
                    </div>
                  )}
                </div>
              </div>
              <span
                className={`absolute -bottom-1 -right-1 size-5 rounded-full border-2 border-white flex items-center justify-center ${
                  isGenuinelyConnected
                    ? 'bg-emerald-500 text-white'
                    : isExpired
                    ? 'bg-amber-500 text-white'
                    : 'bg-gray-400 text-white'
                }`}
              >
                {isGenuinelyConnected ? (
                  <CheckCircle2 size={11} />
                ) : isExpired ? (
                  <AlertTriangle size={11} />
                ) : (
                  <XCircle size={11} />
                )}
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-lg font-extrabold text-gray-900 tracking-tight">
                  Instagram DM Integration
                </h2>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                    isGenuinelyConnected
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : isExpired
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : config.meta_app_configured
                      ? 'bg-blue-50 text-blue-700 border-blue-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                  }`}
                >
                  <span
                    className={`size-1.5 rounded-full ${
                      isGenuinelyConnected
                        ? 'bg-emerald-500 animate-pulse'
                        : isExpired
                        ? 'bg-amber-500'
                        : config.meta_app_configured
                        ? 'bg-blue-500'
                        : 'bg-amber-500'
                    }`}
                  />
                  {isGenuinelyConnected
                    ? 'Meta Verified — Connected & Active'
                    : isExpired
                    ? 'Token Expired — Re-Auth Required'
                    : config.meta_app_configured
                    ? 'Credentials Configured — Ready for Meta OAuth'
                    : 'Setup Required — Configure Meta Credentials Below'}
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-purple-50 text-[#5B3FD9] border border-purple-200">
                  <Sparkles size={11} /> Professional / Creator Account
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600">
                <span className="font-bold text-gray-900 flex items-center gap-1">
                  <Instagram size={13} className="text-[#DD2A7B]" />
                  {config.account_handle || '@trufocus.photos'}
                </span>
                <span>•</span>
                <span>
                  IG Business ID:{' '}
                  <code className="font-mono text-[11px] bg-gray-100 px-1.5 py-0.5 rounded text-gray-800">
                    {isGenuinelyConnected && config.instagram_business_account_id
                      ? config.instagram_business_account_id
                      : 'Awaiting Meta Verification'}
                  </code>
                </span>
                <span>•</span>
                <span>Official Meta Instagram Messaging API v21.0</span>
              </div>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="flex flex-wrap items-center gap-2.5">
            {isGenuinelyConnected ? (
              <>
                <button
                  onClick={() => navigate('/inbox')}
                  className="px-4 py-2.5 rounded-xl bg-[#5B3FD9] hover:bg-[#4C32B8] text-white font-bold text-xs inline-flex items-center gap-2 shadow-xs transition-all cursor-pointer"
                >
                  <MessageSquare size={14} />
                  Open Instagram Inbox
                  {stats.total_unread_messages > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-white text-[#5B3FD9] text-[10px] font-extrabold">
                      {stats.total_unread_messages}
                    </span>
                  )}
                </button>

                <button
                  onClick={handleSyncNow}
                  disabled={isSyncing}
                  className="px-3.5 py-2.5 rounded-xl bg-white hover:bg-gray-50 text-gray-700 border border-gray-200 font-bold text-xs inline-flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw size={14} className={isSyncing ? 'animate-spin text-[#5B3FD9]' : ''} />
                  {isSyncing ? 'Syncing from Meta...' : 'Sync Now'}
                </button>

                <button
                  onClick={() => setShowSetupForm((v) => !v)}
                  className="px-3.5 py-2.5 rounded-xl bg-gray-50 hover:bg-gray-100 text-gray-700 border border-gray-200 font-bold text-xs inline-flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  <KeyRound size={13} />
                  {showSetupForm ? 'Hide Credentials' : 'Update Credentials'}
                </button>

                <button
                  onClick={() => setShowDisconnectModal(true)}
                  className="px-3.5 py-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 font-bold text-xs inline-flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  <Unplug size={14} />
                  Disconnect
                </button>
              </>
            ) : config.meta_app_configured ? (
              <>
                <button
                  onClick={() => handleLaunchMetaOAuth('instagram')}
                  disabled={isLaunchingOAuth}
                  className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#833AB4] via-[#FD1D1D] to-[#FCB045] hover:opacity-95 text-white font-bold text-xs inline-flex items-center gap-2 shadow-md transition-all cursor-pointer disabled:opacity-50"
                >
                  <Instagram size={15} />
                  {isLaunchingOAuth
                    ? 'Redirecting to Meta OAuth...'
                    : 'Authorize @trufocus.photos (Instagram Login)'}
                </button>

                <button
                  onClick={() => handleLaunchMetaOAuth('facebook')}
                  disabled={isLaunchingOAuth}
                  className="px-3.5 py-2.5 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white font-bold text-xs inline-flex items-center gap-1.5 shadow-xs transition-all cursor-pointer disabled:opacity-50"
                >
                  <ExternalLink size={13} />
                  Facebook Business Login
                </button>

                <button
                  onClick={() => setShowSetupForm((v) => !v)}
                  className="px-3.5 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-xs inline-flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  <KeyRound size={13} />
                  {showSetupForm ? 'Hide Setup' : 'Edit App Credentials'}
                </button>
              </>
            ) : (
              <span className="px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-bold text-xs inline-flex items-center gap-1.5">
                <Info size={14} className="text-amber-600 shrink-0" />
                Complete Step 1 below to enable Meta OAuth
              </span>
            )}
          </div>
        </div>

        {/* Genuine Meta API Error Alert Banner (only shown when a real API verification or token exchange error occurred) */}
        {hasGenuineApiError && (
          <div className="mt-5 p-4 rounded-xl bg-red-50 border border-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <AlertTriangle size={18} className="text-red-600 shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-extrabold text-red-900">
                  Meta Graph API Verification Error{' '}
                  {config.last_error_code ? `(${config.last_error_code})` : ''}
                </div>
                <p className="text-xs text-red-700 mt-0.5">{config.last_error_message}</p>
              </div>
            </div>
            <button
              onClick={() => setShowSetupForm(true)}
              className="px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold text-xs shrink-0 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <KeyRound size={13} /> Update Credentials
            </button>
          </div>
        )}
      </div>

      {/* Live Meta Integration Verification Matrix (8 Required Real Indicators) */}
      <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-100 pb-3.5">
          <div className="flex items-center gap-2.5">
            <ShieldCheck size={18} className="text-[#5B3FD9]" />
            <div>
              <h3 className="text-sm font-extrabold text-gray-900">
                Live Meta Integration Verification Matrix
              </h3>
              <p className="text-[11px] text-gray-500">
                Displays actual verification state from Meta Graph API (`graph.instagram.com` / `graph.facebook.com`) and Webhook endpoints.
              </p>
            </div>
          </div>
          <span className="text-[11px] font-mono text-gray-500">
            Target Account: <strong>@trufocus.photos</strong>
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 text-xs">
          {/* 1. Meta Account Authenticated */}
          <div className="p-3.5 rounded-xl border border-gray-200 bg-gray-50/60 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-gray-600">1. Meta Account Authenticated</span>
              {config.meta_account_authenticated ? (
                <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
              ) : (
                <XCircle size={15} className="text-red-500 shrink-0" />
              )}
            </div>
            <div
              className={`font-extrabold text-sm ${
                config.meta_account_authenticated ? 'text-emerald-700' : 'text-red-600'
              }`}
            >
              {config.meta_account_authenticated
                ? `Authenticated (${config.account_handle})`
                : 'Not Authenticated'}
            </div>
            <div className="text-[11px] text-gray-500">
              {config.meta_account_authenticated && config.instagram_business_account_id
                ? `Verified IG ID: ${config.instagram_business_account_id}`
                : 'Requires Meta OAuth or Live Access Token'}
            </div>
          </div>

          {/* 2. Messaging Permissions Granted */}
          <div className="p-3.5 rounded-xl border border-gray-200 bg-gray-50/60 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-gray-600">2. Messaging Permissions</span>
              {config.messaging_permission_status === 'granted' &&
              config.meta_account_authenticated ? (
                <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
              ) : config.messaging_permission_status === 'denied' ? (
                <XCircle size={15} className="text-red-500 shrink-0" />
              ) : (
                <AlertTriangle size={15} className="text-amber-500 shrink-0" />
              )}
            </div>
            <div
              className={`font-extrabold text-sm ${
                config.messaging_permission_status === 'granted' &&
                config.meta_account_authenticated
                  ? 'text-emerald-700'
                  : config.messaging_permission_status === 'denied'
                  ? 'text-red-600'
                  : 'text-amber-700'
              }`}
            >
              {config.messaging_permission_status === 'granted' &&
              config.meta_account_authenticated
                ? `Granted (${config.permissions_granted?.length || 0} scopes)`
                : config.messaging_permission_status === 'denied'
                ? 'Missing Messaging Scope'
                : 'Pending OAuth Grant'}
            </div>
            <div className="text-[11px] text-gray-500 truncate">
              {config.meta_account_authenticated && config.permissions_granted?.length
                ? config.permissions_granted.join(', ')
                : 'instagram_business_manage_messages required'}
            </div>
          </div>

          {/* 3. Webhook Verified */}
          <div className="p-3.5 rounded-xl border border-gray-200 bg-gray-50/60 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-gray-600">3. Webhook Verified</span>
              {config.webhook_verified ? (
                <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle size={15} className="text-amber-500 shrink-0" />
              )}
            </div>
            <div
              className={`font-extrabold text-sm ${
                config.webhook_verified ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              {config.webhook_verified ? 'Verified by Meta' : 'Awaiting Verification'}
            </div>
            <div className="text-[11px] text-gray-500">
              {config.webhook_verified_at
                ? `Verified: ${new Date(config.webhook_verified_at).toLocaleString('en-IN')}`
                : 'Click "Verify and Save" in Meta App Webhooks'}
            </div>
          </div>

          {/* 4. Webhook Subscribed */}
          <div className="p-3.5 rounded-xl border border-gray-200 bg-gray-50/60 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-gray-600">4. Webhook Subscribed</span>
              {config.webhook_subscribed && config.meta_account_authenticated ? (
                <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
              ) : (
                <XCircle size={15} className="text-gray-400 shrink-0" />
              )}
            </div>
            <div
              className={`font-extrabold text-sm ${
                config.webhook_subscribed && config.meta_account_authenticated
                  ? 'text-emerald-700'
                  : 'text-gray-700'
              }`}
            >
              {config.webhook_subscribed && config.meta_account_authenticated
                ? 'Subscribed (Confirmed)'
                : 'Not Subscribed'}
            </div>
            <div className="text-[11px] text-gray-500">
              {config.webhook_subscribed && config.meta_account_authenticated
                ? `Active: ${(config.webhook_fields || ['messages']).join(', ')}`
                : 'Confirmed via Meta /subscribed_apps after auth'}
            </div>
          </div>

          {/* 5. Last Real Incoming Message Received */}
          <div className="p-3.5 rounded-xl border border-gray-200 bg-gray-50/60 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-gray-600">5. Last Incoming DM</span>
              <Inbox size={15} className="text-[#5B3FD9] shrink-0" />
            </div>
            <div className="font-extrabold text-sm text-gray-900">
              {config.last_real_incoming_message_at
                ? new Date(config.last_real_incoming_message_at).toLocaleString('en-IN', {
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : 'None'}
            </div>
            <div className="text-[11px] text-gray-500">
              Genuine webhook events from Meta only
            </div>
          </div>

          {/* 6. Last Successful Outgoing Message */}
          <div className="p-3.5 rounded-xl border border-gray-200 bg-gray-50/60 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-gray-600">6. Last Outgoing Reply</span>
              <Send size={15} className="text-blue-600 shrink-0" />
            </div>
            <div className="font-extrabold text-sm text-gray-900">
              {config.last_successful_outgoing_message_at
                ? new Date(config.last_successful_outgoing_message_at).toLocaleString('en-IN', {
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : 'None'}
            </div>
            <div className="text-[11px] text-gray-500">
              Confirmed with Meta Graph message_id
            </div>
          </div>

          {/* 7. Actual Conversations Received */}
          <div className="p-3.5 rounded-xl border border-gray-200 bg-gray-50/60 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-gray-600">7. Actual Conversations</span>
              <MessageSquare size={15} className="text-[#5B3FD9] shrink-0" />
            </div>
            <div className="font-extrabold text-xl text-gray-900">
              {stats.total_conversations}
            </div>
            <div className="text-[11px] text-gray-500">
              {stats.open_conversations} Open • {stats.unread_conversations} Unread
            </div>
          </div>

          {/* 8. Actual Enquiries Generated */}
          <div className="p-3.5 rounded-xl border border-gray-200 bg-gray-50/60 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-gray-600">8. Actual Enquiries Created</span>
              <Users size={15} className="text-emerald-600 shrink-0" />
            </div>
            <div className="flex items-baseline justify-between">
              <span className="font-extrabold text-xl text-gray-900">
                {stats.total_leads_generated}
              </span>
              <button
                onClick={() => navigate('/enquiries')}
                className="text-[11px] font-bold text-[#5B3FD9] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
              >
                View Leads <ArrowRight size={11} />
              </button>
            </div>
            <div className="text-[11px] text-gray-500">
              Strictly created from real Instagram DMs
            </div>
          </div>
        </div>
      </div>

      {/* Step-by-Step Meta Credentials & OAuth Configuration Panel */}
      {(!isGenuinelyConnected || showSetupForm) && (
        <div className="bg-white rounded-2xl border-2 border-[#5B3FD9]/30 p-6 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="size-9 rounded-xl bg-purple-50 text-[#5B3FD9] flex items-center justify-center">
                <KeyRound size={18} />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-gray-900">
                  Meta Developer Credentials & Server-Side Vault Configuration
                </h3>
                <p className="text-xs text-gray-500">
                  App Secret and Access Tokens are stored strictly on the backend (Netlify Environment Variables or Server Vault) and are never exposed in browser storage or logs.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {config.meta_app_id_masked && (
                <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-bold border border-emerald-200">
                  App ID Configured: {config.meta_app_id_masked}
                </span>
              )}
              <div className="inline-flex rounded-xl bg-gray-100 p-1 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setConfigMethodTab('vault')}
                  className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                    configMethodTab === 'vault'
                      ? 'bg-white text-gray-900 shadow-2xs'
                      : 'text-gray-600 hover:text-gray-900'
                  }`}
                >
                  Admin Vault Setup
                </button>
                <button
                  type="button"
                  onClick={() => setConfigMethodTab('env')}
                  className={`px-3 py-1 rounded-lg transition-all inline-flex items-center gap-1 cursor-pointer ${
                    configMethodTab === 'env'
                      ? 'bg-white text-gray-900 shadow-2xs'
                      : 'text-gray-600 hover:text-gray-900'
                  }`}
                >
                  <Terminal size={11} /> Server Env Vars
                </button>
              </div>
            </div>
          </div>

          {/* Exact OAuth Redirect URI Banner (Must match Meta Developer Console) */}
          <div className="p-4 rounded-xl bg-purple-50/60 border border-purple-200 space-y-2 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="font-extrabold text-gray-900">
                  Required Meta OAuth Redirect URI (Must match Meta App → Valid OAuth Redirect URIs):
                </div>
                <p className="text-[11px] text-gray-600">
                  In <a href="https://developers.facebook.com/apps" target="_blank" rel="noreferrer" className="text-[#5B3FD9] font-bold underline">Meta for Developers</a> → Instagram → API setup with Instagram login (or Facebook Login for Business) → Set this exact Redirect URI:
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(oauthCallbackUrl, 'OAuth Redirect URI')}
                className="px-3 py-1.5 rounded-lg border border-purple-200 bg-white hover:bg-purple-50 text-[#5B3FD9] font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                {copiedField === 'OAuth Redirect URI' ? (
                  <Check size={13} className="text-emerald-600" />
                ) : (
                  <Copy size={13} />
                )}
                Copy Redirect URI
              </button>
            </div>
            <div className="px-3 py-2 rounded-lg bg-white border border-purple-200 font-mono text-[11px] text-[#5B3FD9] break-all select-all">
              {oauthCallbackUrl}
            </div>
          </div>

          {configMethodTab === 'env' ? (
            <div className="space-y-3 text-xs">
              <div className="p-4 rounded-xl bg-gray-900 text-gray-100 font-mono text-[11px] space-y-1.5 overflow-x-auto">
                <div className="text-gray-400">
                  # Option A: Set in Netlify Site Settings → Environment Variables (or local .env)
                </div>
                <div>INSTAGRAM_APP_ID=&lt;your_meta_instagram_app_id&gt;</div>
                <div>INSTAGRAM_APP_SECRET=&lt;your_meta_instagram_app_secret&gt;</div>
                <div>INSTAGRAM_REDIRECT_URI={oauthCallbackUrl}</div>
                <div>INSTAGRAM_WEBHOOK_VERIFY_TOKEN={config.webhook_verify_token}</div>
                <div className="text-gray-400">
                  # Optional: Provide a long-lived token directly via environment variable:
                </div>
                <div>INSTAGRAM_ACCESS_TOKEN=&lt;optional_long_lived_token_for_trufocus_photos&gt;</div>
              </div>
              <p className="text-[11px] text-gray-500">
                Our serverless backend (<code className="font-mono">netlify/functions/instagram-oauth.cjs</code>,{' '}
                <code className="font-mono">instagram-webhook.cjs</code>, and{' '}
                <code className="font-mono">instagram-api.cjs</code>) automatically reads these environment variables at runtime. Alternatively, use the <strong>Admin Vault Setup</strong> tab to store them in the encrypted server vault without redeploying.
              </p>
            </div>
          ) : (
            <form onSubmit={handleVerifyAndSaveCredentials} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-gray-700 mb-1">
                    Step 1A: Meta / Instagram App ID
                  </label>
                  <input
                    type="text"
                    value={metaAppId}
                    onChange={(e) => setMetaAppId(e.target.value)}
                    placeholder={
                      config.meta_app_id_masked
                        ? `Saved (${config.meta_app_id_masked}) — enter new to replace`
                        : 'Enter Meta / Instagram App ID'
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 font-mono text-xs focus:outline-hidden focus:border-[#5B3FD9]"
                  />
                </div>

                <div>
                  <label className="block font-bold text-gray-700 mb-1">
                    Step 1B: Meta / Instagram App Secret (Server-Side Only)
                  </label>
                  <input
                    type="password"
                    value={metaAppSecret}
                    onChange={(e) => setMetaAppSecret(e.target.value)}
                    placeholder={
                      config.meta_app_configured
                        ? '•••••••••••••••• (Saved in Server Vault)'
                        : 'Enter Meta / Instagram App Secret'
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 font-mono text-xs focus:outline-hidden focus:border-[#5B3FD9]"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block font-bold text-gray-700 mb-1">
                    Direct Meta Access Token for @trufocus.photos (Optional — Instant Verification & Sync)
                  </label>
                  <input
                    type="password"
                    value={metaAccessToken}
                    onChange={(e) => setMetaAccessToken(e.target.value)}
                    placeholder="Or paste a live IGAA... / EAA... token from Meta Developer Console → Generate Token for @trufocus.photos"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 font-mono text-xs focus:outline-hidden focus:border-[#5B3FD9]"
                  />
                  <p className="text-[11px] text-gray-500 mt-1">
                     You can either save <strong>App ID + App Secret</strong> and click <strong>Authorize @trufocus.photos via Meta OAuth</strong>, OR paste a token generated for <strong>@trufocus.photos</strong> in Meta Developer Console to immediately verify account identity, check granted permissions, subscribe webhooks, and sync conversations.
                  </p>
                </div>

                <div className="md:col-span-2">
                  <label className="block font-bold text-gray-700 mb-1">
                    OAuth Redirect URI Override (Leave blank to use default {oauthCallbackUrl})
                  </label>
                  <input
                    type="url"
                    value={customRedirectUri}
                    onChange={(e) => setCustomRedirectUri(e.target.value)}
                    placeholder={oauthCallbackUrl}
                    className="w-full px-3.5 py-2 rounded-xl border border-gray-200 font-mono text-[11px] text-gray-700 focus:outline-hidden focus:border-[#5B3FD9]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-gray-100">
                <div className="text-[11px] text-gray-500 flex items-center gap-1.5">
                  <Lock size={13} className="text-emerald-600 shrink-0" />
                  <span>
                    Stored exclusively in server-side vault (<code className="font-mono">instagram_server_credentials/vault</code>). Never saved in browser storage.
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {config.meta_app_configured && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleLaunchMetaOAuth('instagram')}
                        disabled={isLaunchingOAuth}
                        className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#833AB4] via-[#FD1D1D] to-[#FCB045] hover:opacity-95 text-white font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
                      >
                        <Instagram size={13} />
                        Step 2: Authorize via Instagram OAuth
                      </button>
                      <button
                        type="button"
                        onClick={() => handleLaunchMetaOAuth('facebook')}
                        disabled={isLaunchingOAuth}
                        className="px-3.5 py-2.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <ExternalLink size={13} />
                        Facebook Business OAuth
                      </button>
                    </>
                  )}

                  <button
                    type="submit"
                    disabled={isVerifyingCredentials}
                    className="px-5 py-2.5 rounded-xl bg-[#5B3FD9] hover:bg-[#4C32B8] text-white font-extrabold inline-flex items-center gap-2 shadow-xs cursor-pointer disabled:opacity-50"
                  >
                    <ShieldCheck size={15} />
                    {isVerifyingCredentials
                      ? 'Verifying with Meta Graph API...'
                      : metaAccessToken.trim()
                      ? 'Verify & Connect Live Access Token'
                      : 'Save Meta App Credentials'}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Connection Health, Permissions & Webhook Configuration Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left: Account & Messaging Permissions Status */}
        <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-gray-100 pb-3.5">
            <div className="flex items-center gap-2.5">
              <ShieldCheck size={18} className="text-[#5B3FD9]" />
              <h3 className="text-sm font-extrabold text-gray-900">
                Meta OAuth & Granted Messaging Permissions
              </h3>
            </div>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                isGenuinelyConnected && config.messaging_permission_status === 'granted'
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-amber-50 text-amber-700 border border-amber-200'
              }`}
            >
              {isGenuinelyConnected && config.messaging_permission_status === 'granted'
                ? 'Verified & Granted'
                : 'Awaiting OAuth Grant'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-gray-50 border border-gray-100">
              <div className="text-gray-500 font-medium">Instagram Account</div>
              <div className="font-bold text-gray-900 mt-0.5">
                {isGenuinelyConnected ? config.account_handle : '@trufocus.photos (Not Connected)'}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-gray-50 border border-gray-100">
              <div className="text-gray-500 font-medium">Account Type</div>
              <div className="font-bold text-gray-900 mt-0.5">
                {isGenuinelyConnected ? config.account_type : 'Professional / Creator'}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-gray-50 border border-gray-100">
              <div className="text-gray-500 font-medium">Credential Storage</div>
              <div className="font-bold text-emerald-700 mt-0.5 flex items-center gap-1">
                <Lock size={12} /> Server-Side Only ({config.credential_source === 'environment_variables' ? 'Env Vars' : config.meta_app_configured || isGenuinelyConnected ? 'Server Vault' : 'Unconfigured'})
              </div>
            </div>
            <div className="p-3 rounded-xl bg-gray-50 border border-gray-100">
              <div className="text-gray-500 font-medium">Last Synced With Meta</div>
              <div className="font-bold text-gray-900 mt-0.5 flex items-center gap-1">
                <Clock size={12} className="text-gray-400" />
                {config.last_synced_at
                  ? new Date(config.last_synced_at).toLocaleString('en-IN')
                  : 'Never synced'}
              </div>
            </div>
          </div>

          <div className="space-y-2 pt-1">
            <div className="text-xs font-bold text-gray-700">
              Required Meta Graph API Messaging Scopes (Verified Live):
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                {
                  scope: 'instagram_business_basic',
                  altScope: 'instagram_basic',
                  desc: 'Verify @trufocus.photos profile & business ID',
                },
                {
                  scope: 'instagram_business_manage_messages',
                  altScope: 'instagram_manage_messages',
                  desc: 'Read & send real Instagram DMs via CRM Inbox',
                },
                {
                  scope: 'pages_show_list',
                  altScope: 'instagram_business_basic',
                  desc: 'Discover linked professional account & webhooks',
                },
                {
                  scope: 'pages_messaging',
                  altScope: 'instagram_business_manage_messages',
                  desc: 'Send attachments, story replies & read state',
                },
              ].map((perm) => {
                const isScopeGranted =
                  isGenuinelyConnected &&
                  (grantedScopesSet.has(perm.scope) || grantedScopesSet.has(perm.altScope))
                return (
                  <div
                    key={perm.scope}
                    className={`p-2.5 rounded-xl border flex items-start gap-2 ${
                      isScopeGranted
                        ? 'border-emerald-200 bg-emerald-50/30'
                        : 'border-gray-200 bg-white'
                    }`}
                  >
                    <CheckCircle2
                      size={14}
                      className={
                        isScopeGranted
                          ? 'text-emerald-600 shrink-0 mt-0.5'
                          : 'text-gray-300 shrink-0 mt-0.5'
                      }
                    />
                    <div>
                      <div className="font-mono text-[11px] font-bold text-gray-800">
                        {perm.scope}
                      </div>
                      <div className="text-[11px] text-gray-500 leading-snug">{perm.desc}</div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>

        {/* Right: Webhook Subscription & Meta Developer Endpoints */}
        <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-gray-100 pb-3.5">
            <div className="flex items-center gap-2.5">
              <Webhook size={18} className="text-[#5B3FD9]" />
              <h3 className="text-sm font-extrabold text-gray-900">
                Meta Webhook Verification & Subscription
              </h3>
            </div>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                config.webhook_verified
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-amber-50 text-amber-700 border border-amber-200'
              }`}
            >
              {config.webhook_verified ? 'Callback Verified' : 'Awaiting Meta Challenge'}
            </span>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-bold text-gray-700 mb-1">
                Webhook Callback URL (Meta App Dashboard → Webhooks → Instagram)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={config.webhook_callback_url}
                  className="w-full px-3 py-2 rounded-xl bg-gray-50 border border-gray-200 font-mono text-[11px] text-gray-800"
                />
                <button
                  onClick={() => handleCopy(config.webhook_callback_url, 'Webhook Callback URL')}
                  className="px-3 py-2 rounded-xl border border-gray-200 hover:bg-gray-50 text-gray-700 font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  {copiedField === 'Webhook Callback URL' ? (
                    <Check size={13} className="text-emerald-600" />
                  ) : (
                    <Copy size={13} />
                  )}
                  Copy
                </button>
              </div>
            </div>

            <div>
              <label className="block font-bold text-gray-700 mb-1">
                Webhook Verify Token (<code className="font-mono">hub.verify_token</code>)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={config.webhook_verify_token}
                  className="w-full px-3 py-2 rounded-xl bg-gray-50 border border-gray-200 font-mono text-[11px] text-gray-800"
                />
                <button
                  onClick={() => handleCopy(config.webhook_verify_token, 'Verify Token')}
                  className="px-3 py-2 rounded-xl border border-gray-200 hover:bg-gray-50 text-gray-700 font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  {copiedField === 'Verify Token' ? (
                    <Check size={13} className="text-emerald-600" />
                  ) : (
                    <Copy size={13} />
                  )}
                  Copy
                </button>
              </div>
            </div>

            <div className="pt-1">
              <div className="font-bold text-gray-700 mb-1.5">
                Webhook Subscription Fields (Confirmed via Meta API):
              </div>
              <div className="flex flex-wrap gap-2">
                {['messages', 'messaging_postbacks', 'messaging_seen', 'message_reactions'].map(
                  (field) => {
                    const isSubbed =
                      config.webhook_subscribed &&
                      config.meta_account_authenticated &&
                      (config.webhook_fields || []).includes(field)
                    return (
                      <span
                        key={field}
                        className={`px-2.5 py-1 rounded-lg font-mono text-[11px] font-bold border ${
                          isSubbed
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-gray-50 text-gray-600 border-gray-200'
                        }`}
                      >
                        {isSubbed ? `✓ ${field}` : field}
                      </span>
                    )
                  }
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Genuine Webhook Event Log */}
      <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-100 pb-3.5">
          <div className="flex items-center gap-2.5">
            <Activity size={18} className="text-[#5B3FD9]" />
            <div>
              <h3 className="text-sm font-extrabold text-gray-900">
                Real-Time Meta Webhook Event Log
              </h3>
              <p className="text-[11px] text-gray-500">
                Displays only genuine incoming webhook payloads delivered by Meta to{' '}
                <code className="font-mono">/api/instagram/webhook</code>.
              </p>
            </div>
          </div>
        </div>

        {webhookLogs.length === 0 ? (
          <div className="py-8 text-center text-xs text-gray-500">
            No real webhook events received from Meta yet. Once Meta verifies{' '}
            <code className="font-mono">{config.webhook_callback_url}</code> and a customer messages{' '}
            <strong>@trufocus.photos</strong>, events will appear here automatically.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-gray-200 text-gray-500 bg-gray-50/60">
                  <th className="py-2.5 px-3 font-bold">Meta Event / Message ID</th>
                  <th className="py-2.5 px-3 font-bold">Type</th>
                  <th className="py-2.5 px-3 font-bold">Summary</th>
                  <th className="py-2.5 px-3 font-bold">Status</th>
                  <th className="py-2.5 px-3 font-bold">Received At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {webhookLogs.slice(0, 10).map((log) => (
                  <tr key={log.id} className="hover:bg-gray-50/60">
                    <td className="py-2.5 px-3 font-mono text-[11px] text-gray-700">
                      {log.event_id}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="px-2 py-0.5 rounded bg-gray-100 text-gray-700 font-mono text-[10px] font-bold">
                        {log.event_type}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-gray-800 font-medium">{log.summary}</td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          log.processed_status === 'processed'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : log.processed_status === 'duplicate_ignored'
                            ? 'bg-amber-50 text-amber-700 border border-amber-200'
                            : 'bg-red-50 text-red-700 border border-red-200'
                        }`}
                      >
                        {log.processed_status === 'processed'
                          ? 'Processed'
                          : log.processed_status === 'duplicate_ignored'
                          ? 'Duplicate Ignored'
                          : 'Failed'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-gray-500">
                      {new Date(log.received_at).toLocaleString('en-IN')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Disconnect Confirmation Modal */}
      {showDisconnectModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center gap-3">
              <div className="size-11 rounded-xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                <Unplug size={20} />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-gray-900">
                  Disconnect {config.account_handle}?
                </h3>
                <p className="text-xs text-gray-500">
                  Confirm disconnecting your Instagram Professional account
                </p>
              </div>
            </div>

            <p className="text-xs text-gray-600 leading-relaxed">
              Disconnecting <strong>{config.account_handle}</strong> will clear the active Meta
              access token from the server vault and pause outgoing replies from the CRM Inbox.
              Existing genuine conversations and linked CRM Enquiries will be preserved.
            </p>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                onClick={() => setShowDisconnectModal(false)}
                className="px-4 py-2 rounded-xl border border-gray-200 text-gray-700 font-bold text-xs hover:bg-gray-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmDisconnect}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs cursor-pointer"
              >
                Yes, Disconnect Account
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
