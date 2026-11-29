import { db } from '@/services/firebase/client'
import { doc, onSnapshot } from 'firebase/firestore'
import { pushEntityToCloud, pullTableFromCloud } from '@/services/cloudSyncService'
import { supabase } from '@/services/supabase/client'
import {
  fetchEnquiriesLocal,
  createEnquiry,
  saveLocalEnquiries,
} from '@/services/supabase/enquiries'
import { getCachedUserAccounts } from '@/services/employeeService'
import type { Enquiry, EnquiryFormData, EventType } from '@/types/enquiries'
import type {
  InstagramIntegrationConfig,
  InstagramConversation,
  InstagramMessage,
  InstagramAssignmentRecord,
  InstagramInternalNote,
  InstagramWebhookEventLog,
  InstagramStatsSummary,
  InstagramConversationStatus,
  CreateEnquiryFromInstagramPayload,
} from '@/types/instagram'

// ─── Storage Keys & Cloud Collection Names ──────────────────────────────────

const IG_CONFIG_KEY = 'trufocus_ig_integration_config_v1'
const IG_CONVERSATIONS_KEY = 'trufocus_ig_conversations_v1'
const IG_MESSAGES_KEY = 'trufocus_ig_messages_v1'
const IG_ASSIGNMENTS_KEY = 'trufocus_ig_assignments_v1'
const IG_NOTES_KEY = 'trufocus_ig_internal_notes_v1'
const IG_WEBHOOK_LOGS_KEY = 'trufocus_ig_webhook_events_v1'
const IG_DUMMY_PURGED_KEY = 'trufocus_ig_dummy_purged_v2'

const IG_BROADCAST_CHANNEL = 'trufocus_instagram_realtime_v1'

let broadcastChannel: BroadcastChannel | null = null
if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
  try {
    broadcastChannel = new BroadcastChannel(IG_BROADCAST_CHANNEL)
  } catch {}
}

export function broadcastInstagramUpdate(eventType: string, detail?: any): void {
  if (typeof window === 'undefined') return
  try {
    window.dispatchEvent(
      new CustomEvent('trufocus_instagram_updated', {
        detail: { eventType, timestamp: Date.now(), ...detail },
      })
    )
    broadcastChannel?.postMessage({
      eventType,
      timestamp: Date.now(),
      detail,
    })
  } catch {}
}

// ─── Dummy / Seeded Data Filter & Purge ─────────────────────────────────────

const DUMMY_CONVERSATION_IDS = new Set([
  'ig_conv_1001',
  'ig_conv_1002',
  'ig_conv_1003',
  't_178942105928101',
  't_178942105928102',
  't_178942105928103',
])

const DUMMY_USERNAMES = new Set([
  'ananya.reddy.official',
  'rohan_kulkarni_blore',
  'meera_nair_events',
  'kavya.sharma.weddings',
  'divya.krishnan.bride',
  'nikhil.verma.groom',
])

const DUMMY_USER_IDS = new Set([
  '178492019482019',
  '178492019482025',
  '178492019482088',
  '178492019489912',
  '17849900112233',
])

export function isDummyConversation(c: any): boolean {
  if (!c || typeof c !== 'object') return true
  if (DUMMY_CONVERSATION_IDS.has(c.id) || DUMMY_CONVERSATION_IDS.has(c.instagram_conversation_id)) {
    return true
  }
  if (DUMMY_USER_IDS.has(c.instagram_user_id)) return true
  if (
    c.participant_username &&
    DUMMY_USERNAMES.has(String(c.participant_username).toLowerCase().replace(/^@/, ''))
  ) {
    return true
  }
  if (String(c.id).startsWith('ig_conv_') && String(c.instagram_user_id).startsWith('1784920')) {
    return true
  }
  return false
}

export function isDummyMessage(m: any): boolean {
  if (!m || typeof m !== 'object') return true
  if (DUMMY_CONVERSATION_IDS.has(m.conversation_id) || DUMMY_CONVERSATION_IDS.has(m.instagram_conversation_id)) {
    return true
  }
  if (DUMMY_USER_IDS.has(m.sender_ig_id) || DUMMY_USER_IDS.has(m.recipient_ig_id)) {
    return true
  }
  const mid = String(m.instagram_message_id || m.id || '')
  if (
    mid.startsWith('ig_msg_200') ||
    mid.startsWith('mid.ig_100') ||
    mid.startsWith('mid.ig_live_') ||
    mid.startsWith('mid.ig_in_') ||
    mid.startsWith('mid.ig_trufocus_') ||
    mid.startsWith('mid.test_e2e_')
  ) {
    return true
  }
  return false
}

export function isDummyWebhookLog(l: any): boolean {
  if (!l || typeof l !== 'object') return true
  if (l.id === 'wh_init_1' || l.id === 'wh_init_2') return true
  if (DUMMY_USER_IDS.has(l.sender_ig_id)) return true
  const mid = String(l.message_mid || '')
  if (
    mid.startsWith('mid.ig_100') ||
    mid.startsWith('mid.ig_live_') ||
    mid.startsWith('mid.ig_in_') ||
    mid.startsWith('mid.test_e2e_')
  ) {
    return true
  }
  return false
}

function purgeLegacyDummyDataOnce(): void {
  if (typeof window === 'undefined') return
  try {
    // Run once per browser. Without this check the purge ran on every Instagram
    // read (the sidebar badge refreshes constantly) and re-saved the integration
    // config to the cloud each time, burning the daily Firestore write quota.
    if (localStorage.getItem(IG_DUMMY_PURGED_KEY) === 'true') return
    localStorage.removeItem('trufocus_ig_seeded_v1')

    // Clean conversations
    const rawConvs = localStorage.getItem(IG_CONVERSATIONS_KEY)
    if (rawConvs) {
      const parsed = JSON.parse(rawConvs)
      if (Array.isArray(parsed)) {
        const cleaned = parsed.filter((c) => !isDummyConversation(c))
        if (cleaned.length !== parsed.length) {
          localStorage.setItem(IG_CONVERSATIONS_KEY, JSON.stringify(cleaned))
          pushEntityToCloud('instagram_conversations', 'main', cleaned).catch(() => {})
        }
      }
    }

    // Clean messages
    const rawMsgs = localStorage.getItem(IG_MESSAGES_KEY)
    if (rawMsgs) {
      const parsed = JSON.parse(rawMsgs)
      if (Array.isArray(parsed)) {
        const cleaned = parsed.filter((m) => !isDummyMessage(m))
        if (cleaned.length !== parsed.length) {
          localStorage.setItem(IG_MESSAGES_KEY, JSON.stringify(cleaned))
          pushEntityToCloud('instagram_messages', 'main', cleaned).catch(() => {})
        }
      }
    }

    // Clean internal notes
    const rawNotes = localStorage.getItem(IG_NOTES_KEY)
    if (rawNotes) {
      const parsed = JSON.parse(rawNotes)
      if (Array.isArray(parsed)) {
        const cleaned = parsed.filter(
          (n) => n && n.id !== 'ig_note_3001' && !DUMMY_CONVERSATION_IDS.has(n.conversation_id)
        )
        if (cleaned.length !== parsed.length) {
          localStorage.setItem(IG_NOTES_KEY, JSON.stringify(cleaned))
          pushEntityToCloud('instagram_internal_notes', 'main', cleaned).catch(() => {})
        }
      }
    }

    // Clean webhook logs
    const rawLogs = localStorage.getItem(IG_WEBHOOK_LOGS_KEY)
    if (rawLogs) {
      const parsed = JSON.parse(rawLogs)
      if (Array.isArray(parsed)) {
        const cleaned = parsed.filter((l) => !isDummyWebhookLog(l))
        if (cleaned.length !== parsed.length) {
          localStorage.setItem(IG_WEBHOOK_LOGS_KEY, JSON.stringify(cleaned))
          pushEntityToCloud('instagram_webhook_events', 'main', cleaned).catch(() => {})
        }
      }
    }

    // Clean fake unverified integration config (17841465829104921 was the hardcoded placeholder ID)
    const rawCfg = localStorage.getItem(IG_CONFIG_KEY)
    if (rawCfg) {
      const parsed = JSON.parse(rawCfg)
      // Only reset the old hard-coded placeholder config. (A "not connected"
      // check here matched the default config too, so it reset forever.)
      if (
        parsed &&
        (parsed.instagram_business_account_id === '17841465829104921' ||
          parsed.meta_app_id_masked === '1184••••9204')
      ) {
        const resetCfg = createDefaultIntegrationConfig()
        localStorage.setItem(IG_CONFIG_KEY, JSON.stringify(resetCfg))
        pushEntityToCloud('instagram_integrations', 'main', resetCfg).catch(() => {})
      }
    }

    localStorage.setItem(IG_DUMMY_PURGED_KEY, 'true')
  } catch (e) {
    console.warn('[InstagramService] Error purging legacy dummy data:', e)
  }
}

// ─── Default Unauthenticated Integration Config ─────────────────────────────

function getDefaultSiteOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin
  }
  return 'https://trufocus-crm-netlify.netlify.app'
}

function createDefaultIntegrationConfig(): InstagramIntegrationConfig {
  const origin = getDefaultSiteOrigin()
  const now = new Date().toISOString()

  return {
    id: 'ig_int_trufocus_photos',
    account_handle: '@trufocus.photos',
    instagram_business_account_id: '',
    instagram_user_id: '',
    username: '',
    display_name: '',
    account_type: 'PROFESSIONAL',
    profile_picture_url: '',
    facebook_page_id: null,
    facebook_page_name: null,
    connection_status: 'disconnected',
    meta_account_authenticated: false,
    token_type: 'long_lived',
    token_expires_at: null,
    token_days_remaining: null,
    messaging_permission_status: 'pending',
    permissions_granted: [],
    webhook_verified: false,
    webhook_verified_at: null,
    webhook_subscribed: false,
    webhook_fields: ['messages', 'messaging_postbacks', 'messaging_seen'],
    webhook_callback_url: `${origin}/api/instagram/webhook`,
    webhook_verify_token: 'trufocus_ig_verify_2026',
    oauth_redirect_uri: `${origin}/api/instagram/oauth/callback`,
    credential_source: 'unconfigured',
    last_real_incoming_message_at: null,
    last_successful_outgoing_message_at: null,
    last_synced_at: null,
    last_error_code: null,
    last_error_message: null,
    connected_by_user_id: null,
    connected_by_user_name: null,
    meta_app_configured: false,
    meta_app_id_masked: null,
    created_at: now,
    updated_at: now,
  }
}

// ─── Storage Accessors & Cloud Sync ──────────────────────────────────────────

export function getInstagramIntegrationConfig(): InstagramIntegrationConfig {
  purgeLegacyDummyDataOnce()
  try {
    const raw = localStorage.getItem(IG_CONFIG_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as InstagramIntegrationConfig
      const origin = getDefaultSiteOrigin()
      parsed.webhook_callback_url = `${origin}/api/instagram/webhook`
      if (!parsed.oauth_redirect_uri) {
        parsed.oauth_redirect_uri = `${origin}/api/instagram/oauth/callback`
      }

      // Clear any stale META_APP_ID_MISSING error so missing credentials show as configuration guidance rather than an API failure
      if (parsed.last_error_code === 'META_APP_ID_MISSING') {
        parsed.last_error_code = null
        parsed.last_error_message = null
        if (parsed.connection_status === 'error') {
          parsed.connection_status = 'disconnected'
        }
      }

      // Never report connected unless genuinely authenticated with Meta and holding a real IG Business ID
      const isGenuinelyConnected = Boolean(
        parsed.meta_account_authenticated &&
          parsed.instagram_business_account_id &&
          parsed.instagram_business_account_id !== '17841465829104921' &&
          parsed.connection_status === 'connected'
      )
      if (!isGenuinelyConnected && parsed.connection_status === 'connected') {
        parsed.connection_status = 'disconnected'
        parsed.meta_account_authenticated = false
        parsed.messaging_permission_status = 'pending'
        parsed.webhook_subscribed = false
      }

      if (parsed.token_expires_at) {
        const diffDays = Math.max(
          0,
          Math.ceil(
            (new Date(parsed.token_expires_at).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
          )
        )
        parsed.token_days_remaining = diffDays
      }
      return parsed
    }
  } catch {}
  const def = createDefaultIntegrationConfig()
  return def
}

export function saveInstagramIntegrationConfig(
  config: InstagramIntegrationConfig,
  skipBroadcast = false
): void {
  try {
    const updated = { ...config, updated_at: new Date().toISOString() }
    localStorage.setItem(IG_CONFIG_KEY, JSON.stringify(updated))
    pushEntityToCloud('instagram_integrations', 'main', updated).catch(() => {})
    if (!skipBroadcast) broadcastInstagramUpdate('config_updated', { config: updated })
  } catch (e) {
    console.error('[InstagramService] Error saving integration config:', e)
  }
}

export function getAllInstagramConversations(): InstagramConversation[] {
  purgeLegacyDummyDataOnce()
  try {
    const raw = localStorage.getItem(IG_CONVERSATIONS_KEY)
    if (raw) {
      const list = (JSON.parse(raw) as InstagramConversation[]).filter(
        (c) => !isDummyConversation(c)
      )
      return list.sort(
        (a, b) => new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime()
      )
    }
  } catch {}
  return []
}

export function saveAllInstagramConversations(
  conversations: InstagramConversation[],
  skipBroadcast = false
): void {
  try {
    const cleaned = conversations.filter((c) => !isDummyConversation(c))
    localStorage.setItem(IG_CONVERSATIONS_KEY, JSON.stringify(cleaned))
    pushEntityToCloud('instagram_conversations', 'main', cleaned).catch(() => {})
    if (!skipBroadcast) broadcastInstagramUpdate('conversations_updated')
  } catch (e) {
    console.error('[InstagramService] Error saving conversations:', e)
  }
}

export function getAllInstagramMessages(): InstagramMessage[] {
  purgeLegacyDummyDataOnce()
  try {
    const raw = localStorage.getItem(IG_MESSAGES_KEY)
    if (raw) {
      return (JSON.parse(raw) as InstagramMessage[]).filter((m) => !isDummyMessage(m))
    }
  } catch {}
  return []
}

export function getMessagesForConversation(conversationId: string): InstagramMessage[] {
  return getAllInstagramMessages()
    .filter(
      (m) =>
        m.conversation_id === conversationId || m.instagram_conversation_id === conversationId
    )
    .sort((a, b) => new Date(a.sent_at).getTime() - new Date(b.sent_at).getTime())
}

export function saveAllInstagramMessages(
  messages: InstagramMessage[],
  skipBroadcast = false
): void {
  try {
    const cleaned = messages.filter((m) => !isDummyMessage(m))
    localStorage.setItem(IG_MESSAGES_KEY, JSON.stringify(cleaned))
    pushEntityToCloud('instagram_messages', 'main', cleaned).catch(() => {})
    if (!skipBroadcast) broadcastInstagramUpdate('messages_updated')
  } catch (e) {
    console.error('[InstagramService] Error saving messages:', e)
  }
}

export function getAssignmentsForConversation(conversationId: string): InstagramAssignmentRecord[] {
  purgeLegacyDummyDataOnce()
  try {
    const raw = localStorage.getItem(IG_ASSIGNMENTS_KEY)
    if (raw) {
      const all = JSON.parse(raw) as InstagramAssignmentRecord[]
      return all
        .filter((a) => a.conversation_id === conversationId)
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    }
  } catch {}
  return []
}

function saveAssignmentRecord(record: InstagramAssignmentRecord): void {
  try {
    const raw = localStorage.getItem(IG_ASSIGNMENTS_KEY)
    const existing: InstagramAssignmentRecord[] = raw ? JSON.parse(raw) : []
    const updated = [record, ...existing]
    localStorage.setItem(IG_ASSIGNMENTS_KEY, JSON.stringify(updated))
    pushEntityToCloud('instagram_assignments', 'main', updated).catch(() => {})
    broadcastInstagramUpdate('assignments_updated', { conversationId: record.conversation_id })
  } catch {}
}

export function getInternalNotesForConversation(conversationId: string): InstagramInternalNote[] {
  purgeLegacyDummyDataOnce()
  try {
    const raw = localStorage.getItem(IG_NOTES_KEY)
    if (raw) {
      const all = JSON.parse(raw) as InstagramInternalNote[]
      return all
        .filter((n) => n.conversation_id === conversationId && n.id !== 'ig_note_3001')
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    }
  } catch {}
  return []
}

export function addInternalNoteToConversation(
  conversationId: string,
  noteText: string,
  author: { id: string; name: string; role: string }
): InstagramInternalNote | null {
  const trimmed = noteText.trim()
  if (!trimmed) return null

  const conv = getAllInstagramConversations().find((c) => c.id === conversationId)
  if (!conv) return null

  const now = new Date().toISOString()
  const note: InstagramInternalNote = {
    id: `ig_note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    conversation_id: conversationId,
    instagram_conversation_id: conv.instagram_conversation_id,
    author_id: author.id,
    author_name: author.name,
    author_role: author.role,
    note_text: trimmed,
    created_at: now,
    updated_at: now,
  }

  try {
    const raw = localStorage.getItem(IG_NOTES_KEY)
    const existing: InstagramInternalNote[] = raw ? JSON.parse(raw) : []
    const updated = [note, ...existing]
    localStorage.setItem(IG_NOTES_KEY, JSON.stringify(updated))
    pushEntityToCloud('instagram_internal_notes', 'main', updated).catch(() => {})
    broadcastInstagramUpdate('notes_updated', { conversationId })
  } catch {}

  return note
}

export function getInstagramWebhookLogs(): InstagramWebhookEventLog[] {
  purgeLegacyDummyDataOnce()
  try {
    const raw = localStorage.getItem(IG_WEBHOOK_LOGS_KEY)
    if (raw) {
      return (JSON.parse(raw) as InstagramWebhookEventLog[]).filter(
        (l) => !isDummyWebhookLog(l)
      )
    }
  } catch {}
  return []
}

// ─── Phase 6: Team & Role-Based Access Control ──────────────────────────────

export function isInstagramAdminOrManager(roleId?: string | null): boolean {
  const normalized = (roleId || '').toLowerCase().trim()
  return (
    normalized === 'owner' ||
    normalized === 'administrator' ||
    normalized === 'admin' ||
    normalized === 'manager' ||
    normalized === 'operations_manager'
  )
}

export function isAuthorizedInstagramStaff(roleId?: string | null): boolean {
  if (isInstagramAdminOrManager(roleId)) return true
  const normalized = (roleId || '').toLowerCase().trim()
  return (
    normalized === 'sales_executive' ||
    normalized === 'sales' ||
    normalized === 'client_coordinator' ||
    normalized === 'client_manager' ||
    normalized === 'creative_director' ||
    normalized === 'pre_production_planner'
  )
}

export function getAccessibleConversationsForUser(
  user: {
    id?: string | null
    full_name?: string | null
    role?: string | null
    role_id?: string | null
    workspace_role?: string | null
  } | null
): InstagramConversation[] {
  const all = getAllInstagramConversations()
  if (!user) return []

  const effectiveRole = user.workspace_role || user.role_id || user.role || 'owner'
  if (isInstagramAdminOrManager(effectiveRole)) {
    return all
  }

  if (!isAuthorizedInstagramStaff(effectiveRole)) {
    return []
  }

  const userId = (user.id || '').toLowerCase().trim()
  const userName = (user.full_name || '').toLowerCase().trim()

  return all.filter((c) => {
    if (!c.assigned_to_user_id) return true
    const assignedId = (c.assigned_to_user_id || '').toLowerCase().trim()
    const assignedName = (c.assigned_to_user_name || '').toLowerCase().trim()
    return (userId && assignedId === userId) || (userName && assignedName === userName)
  })
}

export function getSalesTeamMembersForAssignment(): Array<{
  id: string
  name: string
  role: string
  email: string
}> {
  const accounts = getCachedUserAccounts()
  const eligible = accounts.filter((acc) => {
    const r = (acc.workspace_role || acc.role_id || '').toLowerCase()
    return (
      acc.account_status === 'active' &&
      (isInstagramAdminOrManager(r) || isAuthorizedInstagramStaff(r))
    )
  })

  const list = eligible.map((a) => ({
    id: a.id,
    name: a.employee_name || a.full_name || a.username,
    role: a.role_name || a.workspace_role,
    email: a.email,
  }))

  if (!list.some((m) => m.id === 'acc_admin_owner')) {
    list.unshift({
      id: 'acc_admin_owner',
      name: 'Trufocus Studio Owner',
      role: 'Owner',
      email: 'owner@trufocusphotos.com',
    })
  }

  return list
}

// ─── Conversation Actions (Read, Status, Assignment, Contact Update) ────────

export function markConversationAsRead(conversationId: string): void {
  const conversations = getAllInstagramConversations()
  let changed = false
  const updated = conversations.map((c) => {
    if (c.id === conversationId && (c.unread_count > 0 || c.is_unread)) {
      changed = true
      return { ...c, unread_count: 0, is_unread: false, updated_at: new Date().toISOString() }
    }
    return c
  })
  if (changed) {
    saveAllInstagramConversations(updated)
  }
}

export function updateConversationStatus(
  conversationId: string,
  status: InstagramConversationStatus,
  actor?: { id: string; name: string; role: string }
): InstagramConversation | null {
  const conversations = getAllInstagramConversations()
  let updatedConv: InstagramConversation | null = null
  const updated = conversations.map((c) => {
    if (c.id === conversationId) {
      updatedConv = { ...c, status, updated_at: new Date().toISOString() }
      return updatedConv
    }
    return c
  })

  if (updatedConv) {
    saveAllInstagramConversations(updated)
    if (actor) {
      addInternalNoteToConversation(
        conversationId,
        `Conversation status marked as ${status.toUpperCase()} by ${actor.name}.`,
        actor
      )
    }
  }
  return updatedConv
}

export function assignConversationToSalesExecutive(
  conversationId: string,
  assignee: { id: string; name: string },
  assignedBy: { id: string; name: string; role: string },
  note?: string
): { conversation: InstagramConversation | null; error: string | null } {
  if (!isInstagramAdminOrManager(assignedBy.role) && assignedBy.id !== assignee.id) {
    return {
      conversation: null,
      error:
        'Only Administrators, Owners, or Managers can assign or reassign conversations to other sales executives.',
    }
  }

  const conversations = getAllInstagramConversations()
  const target = conversations.find((c) => c.id === conversationId)
  if (!target) {
    return { conversation: null, error: 'Conversation not found.' }
  }

  const now = new Date().toISOString()
  const prevId = target.assigned_to_user_id
  const prevName = target.assigned_to_user_name

  const updatedConv: InstagramConversation = {
    ...target,
    assigned_to_user_id: assignee.id || null,
    assigned_to_user_name: assignee.name || null,
    assigned_at: assignee.id ? now : null,
    updated_at: now,
  }

  const nextList = conversations.map((c) => (c.id === conversationId ? updatedConv : c))
  saveAllInstagramConversations(nextList)

  if (assignee.id) {
    const record: InstagramAssignmentRecord = {
      id: `ig_asgn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      conversation_id: conversationId,
      instagram_conversation_id: target.instagram_conversation_id,
      assigned_to_user_id: assignee.id,
      assigned_to_user_name: assignee.name,
      assigned_by_user_id: assignedBy.id,
      assigned_by_user_name: assignedBy.name,
      previous_assignee_id: prevId,
      previous_assignee_name: prevName,
      note:
        note ||
        (prevName
          ? `Reassigned from ${prevName} to ${assignee.name}`
          : `Assigned to ${assignee.name}`),
      created_at: now,
    }
    saveAssignmentRecord(record)
  }

  return { conversation: updatedConv, error: null }
}

export function updateConversationCustomerDetails(
  conversationId: string,
  updates: {
    participant_name?: string
    customer_mobile?: string | null
    customer_email?: string | null
    customer_event_type?: EventType | string | null
    customer_event_date?: string | null
    customer_venue?: string | null
    customer_budget?: number | null
  },
  authorizeOverwrite = false
): { conversation: InstagramConversation | null; warning: string | null } {
  const conversations = getAllInstagramConversations()
  const target = conversations.find((c) => c.id === conversationId)
  if (!target) return { conversation: null, warning: 'Conversation not found.' }

  const enquiries = fetchEnquiriesLocal()
  const linkedEnq = enquiries.find(
    (e) =>
      !e.deleted_at &&
      (e.id === target.linked_enquiry_id || e.instagram_user_id === target.instagram_user_id)
  )

  let warning: string | null = null
  if (linkedEnq && !authorizeOverwrite) {
    if (
      updates.customer_mobile &&
      linkedEnq.mobile &&
      updates.customer_mobile.replace(/\D/g, '') !== linkedEnq.mobile.replace(/\D/g, '')
    ) {
      warning = `Existing CRM customer record (${linkedEnq.enquiry_number}) has mobile ${linkedEnq.mobile}. Saved to conversation draft without overwriting master customer record.`
    }
  }

  const updatedConv: InstagramConversation = {
    ...target,
    ...updates,
    updated_at: new Date().toISOString(),
  }

  saveAllInstagramConversations(
    conversations.map((c) => (c.id === conversationId ? updatedConv : c))
  )

  return { conversation: updatedConv, warning }
}

// ─── Genuine Outgoing Reply via Meta Graph API ──────────────────────────────

export async function sendInstagramReply(
  conversationId: string,
  textContent: string,
  sender: { id: string; name: string },
  options?: {
    messageType?: 'text' | 'image' | 'video'
    mediaUrl?: string | null
  }
): Promise<{ message: InstagramMessage | null; error: string | null }> {
  const config = getInstagramIntegrationConfig()
  const conversations = getAllInstagramConversations()
  const conv = conversations.find((c) => c.id === conversationId)

  if (!conv) {
    return { message: null, error: 'Conversation not found.' }
  }

  const trimmed = textContent.trim()
  const mediaUrl = options?.mediaUrl || null
  if (!trimmed && !mediaUrl) {
    return { message: null, error: 'Please enter a message or attach media.' }
  }

  if (!config.meta_account_authenticated || config.connection_status !== 'connected') {
    return {
      message: null,
      error:
        'Instagram account @trufocus.photos is not authenticated with Meta yet. Please connect your account in Settings → Integrations → Instagram before sending messages.',
    }
  }

  const now = new Date().toISOString()

  try {
    const res = await fetch('/api/instagram/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'send',
        recipient_ig_id: conv.instagram_user_id,
        text_content: trimmed,
        media_url: mediaUrl,
        message_type: options?.messageType || (mediaUrl ? 'image' : 'text'),
        last_incoming_message_at: conv.last_incoming_message_at,
      }),
    })
    const data = await res.json()

    if (!res.ok || data.success === false || !data.message_id) {
      const errorMsg =
        data.error || 'Meta Instagram Messaging API rejected the outgoing message.'

      const failedMsg: InstagramMessage = {
        id: `failed_${Date.now()}`,
        conversation_id: conv.id,
        instagram_message_id: `failed_${Date.now()}`,
        instagram_conversation_id: conv.instagram_conversation_id,
        sender_ig_id: config.instagram_business_account_id,
        sender_username: config.username || 'trufocus.photos',
        sender_name: config.display_name || 'Trufocus Photography',
        recipient_ig_id: conv.instagram_user_id,
        direction: 'outgoing',
        message_type: options?.messageType || (mediaUrl ? 'image' : 'text'),
        text_content: trimmed || (mediaUrl ? '[Attachment]' : ''),
        media_url: mediaUrl,
        delivery_status: 'failed',
        error_code: data.error_code || 'META_SEND_FAILED',
        error_message: errorMsg,
        sent_by_user_id: sender.id,
        sent_by_user_name: sender.name,
        sent_at: now,
        created_at: now,
      }

      const allMsgs = getAllInstagramMessages()
      saveAllInstagramMessages([...allMsgs, failedMsg])

      const updatedConvs = conversations.map((c) =>
        c.id === conv.id
          ? { ...c, last_delivery_error: errorMsg, updated_at: now }
          : c
      )
      saveAllInstagramConversations(updatedConvs)

      return { message: failedMsg, error: errorMsg }
    }

    // Store genuine Meta message_id returned by Meta Graph API
    const genuineMetaMid = String(data.message_id)
    const newMsg: InstagramMessage = {
      id: genuineMetaMid,
      conversation_id: conv.id,
      instagram_message_id: genuineMetaMid,
      instagram_conversation_id: conv.instagram_conversation_id,
      sender_ig_id: config.instagram_business_account_id,
      sender_username: config.username || 'trufocus.photos',
      sender_name: config.display_name || 'Trufocus Photography',
      recipient_ig_id: conv.instagram_user_id,
      direction: 'outgoing',
      message_type: options?.messageType || (mediaUrl ? 'image' : 'text'),
      text_content: trimmed || (mediaUrl ? '[Attachment]' : ''),
      media_url: mediaUrl,
      delivery_status: 'delivered',
      error_message: null,
      sent_by_user_id: sender.id,
      sent_by_user_name: sender.name,
      sent_at: data.sent_at || now,
      delivered_at: data.sent_at || now,
      created_at: now,
    }

    const allMsgs = getAllInstagramMessages()
    saveAllInstagramMessages([...allMsgs, newMsg])

    const updatedConvs = conversations.map((c) =>
      c.id === conv.id
        ? {
            ...c,
            last_message_text: newMsg.text_content,
            last_message_at: newMsg.sent_at,
            unread_count: 0,
            is_unread: false,
            last_delivery_error: null,
            updated_at: now,
          }
        : c
    )
    saveAllInstagramConversations(updatedConvs)

    saveInstagramIntegrationConfig({
      ...config,
      last_successful_outgoing_message_at: newMsg.sent_at,
    })

    try {
      await supabase.from('instagram_messages').insert(newMsg)
    } catch {}

    return { message: newMsg, error: null }
  } catch (err: any) {
    return {
      message: null,
      error: err?.message || 'Network error while calling /api/instagram/send.',
    }
  }
}

export async function retryFailedInstagramMessage(
  messageId: string,
  sender: { id: string; name: string }
): Promise<{ message: InstagramMessage | null; error: string | null }> {
  const allMsgs = getAllInstagramMessages()
  const target = allMsgs.find((m) => m.id === messageId)
  if (!target) return { message: null, error: 'Message not found.' }

  const remaining = allMsgs.filter((m) => m.id !== messageId)
  saveAllInstagramMessages(remaining, true)

  return sendInstagramReply(target.conversation_id, target.text_content, sender, {
    messageType: target.message_type as any,
    mediaUrl: target.media_url,
  })
}

// ─── Phase 4 & 5: Lead Management & Duplicate Prevention ────────────────────

export function getCustomerEnquiryHistoryForInstagram(
  instagramUserId: string,
  username: string,
  mobile?: string | null
): Enquiry[] {
  const all = fetchEnquiriesLocal().filter((e) => !e.deleted_at)
  const cleanUser = (username || '').toLowerCase().replace(/^@/, '').trim()
  const cleanMobile = (mobile || '').replace(/\D/g, '').slice(-10)

  return all.filter((e) => {
    if (e.instagram_user_id && e.instagram_user_id === instagramUserId) return true
    if (
      cleanUser &&
      e.instagram_username &&
      e.instagram_username.toLowerCase().replace(/^@/, '').trim() === cleanUser
    ) {
      return true
    }
    if (
      cleanMobile.length === 10 &&
      e.mobile &&
      e.mobile.replace(/\D/g, '').slice(-10) === cleanMobile
    ) {
      return true
    }
    return false
  })
}

export async function createEnquiryFromInstagramConversation(
  payload: CreateEnquiryFromInstagramPayload,
  actorUser: { id: string; name: string; role: string }
): Promise<{
  enquiry: Enquiry | null
  error: string | null
  duplicateCode?: 'SAME_CONVERSATION_ALREADY_LINKED' | 'EXISTING_CUSTOMER_CONFLICT'
}> {
  const conversations = getAllInstagramConversations()
  const conv = conversations.find((c) => c.id === payload.conversation_id)
  if (!conv) {
    return { enquiry: null, error: 'Instagram conversation not found.' }
  }

  const allEnquiries = fetchEnquiriesLocal().filter((e) => !e.deleted_at)

  const existingConvEnquiry = allEnquiries.find(
    (e) =>
      e.id === conv.linked_enquiry_id ||
      (e.instagram_conversation_id &&
        e.instagram_conversation_id === conv.instagram_conversation_id)
  )

  if (existingConvEnquiry && !payload.allow_additional_event_enquiry) {
    return {
      enquiry: null,
      duplicateCode: 'SAME_CONVERSATION_ALREADY_LINKED',
      error: `This conversation is already linked to Enquiry ${existingConvEnquiry.enquiry_number} (${existingConvEnquiry.event_type}). To create a separate enquiry for another event for this customer, enable "Create Additional Event Enquiry".`,
    }
  }

  const existingCustomerEnquiries = getCustomerEnquiryHistoryForInstagram(
    payload.instagram_user_id,
    payload.instagram_username,
    payload.phone_number
  )

  if (existingCustomerEnquiries.length > 0 && !payload.authorize_customer_update) {
    const primary = existingCustomerEnquiries[0]
    const nameChanged =
      primary.customer_name &&
      payload.customer_name.trim().toLowerCase() !== primary.customer_name.trim().toLowerCase()
    const mobileChanged =
      primary.mobile &&
      primary.mobile !== 'Not provided (Instagram DM)' &&
      payload.phone_number.trim() !== '' &&
      payload.phone_number.replace(/\D/g, '') !== primary.mobile.replace(/\D/g, '')

    if (nameChanged || mobileChanged) {
      return {
        enquiry: null,
        duplicateCode: 'EXISTING_CUSTOMER_CONFLICT',
        error: `Existing customer record (${primary.enquiry_number} - ${primary.customer_name}, ${
          primary.mobile || 'No mobile'
        }) differs from the entered contact details. Please check "Authorize updating existing customer details" to confirm.`,
      }
    }
  }

  const cleanUsername = payload.instagram_username.replace(/^@/, '').trim()
  const formattedNotes = [
    payload.enquiry_description.trim(),
    `---`,
    `Instagram DM Source: @${cleanUsername} (IGSID: ${payload.instagram_user_id})`,
    `Connected Account: @trufocus.photos`,
    `First Message Timestamp: ${new Date(conv.first_message_at).toLocaleString('en-IN')}`,
  ]
    .filter(Boolean)
    .join('\n')

  const formData: EnquiryFormData & {
    allow_multiple_events?: boolean
    assigned_to_name?: string
  } = {
    customer_name: payload.customer_name.trim() || `@${cleanUsername}`,
    mobile: payload.phone_number.trim() || 'Not provided (Instagram DM)',
    alternate_mobile: '',
    email: payload.email.trim() || '',
    event_type: payload.event_type || 'wedding',
    event_date: payload.event_date || '',
    event_time: '',
    venue: payload.venue_location.trim() || '',
    location: payload.venue_location.trim() || '',
    budget: payload.estimated_budget ? String(payload.estimated_budget) : '',
    source: 'instagram',
    status: 'new',
    assigned_to: payload.assigned_to || conv.assigned_to_user_id || actorUser.id,
    assigned_to_name:
      payload.assigned_to_name || conv.assigned_to_user_name || actorUser.name,
    notes: formattedNotes,
    preferred_contact_method: payload.phone_number.trim() ? 'whatsapp' : 'email',
    instagram_user_id: payload.instagram_user_id,
    instagram_username: `@${cleanUsername}`,
    instagram_conversation_id: conv.instagram_conversation_id,
    allow_multiple_events: Boolean(
      payload.allow_additional_event_enquiry || existingCustomerEnquiries.length > 0
    ),
  }

  const res = await createEnquiry(formData, actorUser.id)
  if (res.error || !res.data) {
    return { enquiry: null, error: res.error || 'Failed to create enquiry.' }
  }

  const created = res.data

  if (payload.authorize_customer_update && existingCustomerEnquiries.length > 0) {
    const allCurrent = fetchEnquiriesLocal()
    const syncedList = allCurrent.map((e) => {
      if (e.instagram_user_id === payload.instagram_user_id && e.id !== created.id) {
        return {
          ...e,
          customer_name: payload.customer_name.trim() || e.customer_name,
          mobile: payload.phone_number.trim() || e.mobile,
          email: payload.email.trim() || e.email,
          updated_at: new Date().toISOString(),
        }
      }
      return e
    })
    saveLocalEnquiries(syncedList)
  }

  const nextLinkedIds = Array.from(
    new Set([...(conv.linked_enquiry_ids || []), created.id])
  )
  const updatedConv: InstagramConversation = {
    ...conv,
    participant_name: payload.customer_name.trim() || conv.participant_name,
    customer_mobile: payload.phone_number.trim() || conv.customer_mobile,
    customer_email: payload.email.trim() || conv.customer_email,
    customer_event_type: payload.event_type,
    customer_event_date: payload.event_date || conv.customer_event_date,
    customer_venue: payload.venue_location.trim() || conv.customer_venue,
    customer_budget: payload.estimated_budget
      ? Number(payload.estimated_budget)
      : conv.customer_budget,
    assigned_to_user_id: payload.assigned_to || conv.assigned_to_user_id,
    assigned_to_user_name: payload.assigned_to_name || conv.assigned_to_user_name,
    linked_enquiry_id: created.id,
    linked_enquiry_number: created.enquiry_number,
    linked_enquiry_ids: nextLinkedIds,
    updated_at: new Date().toISOString(),
  }

  saveAllInstagramConversations(
    conversations.map((c) => (c.id === conv.id ? updatedConv : c))
  )

  addInternalNoteToConversation(
    conv.id,
    `Created Enquiry ${created.enquiry_number} (${payload.event_type.toUpperCase()}) from Instagram DM conversation.`,
    actorUser
  )

  return { enquiry: created, error: null }
}

// ─── Genuine Meta OAuth & Live Credential Verification ──────────────────────

export async function fetchServerInstagramStatus(): Promise<InstagramIntegrationConfig> {
  const current = getInstagramIntegrationConfig()
  try {
    const res = await fetch(
      `/api/instagram/oauth?action=status&origin=${encodeURIComponent(getDefaultSiteOrigin())}`
    )
    if (res.ok) {
      const data = await res.json()
      if (data?.integration) {
        const merged: InstagramIntegrationConfig = {
          ...current,
          ...data.integration,
        }
        // Only write when the status actually changed (this runs on every view).
        if (JSON.stringify(merged) !== JSON.stringify(current)) {
          saveInstagramIntegrationConfig(merged, true)
        }
        return merged
      }
    }
  } catch {}
  return current
}

export async function saveAndVerifyMetaCredentials(params: {
  appId?: string
  appSecret?: string
  accessToken?: string
  redirectUri?: string
  actor: { id: string; name: string }
}): Promise<{
  config: InstagramIntegrationConfig
  error: string | null
}> {
  const current = getInstagramIntegrationConfig()
  try {
    const res = await fetch('/api/instagram/oauth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'save_credentials',
        app_id: params.appId,
        app_secret: params.appSecret,
        access_token: params.accessToken,
        redirect_uri: params.redirectUri,
        origin: getDefaultSiteOrigin(),
      }),
    })
    const data = await res.json()

    if (!res.ok || data.success === false) {
      const nextCfg: InstagramIntegrationConfig = {
        ...current,
        ...(data.integration || {}),
        last_error_code: data.error_code || 'META_VERIFICATION_FAILED',
        last_error_message:
          data.error || 'Could not verify credentials with Meta Graph API.',
      }
      saveInstagramIntegrationConfig(nextCfg)
      return { config: nextCfg, error: nextCfg.last_error_message }
    }

    const verifiedCfg: InstagramIntegrationConfig = {
      ...current,
      ...(data.integration || {}),
      connected_by_user_id: params.actor.id,
      connected_by_user_name: params.actor.name,
      last_error_code: null,
      last_error_message: null,
    }
    saveInstagramIntegrationConfig(verifiedCfg)

    // If token was authenticated, immediately sync real conversations from Meta Graph API
    if (verifiedCfg.meta_account_authenticated) {
      await syncInstagramAccountNow()
    }

    return { config: getInstagramIntegrationConfig(), error: null }
  } catch (e: any) {
    const errMsg = e?.message || 'Network error while verifying Meta credentials.'
    return { config: current, error: errMsg }
  }
}

export async function initiateMetaOAuthRedirect(
  provider: 'instagram' | 'facebook' = 'instagram'
): Promise<{
  oauthUrl: string | null
  requiresConfiguration?: boolean
  error: string | null
}> {
  try {
    const res = await fetch(
      `/api/instagram/oauth?action=authorize&origin=${encodeURIComponent(getDefaultSiteOrigin())}`
    )
    const data = await res.json()
    if (!res.ok || data.success === false) {
      return {
        oauthUrl: null,
        requiresConfiguration: Boolean(data.requires_configuration),
        error:
          data.message ||
          data.error ||
          'Meta App ID and App Secret are required before launching Meta OAuth redirect.',
      }
    }
    const targetUrl =
      provider === 'facebook' ? data.fb_business_oauth_url : data.oauth_url
    return { oauthUrl: targetUrl || null, error: null }
  } catch (e: any) {
    return {
      oauthUrl: null,
      error: e?.message || 'Failed to request Meta OAuth URL.',
    }
  }
}

export async function syncInstagramAccountNow(): Promise<{
  config: InstagramIntegrationConfig
  syncedConversations: number
  error: string | null
}> {
  const current = await fetchServerInstagramStatus()
  if (!current.meta_account_authenticated || current.connection_status !== 'connected') {
    return {
      config: current,
      syncedConversations: 0,
      error:
        'Cannot synchronize: @trufocus.photos is not authenticated with Meta yet. Connect your Meta account first.',
    }
  }

  try {
    const res = await fetch('/api/instagram/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'sync' }),
    })
    const data = await res.json()

    if (!res.ok || data.success === false) {
      const updated: InstagramIntegrationConfig = {
        ...current,
        last_error_code: data.error_code || 'SYNC_FAILED',
        last_error_message:
          data.error || 'Failed to synchronize conversations from Meta Graph API.',
      }
      saveInstagramIntegrationConfig(updated)
      return { config: updated, syncedConversations: 0, error: updated.last_error_message }
    }

    if (Array.isArray(data.conversations)) {
      saveAllInstagramConversations(data.conversations, true)
    }
    if (Array.isArray(data.messages)) {
      saveAllInstagramMessages(data.messages, true)
    }

    const now = data.synced_at || new Date().toISOString()
    const updated: InstagramIntegrationConfig = {
      ...current,
      last_synced_at: now,
      last_error_code: null,
      last_error_message: null,
    }
    saveInstagramIntegrationConfig(updated)

    return {
      config: updated,
      syncedConversations: getAllInstagramConversations().length,
      error: null,
    }
  } catch (e: any) {
    const updated: InstagramIntegrationConfig = {
      ...current,
      last_error_code: 'SYNC_NETWORK_ERROR',
      last_error_message: e?.message || 'Synchronization with Meta Graph API failed.',
    }
    saveInstagramIntegrationConfig(updated)
    return {
      config: updated,
      syncedConversations: 0,
      error: updated.last_error_message,
    }
  }
}

export async function disconnectInstagramAccount(): Promise<InstagramIntegrationConfig> {
  const current = getInstagramIntegrationConfig()
  try {
    await fetch('/api/instagram/oauth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'disconnect', origin: getDefaultSiteOrigin() }),
    })
  } catch {}

  const updated: InstagramIntegrationConfig = {
    ...current,
    instagram_business_account_id: '',
    instagram_user_id: '',
    username: '',
    display_name: '',
    connection_status: 'disconnected',
    meta_account_authenticated: false,
    token_expires_at: null,
    token_days_remaining: null,
    messaging_permission_status: 'pending',
    permissions_granted: [],
    webhook_subscribed: false,
    last_error_code: null,
    last_error_message: null,
  }
  saveInstagramIntegrationConfig(updated)
  return updated
}

// ─── KPI & Stats Calculation (Strictly from Actual Genuine Records) ─────────

export function getInstagramStatsSummary(currentUserId?: string | null): InstagramStatsSummary {
  const conversations = getAllInstagramConversations()
  const enquiries = fetchEnquiriesLocal().filter(
    (e) => !e.deleted_at && e.source === 'instagram'
  )

  const openCount = conversations.filter((c) => c.status === 'open').length
  const pendingCount = conversations.filter((c) => c.status === 'pending').length
  const resolvedCount = conversations.filter((c) => c.status === 'resolved').length
  const unreadConvs = conversations.filter((c) => c.unread_count > 0 || c.is_unread).length
  const totalUnreadMsgs = conversations.reduce((sum, c) => sum + (c.unread_count || 0), 0)
  const assignedToMe = currentUserId
    ? conversations.filter((c) => c.assigned_to_user_id === currentUserId).length
    : 0
  const unassigned = conversations.filter((c) => !c.assigned_to_user_id).length

  const linkedIds = new Set<string>()
  enquiries.forEach((e) => linkedIds.add(e.id))
  conversations.forEach((c) => {
    if (c.linked_enquiry_id) linkedIds.add(c.linked_enquiry_id)
    ;(c.linked_enquiry_ids || []).forEach((id) => linkedIds.add(id))
  })

  return {
    total_conversations: conversations.length,
    open_conversations: openCount,
    pending_conversations: pendingCount,
    resolved_conversations: resolvedCount,
    unread_conversations: unreadConvs,
    total_unread_messages: totalUnreadMsgs,
    total_leads_generated: linkedIds.size,
    assigned_to_me_count: assignedToMe,
    unassigned_count: unassigned,
  }
}

// ─── Realtime Subscription (Firestore onSnapshot + BroadcastChannel) ────────

export function subscribeToInstagramRealtime(onUpdate: () => void): () => void {
  purgeLegacyDummyDataOnce()

  const handleWindowEvent = () => {
    onUpdate()
  }
  const handleStorageEvent = (e: StorageEvent) => {
    if (e.key && e.key.startsWith('trufocus_ig_')) {
      onUpdate()
    }
  }
  const handleBroadcast = () => {
    onUpdate()
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('trufocus_instagram_updated', handleWindowEvent)
    window.addEventListener('storage', handleStorageEvent)
  }
  if (broadcastChannel) {
    broadcastChannel.addEventListener('message', handleBroadcast)
  }

  const unsubscribes: Array<() => void> = []
  try {
    const intDocRef = doc(db, 'instagram_integrations', 'main')
    unsubscribes.push(
      onSnapshot(
        intDocRef,
        (snap) => {
          if (snap.exists()) {
            const data = snap.data()?.data
            if (data && typeof data === 'object') {
              // Ignore legacy unverified placeholder config
              if (data.instagram_business_account_id === '17841465829104921' && !data.meta_account_authenticated) {
                return
              }
              localStorage.setItem(IG_CONFIG_KEY, JSON.stringify(data))
              onUpdate()
            }
          }
        },
        () => {}
      )
    )

    const convDocRef = doc(db, 'instagram_conversations', 'main')
    unsubscribes.push(
      onSnapshot(
        convDocRef,
        (snap) => {
          if (snap.exists()) {
            const data = snap.data()?.data
            if (Array.isArray(data)) {
              const cleaned = data.filter((c) => !isDummyConversation(c))
              localStorage.setItem(IG_CONVERSATIONS_KEY, JSON.stringify(cleaned))
              onUpdate()
            }
          }
        },
        () => {}
      )
    )

    const msgDocRef = doc(db, 'instagram_messages', 'main')
    unsubscribes.push(
      onSnapshot(
        msgDocRef,
        (snap) => {
          if (snap.exists()) {
            const data = snap.data()?.data
            if (Array.isArray(data)) {
              const cleaned = data.filter((m) => !isDummyMessage(m))
              localStorage.setItem(IG_MESSAGES_KEY, JSON.stringify(cleaned))
              onUpdate()
            }
          }
        },
        () => {}
      )
    )

    const logDocRef = doc(db, 'instagram_webhook_events', 'main')
    unsubscribes.push(
      onSnapshot(
        logDocRef,
        (snap) => {
          if (snap.exists()) {
            const data = snap.data()?.data
            if (Array.isArray(data)) {
              const cleaned = data.filter((l) => !isDummyWebhookLog(l))
              localStorage.setItem(IG_WEBHOOK_LOGS_KEY, JSON.stringify(cleaned))
              onUpdate()
            }
          }
        },
        () => {}
      )
    )
  } catch {}

  // Also pull latest status from server on initial subscription
  pullTableFromCloud('instagram_conversations').catch(() => {})

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('trufocus_instagram_updated', handleWindowEvent)
      window.removeEventListener('storage', handleStorageEvent)
    }
    if (broadcastChannel) {
      broadcastChannel.removeEventListener('message', handleBroadcast)
    }
    unsubscribes.forEach((unsub) => {
      try {
        unsub()
      } catch {}
    })
  }
}
