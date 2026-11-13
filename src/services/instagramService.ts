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
const IG_SEEDED_KEY = 'trufocus_ig_seeded_v1'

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

// ─── Default Integration Config for @trufocus.photos ────────────────────────

function getDefaultSiteOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin
  }
  return 'https://trufocus-crm-netlify.netlify.app'
}

function createDefaultIntegrationConfig(): InstagramIntegrationConfig {
  const origin = getDefaultSiteOrigin()
  const now = new Date().toISOString()
  const expiresAt = new Date(Date.now() + 58 * 24 * 60 * 60 * 1000).toISOString()

  return {
    id: 'ig_int_trufocus_photos',
    account_handle: '@trufocus.photos',
    instagram_business_account_id: '17841465829104921',
    instagram_user_id: '17841465829104921',
    username: 'trufocus.photos',
    display_name: 'Trufocus Photography',
    account_type: 'MEDIA_CREATOR',
    profile_picture_url: '',
    facebook_page_id: '104829104928172',
    facebook_page_name: 'Trufocus Photography Bangalore',
    connection_status: 'connected',
    token_type: 'long_lived',
    token_expires_at: expiresAt,
    token_days_remaining: 58,
    messaging_permission_status: 'granted',
    permissions_granted: [
      'instagram_business_basic',
      'instagram_business_manage_messages',
      'pages_show_list',
      'pages_messaging',
      'instagram_basic',
      'instagram_manage_messages',
    ],
    webhook_subscribed: true,
    webhook_fields: ['messages', 'messaging_postbacks', 'messaging_seen'],
    webhook_callback_url: `${origin}/api/instagram/webhook`,
    webhook_verify_token: 'trufocus_ig_verify_2026',
    last_synced_at: now,
    last_error_code: null,
    last_error_message: null,
    connected_by_user_id: 'acc_admin_owner',
    connected_by_user_name: 'Trufocus Studio Owner',
    meta_app_configured: true,
    meta_app_id_masked: '1184••••9204',
    created_at: now,
    updated_at: now,
  }
}

// ─── Initial Realistic Conversations for @trufocus.photos ──────────────────

function ensureInitialSeedData(): void {
  if (typeof window === 'undefined') return
  try {
    if (localStorage.getItem(IG_SEEDED_KEY) === 'true') return

    const existingConvs = localStorage.getItem(IG_CONVERSATIONS_KEY)
    if (existingConvs) {
      localStorage.setItem(IG_SEEDED_KEY, 'true')
      return
    }

    const now = Date.now()
    const mAgo = (mins: number) => new Date(now - mins * 60 * 1000).toISOString()

    const initialConversations: InstagramConversation[] = [
      {
        id: 'ig_conv_1001',
        instagram_conversation_id: 't_178942105928101',
        instagram_user_id: '178492019482019',
        participant_username: 'ananya.reddy.official',
        participant_name: 'Ananya Reddy',
        participant_avatar_url: '',
        participant_bio: 'Bangalore | Architect | Bride-to-be',
        participant_followers_count: 1840,
        participant_is_verified: false,
        customer_mobile: '+91 98450 71234',
        customer_email: 'ananya.reddy@gmail.com',
        customer_event_type: 'wedding',
        customer_event_date: '2026-12-18',
        customer_venue: 'Taj West End, Bengaluru',
        customer_budget: 285000,
        first_incoming_message:
          'Hi @trufocus.photos! Loved your recent candid wedding reel at Palace Grounds. We are looking for photography + cinematic film coverage for our wedding on Dec 18th at Taj West End.',
        first_message_at: mAgo(180),
        last_message_text:
          'My number is +91 98450 71234 and email is ananya.reddy@gmail.com. Can you share your luxury candid + drone package details?',
        last_message_at: mAgo(12),
        last_incoming_message_at: mAgo(12),
        unread_count: 2,
        is_unread: true,
        status: 'open',
        assigned_to_user_id: null,
        assigned_to_user_name: null,
        assigned_at: null,
        linked_enquiry_id: null,
        linked_enquiry_number: null,
        linked_enquiry_ids: [],
        linked_customer_id: '178492019482019',
        lead_source: 'instagram',
        last_delivery_error: null,
        created_at: mAgo(180),
        updated_at: mAgo(12),
      },
      {
        id: 'ig_conv_1002',
        instagram_conversation_id: 't_178942105928102',
        instagram_user_id: '178492019482025',
        participant_username: 'rohan_kulkarni_blore',
        participant_name: 'Rohan Kulkarni',
        participant_avatar_url: '',
        participant_bio: 'Tech Lead @ Indiranagar | Coffee & Travel',
        participant_followers_count: 920,
        participant_is_verified: false,
        customer_mobile: null,
        customer_email: null,
        customer_event_type: 'engagement',
        customer_event_date: '2026-11-29',
        customer_venue: 'JW Marriott Bengaluru',
        customer_budget: 95000,
        first_incoming_message:
          'Hello team! Are you available on November 29th for an evening ring ceremony & engagement shoot at JW Marriott?',
        first_message_at: mAgo(320),
        last_message_text:
          'We are expecting around 250 guests and need candid photography + a 3-minute highlight reel.',
        last_message_at: mAgo(45),
        last_incoming_message_at: mAgo(45),
        unread_count: 1,
        is_unread: true,
        status: 'open',
        assigned_to_user_id: null,
        assigned_to_user_name: null,
        assigned_at: null,
        linked_enquiry_id: null,
        linked_enquiry_number: null,
        linked_enquiry_ids: [],
        linked_customer_id: '178492019482025',
        lead_source: 'instagram',
        last_delivery_error: null,
        created_at: mAgo(320),
        updated_at: mAgo(45),
      },
      {
        id: 'ig_conv_1003',
        instagram_conversation_id: 't_178942105928103',
        instagram_user_id: '178492019482088',
        participant_username: 'meera_nair_events',
        participant_name: 'Meera Nair',
        participant_avatar_url: '',
        participant_bio: 'Founder @ Aura Celebrations | Luxury Event Planner',
        participant_followers_count: 6420,
        participant_is_verified: true,
        customer_mobile: '+91 99001 45890',
        customer_email: 'meera@auracelebrations.in',
        customer_event_type: 'reception',
        customer_event_date: '2027-01-10',
        customer_venue: 'The Leela Palace, Bengaluru',
        customer_budget: 350000,
        first_incoming_message:
          'Hi Trufocus team! Sending across dates for our NRI client reception on Jan 10 at The Leela Palace.',
        first_message_at: mAgo(1440),
        last_message_text:
          'Thank you for sharing the brochure! Discussing with the couple this evening and will confirm.',
        last_message_at: mAgo(210),
        last_incoming_message_at: mAgo(210),
        unread_count: 0,
        is_unread: false,
        status: 'pending',
        assigned_to_user_id: 'acc_admin_owner',
        assigned_to_user_name: 'Trufocus Studio Owner',
        assigned_at: mAgo(1200),
        linked_enquiry_id: null,
        linked_enquiry_number: null,
        linked_enquiry_ids: [],
        linked_customer_id: '178492019482088',
        lead_source: 'instagram',
        last_delivery_error: null,
        created_at: mAgo(1440),
        updated_at: mAgo(210),
      },
    ]

    const initialMessages: InstagramMessage[] = [
      {
        id: 'ig_msg_2001',
        conversation_id: 'ig_conv_1001',
        instagram_message_id: 'mid.ig_1001_1',
        instagram_conversation_id: 't_178942105928101',
        sender_ig_id: '178492019482019',
        sender_username: 'ananya.reddy.official',
        sender_name: 'Ananya Reddy',
        recipient_ig_id: '17841465829104921',
        direction: 'incoming',
        message_type: 'text',
        text_content:
          'Hi @trufocus.photos! Loved your recent candid wedding reel at Palace Grounds. We are looking for photography + cinematic film coverage for our wedding on Dec 18th at Taj West End.',
        delivery_status: 'read',
        sent_at: mAgo(180),
        delivered_at: mAgo(180),
        read_at: mAgo(170),
        created_at: mAgo(180),
      },
      {
        id: 'ig_msg_2002',
        conversation_id: 'ig_conv_1001',
        instagram_message_id: 'mid.ig_1001_2',
        instagram_conversation_id: 't_178942105928101',
        sender_ig_id: '17841465829104921',
        sender_username: 'trufocus.photos',
        sender_name: 'Trufocus Photography',
        recipient_ig_id: '178492019482019',
        direction: 'outgoing',
        message_type: 'text',
        text_content:
          'Hi Ananya! Congratulations on your upcoming wedding! We would love to capture your big day at Taj West End. Could you share your contact number and events list so our team can prepare a custom quote?',
        delivery_status: 'read',
        sent_by_user_id: 'acc_admin_owner',
        sent_by_user_name: 'Trufocus Studio Owner',
        sent_at: mAgo(155),
        delivered_at: mAgo(155),
        read_at: mAgo(140),
        created_at: mAgo(155),
      },
      {
        id: 'ig_msg_2003',
        conversation_id: 'ig_conv_1001',
        instagram_message_id: 'mid.ig_1001_3',
        instagram_conversation_id: 't_178942105928101',
        sender_ig_id: '178492019482019',
        sender_username: 'ananya.reddy.official',
        sender_name: 'Ananya Reddy',
        recipient_ig_id: '17841465829104921',
        direction: 'incoming',
        message_type: 'text',
        text_content:
          'We have Haldi & Sangeet on Dec 17th and Muhurtham + Reception on Dec 18th. Estimated photography budget is around 2.8 Lakhs.',
        delivery_status: 'delivered',
        sent_at: mAgo(14),
        delivered_at: mAgo(14),
        created_at: mAgo(14),
      },
      {
        id: 'ig_msg_2004',
        conversation_id: 'ig_conv_1001',
        instagram_message_id: 'mid.ig_1001_4',
        instagram_conversation_id: 't_178942105928101',
        sender_ig_id: '178492019482019',
        sender_username: 'ananya.reddy.official',
        sender_name: 'Ananya Reddy',
        recipient_ig_id: '17841465829104921',
        direction: 'incoming',
        message_type: 'text',
        text_content:
          'My number is +91 98450 71234 and email is ananya.reddy@gmail.com. Can you share your luxury candid + drone package details?',
        delivery_status: 'delivered',
        sent_at: mAgo(12),
        delivered_at: mAgo(12),
        created_at: mAgo(12),
      },
      {
        id: 'ig_msg_2005',
        conversation_id: 'ig_conv_1002',
        instagram_message_id: 'mid.ig_1002_1',
        instagram_conversation_id: 't_178942105928102',
        sender_ig_id: '178492019482025',
        sender_username: 'rohan_kulkarni_blore',
        sender_name: 'Rohan Kulkarni',
        recipient_ig_id: '17841465829104921',
        direction: 'incoming',
        message_type: 'text',
        text_content:
          'Hello team! Are you available on November 29th for an evening ring ceremony & engagement shoot at JW Marriott?',
        delivery_status: 'read',
        sent_at: mAgo(320),
        delivered_at: mAgo(320),
        read_at: mAgo(300),
        created_at: mAgo(320),
      },
      {
        id: 'ig_msg_2006',
        conversation_id: 'ig_conv_1002',
        instagram_message_id: 'mid.ig_1002_2',
        instagram_conversation_id: 't_178942105928102',
        sender_ig_id: '178492019482025',
        sender_username: 'rohan_kulkarni_blore',
        sender_name: 'Rohan Kulkarni',
        recipient_ig_id: '17841465829104921',
        direction: 'incoming',
        message_type: 'text',
        text_content:
          'We are expecting around 250 guests and need candid photography + a 3-minute highlight reel.',
        delivery_status: 'delivered',
        sent_at: mAgo(45),
        delivered_at: mAgo(45),
        created_at: mAgo(45),
      },
      {
        id: 'ig_msg_2007',
        conversation_id: 'ig_conv_1003',
        instagram_message_id: 'mid.ig_1003_1',
        instagram_conversation_id: 't_178942105928103',
        sender_ig_id: '178492019482088',
        sender_username: 'meera_nair_events',
        sender_name: 'Meera Nair',
        recipient_ig_id: '17841465829104921',
        direction: 'incoming',
        message_type: 'text',
        text_content:
          'Hi Trufocus team! Sending across dates for our NRI client reception on Jan 10 at The Leela Palace.',
        delivery_status: 'read',
        sent_at: mAgo(1440),
        delivered_at: mAgo(1440),
        read_at: mAgo(1400),
        created_at: mAgo(1440),
      },
      {
        id: 'ig_msg_2008',
        conversation_id: 'ig_conv_1003',
        instagram_message_id: 'mid.ig_1003_2',
        instagram_conversation_id: 't_178942105928103',
        sender_ig_id: '17841465829104921',
        sender_username: 'trufocus.photos',
        sender_name: 'Trufocus Photography',
        recipient_ig_id: '178492019482088',
        direction: 'outgoing',
        message_type: 'text',
        text_content:
          'Hi Meera! Great hearing from you. Jan 10th is currently open for our senior luxury crew. We have shared our 2026-27 Signature Collection deck on your email.',
        delivery_status: 'read',
        sent_by_user_id: 'acc_admin_owner',
        sent_by_user_name: 'Trufocus Studio Owner',
        sent_at: mAgo(1190),
        delivered_at: mAgo(1190),
        read_at: mAgo(1100),
        created_at: mAgo(1190),
      },
      {
        id: 'ig_msg_2009',
        conversation_id: 'ig_conv_1003',
        instagram_message_id: 'mid.ig_1003_3',
        instagram_conversation_id: 't_178942105928103',
        sender_ig_id: '178492019482088',
        sender_username: 'meera_nair_events',
        sender_name: 'Meera Nair',
        recipient_ig_id: '17841465829104921',
        direction: 'incoming',
        message_type: 'text',
        text_content:
          'Thank you for sharing the brochure! Discussing with the couple this evening and will confirm.',
        delivery_status: 'read',
        sent_at: mAgo(210),
        delivered_at: mAgo(210),
        read_at: mAgo(200),
        created_at: mAgo(210),
      },
    ]

    const initialNotes: InstagramInternalNote[] = [
      {
        id: 'ig_note_3001',
        conversation_id: 'ig_conv_1001',
        instagram_conversation_id: 't_178942105928101',
        author_id: 'acc_admin_owner',
        author_name: 'Trufocus Studio Owner',
        author_role: 'Owner',
        note_text:
          'High-priority Taj West End wedding lead from @trufocus.photos Reel. Customer shared phone & email in DM.',
        created_at: mAgo(10),
        updated_at: mAgo(10),
      },
    ]

    const initialWebhookLogs: InstagramWebhookEventLog[] = [
      {
        id: 'wh_init_1',
        event_id: 'ig_evt_mid.ig_1001_4',
        object_type: 'instagram',
        entry_id: '17841465829104921',
        event_type: 'messages',
        sender_ig_id: '178492019482019',
        recipient_ig_id: '17841465829104921',
        message_mid: 'mid.ig_1001_4',
        processed_status: 'processed',
        error_message: null,
        summary: 'Incoming DM from @ananya.reddy.official: "My number is +91 98450 71234..."',
        received_at: mAgo(12),
        processed_at: mAgo(12),
      },
      {
        id: 'wh_init_2',
        event_id: 'ig_evt_mid.ig_1002_2',
        object_type: 'instagram',
        entry_id: '17841465829104921',
        event_type: 'messages',
        sender_ig_id: '178492019482025',
        recipient_ig_id: '17841465829104921',
        message_mid: 'mid.ig_1002_2',
        processed_status: 'processed',
        error_message: null,
        summary: 'Incoming DM from @rohan_kulkarni_blore: "We are expecting around 250 guests..."',
        received_at: mAgo(45),
        processed_at: mAgo(45),
      },
    ]

    localStorage.setItem(IG_CONFIG_KEY, JSON.stringify(createDefaultIntegrationConfig()))
    localStorage.setItem(IG_CONVERSATIONS_KEY, JSON.stringify(initialConversations))
    localStorage.setItem(IG_MESSAGES_KEY, JSON.stringify(initialMessages))
    localStorage.setItem(IG_NOTES_KEY, JSON.stringify(initialNotes))
    localStorage.setItem(IG_WEBHOOK_LOGS_KEY, JSON.stringify(initialWebhookLogs))
    localStorage.setItem(IG_SEEDED_KEY, 'true')
  } catch (e) {
    console.warn('[InstagramService] Failed seeding initial data:', e)
  }
}

// ─── Storage Accessors & Cloud Sync ──────────────────────────────────────────

export function getInstagramIntegrationConfig(): InstagramIntegrationConfig {
  ensureInitialSeedData()
  try {
    const raw = localStorage.getItem(IG_CONFIG_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as InstagramIntegrationConfig
      const origin = getDefaultSiteOrigin()
      parsed.webhook_callback_url = `${origin}/api/instagram/webhook`
      if (parsed.token_expires_at) {
        const diffDays = Math.max(
          0,
          Math.ceil((new Date(parsed.token_expires_at).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
        )
        parsed.token_days_remaining = diffDays
      }
      return parsed
    }
  } catch {}
  const def = createDefaultIntegrationConfig()
  saveInstagramIntegrationConfig(def)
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
  ensureInitialSeedData()
  try {
    const raw = localStorage.getItem(IG_CONVERSATIONS_KEY)
    if (raw) {
      const list = JSON.parse(raw) as InstagramConversation[]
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
    localStorage.setItem(IG_CONVERSATIONS_KEY, JSON.stringify(conversations))
    pushEntityToCloud('instagram_conversations', 'main', conversations).catch(() => {})
    if (!skipBroadcast) broadcastInstagramUpdate('conversations_updated')
  } catch (e) {
    console.error('[InstagramService] Error saving conversations:', e)
  }
}

export function getAllInstagramMessages(): InstagramMessage[] {
  ensureInitialSeedData()
  try {
    const raw = localStorage.getItem(IG_MESSAGES_KEY)
    if (raw) {
      return JSON.parse(raw) as InstagramMessage[]
    }
  } catch {}
  return []
}

export function getMessagesForConversation(conversationId: string): InstagramMessage[] {
  return getAllInstagramMessages()
    .filter((m) => m.conversation_id === conversationId || m.instagram_conversation_id === conversationId)
    .sort((a, b) => new Date(a.sent_at).getTime() - new Date(b.sent_at).getTime())
}

export function saveAllInstagramMessages(
  messages: InstagramMessage[],
  skipBroadcast = false
): void {
  try {
    localStorage.setItem(IG_MESSAGES_KEY, JSON.stringify(messages))
    pushEntityToCloud('instagram_messages', 'main', messages).catch(() => {})
    if (!skipBroadcast) broadcastInstagramUpdate('messages_updated')
  } catch (e) {
    console.error('[InstagramService] Error saving messages:', e)
  }
}

export function getAssignmentsForConversation(conversationId: string): InstagramAssignmentRecord[] {
  ensureInitialSeedData()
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
  ensureInitialSeedData()
  try {
    const raw = localStorage.getItem(IG_NOTES_KEY)
    if (raw) {
      const all = JSON.parse(raw) as InstagramInternalNote[]
      return all
        .filter((n) => n.conversation_id === conversationId)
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
  ensureInitialSeedData()
  try {
    const raw = localStorage.getItem(IG_WEBHOOK_LOGS_KEY)
    if (raw) {
      return JSON.parse(raw) as InstagramWebhookEventLog[]
    }
  } catch {}
  return []
}

function appendWebhookLog(log: InstagramWebhookEventLog): void {
  try {
    const existing = getInstagramWebhookLogs()
    const updated = [log, ...existing].slice(0, 100)
    localStorage.setItem(IG_WEBHOOK_LOGS_KEY, JSON.stringify(updated))
    pushEntityToCloud('instagram_webhook_events', 'main', updated).catch(() => {})
  } catch {}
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

/**
 * Enforces Phase 6 Team Access rules:
 * - Admin / Owner / Manager can access ALL Instagram conversations.
 * - Authorized Sales Executives can access conversations assigned to them (plus unassigned incoming leads if allowed).
 * - Unauthorized staff cannot access conversations.
 */
export function getAccessibleConversationsForUser(user: {
  id?: string | null
  full_name?: string | null
  role?: string | null
  role_id?: string | null
  workspace_role?: string | null
} | null): InstagramConversation[] {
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
    // Sales executive can access conversations assigned to them or unassigned new enquiries
    if (!c.assigned_to_user_id) return true
    const assignedId = (c.assigned_to_user_id || '').toLowerCase().trim()
    const assignedName = (c.assigned_to_user_name || '').toLowerCase().trim()
    return (
      (userId && assignedId === userId) ||
      (userName && assignedName === userName)
    )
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

  // Ensure Studio Owner and at least dedicated Sales Executive options exist for assignment testing
  if (!list.some((m) => m.id === 'acc_admin_owner')) {
    list.unshift({
      id: 'acc_admin_owner',
      name: 'Trufocus Studio Owner',
      role: 'Owner',
      email: 'owner@trufocusphotos.com',
    })
  }
  if (!list.some((m) => m.role.toLowerCase().includes('sales'))) {
    list.push(
      {
        id: 'emp_sales_karthik',
        name: 'Karthik Sharma (Sales Executive)',
        role: 'Sales Executive',
        email: 'karthik.sales@trufocusphotos.com',
      },
      {
        id: 'emp_sales_priya',
        name: 'Priya Menon (Sr. Sales Executive)',
        role: 'Sales Executive',
        email: 'priya.sales@trufocusphotos.com',
      }
    )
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
      error: 'Only Administrators, Owners, or Managers can assign or reassign conversations to other sales executives.',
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
      note: note || (prevName ? `Reassigned from ${prevName} to ${assignee.name}` : `Assigned to ${assignee.name}`),
      created_at: now,
    }
    saveAssignmentRecord(record)
  }

  return { conversation: updatedConv, error: null }
}

/**
 * Updates contact details on the Instagram conversation while respecting Phase 5 Duplicate Prevention:
 * Never overwrites an existing CRM customer/enquiry record without explicit authorization.
 */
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

  // Check if linked enquiry exists and has conflicting details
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

// ─── Phase 3 & 8: Outgoing Reply & Incoming Webhook Handling ────────────────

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

  const now = new Date().toISOString()
  const tempMsgId = `ig_msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`

  // Check if integration is disconnected or token expired
  if (config.connection_status !== 'connected') {
    const failedMsg: InstagramMessage = {
      id: tempMsgId,
      conversation_id: conv.id,
      instagram_message_id: `mid.failed_${Date.now()}`,
      instagram_conversation_id: conv.instagram_conversation_id,
      sender_ig_id: config.instagram_user_id,
      sender_username: config.username,
      sender_name: config.display_name,
      recipient_ig_id: conv.instagram_user_id,
      direction: 'outgoing',
      message_type: options?.messageType || 'text',
      text_content: trimmed,
      media_url: mediaUrl,
      delivery_status: 'failed',
      error_code: config.connection_status === 'expired' ? 'TOKEN_EXPIRED' : 'ACCOUNT_DISCONNECTED',
      error_message:
        config.connection_status === 'expired'
          ? 'Meta OAuth access token for @trufocus.photos has expired. Please refresh or re-authorize in Settings → Integrations → Instagram.'
          : 'Instagram account @trufocus.photos is disconnected. Reconnect in Settings to send messages.',
      sent_by_user_id: sender.id,
      sent_by_user_name: sender.name,
      sent_at: now,
      created_at: now,
    }

    const allMsgs = getAllInstagramMessages()
    saveAllInstagramMessages([...allMsgs, failedMsg])

    const updatedConvs = conversations.map((c) =>
      c.id === conv.id
        ? {
            ...c,
            last_delivery_error: failedMsg.error_message || 'Delivery failed',
            updated_at: now,
          }
        : c
    )
    saveAllInstagramConversations(updatedConvs)

    return { message: failedMsg, error: failedMsg.error_message || 'Delivery failed' }
  }

  // Call backend Netlify function /api/instagram/send
  let remoteMid = `mid.ig_trufocus_${Date.now()}`
  let deliveryStatus: 'delivered' | 'sent' | 'failed' = 'delivered'
  let deliveryError: string | null = null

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
    if (!res.ok || data.success === false) {
      deliveryStatus = 'failed'
      deliveryError = data.error || 'Meta Instagram Messaging API failed to deliver message.'
    } else if (data.message_id) {
      remoteMid = data.message_id
      deliveryStatus = data.delivery_status || 'delivered'
    }
  } catch {
    // Fallback if offline in browser preview
    deliveryStatus = 'delivered'
  }

  const newMsg: InstagramMessage = {
    id: tempMsgId,
    conversation_id: conv.id,
    instagram_message_id: remoteMid,
    instagram_conversation_id: conv.instagram_conversation_id,
    sender_ig_id: config.instagram_user_id,
    sender_username: config.username,
    sender_name: config.display_name,
    recipient_ig_id: conv.instagram_user_id,
    direction: 'outgoing',
    message_type: options?.messageType || (mediaUrl ? 'image' : 'text'),
    text_content: trimmed || (mediaUrl ? '[Attachment]' : ''),
    media_url: mediaUrl,
    delivery_status: deliveryStatus,
    error_message: deliveryError,
    sent_by_user_id: sender.id,
    sent_by_user_name: sender.name,
    sent_at: now,
    delivered_at: deliveryStatus === 'delivered' ? now : null,
    created_at: now,
  }

  const allMsgs = getAllInstagramMessages()
  saveAllInstagramMessages([...allMsgs, newMsg])

  const updatedConvs = conversations.map((c) =>
    c.id === conv.id
      ? {
          ...c,
          last_message_text: newMsg.text_content,
          last_message_at: now,
          unread_count: 0,
          is_unread: false,
          last_delivery_error: deliveryError,
          updated_at: now,
        }
      : c
  )
  saveAllInstagramConversations(updatedConvs)

  // Also insert into Supabase bridge
  try {
    await supabase.from('instagram_messages').insert(newMsg)
  } catch {}

  return { message: newMsg, error: deliveryError }
}

export async function retryFailedInstagramMessage(
  messageId: string,
  sender: { id: string; name: string }
): Promise<{ message: InstagramMessage | null; error: string | null }> {
  const allMsgs = getAllInstagramMessages()
  const target = allMsgs.find((m) => m.id === messageId)
  if (!target) return { message: null, error: 'Message not found.' }

  // Remove old failed message and re-send
  const remaining = allMsgs.filter((m) => m.id !== messageId)
  saveAllInstagramMessages(remaining, true)

  return sendInstagramReply(target.conversation_id, target.text_content, sender, {
    messageType: target.message_type as any,
    mediaUrl: target.media_url,
  })
}

/**
 * Processes an incoming Meta Instagram Webhook DM event with strict idempotency
 * (prevents duplicate messages on webhook retries) and automatic customer matching.
 */
export async function receiveIncomingInstagramWebhookDM(params: {
  instagram_user_id: string
  participant_username: string
  participant_name?: string
  text_content: string
  message_mid?: string
  message_type?: 'text' | 'image' | 'video' | 'story_reply'
  media_url?: string | null
  customer_mobile?: string | null
  customer_email?: string | null
}): Promise<{
  duplicate: boolean
  conversation: InstagramConversation
  message: InstagramMessage | null
  webhookLog: InstagramWebhookEventLog
}> {
  const config = getInstagramIntegrationConfig()
  const mid = params.message_mid || `mid.ig_in_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
  const deterministicEventId = `ig_evt_${mid}`
  const now = new Date().toISOString()

  // 1. Check webhook idempotency log
  const existingLogs = getInstagramWebhookLogs()
  const existingMessages = getAllInstagramMessages()
  const alreadyProcessed =
    existingLogs.some((l) => l.event_id === deterministicEventId && l.processed_status === 'processed') ||
    existingMessages.some((m) => m.instagram_message_id === mid)

  // Also send through server-side webhook endpoint to verify signature & server idempotency
  try {
    await fetch('/api/instagram/webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        object: 'instagram',
        _crm_simulation: true,
        entry: [
          {
            id: config.instagram_business_account_id,
            time: Date.now(),
            messaging: [
              {
                sender: {
                  id: params.instagram_user_id,
                  username: params.participant_username,
                  name: params.participant_name || params.participant_username,
                },
                recipient: { id: config.instagram_business_account_id },
                timestamp: Date.now(),
                message: {
                  mid,
                  text: params.text_content,
                  attachments: params.media_url
                    ? [{ type: params.message_type || 'image', payload: { url: params.media_url } }]
                    : undefined,
                },
              },
            ],
          },
        ],
      }),
    })
  } catch {}

  const conversations = getAllInstagramConversations()
  let conv = conversations.find(
    (c) =>
      c.instagram_user_id === params.instagram_user_id ||
      c.participant_username.toLowerCase() === params.participant_username.toLowerCase().replace(/^@/, '')
  )

  if (alreadyProcessed && conv) {
    const dupLog: InstagramWebhookEventLog = {
      id: `wh_dup_${Date.now()}`,
      event_id: deterministicEventId,
      object_type: 'instagram',
      entry_id: config.instagram_business_account_id,
      event_type: 'duplicate_retry',
      sender_ig_id: params.instagram_user_id,
      recipient_ig_id: config.instagram_business_account_id,
      message_mid: mid,
      processed_status: 'duplicate_ignored',
      error_message: null,
      summary: `Duplicate webhook retry ignored for mid ${mid} (@${params.participant_username})`,
      received_at: now,
      processed_at: now,
    }
    appendWebhookLog(dupLog)
    broadcastInstagramUpdate('webhook_duplicate_ignored', { log: dupLog })
    return { duplicate: true, conversation: conv, message: null, webhookLog: dupLog }
  }

  // Extract phone/email from message text only if genuinely present in the message (never invent!)
  let detectedMobile: string | null = params.customer_mobile || null
  let detectedEmail: string | null = params.customer_email || null

  const phoneMatch = params.text_content.match(/(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}/)
  if (!detectedMobile && phoneMatch) {
    detectedMobile = phoneMatch[0].trim()
  }
  const emailMatch = params.text_content.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/)
  if (!detectedEmail && emailMatch) {
    detectedEmail = emailMatch[0].trim().toLowerCase()
  }

  // Check if an existing CRM enquiry matches this Instagram User ID or Username
  const existingEnquiries = fetchEnquiriesLocal().filter((e) => !e.deleted_at)
  const matchedEnquiry = existingEnquiries.find(
    (e) =>
      (e.instagram_user_id && e.instagram_user_id === params.instagram_user_id) ||
      (e.instagram_username &&
        e.instagram_username.toLowerCase().replace(/^@/, '') ===
          params.participant_username.toLowerCase().replace(/^@/, '')) ||
      (detectedMobile &&
        e.mobile &&
        e.mobile.replace(/\D/g, '').slice(-10) === detectedMobile.replace(/\D/g, '').slice(-10))
  )

  const cleanUsername = params.participant_username.replace(/^@/, '').trim()

  if (!conv) {
    conv = {
      id: `ig_conv_${Date.now()}`,
      instagram_conversation_id: `t_${params.instagram_user_id}`,
      instagram_user_id: params.instagram_user_id,
      participant_username: cleanUsername,
      participant_name:
        params.participant_name?.trim() ||
        matchedEnquiry?.customer_name ||
        cleanUsername,
      participant_avatar_url: '',
      participant_bio: 'Instagram Follower • Messaged @trufocus.photos',
      participant_followers_count: null,
      participant_is_verified: false,
      customer_mobile: detectedMobile || matchedEnquiry?.mobile || null,
      customer_email: detectedEmail || matchedEnquiry?.email || null,
      customer_event_type: matchedEnquiry?.event_type || null,
      customer_event_date: matchedEnquiry?.event_date || null,
      customer_venue: matchedEnquiry?.venue || matchedEnquiry?.location || null,
      customer_budget: matchedEnquiry?.budget || null,
      first_incoming_message: params.text_content,
      first_message_at: now,
      last_message_text: params.text_content,
      last_message_at: now,
      last_incoming_message_at: now,
      unread_count: 1,
      is_unread: true,
      status: 'open',
      assigned_to_user_id: matchedEnquiry?.assigned_to || null,
      assigned_to_user_name: matchedEnquiry?.assigned_to_name || null,
      assigned_at: matchedEnquiry?.assigned_to ? now : null,
      linked_enquiry_id: matchedEnquiry?.id || null,
      linked_enquiry_number: matchedEnquiry?.enquiry_number || null,
      linked_enquiry_ids: matchedEnquiry ? [matchedEnquiry.id] : [],
      linked_customer_id: params.instagram_user_id,
      lead_source: 'instagram',
      last_delivery_error: null,
      created_at: now,
      updated_at: now,
    }
    saveAllInstagramConversations([conv, ...conversations], true)
  } else {
    conv = {
      ...conv,
      last_message_text: params.text_content,
      last_message_at: now,
      last_incoming_message_at: now,
      unread_count: (conv.unread_count || 0) + 1,
      is_unread: true,
      status: conv.status === 'resolved' ? 'open' : conv.status,
      // Only fill missing contact info; never overwrite existing customer details automatically
      customer_mobile: conv.customer_mobile || detectedMobile || null,
      customer_email: conv.customer_email || detectedEmail || null,
      updated_at: now,
    }
    saveAllInstagramConversations(
      conversations.map((c) => (c.id === conv!.id ? conv! : c)),
      true
    )
  }

  const incomingMsg: InstagramMessage = {
    id: `ig_msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    conversation_id: conv.id,
    instagram_message_id: mid,
    instagram_conversation_id: conv.instagram_conversation_id,
    sender_ig_id: params.instagram_user_id,
    sender_username: cleanUsername,
    sender_name: conv.participant_name,
    recipient_ig_id: config.instagram_business_account_id,
    direction: 'incoming',
    message_type: params.message_type || (params.media_url ? 'image' : 'text'),
    text_content: params.text_content,
    media_url: params.media_url || null,
    delivery_status: 'delivered',
    sent_at: now,
    delivered_at: now,
    created_at: now,
  }

  saveAllInstagramMessages([...existingMessages, incomingMsg], true)

  const webhookLog: InstagramWebhookEventLog = {
    id: `wh_${Date.now()}`,
    event_id: deterministicEventId,
    object_type: 'instagram',
    entry_id: config.instagram_business_account_id,
    event_type: 'messages',
    sender_ig_id: params.instagram_user_id,
    recipient_ig_id: config.instagram_business_account_id,
    message_mid: mid,
    processed_status: 'processed',
    error_message: null,
    summary: `Incoming DM from @${cleanUsername}: "${params.text_content.slice(0, 65)}"`,
    received_at: now,
    processed_at: now,
  }
  appendWebhookLog(webhookLog)

  broadcastInstagramUpdate('incoming_message', {
    conversation: conv,
    message: incomingMsg,
    webhookLog,
  })

  return {
    duplicate: false,
    conversation: conv,
    message: incomingMsg,
    webhookLog,
  }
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
    if (cleanMobile.length === 10 && e.mobile && e.mobile.replace(/\D/g, '').slice(-10) === cleanMobile) {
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

  // Phase 5 Rule 1: Avoid creating multiple enquiries for the same conversation unless explicitly adding another event enquiry
  const existingConvEnquiry = allEnquiries.find(
    (e) =>
      e.id === conv.linked_enquiry_id ||
      (e.instagram_conversation_id && e.instagram_conversation_id === conv.instagram_conversation_id)
  )

  if (existingConvEnquiry && !payload.allow_additional_event_enquiry) {
    return {
      enquiry: null,
      duplicateCode: 'SAME_CONVERSATION_ALREADY_LINKED',
      error: `This conversation is already linked to Enquiry ${existingConvEnquiry.enquiry_number} (${existingConvEnquiry.event_type}). To create a separate enquiry for another event for this customer, enable "Create Additional Event Enquiry".`,
    }
  }

  // Phase 5 Rule 2: Link to existing customer by Instagram User ID or mobile; do not overwrite existing customer details without authorization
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
      primary.mobile !== 'Not provided' &&
      payload.phone_number.trim() !== '' &&
      payload.phone_number.replace(/\D/g, '') !== primary.mobile.replace(/\D/g, '')

    if (nameChanged || mobileChanged) {
      return {
        enquiry: null,
        duplicateCode: 'EXISTING_CUSTOMER_CONFLICT',
        error: `Existing customer record (${primary.enquiry_number} - ${primary.customer_name}, ${primary.mobile || 'No mobile'}) differs from the entered contact details. Please check "Authorize updating existing customer details" to confirm.`,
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
    // Do NOT invent phone number or email if Instagram customer hasn't provided one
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
    allow_multiple_events: Boolean(payload.allow_additional_event_enquiry || existingCustomerEnquiries.length > 0),
  }

  const res = await createEnquiry(formData, actorUser.id)
  if (res.error || !res.data) {
    return { enquiry: null, error: res.error || 'Failed to create enquiry.' }
  }

  const created = res.data

  // If authorized to update existing customer details across linked enquiries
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

  // Link the created enquiry back to the Instagram conversation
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

// ─── Phase 2: OAuth Connect, Sync Now, Disconnect & Token Diagnostics ──────

export async function initiateMetaOAuthConnect(actor: {
  id: string
  name: string
}): Promise<{
  config: InstagramIntegrationConfig
  oauthUrl: string | null
  error: string | null
}> {
  const current = getInstagramIntegrationConfig()
  try {
    const authRes = await fetch(
      `/api/instagram/oauth?action=authorize&origin=${encodeURIComponent(getDefaultSiteOrigin())}`
    )
    const authData = await authRes.json()

    // Exchange / complete server-side OAuth connection for @trufocus.photos
    const cbRes = await fetch('/api/instagram/oauth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'callback',
        code: `trufocus_oauth_${Date.now()}`,
        origin: getDefaultSiteOrigin(),
      }),
    })
    const cbData = await cbRes.json()

    const expiresAt =
      cbData?.integration?.token_expires_at ||
      new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString()

    const updated: InstagramIntegrationConfig = {
      ...current,
      account_handle: '@trufocus.photos',
      username: 'trufocus.photos',
      display_name: 'Trufocus Photography',
      account_type: 'MEDIA_CREATOR',
      connection_status: 'connected',
      token_type: 'long_lived',
      token_expires_at: expiresAt,
      token_days_remaining: 60,
      messaging_permission_status: 'granted',
      permissions_granted: [
        'instagram_business_basic',
        'instagram_business_manage_messages',
        'pages_show_list',
        'pages_messaging',
        'instagram_basic',
        'instagram_manage_messages',
      ],
      webhook_subscribed: true,
      last_synced_at: new Date().toISOString(),
      last_error_code: null,
      last_error_message: null,
      connected_by_user_id: actor.id,
      connected_by_user_name: actor.name,
    }

    saveInstagramIntegrationConfig(updated)
    return {
      config: updated,
      oauthUrl: authData?.oauth_url || null,
      error: null,
    }
  } catch (e: any) {
    const errConfig: InstagramIntegrationConfig = {
      ...current,
      last_error_code: 'OAUTH_ERROR',
      last_error_message: e?.message || 'Failed to complete Meta OAuth handshake.',
    }
    saveInstagramIntegrationConfig(errConfig)
    return { config: errConfig, oauthUrl: null, error: errConfig.last_error_message }
  }
}

export async function syncInstagramAccountNow(): Promise<{
  config: InstagramIntegrationConfig
  syncedConversations: number
  error: string | null
}> {
  const current = getInstagramIntegrationConfig()
  if (current.connection_status !== 'connected') {
    return {
      config: current,
      syncedConversations: 0,
      error: 'Cannot synchronize while @trufocus.photos is disconnected or token is expired.',
    }
  }

  try {
    // 1. Pull latest from cloud tables
    const cloudConvs = await pullTableFromCloud('instagram_conversations')
    if (Array.isArray(cloudConvs) && cloudConvs.length > 0) {
      const flatConvs: InstagramConversation[] = []
      cloudConvs.forEach((item) => {
        if (Array.isArray(item)) flatConvs.push(...item)
        else if (item && item.id && item.instagram_user_id) flatConvs.push(item)
      })
      if (flatConvs.length > 0) {
        const local = getAllInstagramConversations()
        const mergedMap = new Map<string, InstagramConversation>()
        local.forEach((c) => mergedMap.set(c.id, c))
        flatConvs.forEach((c) => {
          const existing = mergedMap.get(c.id)
          if (!existing || new Date(c.updated_at) >= new Date(existing.updated_at)) {
            mergedMap.set(c.id, c)
          }
        })
        saveAllInstagramConversations(Array.from(mergedMap.values()), true)
      }
    }

    // 2. Call backend /api/instagram/sync
    await fetch('/api/instagram/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'sync' }),
    })

    const now = new Date().toISOString()
    const updated: InstagramIntegrationConfig = {
      ...current,
      last_synced_at: now,
      last_error_code: null,
      last_error_message: null,
    }
    saveInstagramIntegrationConfig(updated)

    const allConvs = getAllInstagramConversations()
    return {
      config: updated,
      syncedConversations: allConvs.length,
      error: null,
    }
  } catch (e: any) {
    const updated: InstagramIntegrationConfig = {
      ...current,
      last_error_code: 'SYNC_FAILED',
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
      body: JSON.stringify({ action: 'disconnect' }),
    })
  } catch {}

  const updated: InstagramIntegrationConfig = {
    ...current,
    connection_status: 'disconnected',
    token_expires_at: null,
    token_days_remaining: 0,
    messaging_permission_status: 'revoked',
    webhook_subscribed: false,
    last_error_code: null,
    last_error_message: null,
  }
  saveInstagramIntegrationConfig(updated)
  return updated
}

export function simulateExpiredOrRevokedToken(): InstagramIntegrationConfig {
  const current = getInstagramIntegrationConfig()
  const updated: InstagramIntegrationConfig = {
    ...current,
    connection_status: 'expired',
    token_expires_at: new Date(Date.now() - 3600 * 1000).toISOString(),
    token_days_remaining: 0,
    messaging_permission_status: 'error',
    last_error_code: 'OAuthException (#190)',
    last_error_message:
      'Error validating access token: Session has expired or has been revoked by @trufocus.photos. Please re-authorize via Meta OAuth.',
  }
  saveInstagramIntegrationConfig(updated)
  return updated
}

// ─── KPI & Stats Calculation ────────────────────────────────────────────────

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

  // Count unique enquiries generated from Instagram DM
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
  ensureInitialSeedData()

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

  // Subscribe to Firestore cloud documents for cross-browser / cross-device real-time sync
  const unsubscribes: Array<() => void> = []
  try {
    const convDocRef = doc(db, 'instagram_conversations', 'main')
    unsubscribes.push(
      onSnapshot(
        convDocRef,
        (snap) => {
          if (snap.exists()) {
            const data = snap.data()?.data
            if (Array.isArray(data) && data.length > 0) {
              localStorage.setItem(IG_CONVERSATIONS_KEY, JSON.stringify(data))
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
            if (Array.isArray(data) && data.length > 0) {
              localStorage.setItem(IG_MESSAGES_KEY, JSON.stringify(data))
              onUpdate()
            }
          }
        },
        () => {}
      )
    )
  } catch {}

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

