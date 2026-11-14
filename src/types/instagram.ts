import type { EventType } from './enquiries'

export type InstagramConnectionStatus =
  | 'connected'
  | 'disconnected'
  | 'expired'
  | 'error'
  | 'connecting'

export type InstagramAccountType =
  | 'BUSINESS'
  | 'MEDIA_CREATOR'
  | 'PROFESSIONAL'
  | 'CREATOR'

export type InstagramMessagingPermissionStatus =
  | 'granted'
  | 'pending'
  | 'denied'
  | 'revoked'
  | 'error'

export type InstagramConversationStatus = 'open' | 'pending' | 'resolved'

export type InstagramMessageDirection = 'incoming' | 'outgoing'

export type InstagramMessageType =
  | 'text'
  | 'image'
  | 'video'
  | 'audio'
  | 'story_reply'
  | 'story_mention'
  | 'share'
  | 'like'

export type InstagramDeliveryStatus =
  | 'sending'
  | 'sent'
  | 'delivered'
  | 'read'
  | 'failed'

export interface InstagramIntegrationConfig {
  id: string
  account_handle: string // '@trufocus.photos'
  instagram_business_account_id: string
  instagram_user_id: string
  username: string // 'trufocus.photos'
  display_name: string // 'Trufocus Photography'
  account_type: InstagramAccountType
  profile_picture_url: string
  facebook_page_id: string | null
  facebook_page_name: string | null
  connection_status: InstagramConnectionStatus
  meta_account_authenticated?: boolean
  token_type: 'long_lived' | 'short_lived' | 'system_user'
  token_expires_at: string | null
  token_days_remaining: number | null
  messaging_permission_status: InstagramMessagingPermissionStatus
  permissions_granted: string[]
  webhook_verified?: boolean
  webhook_verified_at?: string | null
  webhook_subscribed: boolean
  webhook_fields: string[]
  webhook_callback_url: string
  webhook_verify_token: string
  oauth_redirect_uri?: string
  credential_source?: 'environment_variables' | 'server_vault' | 'unconfigured'
  last_real_incoming_message_at?: string | null
  last_successful_outgoing_message_at?: string | null
  last_synced_at: string | null
  last_error_code: string | null
  last_error_message: string | null
  connected_by_user_id: string | null
  connected_by_user_name: string | null
  meta_app_configured: boolean
  meta_app_id_masked: string | null
  created_at: string
  updated_at: string
}

export interface InstagramConversation {
  id: string
  instagram_conversation_id: string
  instagram_user_id: string // Primary external identity (IGSID)
  participant_username: string
  participant_name: string
  participant_avatar_url: string
  participant_bio?: string | null
  participant_followers_count?: number | null
  participant_is_verified?: boolean
  customer_mobile: string | null
  customer_email: string | null
  customer_event_type: EventType | string | null
  customer_event_date: string | null
  customer_venue: string | null
  customer_budget: number | null
  first_incoming_message: string
  first_message_at: string
  last_message_text: string
  last_message_at: string
  last_incoming_message_at: string // For 24h Meta policy window
  unread_count: number
  is_unread: boolean
  status: InstagramConversationStatus
  assigned_to_user_id: string | null
  assigned_to_user_name: string | null
  assigned_at: string | null
  linked_enquiry_id: string | null
  linked_enquiry_number: string | null
  linked_enquiry_ids: string[] // All enquiries created for this Instagram customer
  linked_customer_id: string | null
  lead_source: 'instagram'
  last_delivery_error: string | null
  created_at: string
  updated_at: string
}

export interface InstagramMessage {
  id: string
  conversation_id: string
  instagram_message_id: string
  instagram_conversation_id: string
  sender_ig_id: string
  sender_username: string
  sender_name: string
  recipient_ig_id: string
  direction: InstagramMessageDirection
  message_type: InstagramMessageType
  text_content: string
  media_url?: string | null
  media_mime_type?: string | null
  media_thumbnail_url?: string | null
  story_url?: string | null
  delivery_status: InstagramDeliveryStatus
  error_code?: string | null
  error_message?: string | null
  sent_by_user_id?: string | null
  sent_by_user_name?: string | null
  sent_at: string
  delivered_at?: string | null
  read_at?: string | null
  created_at: string
}

export interface InstagramAssignmentRecord {
  id: string
  conversation_id: string
  instagram_conversation_id: string
  assigned_to_user_id: string
  assigned_to_user_name: string
  assigned_by_user_id: string
  assigned_by_user_name: string
  previous_assignee_id: string | null
  previous_assignee_name: string | null
  note?: string | null
  created_at: string
}

export interface InstagramInternalNote {
  id: string
  conversation_id: string
  instagram_conversation_id: string
  author_id: string
  author_name: string
  author_role: string
  note_text: string
  created_at: string
  updated_at: string
}

export interface InstagramWebhookEventLog {
  id: string
  event_id: string
  object_type: string
  entry_id: string
  event_type: string
  sender_ig_id: string | null
  recipient_ig_id: string | null
  message_mid: string | null
  processed_status: 'received' | 'processed' | 'duplicate_ignored' | 'failed'
  error_message: string | null
  summary: string
  received_at: string
  processed_at: string | null
}

export interface InstagramStatsSummary {
  total_conversations: number
  open_conversations: number
  pending_conversations: number
  resolved_conversations: number
  unread_conversations: number
  total_unread_messages: number
  total_leads_generated: number
  assigned_to_me_count: number
  unassigned_count: number
}

export interface InstagramInboxFilter {
  search: string
  status: 'all' | InstagramConversationStatus
  unreadOnly: boolean
  assignment: 'all' | 'assigned_to_me' | 'unassigned' | string
  hasEnquiry: 'all' | 'with_enquiry' | 'without_enquiry'
}

export interface CreateEnquiryFromInstagramPayload {
  conversation_id: string
  customer_name: string
  instagram_username: string
  instagram_user_id: string
  phone_number: string
  email: string
  enquiry_description: string
  lead_source: 'instagram'
  event_type: EventType
  event_date: string
  venue_location: string
  estimated_budget: number | string
  assigned_to: string
  assigned_to_name?: string
  allow_additional_event_enquiry?: boolean
  authorize_customer_update?: boolean
}

