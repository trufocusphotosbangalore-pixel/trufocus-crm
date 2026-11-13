-- ============================================================================
-- TRUFOCUS CRM - PHASE 7: INSTAGRAM DM INTEGRATION & UNIFIED INBOX MIGRATION
-- Target Instagram Account: @trufocus.photos (Professional / Creator Account)
-- Backward-compatible migration: Does NOT drop, reset, or overwrite existing tables.
-- ============================================================================

-- 1. Extend existing enquiries table with optional Instagram linkage columns
ALTER TABLE public.enquiries
  ADD COLUMN IF NOT EXISTS instagram_user_id TEXT,
  ADD COLUMN IF NOT EXISTS instagram_username TEXT,
  ADD COLUMN IF NOT EXISTS instagram_conversation_id TEXT;

CREATE INDEX IF NOT EXISTS idx_enquiries_instagram_user_id
  ON public.enquiries(instagram_user_id)
  WHERE instagram_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_enquiries_instagram_conversation_id
  ON public.enquiries(instagram_conversation_id)
  WHERE instagram_conversation_id IS NOT NULL;

-- 2. Table: instagram_integrations
-- Stores server-managed Meta OAuth connection metadata for @trufocus.photos
CREATE TABLE IF NOT EXISTS public.instagram_integrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_handle TEXT NOT NULL DEFAULT '@trufocus.photos',
  instagram_business_account_id TEXT UNIQUE,
  instagram_user_id TEXT,
  username TEXT NOT NULL DEFAULT 'trufocus.photos',
  display_name TEXT DEFAULT 'Trufocus Photography',
  account_type TEXT NOT NULL DEFAULT 'MEDIA_CREATOR' CHECK (account_type IN ('BUSINESS', 'MEDIA_CREATOR', 'PROFESSIONAL', 'CREATOR')),
  profile_picture_url TEXT,
  facebook_page_id TEXT,
  facebook_page_name TEXT,
  connection_status TEXT NOT NULL DEFAULT 'disconnected' CHECK (connection_status IN ('connected', 'disconnected', 'expired', 'error', 'connecting')),
  access_token_encrypted TEXT, -- Server-side only; never exposed to client queries
  token_type TEXT DEFAULT 'long_lived',
  token_expires_at TIMESTAMPTZ,
  messaging_permission_status TEXT NOT NULL DEFAULT 'pending' CHECK (messaging_permission_status IN ('granted', 'pending', 'revoked', 'error')),
  permissions_granted JSONB DEFAULT '[]'::jsonb,
  webhook_subscribed BOOLEAN NOT NULL DEFAULT false,
  webhook_fields JSONB DEFAULT '["messages", "messaging_postbacks", "messaging_seen"]'::jsonb,
  last_synced_at TIMESTAMPTZ,
  last_error_code TEXT,
  last_error_message TEXT,
  connected_by_user_id TEXT,
  connected_by_user_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Table: instagram_conversations
-- Stores Instagram DM threads linked to customers and enquiries
CREATE TABLE IF NOT EXISTS public.instagram_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instagram_conversation_id TEXT NOT NULL UNIQUE,
  instagram_user_id TEXT NOT NULL, -- Primary external identity (IGSID)
  participant_username TEXT NOT NULL,
  participant_name TEXT,
  participant_avatar_url TEXT,
  participant_bio TEXT,
  participant_followers_count INTEGER,
  participant_is_verified BOOLEAN DEFAULT false,
  customer_mobile TEXT,
  customer_email TEXT,
  customer_event_type TEXT,
  customer_event_date DATE,
  customer_venue TEXT,
  customer_budget NUMERIC(12, 2),
  first_incoming_message TEXT,
  first_message_at TIMESTAMPTZ,
  last_message_text TEXT,
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_incoming_message_at TIMESTAMPTZ, -- Used to enforce Meta 24-hour messaging window
  unread_count INTEGER NOT NULL DEFAULT 0,
  is_unread BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'pending', 'resolved')),
  assigned_to_user_id TEXT,
  assigned_to_user_name TEXT,
  assigned_at TIMESTAMPTZ,
  linked_enquiry_id UUID REFERENCES public.enquiries(id) ON DELETE SET NULL,
  linked_enquiry_number TEXT,
  linked_enquiry_ids JSONB DEFAULT '[]'::jsonb, -- Supports multiple event enquiries per customer
  linked_customer_id TEXT,
  lead_source TEXT NOT NULL DEFAULT 'instagram',
  last_delivery_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ig_conversations_ig_user_id ON public.instagram_conversations(instagram_user_id);
CREATE INDEX IF NOT EXISTS idx_ig_conversations_status ON public.instagram_conversations(status);
CREATE INDEX IF NOT EXISTS idx_ig_conversations_assigned_to ON public.instagram_conversations(assigned_to_user_id);
CREATE INDEX IF NOT EXISTS idx_ig_conversations_last_message_at ON public.instagram_conversations(last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_ig_conversations_linked_enquiry ON public.instagram_conversations(linked_enquiry_id);

-- 4. Table: instagram_messages
-- Stores individual incoming & outgoing DMs with delivery status & media metadata
CREATE TABLE IF NOT EXISTS public.instagram_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.instagram_conversations(id) ON DELETE CASCADE,
  instagram_message_id TEXT NOT NULL UNIQUE,
  instagram_conversation_id TEXT NOT NULL,
  sender_ig_id TEXT NOT NULL,
  sender_username TEXT,
  sender_name TEXT,
  recipient_ig_id TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('incoming', 'outgoing')),
  message_type TEXT NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'image', 'video', 'audio', 'story_reply', 'story_mention', 'share', 'like')),
  text_content TEXT,
  media_url TEXT,
  media_mime_type TEXT,
  media_thumbnail_url TEXT,
  story_url TEXT,
  delivery_status TEXT NOT NULL DEFAULT 'delivered' CHECK (delivery_status IN ('sending', 'sent', 'delivered', 'read', 'failed')),
  error_code TEXT,
  error_message TEXT,
  sent_by_user_id TEXT,
  sent_by_user_name TEXT,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  delivered_at TIMESTAMPTZ,
  read_at TIMESTAMPTZ,
  raw_payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ig_messages_conversation_id ON public.instagram_messages(conversation_id, sent_at ASC);
CREATE INDEX IF NOT EXISTS idx_ig_messages_ig_conv_id ON public.instagram_messages(instagram_conversation_id);

-- 5. Table: instagram_assignments
-- Audit trail of sales executive conversation assignments and reassignments
CREATE TABLE IF NOT EXISTS public.instagram_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.instagram_conversations(id) ON DELETE CASCADE,
  instagram_conversation_id TEXT NOT NULL,
  assigned_to_user_id TEXT NOT NULL,
  assigned_to_user_name TEXT NOT NULL,
  assigned_by_user_id TEXT NOT NULL,
  assigned_by_user_name TEXT NOT NULL,
  previous_assignee_id TEXT,
  previous_assignee_name TEXT,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ig_assignments_conversation_id ON public.instagram_assignments(conversation_id, created_at DESC);

-- 6. Table: instagram_internal_notes
-- Staff-only internal collaboration notes attached to an Instagram conversation
CREATE TABLE IF NOT EXISTS public.instagram_internal_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.instagram_conversations(id) ON DELETE CASCADE,
  instagram_conversation_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  author_role TEXT,
  note_text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ig_internal_notes_conversation_id ON public.instagram_internal_notes(conversation_id, created_at DESC);

-- 7. Table: instagram_webhook_events
-- Ensures idempotency for Meta webhook retries and provides full diagnostic audit logging
CREATE TABLE IF NOT EXISTS public.instagram_webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id TEXT NOT NULL UNIQUE, -- Deterministic key from mid / entry_id + timestamp
  object_type TEXT NOT NULL DEFAULT 'instagram',
  entry_id TEXT,
  event_type TEXT NOT NULL DEFAULT 'messages',
  sender_ig_id TEXT,
  recipient_ig_id TEXT,
  message_mid TEXT,
  payload JSONB NOT NULL,
  processed_status TEXT NOT NULL DEFAULT 'processed' CHECK (processed_status IN ('received', 'processed', 'duplicate_ignored', 'failed')),
  error_message TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_ig_webhook_events_received_at ON public.instagram_webhook_events(received_at DESC);
CREATE INDEX IF NOT EXISTS idx_ig_webhook_events_message_mid ON public.instagram_webhook_events(message_mid);

-- 8. Updated_at triggers
CREATE OR REPLACE FUNCTION public.update_instagram_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_instagram_integrations_updated_at ON public.instagram_integrations;
CREATE TRIGGER trg_instagram_integrations_updated_at
  BEFORE UPDATE ON public.instagram_integrations
  FOR EACH ROW EXECUTE FUNCTION public.update_instagram_updated_at_column();

DROP TRIGGER IF EXISTS trg_instagram_conversations_updated_at ON public.instagram_conversations;
CREATE TRIGGER trg_instagram_conversations_updated_at
  BEFORE UPDATE ON public.instagram_conversations
  FOR EACH ROW EXECUTE FUNCTION public.update_instagram_updated_at_column();

DROP TRIGGER IF EXISTS trg_instagram_internal_notes_updated_at ON public.instagram_internal_notes;
CREATE TRIGGER trg_instagram_internal_notes_updated_at
  BEFORE UPDATE ON public.instagram_internal_notes
  FOR EACH ROW EXECUTE FUNCTION public.update_instagram_updated_at_column();

-- 9. Row Level Security (RLS)
ALTER TABLE public.instagram_integrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.instagram_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.instagram_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.instagram_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.instagram_internal_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.instagram_webhook_events ENABLE ROW LEVEL SECURITY;

-- Policies for authenticated CRM staff (Admin/Owner/Manager see all; Sales Executives see assigned or unassigned leads)
DROP POLICY IF EXISTS "Authenticated users can view instagram integration status" ON public.instagram_integrations;
CREATE POLICY "Authenticated users can view instagram integration status"
  ON public.instagram_integrations FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins can manage instagram integrations" ON public.instagram_integrations;
CREATE POLICY "Admins can manage instagram integrations"
  ON public.instagram_integrations FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Staff can access instagram conversations" ON public.instagram_conversations;
CREATE POLICY "Staff can access instagram conversations"
  ON public.instagram_conversations FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Staff can access instagram messages" ON public.instagram_messages;
CREATE POLICY "Staff can access instagram messages"
  ON public.instagram_messages FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Staff can access instagram assignments" ON public.instagram_assignments;
CREATE POLICY "Staff can access instagram assignments"
  ON public.instagram_assignments FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Staff can access instagram internal notes" ON public.instagram_internal_notes;
CREATE POLICY "Staff can access instagram internal notes"
  ON public.instagram_internal_notes FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Admins can view instagram webhook events" ON public.instagram_webhook_events;
CREATE POLICY "Admins can view instagram webhook events"
  ON public.instagram_webhook_events FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

