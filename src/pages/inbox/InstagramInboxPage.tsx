import React, { useState, useEffect, useMemo, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Search,
  Send,
  FilePlus2,
  Clock,
  AlertCircle,
  RefreshCw,
  Image as ImageIcon,
  StickyNote,
  MessageSquare,
  User,
  Phone,
  Mail,
  MapPin,
  ShieldAlert,
  Sparkles,
  CheckCheck,
  Check,
  RotateCcw,
  ExternalLink,
  PanelRightClose,
  PanelRightOpen,
  History,
  Settings,
  Plus,
  X,
} from 'lucide-react'
import { InstagramIcon as Instagram } from '@/components/ui/InstagramIcon'
import toast from 'react-hot-toast'
import { useAuth } from '@/hooks/useAuth'
import type { EventType } from '@/types/enquiries'

const EVENT_TYPE_LABELS: Record<EventType, string> = {
  wedding: 'Wedding',
  reception: 'Reception',
  engagement: 'Engagement',
  haldi: 'Haldi',
  mehendi: 'Mehendi',
  sangeet: 'Sangeet',
  birthday: 'Birthday',
  baby_shower: 'Baby Shower',
  naming_ceremony: 'Naming Ceremony',
  housewarming: 'Housewarming',
  corporate_event: 'Corporate Event',
  studio_shoot: 'Studio Shoot',
  other: 'Other Event',
}
import {
  getInstagramIntegrationConfig,
  getAccessibleConversationsForUser,
  getMessagesForConversation,
  getAssignmentsForConversation,
  getInternalNotesForConversation,
  getCustomerEnquiryHistoryForInstagram,
  getSalesTeamMembersForAssignment,
  getInstagramStatsSummary,
  isInstagramAdminOrManager,
  markConversationAsRead,
  updateConversationStatus,
  assignConversationToSalesExecutive,
  updateConversationCustomerDetails,
  sendInstagramReply,
  retryFailedInstagramMessage,
  addInternalNoteToConversation,
  createEnquiryFromInstagramConversation,
  receiveIncomingInstagramWebhookDM,
  syncInstagramAccountNow,
  subscribeToInstagramRealtime,
} from '@/services/instagramService'
import type {
  InstagramIntegrationConfig,
  InstagramConversation,
  InstagramMessage,
  InstagramConversationStatus,
} from '@/types/instagram'

const QUICK_REPLIES = [
  'Hi! Thank you for reaching out to Trufocus Photography (@trufocus.photos). Could you share your event dates, venue, and contact number so our team can send a tailored quote?',
  'We are available for your event dates! Our senior luxury candid + cinematic crew would love to cover your celebration. When would be a good time for a quick call?',
  'Thank you for sharing your details! Our Sales Executive has created your enquiry and will share our Signature Wedding Collection brochure shortly.',
]

function formatRelativeTime(iso: string): string {
  if (!iso) return ''
  const diffSec = Math.floor((Date.now() - new Date(iso).getTime()) / 1000)
  if (diffSec < 60) return 'Just now'
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`
  const diffDays = Math.floor(diffHr / 24)
  if (diffDays < 7) return `${diffDays}d ago`
  return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
}

function getInitials(name: string): string {
  const parts = (name || 'IG').replace(/^@/, '').trim().split(/[\s._]+/)
  if (parts.length >= 2) return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase()
  return (parts[0]?.slice(0, 2) || 'IG').toUpperCase()
}

export default function InstagramInboxPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const messagesEndRef = useRef<HTMLDivElement>(null)

  const currentActor = useMemo(
    () => ({
      id: user?.id || 'acc_admin_owner',
      name: user?.full_name || 'Trufocus Studio Owner',
      role: (user as any)?.workspace_role || user?.role || 'owner',
    }),
    [user]
  )

  const isAdmin = isInstagramAdminOrManager(currentActor.role)
  const salesTeam = useMemo(() => getSalesTeamMembersForAssignment(), [])

  const [config, setConfig] = useState<InstagramIntegrationConfig>(() =>
    getInstagramIntegrationConfig()
  )
  const [conversations, setConversations] = useState<InstagramConversation[]>(() =>
    getAccessibleConversationsForUser(user)
  )
  const [selectedConvId, setSelectedConvId] = useState<string | null>(() => {
    const initial = getAccessibleConversationsForUser(user)
    return initial[0]?.id || null
  })

  // Search & Filter states
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | InstagramConversationStatus>('all')
  const [quickFilter, setQuickFilter] = useState<
    'all' | 'unread' | 'assigned_to_me' | 'unassigned'
  >('all')

  // Composer states
  const [composerMode, setComposerMode] = useState<'reply' | 'note'>('reply')
  const [replyText, setReplyText] = useState('')
  const [mediaUrlInput, setMediaUrlInput] = useState('')
  const [showMediaInput, setShowMediaInput] = useState(false)
  const [noteText, setNoteText] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [isSyncing, setIsSyncing] = useState(false)
  const [showRightSidebar, setShowRightSidebar] = useState(true)

  // Editable Customer Contact Sidebar states
  const [editCustomerName, setEditCustomerName] = useState('')
  const [editMobile, setEditMobile] = useState('')
  const [editEmail, setEditEmail] = useState('')
  const [editVenue, setEditVenue] = useState('')

  // Create Enquiry Modal states (Phase 4 & Phase 5)
  const [showCreateEnquiryModal, setShowCreateEnquiryModal] = useState(false)
  const [enqCustomerName, setEnqCustomerName] = useState('')
  const [enqIgUsername, setEnqIgUsername] = useState('')
  const [enqIgUserId, setEnqIgUserId] = useState('')
  const [enqMobile, setEnqMobile] = useState('')
  const [enqEmail, setEnqEmail] = useState('')
  const [enqDescription, setEnqDescription] = useState('')
  const [enqEventType, setEnqEventType] = useState<EventType>('wedding')
  const [enqEventDate, setEnqEventDate] = useState('')
  const [enqVenue, setEnqVenue] = useState('')
  const [enqBudget, setEnqBudget] = useState('')
  const [enqAssignedTo, setEnqAssignedTo] = useState('')
  const [enqAllowAdditionalEvent, setEnqAllowAdditionalEvent] = useState(false)
  const [enqAuthorizeCustomerUpdate, setEnqAuthorizeCustomerUpdate] = useState(false)
  const [enqErrorMsg, setEnqErrorMsg] = useState<string | null>(null)
  const [isCreatingEnquiry, setIsCreatingEnquiry] = useState(false)

  // Simulate Incoming DM Modal (for quick live testing inside Inbox)
  const [showSimulateModal, setShowSimulateModal] = useState(false)
  const [simHandle, setSimHandle] = useState('divya.krishnan.bride')
  const [simFullName, setSimFullName] = useState('Divya Krishnan')
  const [simText, setSimText] = useState(
    'Hi @trufocus.photos! Saw your portfolio on Instagram. Looking for Wedding + Reception coverage on Jan 24, 2027 at Sheraton Grand Bangalore. My phone is +91 97412 88901.'
  )

  const refreshData = () => {
    setConfig(getInstagramIntegrationConfig())
    const accessible = getAccessibleConversationsForUser(user)
    setConversations(accessible)
    setSelectedConvId((prev) => {
      if (prev && accessible.some((c) => c.id === prev)) return prev
      return accessible[0]?.id || null
    })
  }

  useEffect(() => {
    refreshData()
    const unsub = subscribeToInstagramRealtime(refreshData)
    return () => unsub()
  }, [user?.id, (user as any)?.workspace_role])

  const selectedConversation = useMemo(
    () => conversations.find((c) => c.id === selectedConvId) || null,
    [conversations, selectedConvId]
  )

  const messages = useMemo(
    () => (selectedConversation ? getMessagesForConversation(selectedConversation.id) : []),
    [selectedConversation, conversations]
  )

  const assignments = useMemo(
    () => (selectedConversation ? getAssignmentsForConversation(selectedConversation.id) : []),
    [selectedConversation, conversations]
  )

  const internalNotes = useMemo(
    () => (selectedConversation ? getInternalNotesForConversation(selectedConversation.id) : []),
    [selectedConversation, conversations]
  )

  const customerEnquiries = useMemo(
    () =>
      selectedConversation
        ? getCustomerEnquiryHistoryForInstagram(
            selectedConversation.instagram_user_id,
            selectedConversation.participant_username,
            selectedConversation.customer_mobile
          )
        : [],
    [selectedConversation, conversations]
  )

  const stats = useMemo(() => getInstagramStatsSummary(currentActor.id), [
    conversations,
    currentActor.id,
  ])

  // Sync editable customer sidebar inputs when switching conversation
  useEffect(() => {
    if (!selectedConversation) return
    setEditCustomerName(selectedConversation.participant_name || '')
    setEditMobile(selectedConversation.customer_mobile || '')
    setEditEmail(selectedConversation.customer_email || '')
    setEditVenue(selectedConversation.customer_venue || '')

    if (selectedConversation.unread_count > 0 || selectedConversation.is_unread) {
      markConversationAsRead(selectedConversation.id)
    }
  }, [selectedConversation?.id])

  // Scroll to bottom of chat when messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length, selectedConversation?.id])

  // Filtered conversations list
  const filteredConversations = useMemo(() => {
    return conversations.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false
      if (quickFilter === 'unread' && c.unread_count === 0 && !c.is_unread) return false
      if (
        quickFilter === 'assigned_to_me' &&
        c.assigned_to_user_id !== currentActor.id &&
        c.assigned_to_user_name !== currentActor.name
      ) {
        return false
      }
      if (quickFilter === 'unassigned' && c.assigned_to_user_id) return false

      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase()
        const matchName = (c.participant_name || '').toLowerCase().includes(q)
        const matchUser = (c.participant_username || '').toLowerCase().includes(q)
        const matchMsg = (c.last_message_text || '').toLowerCase().includes(q)
        const matchPhone = (c.customer_mobile || '').toLowerCase().includes(q)
        const matchEnq = (c.linked_enquiry_number || '').toLowerCase().includes(q)
        const matchIgId = (c.instagram_user_id || '').toLowerCase().includes(q)
        if (!matchName && !matchUser && !matchMsg && !matchPhone && !matchEnq && !matchIgId) {
          return false
        }
      }
      return true
    })
  }, [conversations, statusFilter, quickFilter, searchQuery, currentActor])

  // 24-hour messaging window calculation
  const messagingWindowInfo = useMemo(() => {
    if (!selectedConversation?.last_incoming_message_at) {
      return { isOpen: true, hoursLeft: 24 }
    }
    const elapsedHours =
      (Date.now() - new Date(selectedConversation.last_incoming_message_at).getTime()) /
      (1000 * 60 * 60)
    const hoursLeft = Math.max(0, Math.round(24 - elapsedHours))
    return {
      isOpen: elapsedHours <= 168,
      isStandard24h: elapsedHours <= 24,
      hoursLeft,
    }
  }, [selectedConversation?.last_incoming_message_at])

  // Handlers
  const handleSendReply = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    if (!selectedConversation) return
    if (!replyText.trim() && !mediaUrlInput.trim()) return

    setIsSending(true)
    try {
      const res = await sendInstagramReply(
        selectedConversation.id,
        replyText,
        { id: currentActor.id, name: currentActor.name },
        {
          messageType: mediaUrlInput.trim() ? 'image' : 'text',
          mediaUrl: mediaUrlInput.trim() || null,
        }
      )
      if (res.error) {
        toast.error(res.error)
      } else {
        setReplyText('')
        setMediaUrlInput('')
        setShowMediaInput(false)
      }
      refreshData()
    } finally {
      setIsSending(false)
    }
  }

  const handleRetryMessage = async (msgId: string) => {
    const res = await retryFailedInstagramMessage(msgId, {
      id: currentActor.id,
      name: currentActor.name,
    })
    if (res.error) {
      toast.error(res.error)
    } else {
      toast.success('Message resent successfully!')
    }
    refreshData()
  }

  const handleAddInternalNote = (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedConversation || !noteText.trim()) return
    addInternalNoteToConversation(selectedConversation.id, noteText, currentActor)
    setNoteText('')
    toast.success('Internal note added to conversation')
    refreshData()
  }

  const handleStatusChange = (status: InstagramConversationStatus) => {
    if (!selectedConversation) return
    updateConversationStatus(selectedConversation.id, status, currentActor)
    toast.success(`Conversation marked as ${status.toUpperCase()}`)
    refreshData()
  }

  const handleAssignChange = (assigneeId: string) => {
    if (!selectedConversation) return
    const member = salesTeam.find((m) => m.id === assigneeId)
    const res = assignConversationToSalesExecutive(
      selectedConversation.id,
      { id: member?.id || '', name: member?.name || 'Unassigned' },
      currentActor
    )
    if (res.error) {
      toast.error(res.error)
    } else {
      toast.success(
        member ? `Assigned conversation to ${member.name}` : 'Conversation unassigned'
      )
      refreshData()
    }
  }

  const handleSaveCustomerContact = () => {
    if (!selectedConversation) return
    const res = updateConversationCustomerDetails(selectedConversation.id, {
      participant_name: editCustomerName.trim() || selectedConversation.participant_name,
      customer_mobile: editMobile.trim() || null,
      customer_email: editEmail.trim() || null,
      customer_venue: editVenue.trim() || null,
    })
    if (res.warning) {
      toast(res.warning, { icon: 'ℹ️' })
    } else {
      toast.success('Customer contact details updated')
    }
    refreshData()
  }

  // Open Create Enquiry Modal pre-populated with available Instagram conversation data (Phase 4)
  const handleOpenCreateEnquiryModal = () => {
    if (!selectedConversation) return

    const convMessages = getMessagesForConversation(selectedConversation.id)
    const incomingTexts = convMessages
      .filter((m) => m.direction === 'incoming')
      .map((m) => m.text_content)
      .join(' | ')

    setEnqCustomerName(
      selectedConversation.participant_name || selectedConversation.participant_username
    )
    setEnqIgUsername(`@${selectedConversation.participant_username.replace(/^@/, '')}`)
    setEnqIgUserId(selectedConversation.instagram_user_id)
    // Do NOT invent phone or email if not provided by the customer!
    setEnqMobile(selectedConversation.customer_mobile || '')
    setEnqEmail(selectedConversation.customer_email || '')
    setEnqDescription(
      incomingTexts || selectedConversation.first_incoming_message || 'Instagram DM Enquiry'
    )
    setEnqEventType((selectedConversation.customer_event_type as EventType) || 'wedding')
    setEnqEventDate(selectedConversation.customer_event_date || '')
    setEnqVenue(selectedConversation.customer_venue || '')
    setEnqBudget(
      selectedConversation.customer_budget ? String(selectedConversation.customer_budget) : ''
    )
    setEnqAssignedTo(selectedConversation.assigned_to_user_id || currentActor.id)
    setEnqAllowAdditionalEvent(false)
    setEnqAuthorizeCustomerUpdate(false)
    setEnqErrorMsg(null)
    setShowCreateEnquiryModal(true)
  }

  const handleCreateEnquirySubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedConversation) return
    if (!enqCustomerName.trim()) {
      setEnqErrorMsg('Customer Name is required.')
      return
    }

    setIsCreatingEnquiry(true)
    setEnqErrorMsg(null)

    try {
      const assignedMember = salesTeam.find((m) => m.id === enqAssignedTo)
      const res = await createEnquiryFromInstagramConversation(
        {
          conversation_id: selectedConversation.id,
          customer_name: enqCustomerName.trim(),
          instagram_username: enqIgUsername.trim(),
          instagram_user_id: enqIgUserId.trim(),
          phone_number: enqMobile.trim(),
          email: enqEmail.trim(),
          enquiry_description: enqDescription.trim(),
          lead_source: 'instagram',
          event_type: enqEventType,
          event_date: enqEventDate,
          venue_location: enqVenue.trim(),
          estimated_budget: enqBudget.trim(),
          assigned_to: enqAssignedTo,
          assigned_to_name: assignedMember?.name || currentActor.name,
          allow_additional_event_enquiry: enqAllowAdditionalEvent,
          authorize_customer_update: enqAuthorizeCustomerUpdate,
        },
        currentActor
      )

      if (res.error || !res.enquiry) {
        setEnqErrorMsg(res.error || 'Could not create enquiry.')
        return
      }

      toast.success(
        `Created Enquiry ${res.enquiry.enquiry_number} from @${selectedConversation.participant_username}!`
      )
      setShowCreateEnquiryModal(false)
      refreshData()
    } finally {
      setIsCreatingEnquiry(false)
    }
  }

  const handleSimulateIncomingDM = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!simHandle.trim() || !simText.trim()) return

    const res = await receiveIncomingInstagramWebhookDM({
      instagram_user_id: `1784920${Date.now().toString().slice(-8)}`,
      participant_username: simHandle.trim(),
      participant_name: simFullName.trim() || simHandle.trim(),
      text_content: simText.trim(),
    })

    refreshData()
    setSelectedConvId(res.conversation.id)
    setShowSimulateModal(false)
    toast.success(`New Instagram DM received from @${res.conversation.participant_username}!`)
  }

  const handleSyncButton = async () => {
    setIsSyncing(true)
    try {
      const res = await syncInstagramAccountNow()
      refreshData()
      if (res.error) toast.error(res.error)
      else toast.success('Instagram Inbox synchronized with @trufocus.photos')
    } finally {
      setIsSyncing(false)
    }
  }

  return (
    <div className="h-[calc(100vh-4rem)] flex flex-col bg-white font-sans overflow-hidden">
      {/* Connection Error Banner if @trufocus.photos is Disconnected or Token Expired */}
      {config.connection_status !== 'connected' && (
        <div className="bg-red-50 border-b border-red-200 px-4 py-2.5 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 text-xs text-red-800">
            <ShieldAlert size={16} className="text-red-600 shrink-0" />
            <span>
              <strong>Instagram Connection Alert ({config.account_handle}):</strong>{' '}
              {config.last_error_message ||
                'Account is currently disconnected. Outgoing messages cannot be delivered until re-authorized.'}
            </span>
          </div>
          <button
            onClick={() => navigate('/settings?tab=instagram_integration')}
            className="px-3 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold text-xs shrink-0 cursor-pointer"
          >
            Manage Integration
          </button>
        </div>
      )}

      {/* Main Three-Column Workspace (Left CRM Sidebar is rendered by AppLayout; Middle + Right + Customer Sidebar here) */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* ─── MIDDLE PANEL: CONVERSATION LIST ──────────────────────────────── */}
        <div className="w-full md:w-80 lg:w-96 border-r border-gray-200 flex flex-col bg-white shrink-0">
          {/* Inbox Top Header */}
          <div className="p-3.5 border-b border-gray-200 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="size-8 rounded-xl bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] flex items-center justify-center text-white shadow-xs">
                  <Instagram size={16} />
                </div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <h1 className="text-sm font-extrabold text-gray-900">Instagram Inbox</h1>
                    {stats.total_unread_messages > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full bg-[#5B3FD9] text-white text-[10px] font-extrabold">
                        {stats.total_unread_messages}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-gray-500 font-medium flex items-center gap-1">
                    <span
                      className={`size-1.5 rounded-full ${
                        config.connection_status === 'connected'
                          ? 'bg-emerald-500'
                          : 'bg-red-500'
                      }`}
                    />
                    {config.account_handle}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1">
                <button
                  onClick={() => setShowSimulateModal(true)}
                  title="Simulate Incoming Instagram DM"
                  className="p-2 rounded-lg text-[#5B3FD9] hover:bg-purple-50 transition-colors cursor-pointer"
                >
                  <Plus size={16} />
                </button>
                <button
                  onClick={handleSyncButton}
                  disabled={isSyncing}
                  title="Sync Conversations"
                  className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 transition-colors cursor-pointer"
                >
                  <RefreshCw size={15} className={isSyncing ? 'animate-spin text-[#5B3FD9]' : ''} />
                </button>
                <button
                  onClick={() => navigate('/settings?tab=instagram_integration')}
                  title="Instagram Integration Settings"
                  className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 transition-colors cursor-pointer"
                >
                  <Settings size={15} />
                </button>
              </div>
            </div>

            {/* Search Input */}
            <div className="relative">
              <Search
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search @username, name, mobile, message..."
                className="w-full pl-8 pr-3 py-2 rounded-xl bg-gray-50 border border-gray-200 text-xs text-gray-900 placeholder:text-gray-400 focus:outline-hidden focus:border-[#5B3FD9] focus:bg-white transition-all"
              />
            </div>

            {/* Filter Pills */}
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
              {[
                { id: 'all', label: `All (${conversations.length})` },
                { id: 'unread', label: `Unread (${stats.unread_conversations})` },
                { id: 'assigned_to_me', label: 'Assigned to Me' },
                { id: 'unassigned', label: `Unassigned (${stats.unassigned_count})` },
              ].map((pill) => (
                <button
                  key={pill.id}
                  onClick={() => setQuickFilter(pill.id as any)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 transition-colors cursor-pointer ${
                    quickFilter === pill.id
                      ? 'bg-[#5B3FD9] text-white'
                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            {/* Status Tabs */}
            <div className="grid grid-cols-4 gap-1 bg-gray-100 p-1 rounded-xl text-[11px] font-bold">
              {(['all', 'open', 'pending', 'resolved'] as const).map((st) => (
                <button
                  key={st}
                  onClick={() => setStatusFilter(st)}
                  className={`py-1 rounded-lg capitalize transition-all cursor-pointer ${
                    statusFilter === st
                      ? 'bg-white text-gray-900 shadow-2xs'
                      : 'text-gray-500 hover:text-gray-800'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {/* Conversation Cards Scroll List */}
          <div className="flex-1 overflow-y-auto divide-y divide-gray-100">
            {filteredConversations.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <MessageSquare size={28} className="mx-auto text-gray-300" />
                <div className="text-xs font-bold text-gray-700">No conversations found</div>
                <p className="text-[11px] text-gray-400">
                  Try clearing your search filters or simulate a new incoming Instagram DM.
                </p>
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const isSelected = conv.id === selectedConversation?.id
                const hasUnread = conv.unread_count > 0 || conv.is_unread

                return (
                  <button
                    key={conv.id}
                    onClick={() => setSelectedConvId(conv.id)}
                    className={`w-full text-left p-3.5 transition-all flex items-start gap-3 cursor-pointer ${
                      isSelected
                        ? 'bg-purple-50/70 border-l-4 border-l-[#5B3FD9]'
                        : hasUnread
                        ? 'bg-blue-50/20 hover:bg-gray-50'
                        : 'hover:bg-gray-50'
                    }`}
                  >
                    {/* Avatar */}
                    <div className="relative shrink-0">
                      <div className="size-11 rounded-full bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] p-0.5">
                        <div className="w-full h-full rounded-full bg-white flex items-center justify-center font-extrabold text-xs text-gray-800">
                          {getInitials(conv.participant_name || conv.participant_username)}
                        </div>
                      </div>
                      {hasUnread && (
                        <span className="absolute -top-0.5 -right-0.5 size-4 rounded-full bg-[#5B3FD9] text-white text-[10px] font-extrabold flex items-center justify-center shadow-xs">
                          {conv.unread_count || 1}
                        </span>
                      )}
                    </div>

                    {/* Details */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className={`text-xs truncate ${
                            hasUnread ? 'font-extrabold text-gray-900' : 'font-bold text-gray-800'
                          }`}
                        >
                          {conv.participant_name || conv.participant_username}
                        </span>
                        <span className="text-[10px] text-gray-400 font-medium shrink-0">
                          {formatRelativeTime(conv.last_message_at)}
                        </span>
                      </div>

                      <div className="text-[11px] text-[#5B3FD9] font-semibold truncate">
                        @{conv.participant_username}
                      </div>

                      <p
                        className={`text-xs mt-1 line-clamp-1 ${
                          hasUnread ? 'font-bold text-gray-900' : 'text-gray-500'
                        }`}
                      >
                        {conv.last_message_text}
                      </p>

                      {/* Status & Enquiry Badges */}
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-2 py-0.2 rounded-full text-[10px] font-bold capitalize ${
                            conv.status === 'open'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : conv.status === 'pending'
                              ? 'bg-amber-50 text-amber-700 border border-amber-200'
                              : 'bg-gray-100 text-gray-600 border border-gray-200'
                          }`}
                        >
                          {conv.status}
                        </span>

                        {conv.linked_enquiry_number && (
                          <span className="px-2 py-0.2 rounded-full text-[10px] font-bold bg-purple-50 text-[#5B3FD9] border border-purple-200">
                            {conv.linked_enquiry_number}
                          </span>
                        )}

                        {conv.assigned_to_user_name && (
                          <span className="px-2 py-0.2 rounded-full text-[10px] font-medium bg-gray-100 text-gray-600 truncate max-w-[115px]">
                            👤 {conv.assigned_to_user_name.split(' ')[0]}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </div>

        {/* ─── RIGHT PANEL: CHAT WINDOW & CUSTOMER INFO SIDEBAR ─────────────── */}
        {!selectedConversation ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-gray-50/50">
            <div className="size-16 rounded-2xl bg-purple-50 text-[#5B3FD9] flex items-center justify-center mb-3">
              <Instagram size={30} />
            </div>
            <h2 className="text-base font-extrabold text-gray-900">
              Select an Instagram DM Conversation
            </h2>
            <p className="text-xs text-gray-500 max-w-sm mt-1">
              Choose a conversation from the middle panel to view full message history, reply
              directly from @trufocus.photos, assign sales executives, or convert to a CRM Enquiry.
            </p>
          </div>
        ) : (
          <div className="flex-1 flex min-w-0 overflow-hidden">
            {/* Center Chat Column */}
            <div className="flex-1 flex flex-col min-w-0 bg-gray-50/40">
              {/* Chat Header */}
              <div className="bg-white border-b border-gray-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="size-10 rounded-full bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] p-0.5 shrink-0">
                    <div className="w-full h-full rounded-full bg-white flex items-center justify-center font-extrabold text-xs text-gray-800">
                      {getInitials(
                        selectedConversation.participant_name ||
                          selectedConversation.participant_username
                      )}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-extrabold text-gray-900 truncate">
                        {selectedConversation.participant_name ||
                          selectedConversation.participant_username}
                      </h2>
                      <span className="text-xs font-bold text-[#DD2A7B]">
                        @{selectedConversation.participant_username}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-gray-500">
                      <span>IGSID: {selectedConversation.instagram_user_id}</span>
                      <span>•</span>
                      <span className="text-emerald-600 font-semibold">
                        Source: Instagram DM
                      </span>
                    </div>
                  </div>
                </div>

                {/* Header Controls: Status, Assignment, CREATE ENQUIRY Button */}
                <div className="flex flex-wrap items-center gap-2">
                  {/* Status Selector */}
                  <select
                    value={selectedConversation.status}
                    onChange={(e) =>
                      handleStatusChange(e.target.value as InstagramConversationStatus)
                    }
                    className="px-2.5 py-1.5 rounded-xl border border-gray-200 bg-white text-xs font-bold text-gray-800 focus:outline-hidden focus:border-[#5B3FD9] cursor-pointer"
                  >
                    <option value="open">🟢 Status: Open</option>
                    <option value="pending">🟡 Status: Pending</option>
                    <option value="resolved">⚪ Status: Resolved</option>
                  </select>

                  {/* Sales Executive Assignment Dropdown */}
                  <select
                    value={selectedConversation.assigned_to_user_id || ''}
                    onChange={(e) => handleAssignChange(e.target.value)}
                    disabled={!isAdmin && Boolean(selectedConversation.assigned_to_user_id)}
                    title={
                      isAdmin
                        ? 'Assign or reassign conversation to a Sales Executive'
                        : 'Assigned Sales Executive'
                    }
                    className="px-2.5 py-1.5 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700 focus:outline-hidden focus:border-[#5B3FD9] cursor-pointer disabled:opacity-60"
                  >
                    <option value="">👤 Unassigned</option>
                    {salesTeam.map((member) => (
                      <option key={member.id} value={member.id}>
                        👤 {member.name}
                      </option>
                    ))}
                  </select>

                  {/* CRITICAL PHASE 4 REQUIREMENT: CREATE ENQUIRY BUTTON */}
                  <button
                    onClick={handleOpenCreateEnquiryModal}
                    className="px-3.5 py-1.5 rounded-xl bg-[#5B3FD9] hover:bg-[#4C32B8] text-white font-extrabold text-xs inline-flex items-center gap-1.5 shadow-xs transition-all cursor-pointer"
                  >
                    <FilePlus2 size={14} />
                    CREATE ENQUIRY
                  </button>

                  <button
                    onClick={() => setShowRightSidebar((v) => !v)}
                    title="Toggle Customer Info Sidebar"
                    className="p-2 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-gray-600 cursor-pointer"
                  >
                    {showRightSidebar ? (
                      <PanelRightClose size={15} />
                    ) : (
                      <PanelRightOpen size={15} />
                    )}
                  </button>
                </div>
              </div>

              {/* Meta Messaging Window & Linked Enquiry Bar */}
              <div className="bg-white/80 border-b border-gray-100 px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-1.5 text-gray-600">
                  <Clock size={12} className="text-emerald-600" />
                  <span>
                    Meta Messaging Window:{' '}
                    <strong className="text-gray-800">
                      {messagingWindowInfo.isOpen
                        ? `Active (${messagingWindowInfo.hoursLeft}h standard window remaining)`
                        : 'Closed (Waiting for customer reply)'}
                    </strong>
                  </span>
                </div>

                {selectedConversation.linked_enquiry_number && (
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-purple-50 text-[#5B3FD9] font-bold border border-purple-200">
                      Linked Enquiry: {selectedConversation.linked_enquiry_number}
                    </span>
                    <button
                      onClick={() => navigate('/enquiries')}
                      className="text-[#5B3FD9] hover:underline font-bold inline-flex items-center gap-0.5 cursor-pointer"
                    >
                      Open in Enquiries <ExternalLink size={11} />
                    </button>
                  </div>
                )}
              </div>

              {/* Message History Stream */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {/* First message lead origin pill */}
                <div className="flex justify-center">
                  <span className="px-3 py-1 rounded-full bg-white border border-gray-200 text-[11px] text-gray-500 shadow-2xs">
                    Instagram DM conversation started with{' '}
                    <strong className="text-gray-800">
                      @{selectedConversation.participant_username}
                    </strong>{' '}
                    on{' '}
                    {new Date(selectedConversation.first_message_at).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })}
                  </span>
                </div>

                {messages.map((msg) => {
                  const isOutgoing = msg.direction === 'outgoing'
                  const isFailed = msg.delivery_status === 'failed'

                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isOutgoing ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[78%] sm:max-w-[68%] rounded-2xl px-4 py-2.5 shadow-2xs ${
                          isOutgoing
                            ? isFailed
                              ? 'bg-red-50 border border-red-300 text-red-900 rounded-br-xs'
                              : 'bg-[#5B3FD9] text-white rounded-br-xs'
                            : 'bg-white border border-gray-200 text-gray-900 rounded-bl-xs'
                        }`}
                      >
                        {/* Sender header */}
                        <div
                          className={`text-[10px] font-bold mb-1 flex items-center gap-1.5 ${
                            isOutgoing
                              ? isFailed
                                ? 'text-red-700'
                                : 'text-purple-200'
                              : 'text-[#DD2A7B]'
                          }`}
                        >
                          <span>
                            {isOutgoing
                              ? `${msg.sent_by_user_name || 'Trufocus CRM'} (@trufocus.photos)`
                              : `@${msg.sender_username || selectedConversation.participant_username}`}
                          </span>
                          {msg.message_type !== 'text' && (
                            <span className="px-1.5 py-0.2 rounded bg-black/10 uppercase text-[9px]">
                              {msg.message_type}
                            </span>
                          )}
                        </div>

                        {/* Media attachment if present */}
                        {msg.media_url && (
                          <div className="mb-2 rounded-xl overflow-hidden border border-black/10 bg-black/5">
                            <img
                              src={msg.media_url}
                              alt="Instagram DM Attachment"
                              className="max-h-56 w-auto object-cover"
                              onError={(e) => {
                                ;(e.target as HTMLImageElement).style.display = 'none'
                              }}
                            />
                            <a
                              href={msg.media_url}
                              target="_blank"
                              rel="noreferrer"
                              className={`block px-2.5 py-1 text-[10px] font-bold underline ${
                                isOutgoing ? 'text-white' : 'text-[#5B3FD9]'
                              }`}
                            >
                              View Media Attachment ↗
                            </a>
                          </div>
                        )}

                        {/* Message Text */}
                        <p className="text-xs leading-relaxed whitespace-pre-wrap break-words">
                          {msg.text_content}
                        </p>

                        {/* Timestamp & Delivery Status */}
                        <div
                          className={`mt-1.5 flex items-center justify-end gap-1 text-[10px] ${
                            isOutgoing
                              ? isFailed
                                ? 'text-red-600'
                                : 'text-purple-200'
                              : 'text-gray-400'
                          }`}
                        >
                          <span>
                            {new Date(msg.sent_at).toLocaleTimeString('en-IN', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                          {isOutgoing && (
                            <>
                              {msg.delivery_status === 'read' && <CheckCheck size={12} />}
                              {msg.delivery_status === 'delivered' && <CheckCheck size={12} />}
                              {msg.delivery_status === 'sent' && <Check size={12} />}
                              {isFailed && <AlertCircle size={12} className="text-red-600" />}
                            </>
                          )}
                        </div>
                      </div>

                      {/* Failed Delivery Retry Action */}
                      {isFailed && (
                        <div className="mt-1 flex items-center gap-2 text-[11px] text-red-600 font-semibold">
                          <span>{msg.error_message || 'Delivery failed'}</span>
                          <button
                            onClick={() => handleRetryMessage(msg.id)}
                            className="px-2 py-0.5 rounded bg-red-100 hover:bg-red-200 text-red-800 font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw size={11} /> Retry
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })}
                <div ref={messagesEndRef} />
              </div>

              {/* Composer Area (Reply vs Internal Note) */}
              <div className="bg-white border-t border-gray-200 p-3 space-y-2.5 shrink-0">
                {/* Mode Switcher & Quick Templates */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-xl bg-gray-100 p-0.5 text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => setComposerMode('reply')}
                      className={`px-3 py-1 rounded-lg inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                        composerMode === 'reply'
                          ? 'bg-white text-[#5B3FD9] shadow-2xs'
                          : 'text-gray-600 hover:text-gray-900'
                      }`}
                    >
                      <Instagram size={13} /> Reply to Instagram DM
                    </button>
                    <button
                      type="button"
                      onClick={() => setComposerMode('note')}
                      className={`px-3 py-1 rounded-lg inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                        composerMode === 'note'
                          ? 'bg-amber-100 text-amber-900 shadow-2xs'
                          : 'text-gray-600 hover:text-gray-900'
                      }`}
                    >
                      <StickyNote size={13} /> Add Internal Note ({internalNotes.length})
                    </button>
                  </div>

                  {composerMode === 'reply' && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setShowMediaInput((v) => !v)}
                        className="px-2.5 py-1 rounded-lg border border-gray-200 hover:bg-gray-50 text-gray-600 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <ImageIcon size={12} /> Attach Media URL
                      </button>
                      <select
                        value=""
                        onChange={(e) => {
                          if (e.target.value) setReplyText(e.target.value)
                        }}
                        className="px-2.5 py-1 rounded-lg border border-gray-200 bg-gray-50 text-[11px] font-semibold text-gray-700 max-w-[180px] cursor-pointer"
                      >
                        <option value="">✨ Quick Reply Templates...</option>
                        {QUICK_REPLIES.map((tpl, idx) => (
                          <option key={idx} value={tpl}>
                            Template {idx + 1}: {tpl.slice(0, 32)}...
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {composerMode === 'reply' ? (
                  <form onSubmit={handleSendReply} className="space-y-2">
                    {showMediaInput && (
                      <div className="flex items-center gap-2">
                        <input
                          type="url"
                          value={mediaUrlInput}
                          onChange={(e) => setMediaUrlInput(e.target.value)}
                          placeholder="Paste image/media HTTPS URL to send via Instagram DM..."
                          className="flex-1 px-3 py-1.5 rounded-xl border border-gray-200 text-xs focus:outline-hidden focus:border-[#5B3FD9]"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setMediaUrlInput('')
                            setShowMediaInput(false)
                          }}
                          className="text-xs text-gray-400 hover:text-gray-600 px-2 cursor-pointer"
                        >
                          ✕
                        </button>
                      </div>
                    )}

                    <div className="flex items-end gap-2">
                      <textarea
                        rows={2}
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault()
                            handleSendReply()
                          }
                        }}
                        placeholder={`Reply to @${selectedConversation.participant_username} as @trufocus.photos... (Press Enter to send)`}
                        className="flex-1 px-3.5 py-2 rounded-xl border border-gray-200 text-xs text-gray-900 placeholder:text-gray-400 focus:outline-hidden focus:border-[#5B3FD9] resize-none"
                      />
                      <button
                        type="submit"
                        disabled={isSending || (!replyText.trim() && !mediaUrlInput.trim())}
                        className="px-4 py-2.5 rounded-xl bg-[#5B3FD9] hover:bg-[#4C32B8] text-white font-bold text-xs inline-flex items-center gap-1.5 shadow-xs transition-all cursor-pointer disabled:opacity-50"
                      >
                        <Send size={14} />
                        {isSending ? 'Sending...' : 'Send'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <form onSubmit={handleAddInternalNote} className="flex items-end gap-2">
                    <textarea
                      rows={2}
                      value={noteText}
                      onChange={(e) => setNoteText(e.target.value)}
                      placeholder="Write a private internal team note (only visible to Trufocus CRM staff, never sent to customer)..."
                      className="flex-1 px-3.5 py-2 rounded-xl border border-amber-300 bg-amber-50/50 text-xs text-gray-900 placeholder:text-amber-700/60 focus:outline-hidden focus:border-amber-500 resize-none"
                    />
                    <button
                      type="submit"
                      disabled={!noteText.trim()}
                      className="px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <StickyNote size={14} /> Save Note
                    </button>
                  </form>
                )}
              </div>
            </div>

            {/* ─── RIGHT CUSTOMER & LEAD INFORMATION SIDEBAR ──────────────────── */}
            {showRightSidebar && (
              <div className="w-80 border-l border-gray-200 bg-white overflow-y-auto p-4 space-y-5 shrink-0">
                {/* Customer Instagram Identity */}
                <div className="text-center space-y-2 pb-4 border-b border-gray-100">
                  <div className="size-16 rounded-full bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] p-0.5 mx-auto">
                    <div className="w-full h-full rounded-full bg-white flex items-center justify-center font-black text-base text-gray-800">
                      {getInitials(
                        selectedConversation.participant_name ||
                          selectedConversation.participant_username
                      )}
                    </div>
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-gray-900">
                      {selectedConversation.participant_name ||
                        selectedConversation.participant_username}
                    </h3>
                    <div className="text-xs font-bold text-[#DD2A7B]">
                      @{selectedConversation.participant_username}
                    </div>
                    {selectedConversation.participant_bio && (
                      <p className="text-[11px] text-gray-500 mt-1">
                        {selectedConversation.participant_bio}
                      </p>
                    )}
                  </div>
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-gray-100 text-gray-700 font-mono text-[10px]">
                    IG User ID: {selectedConversation.instagram_user_id}
                  </div>
                </div>

                {/* Quick Lead Conversion Action */}
                <div className="p-3.5 rounded-2xl bg-gradient-to-br from-purple-50 to-indigo-50 border border-purple-200 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-gray-900 flex items-center gap-1.5">
                      <Sparkles size={14} className="text-[#5B3FD9]" />
                      Lead Management
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white text-[#5B3FD9] border border-purple-200">
                      Instagram DM
                    </span>
                  </div>

                  {customerEnquiries.length > 0 ? (
                    <div className="space-y-1.5">
                      <div className="text-[11px] text-gray-600 font-medium">
                        Linked Customer Enquiries ({customerEnquiries.length}):
                      </div>
                      {customerEnquiries.map((enq) => (
                        <div
                          key={enq.id}
                          className="p-2 rounded-xl bg-white border border-purple-200 flex items-center justify-between text-xs"
                        >
                          <div>
                            <div className="font-extrabold text-[#5B3FD9]">
                              {enq.enquiry_number}
                            </div>
                            <div className="text-[10px] text-gray-500 capitalize">
                              {enq.event_type.replace('_', ' ')} • {enq.status}
                            </div>
                          </div>
                          <button
                            onClick={() => navigate('/enquiries')}
                            className="px-2 py-1 rounded-lg bg-purple-50 hover:bg-purple-100 text-[#5B3FD9] font-bold text-[10px] cursor-pointer"
                          >
                            View ↗
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-gray-600 leading-relaxed">
                      Convert this Instagram conversation into a tracked Trufocus CRM Enquiry.
                    </p>
                  )}

                  <button
                    onClick={handleOpenCreateEnquiryModal}
                    className="w-full py-2 rounded-xl bg-[#5B3FD9] hover:bg-[#4C32B8] text-white font-extrabold text-xs inline-flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
                  >
                    <FilePlus2 size={14} />
                    {customerEnquiries.length > 0
                      ? 'Create Enquiry (New Event)'
                      : 'CREATE ENQUIRY'}
                  </button>
                </div>

                {/* Editable Customer Details Form */}
                <div className="space-y-2.5 pb-4 border-b border-gray-100 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-gray-900 flex items-center gap-1.5">
                      <User size={13} className="text-gray-500" />
                      Customer Contact Info
                    </span>
                    <button
                      onClick={handleSaveCustomerContact}
                      className="text-[11px] font-bold text-[#5B3FD9] hover:underline cursor-pointer"
                    >
                      Save Changes
                    </button>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-gray-500 mb-0.5">
                      Customer Name
                    </label>
                    <input
                      type="text"
                      value={editCustomerName}
                      onChange={(e) => setEditCustomerName(e.target.value)}
                      placeholder="Enter customer name..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs focus:outline-hidden focus:border-[#5B3FD9]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-gray-500 mb-0.5">
                      Mobile Number
                    </label>
                    <div className="relative">
                      <Phone
                        size={12}
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400"
                      />
                      <input
                        type="text"
                        value={editMobile}
                        onChange={(e) => setEditMobile(e.target.value)}
                        placeholder="Not provided in DM yet"
                        className="w-full pl-7 pr-2.5 py-1.5 rounded-lg border border-gray-200 text-xs focus:outline-hidden focus:border-[#5B3FD9]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-gray-500 mb-0.5">
                      Email Address
                    </label>
                    <div className="relative">
                      <Mail
                        size={12}
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400"
                      />
                      <input
                        type="email"
                        value={editEmail}
                        onChange={(e) => setEditEmail(e.target.value)}
                        placeholder="Not provided in DM yet"
                        className="w-full pl-7 pr-2.5 py-1.5 rounded-lg border border-gray-200 text-xs focus:outline-hidden focus:border-[#5B3FD9]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-gray-500 mb-0.5">
                      Venue / Location
                    </label>
                    <div className="relative">
                      <MapPin
                        size={12}
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400"
                      />
                      <input
                        type="text"
                        value={editVenue}
                        onChange={(e) => setEditVenue(e.target.value)}
                        placeholder="Event venue or city"
                        className="w-full pl-7 pr-2.5 py-1.5 rounded-lg border border-gray-200 text-xs focus:outline-hidden focus:border-[#5B3FD9]"
                      />
                    </div>
                  </div>
                </div>

                {/* Internal Notes Feed */}
                <div className="space-y-2 pb-4 border-b border-gray-100">
                  <div className="text-xs font-extrabold text-gray-900 flex items-center gap-1.5">
                    <StickyNote size={13} className="text-amber-600" />
                    Internal Notes ({internalNotes.length})
                  </div>
                  {internalNotes.length === 0 ? (
                    <p className="text-[11px] text-gray-400">
                      No internal team notes yet. Switch the composer to "Add Internal Note" to
                      leave a note for your team.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-44 overflow-y-auto">
                      {internalNotes.map((note) => (
                        <div
                          key={note.id}
                          className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between text-[10px] text-amber-800 font-bold">
                            <span>{note.author_name}</span>
                            <span>{formatRelativeTime(note.created_at)}</span>
                          </div>
                          <p className="text-gray-800 text-[11px] leading-snug">{note.note_text}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Assignment History Timeline (Phase 6 Requirement) */}
                <div className="space-y-2">
                  <div className="text-xs font-extrabold text-gray-900 flex items-center gap-1.5">
                    <History size={13} className="text-gray-500" />
                    Assignment History ({assignments.length})
                  </div>
                  {assignments.length === 0 ? (
                    <p className="text-[11px] text-gray-400">
                      {selectedConversation.assigned_to_user_name
                        ? `Assigned to ${selectedConversation.assigned_to_user_name}`
                        : 'No assignment changes recorded yet.'}
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-40 overflow-y-auto">
                      {assignments.map((asgn) => (
                        <div
                          key={asgn.id}
                          className="p-2 rounded-xl bg-gray-50 border border-gray-100 text-[11px]"
                        >
                          <div className="font-bold text-gray-800">
                            Assigned to {asgn.assigned_to_user_name}
                          </div>
                          <div className="text-[10px] text-gray-500">
                            By {asgn.assigned_by_user_name} • {formatRelativeTime(asgn.created_at)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ─── PHASE 4 & 5: CREATE ENQUIRY FROM INSTAGRAM DM MODAL ───────────── */}
      {showCreateEnquiryModal && selectedConversation && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-gray-200 max-w-2xl w-full p-6 space-y-5 shadow-2xl my-8">
            <div className="flex items-center justify-between border-b border-gray-100 pb-4">
              <div className="flex items-center gap-3">
                <div className="size-10 rounded-xl bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] text-white flex items-center justify-center shadow-xs">
                  <FilePlus2 size={20} />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-gray-900">
                    Create CRM Enquiry from Instagram DM
                  </h3>
                  <p className="text-xs text-gray-500">
                    Maps Instagram conversation details from{' '}
                    <strong>@{selectedConversation.participant_username}</strong> to Trufocus CRM
                    Enquiries
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowCreateEnquiryModal(false)}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {enqErrorMsg && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-900 flex items-start gap-2.5">
                <AlertCircle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-2 flex-1">
                  <div className="font-bold">{enqErrorMsg}</div>
                  {selectedConversation.linked_enquiry_id && (
                    <label className="flex items-center gap-2 font-bold text-amber-950 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={enqAllowAdditionalEvent}
                        onChange={(e) => setEnqAllowAdditionalEvent(e.target.checked)}
                        className="rounded border-amber-400"
                      />
                      Confirm: Create a separate Enquiry for another event for this customer
                    </label>
                  )}
                  {customerEnquiries.length > 0 && (
                    <label className="flex items-center gap-2 font-bold text-amber-950 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={enqAuthorizeCustomerUpdate}
                        onChange={(e) => setEnqAuthorizeCustomerUpdate(e.target.checked)}
                        className="rounded border-amber-400"
                      />
                      Authorize updating existing customer contact details
                    </label>
                  )}
                </div>
              </div>
            )}

            <form onSubmit={handleCreateEnquirySubmit} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-bold text-gray-700 mb-1">
                    Customer Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={enqCustomerName}
                    onChange={(e) => setEnqCustomerName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 focus:outline-hidden focus:border-[#5B3FD9]"
                  />
                </div>

                <div>
                  <label className="block font-bold text-gray-700 mb-1">
                    Lead Source (Locked)
                  </label>
                  <input
                    type="text"
                    readOnly
                    value="Instagram DM (@trufocus.photos)"
                    className="w-full px-3 py-2 rounded-xl bg-purple-50 border border-purple-200 font-bold text-[#5B3FD9]"
                  />
                </div>

                <div>
                  <label className="block font-bold text-gray-700 mb-1">
                    Instagram Username
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={enqIgUsername}
                    className="w-full px-3 py-2 rounded-xl bg-gray-50 border border-gray-200 font-mono text-gray-700"
                  />
                </div>

                <div>
                  <label className="block font-bold text-gray-700 mb-1">
                    Instagram User ID (External Identity)
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={enqIgUserId}
                    className="w-full px-3 py-2 rounded-xl bg-gray-50 border border-gray-200 font-mono text-gray-700"
                  />
                </div>

                <div>
                  <label className="block font-bold text-gray-700 mb-1">
                    Mobile Number{' '}
                    <span className="text-[10px] font-normal text-gray-400">
                      (If provided; complete manually if missing)
                    </span>
                  </label>
                  <input
                    type="text"
                    value={enqMobile}
                    onChange={(e) => setEnqMobile(e.target.value)}
                    placeholder="Complete manually if customer hasn't shared yet"
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 focus:outline-hidden focus:border-[#5B3FD9]"
                  />
                </div>

                <div>
                  <label className="block font-bold text-gray-700 mb-1">
                    Email Address{' '}
                    <span className="text-[10px] font-normal text-gray-400">(If provided)</span>
                  </label>
                  <input
                    type="email"
                    value={enqEmail}
                    onChange={(e) => setEnqEmail(e.target.value)}
                    placeholder="Optional email address"
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 focus:outline-hidden focus:border-[#5B3FD9]"
                  />
                </div>

                <div>
                  <label className="block font-bold text-gray-700 mb-1">Event Type</label>
                  <select
                    value={enqEventType}
                    onChange={(e) => setEnqEventType(e.target.value as EventType)}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 bg-white focus:outline-hidden focus:border-[#5B3FD9]"
                  >
                    {Object.entries(EVENT_TYPE_LABELS).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-gray-700 mb-1">Event Date</label>
                  <input
                    type="date"
                    value={enqEventDate}
                    onChange={(e) => setEnqEventDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 focus:outline-hidden focus:border-[#5B3FD9]"
                  />
                </div>

                <div>
                  <label className="block font-bold text-gray-700 mb-1">Venue / Location</label>
                  <input
                    type="text"
                    value={enqVenue}
                    onChange={(e) => setEnqVenue(e.target.value)}
                    placeholder="e.g. Taj West End, Bengaluru"
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 focus:outline-hidden focus:border-[#5B3FD9]"
                  />
                </div>

                <div>
                  <label className="block font-bold text-gray-700 mb-1">
                    Estimated Budget (₹)
                  </label>
                  <input
                    type="number"
                    value={enqBudget}
                    onChange={(e) => setEnqBudget(e.target.value)}
                    placeholder="e.g. 250000"
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 focus:outline-hidden focus:border-[#5B3FD9]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-bold text-gray-700 mb-1">
                    Assigned Sales Executive
                  </label>
                  <select
                    value={enqAssignedTo}
                    onChange={(e) => setEnqAssignedTo(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 bg-white focus:outline-hidden focus:border-[#5B3FD9]"
                  >
                    {salesTeam.map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.name} ({member.role})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-bold text-gray-700 mb-1">
                    Enquiry Description (Captured from Instagram DM)
                  </label>
                  <textarea
                    rows={3}
                    value={enqDescription}
                    onChange={(e) => setEnqDescription(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 focus:outline-hidden focus:border-[#5B3FD9]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setShowCreateEnquiryModal(false)}
                  className="px-4 py-2 rounded-xl border border-gray-200 text-gray-700 font-bold hover:bg-gray-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreatingEnquiry}
                  className="px-5 py-2 rounded-xl bg-[#5B3FD9] hover:bg-[#4C32B8] text-white font-extrabold inline-flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
                >
                  <FilePlus2 size={14} />
                  {isCreatingEnquiry ? 'Creating Enquiry...' : 'Save & Create Enquiry'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Simulate Incoming DM Modal */}
      {showSimulateModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div className="flex items-center gap-2">
                <Instagram size={18} className="text-[#DD2A7B]" />
                <h3 className="text-sm font-extrabold text-gray-900">
                  Simulate New Incoming Instagram DM
                </h3>
              </div>
              <button
                onClick={() => setShowSimulateModal(false)}
                className="text-gray-400 hover:text-gray-600 text-xs font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSimulateIncomingDM} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-gray-700 mb-1">
                  Customer Instagram Handle
                </label>
                <input
                  type="text"
                  required
                  value={simHandle}
                  onChange={(e) => setSimHandle(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200"
                />
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-1">Customer Name</label>
                <input
                  type="text"
                  value={simFullName}
                  onChange={(e) => setSimFullName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200"
                />
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-1">Incoming Message</label>
                <textarea
                  rows={3}
                  required
                  value={simText}
                  onChange={(e) => setSimText(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowSimulateModal(false)}
                  className="px-3.5 py-2 rounded-xl border border-gray-200 text-gray-700 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#5B3FD9] text-white font-bold cursor-pointer"
                >
                  Receive DM Now
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
