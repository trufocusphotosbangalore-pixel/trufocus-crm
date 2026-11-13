import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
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
  Send,
  Sparkles,
  Activity,
  Lock,
  ArrowRight,
  RotateCcw,
} from 'lucide-react'
import { InstagramIcon as Instagram } from '@/components/ui/InstagramIcon'
import toast from 'react-hot-toast'
import { useAuth } from '@/hooks/useAuth'
import {
  getInstagramIntegrationConfig,
  getInstagramStatsSummary,
  getInstagramWebhookLogs,
  initiateMetaOAuthConnect,
  syncInstagramAccountNow,
  disconnectInstagramAccount,
  simulateExpiredOrRevokedToken,
  receiveIncomingInstagramWebhookDM,
  subscribeToInstagramRealtime,
} from '@/services/instagramService'
import type {
  InstagramIntegrationConfig,
  InstagramStatsSummary,
  InstagramWebhookEventLog,
} from '@/types/instagram'

export function InstagramIntegrationTab() {
  const navigate = useNavigate()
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

  const [isConnecting, setIsConnecting] = useState(false)
  const [isSyncing, setIsSyncing] = useState(false)
  const [showDisconnectModal, setShowDisconnectModal] = useState(false)
  const [copiedField, setCopiedField] = useState<string | null>(null)

  // Test Webhook Simulator state (for Phase 10 end-to-end verification)
  const [showTestWebhookModal, setShowTestWebhookModal] = useState(false)
  const [simUsername, setSimUsername] = useState('kavya.sharma.weddings')
  const [simName, setSimName] = useState('Kavya Sharma')
  const [simUserId, setSimUserId] = useState('178492019489912')
  const [simMessage, setSimMessage] = useState(
    'Hi @trufocus.photos! We are planning our wedding on Feb 14, 2027 at ITC Gardenia, Bangalore. My number is +91 98801 23456. Can you share your candid + cinematic package?'
  )
  const [simMid, setSimMid] = useState(`mid.ig_live_${Date.now()}`)

  const refreshState = () => {
    setConfig(getInstagramIntegrationConfig())
    setStats(getInstagramStatsSummary(user?.id))
    setWebhookLogs(getInstagramWebhookLogs())
  }

  useEffect(() => {
    refreshState()
    const unsub = subscribeToInstagramRealtime(refreshState)
    return () => unsub()
  }, [user?.id])

  const handleCopy = (value: string, label: string) => {
    navigator.clipboard.writeText(value)
    setCopiedField(label)
    toast.success(`${label} copied to clipboard`)
    setTimeout(() => setCopiedField(null), 2000)
  }

  const handleConnectAccount = async () => {
    setIsConnecting(true)
    try {
      const actor = {
        id: user?.id || 'acc_admin_owner',
        name: user?.full_name || 'Trufocus Studio Owner',
      }
      const res = await initiateMetaOAuthConnect(actor)
      setConfig(res.config)
      setStats(getInstagramStatsSummary(user?.id))
      if (res.error) {
        toast.error(res.error)
      } else {
        toast.success('Successfully connected @trufocus.photos via Meta OAuth!')
      }
    } finally {
      setIsConnecting(false)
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
          `Synchronized ${res.syncedConversations} conversations from @trufocus.photos`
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
    toast.success('Disconnected @trufocus.photos from Trufocus CRM')
  }

  const handleSimulateTokenExpiry = () => {
    const updated = simulateExpiredOrRevokedToken()
    setConfig(updated)
    toast.error('Simulated OAuth token expiry (#190) for testing recovery workflow.')
  }

  const handleSendTestWebhookDM = async (sendDuplicateMid = false) => {
    if (!simUsername.trim() || !simMessage.trim()) {
      toast.error('Please enter both an Instagram username and message text.')
      return
    }
    const targetMid = sendDuplicateMid ? simMid : `mid.ig_live_${Date.now()}`
    if (!sendDuplicateMid) setSimMid(targetMid)

    const result = await receiveIncomingInstagramWebhookDM({
      instagram_user_id: simUserId.trim() || `1784920${Date.now().toString().slice(-8)}`,
      participant_username: simUsername.trim(),
      participant_name: simName.trim() || simUsername.trim(),
      text_content: simMessage.trim(),
      message_mid: targetMid,
    })

    refreshState()
    if (result.duplicate) {
      toast('Duplicate Webhook Event Ignored (Idempotency verified!)', {
        icon: '🛡️',
      })
    } else {
      toast.success(
        `New Instagram DM received from @${result.conversation.participant_username}!`
      )
      setShowTestWebhookModal(false)
    }
  }

  const isConnected = config.connection_status === 'connected'
  const isExpired = config.connection_status === 'expired'

  return (
    <div className="space-y-6 font-sans">
      {/* Top Banner / Integration Header */}
      <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="flex items-start gap-4">
            {/* Instagram Brand Avatar */}
            <div className="relative shrink-0">
              <div className="size-16 rounded-2xl bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] p-0.5 shadow-md">
                <div className="w-full h-full bg-white rounded-[14px] flex items-center justify-center">
                  <div className="size-12 rounded-xl bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] flex items-center justify-center text-white font-black text-lg shadow-xs">
                    TF
                  </div>
                </div>
              </div>
              <span
                className={`absolute -bottom-1 -right-1 size-5 rounded-full border-2 border-white flex items-center justify-center ${
                  isConnected
                    ? 'bg-emerald-500 text-white'
                    : isExpired
                    ? 'bg-amber-500 text-white'
                    : 'bg-gray-400 text-white'
                }`}
              >
                {isConnected ? (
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
                    isConnected
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : isExpired
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : 'bg-gray-100 text-gray-600 border-gray-200'
                  }`}
                >
                  <span
                    className={`size-1.5 rounded-full ${
                      isConnected
                        ? 'bg-emerald-500 animate-pulse'
                        : isExpired
                        ? 'bg-amber-500'
                        : 'bg-gray-400'
                    }`}
                  />
                  {isConnected
                    ? 'Connected & Active'
                    : isExpired
                    ? 'Token Expired — Re-Auth Required'
                    : 'Disconnected'}
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-purple-50 text-[#5B3FD9] border border-purple-200">
                  <Sparkles size={11} /> Professional / Creator Account
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600">
                <span className="font-bold text-gray-900 flex items-center gap-1">
                  <Instagram size={13} className="text-[#DD2A7B]" />
                  {config.account_handle}
                </span>
                <span>•</span>
                <span>
                  IG Business ID:{' '}
                  <code className="font-mono text-[11px] bg-gray-100 px-1.5 py-0.5 rounded text-gray-800">
                    {config.instagram_business_account_id}
                  </code>
                </span>
                <span>•</span>
                <span>Official Meta Instagram Messaging API v21.0</span>
              </div>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="flex flex-wrap items-center gap-2.5">
            {isConnected ? (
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
                  {isSyncing ? 'Syncing...' : 'Sync Now'}
                </button>

                <button
                  onClick={() => setShowTestWebhookModal(true)}
                  className="px-3.5 py-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-[#5B3FD9] border border-indigo-200 font-bold text-xs inline-flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  <Send size={13} />
                  Simulate Incoming DM
                </button>

                <button
                  onClick={() => setShowDisconnectModal(true)}
                  className="px-3.5 py-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 font-bold text-xs inline-flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  <Unplug size={14} />
                  Disconnect
                </button>
              </>
            ) : (
              <button
                onClick={handleConnectAccount}
                disabled={isConnecting}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#833AB4] via-[#FD1D1D] to-[#FCB045] hover:opacity-95 text-white font-bold text-xs inline-flex items-center gap-2 shadow-md transition-all cursor-pointer disabled:opacity-50"
              >
                <Instagram size={15} />
                {isConnecting
                  ? 'Authorizing with Meta OAuth...'
                  : isExpired
                  ? 'Re-Authorize @trufocus.photos (Meta OAuth)'
                  : 'Connect @trufocus.photos with Meta OAuth'}
              </button>
            )}
          </div>
        </div>

        {/* Meaningful Connection Error Alert Banner */}
        {config.last_error_message && (
          <div className="mt-5 p-4 rounded-xl bg-red-50 border border-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <AlertTriangle size={18} className="text-red-600 shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-extrabold text-red-900">
                  Connection Error {config.last_error_code ? `(${config.last_error_code})` : ''}
                </div>
                <p className="text-xs text-red-700 mt-0.5">{config.last_error_message}</p>
              </div>
            </div>
            <button
              onClick={handleConnectAccount}
              className="px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold text-xs shrink-0 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw size={13} /> Reconnect Now
            </button>
          </div>
        )}
      </div>

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-gray-500">Total Conversations</span>
            <div className="size-9 rounded-xl bg-purple-50 text-[#5B3FD9] flex items-center justify-center">
              <MessageSquare size={17} />
            </div>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-2xl font-extrabold text-gray-900">
              {stats.total_conversations}
            </span>
            <span className="text-[11px] font-semibold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full">
              {stats.open_conversations} Open • {stats.unread_conversations} Unread
            </span>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-gray-500">Total Leads Generated</span>
            <div className="size-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Users size={17} />
            </div>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-2xl font-extrabold text-gray-900">
              {stats.total_leads_generated}
            </span>
            <button
              onClick={() => navigate('/enquiries')}
              className="text-[11px] font-bold text-blue-600 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
            >
              View Enquiries <ArrowRight size={11} />
            </button>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-gray-500">Token Validity & Expiry</span>
            <div className="size-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <KeyRound size={17} />
            </div>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-lg font-extrabold text-gray-900">
              {isConnected && config.token_days_remaining !== null
                ? `${config.token_days_remaining} Days Left`
                : isExpired
                ? 'Expired'
                : 'Not Active'}
            </span>
            <span className="text-[11px] font-medium text-gray-500">
              {config.token_expires_at
                ? `Exp: ${new Date(config.token_expires_at).toLocaleDateString('en-IN')}`
                : 'Long-Lived OAuth'}
            </span>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-gray-500">Last Successful Sync</span>
            <div className="size-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <Clock size={17} />
            </div>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-sm font-extrabold text-gray-900">
              {config.last_synced_at
                ? new Date(config.last_synced_at).toLocaleTimeString('en-IN', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : 'Never'}
            </span>
            <span className="text-[11px] font-medium text-gray-500">
              {config.last_synced_at
                ? new Date(config.last_synced_at).toLocaleDateString('en-IN')
                : 'Pending'}
            </span>
          </div>
        </div>
      </div>

      {/* Connection Health, Permissions & Webhook Configuration Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left: Account & Messaging Permissions Status */}
        <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-gray-100 pb-3.5">
            <div className="flex items-center gap-2.5">
              <ShieldCheck size={18} className="text-[#5B3FD9]" />
              <h3 className="text-sm font-extrabold text-gray-900">
                Meta OAuth & Messaging Permissions
              </h3>
            </div>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                config.messaging_permission_status === 'granted'
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-amber-50 text-amber-700 border border-amber-200'
              }`}
            >
              {config.messaging_permission_status === 'granted'
                ? 'All Scopes Granted'
                : config.messaging_permission_status.toUpperCase()}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-gray-50 border border-gray-100">
              <div className="text-gray-500 font-medium">Instagram Account</div>
              <div className="font-bold text-gray-900 mt-0.5">{config.account_handle}</div>
            </div>
            <div className="p-3 rounded-xl bg-gray-50 border border-gray-100">
              <div className="text-gray-500 font-medium">Account Type</div>
              <div className="font-bold text-gray-900 mt-0.5">
                Professional / Creator ({config.account_type})
              </div>
            </div>
            <div className="p-3 rounded-xl bg-gray-50 border border-gray-100">
              <div className="text-gray-500 font-medium">Credential Storage</div>
              <div className="font-bold text-emerald-700 mt-0.5 flex items-center gap-1">
                <Lock size={12} /> Server-Side Vault Only
              </div>
            </div>
            <div className="p-3 rounded-xl bg-gray-50 border border-gray-100">
              <div className="text-gray-500 font-medium">Connected By</div>
              <div className="font-bold text-gray-900 mt-0.5">
                {config.connected_by_user_name || 'Trufocus Studio Owner'}
              </div>
            </div>
          </div>

          <div className="space-y-2 pt-1">
            <div className="text-xs font-bold text-gray-700">
              Required Meta Graph API Permissions:
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                {
                  scope: 'instagram_business_basic',
                  desc: 'Read @trufocus.photos profile & account metadata',
                },
                {
                  scope: 'instagram_business_manage_messages',
                  desc: 'Receive & reply to Instagram DMs via CRM Inbox',
                },
                {
                  scope: 'pages_manage_metadata / pages_show_list',
                  desc: 'Subscribe to real-time Meta webhook events',
                },
                {
                  scope: 'pages_messaging',
                  desc: 'Send attachments, story replies & read receipts',
                },
              ].map((perm) => (
                <div
                  key={perm.scope}
                  className="p-2.5 rounded-xl border border-gray-200 bg-white flex items-start gap-2"
                >
                  <CheckCircle2
                    size={14}
                    className={
                      isConnected ? 'text-emerald-600 shrink-0 mt-0.5' : 'text-gray-300 shrink-0 mt-0.5'
                    }
                  />
                  <div>
                    <div className="font-mono text-[11px] font-bold text-gray-800">
                      {perm.scope}
                    </div>
                    <div className="text-[11px] text-gray-500 leading-snug">{perm.desc}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Webhook Subscription & Meta Developer Endpoints */}
        <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-gray-100 pb-3.5">
            <div className="flex items-center gap-2.5">
              <Webhook size={18} className="text-[#5B3FD9]" />
              <h3 className="text-sm font-extrabold text-gray-900">
                Meta Webhook Subscription & Endpoints
              </h3>
            </div>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                config.webhook_subscribed && isConnected
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-gray-100 text-gray-600 border border-gray-200'
              }`}
            >
              {config.webhook_subscribed && isConnected ? 'Webhook Subscribed' : 'Inactive'}
            </span>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-bold text-gray-700 mb-1">
                Webhook Callback URL (Meta App Dashboard → Instagram Webhooks)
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
              <div className="font-bold text-gray-700 mb-1.5">Subscribed Webhook Fields:</div>
              <div className="flex flex-wrap gap-2">
                {['messages', 'messaging_postbacks', 'messaging_seen', 'message_reactions'].map(
                  (field) => (
                    <span
                      key={field}
                      className="px-2.5 py-1 rounded-lg bg-purple-50 text-[#5B3FD9] border border-purple-200 font-mono text-[11px] font-bold"
                    >
                      ✓ {field}
                    </span>
                  )
                )}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 text-[11px] text-blue-900 flex items-center justify-between gap-3">
              <div>
                <strong>Token Expiry & Recovery Test:</strong> Simulate an expired/revoked Meta
                OAuth token to verify CRM error banners and re-authorization flow.
              </div>
              <button
                onClick={handleSimulateTokenExpiry}
                className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-blue-100 text-blue-700 border border-blue-200 font-bold shrink-0 cursor-pointer"
              >
                Test Expired Token
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Recent Webhook Event Log (Idempotency & Delivery Audit) */}
      <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-100 pb-3.5">
          <div className="flex items-center gap-2.5">
            <Activity size={18} className="text-[#5B3FD9]" />
            <div>
              <h3 className="text-sm font-extrabold text-gray-900">
                Real-Time Webhook Event & Idempotency Log
              </h3>
              <p className="text-[11px] text-gray-500">
                Tracks incoming Meta webhook events and prevents duplicate message processing on
                retries.
              </p>
            </div>
          </div>

          <button
            onClick={() => setShowTestWebhookModal(true)}
            className="px-3 py-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold text-xs inline-flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
          >
            <Send size={12} /> Test Webhook Event / Retry
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-gray-200 text-gray-500 bg-gray-50/60">
                <th className="py-2.5 px-3 font-bold">Event ID (Idempotency Key)</th>
                <th className="py-2.5 px-3 font-bold">Type</th>
                <th className="py-2.5 px-3 font-bold">Summary</th>
                <th className="py-2.5 px-3 font-bold">Status</th>
                <th className="py-2.5 px-3 font-bold">Received At</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {webhookLogs.slice(0, 8).map((log) => (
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
                  Disconnect @trufocus.photos?
                </h3>
                <p className="text-xs text-gray-500">
                  Confirm disconnecting your Instagram Professional account
                </p>
              </div>
            </div>

            <p className="text-xs text-gray-600 leading-relaxed">
              Disconnecting <strong>@trufocus.photos</strong> will pause real-time Instagram DM
              webhook ingestion and outgoing replies from the CRM Inbox. Existing conversation
              history and linked CRM Enquiries will be safely preserved.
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

      {/* Simulate Incoming Instagram DM Webhook Modal */}
      {showTestWebhookModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 max-w-lg w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="size-9 rounded-xl bg-purple-50 text-[#5B3FD9] flex items-center justify-center">
                  <Instagram size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-gray-900">
                    Simulate Incoming Instagram DM Webhook
                  </h3>
                  <p className="text-[11px] text-gray-500">
                    Dispatches a payload to <code className="font-mono">/api/instagram/webhook</code>{' '}
                    for @trufocus.photos
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowTestWebhookModal(false)}
                className="text-gray-400 hover:text-gray-600 text-xs font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold text-gray-700 mb-1">
                  Sender Instagram Username
                </label>
                <input
                  type="text"
                  value={simUsername}
                  onChange={(e) => setSimUsername(e.target.value)}
                  placeholder="e.g. kavya.sharma.weddings"
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 focus:outline-hidden focus:border-[#5B3FD9]"
                />
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-1">Sender Display Name</label>
                <input
                  type="text"
                  value={simName}
                  onChange={(e) => setSimName(e.target.value)}
                  placeholder="e.g. Kavya Sharma"
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 focus:outline-hidden focus:border-[#5B3FD9]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-gray-700 mb-1">
                  Sender Instagram User ID (IGSID)
                </label>
                <input
                  type="text"
                  value={simUserId}
                  onChange={(e) => setSimUserId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 font-mono text-[11px] focus:outline-hidden focus:border-[#5B3FD9]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-gray-700 mb-1">Incoming DM Text</label>
                <textarea
                  rows={3}
                  value={simMessage}
                  onChange={(e) => setSimMessage(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 focus:outline-hidden focus:border-[#5B3FD9]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-100">
              <button
                onClick={() => handleSendTestWebhookDM(true)}
                className="px-3 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold text-xs cursor-pointer"
                title="Sends the same message_mid again to verify idempotency protection"
              >
                Test Duplicate Webhook Retry (Same MID)
              </button>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowTestWebhookModal(false)}
                  className="px-3.5 py-2 rounded-xl border border-gray-200 text-gray-700 font-bold text-xs hover:bg-gray-50 cursor-pointer"
                >
                  Close
                </button>
                <button
                  onClick={() => handleSendTestWebhookDM(false)}
                  className="px-4 py-2 rounded-xl bg-[#5B3FD9] hover:bg-[#4C32B8] text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Send size={13} /> Dispatch Incoming DM
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
