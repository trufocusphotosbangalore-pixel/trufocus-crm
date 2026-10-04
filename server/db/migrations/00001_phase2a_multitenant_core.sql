-- ====================================================================
-- TRUFOCUS STUDIO ERP — PRODUCTION MULTI-TENANT CORE DDL (PHASE 2A)
-- Migration: 00009_phase2a_multitenant_core.sql
-- Target Database: PostgreSQL 16+ (Supabase / AWS Aurora PostgreSQL)
-- Architecture Spec: TRUFOCUS-DB-2026-v2.1 / TRUFOCUS-MT-2026-v2.1
-- ====================================================================

-- --------------------------------------------------------------------
-- 0. EXTENSIONS & FOUNDATIONAL ROLES
-- --------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Database Roles for Multi-Tenant Access Model
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_authenticator') THEN
    CREATE ROLE app_authenticator NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_service_role') THEN
    CREATE ROLE app_service_role NOINHERIT;
  END IF;
END $$;

-- --------------------------------------------------------------------
-- 1. RLS SESSION CONTEXT HELPER FUNCTIONS
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION current_tenant_id() RETURNS UUID AS $$
  SELECT NULLIF(current_setting('app.current_tenant_id', true), '')::UUID;
$$ LANGUAGE SQL STABLE;

CREATE OR REPLACE FUNCTION is_super_admin() RETURNS BOOLEAN AS $$
  SELECT COALESCE(current_setting('app.is_super_admin', true) = 'true', false);
$$ LANGUAGE SQL STABLE;

CREATE OR REPLACE FUNCTION current_user_role() RETURNS VARCHAR AS $$
  SELECT NULLIF(current_setting('app.current_user_role', true), '');
$$ LANGUAGE SQL STABLE;

-- Timestamp automated trigger
CREATE OR REPLACE FUNCTION trigger_set_timestamp()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- --------------------------------------------------------------------
-- 2. PLATFORM TIER (Super Admin & SaaS Plans)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS platform_users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(255) NOT NULL,
    role VARCHAR(32) NOT NULL CHECK (role IN ('super_admin', 'platform_support', 'finance_auditor')),
    status VARCHAR(32) DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS subscription_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug VARCHAR(64) UNIQUE NOT NULL,
    name VARCHAR(128) NOT NULL,
    price_monthly NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    price_annual NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    max_users INT NOT NULL DEFAULT 5,
    max_storage_bytes BIGINT NOT NULL DEFAULT 10737418240, -- 10 GB default
    features JSONB NOT NULL DEFAULT '{"custom_domain": false, "customer_portal": true, "advanced_ledger": false}'::jsonb,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- --------------------------------------------------------------------
-- 3. ORGANIZATIONS / TENANTS (TOP-LEVEL ISOLATION)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS organizations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug VARCHAR(64) UNIQUE NOT NULL,
    name VARCHAR(255) NOT NULL,
    business_registration_number VARCHAR(100),
    gst_number VARCHAR(50),
    email VARCHAR(255) NOT NULL,
    phone VARCHAR(32) NOT NULL,
    address TEXT,
    city VARCHAR(100),
    state VARCHAR(100),
    pincode VARCHAR(20),
    currency VARCHAR(10) DEFAULT 'INR',
    storage_quota_bytes BIGINT DEFAULT 10737418240, -- 10 GB default
    storage_used_bytes BIGINT DEFAULT 0,
    status VARCHAR(32) DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'trial', 'archived')),
    settings JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_organizations_slug ON organizations(slug);
CREATE INDEX IF NOT EXISTS idx_organizations_status ON organizations(status);

-- Backward compatibility view: tenants -> organizations
CREATE OR REPLACE VIEW tenants AS SELECT * FROM organizations;

CREATE TABLE IF NOT EXISTS organization_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    default_tax_rate NUMERIC(5, 2) DEFAULT 18.00,
    invoice_prefix VARCHAR(16) DEFAULT 'INV',
    quotation_prefix VARCHAR(16) DEFAULT 'QUO',
    work_order_prefix VARCHAR(16) DEFAULT 'WO',
    customer_prefix VARCHAR(16) DEFAULT 'CUST',
    watermark_image_url TEXT,
    standard_terms TEXT,
    payment_instructions TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_org_settings_tenant UNIQUE(tenant_id)
);

CREATE TABLE IF NOT EXISTS subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    plan_id UUID NOT NULL REFERENCES subscription_plans(id) ON DELETE RESTRICT,
    status VARCHAR(32) NOT NULL CHECK (status IN ('trialing', 'active', 'past_due', 'canceled', 'unpaid')),
    billing_interval VARCHAR(16) NOT NULL CHECK (billing_interval IN ('monthly', 'annual')),
    current_period_start TIMESTAMPTZ NOT NULL,
    current_period_end TIMESTAMPTZ NOT NULL,
    cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
    canceled_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_tenant_subscription UNIQUE(tenant_id)
);

-- --------------------------------------------------------------------
-- 4. USERS & MEMBERSHIPS (GLOBAL IDENTITIES + TENANT MEMBERSHIP)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(255) NOT NULL,
    phone VARCHAR(32),
    avatar_url TEXT,
    status VARCHAR(32) DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'suspended')),
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

CREATE TABLE IF NOT EXISTS memberships (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tenant_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    role VARCHAR(32) NOT NULL CHECK (role IN (
        'tenant_owner',
        'tenant_admin',
        'sales_manager',
        'lead_photographer',
        'photographer',
        'videographer',
        'video_editor',
        'accountant',
        'client'
    )),
    department VARCHAR(64),
    status VARCHAR(32) DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'suspended')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_memberships_user_tenant UNIQUE(user_id, tenant_id)
);

CREATE INDEX IF NOT EXISTS idx_memberships_tenant ON memberships(tenant_id);
CREATE INDEX IF NOT EXISTS idx_memberships_user ON memberships(user_id);

CREATE TABLE IF NOT EXISTS sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    refresh_token_hash VARCHAR(255) NOT NULL UNIQUE,
    user_agent TEXT,
    ip_address VARCHAR(45),
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(refresh_token_hash);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS password_credentials (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE UNIQUE,
    algorithm VARCHAR(32) NOT NULL DEFAULT 'scrypt',
    password_hash VARCHAR(255) NOT NULL,
    salt VARCHAR(64) NOT NULL,
    iterations INT DEFAULT 16384,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- --------------------------------------------------------------------
-- 5. CUSTOMER MASTER DIRECTORY
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS customers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    customer_code VARCHAR(64) NOT NULL,
    display_name VARCHAR(255) NOT NULL,
    first_name VARCHAR(128),
    last_name VARCHAR(128),
    mobile VARCHAR(32) NOT NULL,
    alternate_mobile VARCHAR(32),
    email VARCHAR(255),
    company_name VARCHAR(255),
    address TEXT,
    city VARCHAR(100),
    state VARCHAR(100),
    pincode VARCHAR(20),
    gstin VARCHAR(50),
    notes TEXT,
    total_spend NUMERIC(14, 2) DEFAULT 0.00,
    status VARCHAR(32) DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'blocked')),
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_customers_tenant_code UNIQUE(tenant_id, customer_code),
    CONSTRAINT uq_customers_tenant_mobile UNIQUE(tenant_id, mobile)
);

CREATE INDEX IF NOT EXISTS idx_customers_tenant_id ON customers(tenant_id);
CREATE INDEX IF NOT EXISTS idx_customers_mobile ON customers(tenant_id, mobile);
CREATE INDEX IF NOT EXISTS idx_customers_code ON customers(tenant_id, customer_code);
CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(tenant_id, display_name);

-- --------------------------------------------------------------------
-- 6. ENQUIRIES & LEAD MANAGEMENT
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS enquiries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    enquiry_number VARCHAR(64) NOT NULL,
    customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
    customer_name VARCHAR(255) NOT NULL,
    customer_phone VARCHAR(32) NOT NULL,
    customer_email VARCHAR(255),
    event_type VARCHAR(64) NOT NULL,
    event_date DATE,
    venue TEXT,
    budget_range VARCHAR(64),
    lead_source VARCHAR(64) DEFAULT 'website',
    status VARCHAR(32) DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'qualified', 'proposal_sent', 'won', 'lost')),
    assigned_to_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_enquiries_tenant_number UNIQUE(tenant_id, enquiry_number)
);

CREATE INDEX IF NOT EXISTS idx_enquiries_tenant_status ON enquiries(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_enquiries_event_date ON enquiries(tenant_id, event_date);

-- --------------------------------------------------------------------
-- 7. QUOTATIONS & PROPOSALS
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS quotations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    quotation_number VARCHAR(64) NOT NULL,
    enquiry_id UUID REFERENCES enquiries(id) ON DELETE SET NULL,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    title VARCHAR(255) NOT NULL,
    subtotal NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    discount_amount NUMERIC(12, 2) DEFAULT 0.00,
    tax_rate NUMERIC(5, 2) DEFAULT 18.00,
    tax_amount NUMERIC(12, 2) DEFAULT 0.00,
    total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    terms_and_conditions TEXT,
    valid_until DATE,
    status VARCHAR(32) DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'accepted', 'rejected', 'expired')),
    pdf_storage_path TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_quotations_tenant_number UNIQUE(tenant_id, quotation_number)
);

CREATE INDEX IF NOT EXISTS idx_quotations_tenant_id ON quotations(tenant_id);
CREATE INDEX IF NOT EXISTS idx_quotations_customer ON quotations(customer_id);

CREATE TABLE IF NOT EXISTS quotation_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    quotation_id UUID NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
    tenant_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    service_name VARCHAR(255) NOT NULL,
    description TEXT,
    quantity INT NOT NULL DEFAULT 1,
    unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    total_price NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    sort_order INT DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_quotation_items_quo ON quotation_items(quotation_id);

-- --------------------------------------------------------------------
-- 8. WORK ORDERS (CORE PRODUCTION ENTITY)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS work_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    order_number VARCHAR(64) NOT NULL,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    quotation_id UUID REFERENCES quotations(id) ON DELETE SET NULL,
    title VARCHAR(255) NOT NULL,
    event_type VARCHAR(64) NOT NULL,
    package_name VARCHAR(128),
    total_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    advance_paid NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    balance_due NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    payment_status VARCHAR(32) DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'partially_paid', 'paid', 'refunded')),
    operational_status VARCHAR(32) DEFAULT 'booked' CHECK (operational_status IN (
        'inquiry', 'booked', 'in_progress', 'editing', 'review', 'ready_for_delivery', 'completed', 'cancelled'
    )),
    is_archived BOOLEAN NOT NULL DEFAULT FALSE,
    archived_at TIMESTAMPTZ,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_work_orders_tenant_number UNIQUE(tenant_id, order_number)
);

CREATE INDEX IF NOT EXISTS idx_work_orders_tenant_status ON work_orders(tenant_id, operational_status);
CREATE INDEX IF NOT EXISTS idx_work_orders_customer ON work_orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_work_orders_archived ON work_orders(tenant_id, is_archived);

-- --------------------------------------------------------------------
-- 9. WORK ORDER EVENTS (CALENDAR & SCHEDULE INTEGRATION)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS work_order_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    work_order_id UUID NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
    tenant_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    event_name VARCHAR(255) NOT NULL,
    event_date DATE NOT NULL,
    start_time TIME,
    end_time TIME,
    venue TEXT NOT NULL,
    studio_room VARCHAR(64) CHECK (studio_room IN ('Main Studio', 'Podcast Room', 'Outdoor', 'Client Venue', 'None')),
    status VARCHAR(32) DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'in_progress', 'completed', 'cancelled')),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_events_date_room ON work_order_events(tenant_id, event_date, studio_room);
CREATE INDEX IF NOT EXISTS idx_events_work_order ON work_order_events(work_order_id);

-- --------------------------------------------------------------------
-- 10. WORK ORDER DELIVERABLES (POST-PRODUCTION TRACKING)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS work_order_deliverables (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    work_order_id UUID NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
    tenant_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    deliverable_type VARCHAR(64) NOT NULL CHECK (deliverable_type IN (
        'Traditional Photos', 'Candid Photos', 'Teaser Video', 'Traditional Video', 'Cinematic Film', 'Photo Album', 'Reels'
    )),
    assigned_editor_id UUID REFERENCES users(id) ON DELETE SET NULL,
    status VARCHAR(32) DEFAULT 'pending' CHECK (status IN ('pending', 'culling', 'color_grading', 'in_review', 'client_review', 'delivered')),
    target_date DATE,
    delivered_date DATE,
    drive_link TEXT,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_deliverables_work_order ON work_order_deliverables(work_order_id);
CREATE INDEX IF NOT EXISTS idx_deliverables_editor ON work_order_deliverables(assigned_editor_id);

-- --------------------------------------------------------------------
-- 11. EQUIPMENT & GEAR MANAGEMENT
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS equipment (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    category VARCHAR(64) NOT NULL CHECK (category IN ('Camera Body', 'Lens', 'Lighting', 'Audio', 'Gimbal / Drone', 'Accessory')),
    serial_number VARCHAR(128),
    status VARCHAR(32) DEFAULT 'available' CHECK (status IN ('available', 'assigned', 'maintenance', 'retired')),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_equipment_tenant_status ON equipment(tenant_id, status);

-- --------------------------------------------------------------------
-- 12. STAFF & GEAR EVENT ASSIGNMENTS
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS staff_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    event_id UUID NOT NULL REFERENCES work_order_events(id) ON DELETE CASCADE,
    work_order_id UUID NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    role VARCHAR(32) NOT NULL CHECK (role IN ('Lead Photographer', 'Photographer', 'Videographer', 'Assistant', 'Drone Pilot')),
    equipment_ids UUID[] DEFAULT '{}',
    payout_amount NUMERIC(10, 2) DEFAULT 0.00,
    payout_status VARCHAR(32) DEFAULT 'unpaid' CHECK (payout_status IN ('unpaid', 'approved', 'paid')),
    status VARCHAR(32) DEFAULT 'assigned' CHECK (status IN ('assigned', 'confirmed', 'declined', 'completed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_staff_event_user UNIQUE(event_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_staff_assignments_user ON staff_assignments(user_id);
CREATE INDEX IF NOT EXISTS idx_staff_assignments_event ON staff_assignments(event_id);

-- --------------------------------------------------------------------
-- 13. INVOICES (DIRECT SALES & WORK ORDER INVOICING)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS invoices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    invoice_number VARCHAR(64) NOT NULL,
    invoice_type VARCHAR(32) NOT NULL CHECK (invoice_type IN ('work_order', 'direct_sale', 'retainer')),
    work_order_id UUID REFERENCES work_orders(id) ON DELETE RESTRICT,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    subtotal NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    tax_rate NUMERIC(5, 2) DEFAULT 18.00,
    tax_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    discount_amount NUMERIC(14, 2) DEFAULT 0.00,
    total_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    paid_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    balance_due NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    status VARCHAR(32) DEFAULT 'draft' CHECK (status IN ('draft', 'issued', 'partially_paid', 'paid', 'void', 'cancelled')),
    due_date DATE NOT NULL,
    pdf_storage_path TEXT,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_invoices_tenant_number UNIQUE(tenant_id, invoice_number)
);

CREATE INDEX IF NOT EXISTS idx_invoices_tenant_status ON invoices(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_invoices_customer ON invoices(customer_id);

CREATE TABLE IF NOT EXISTS invoice_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    tenant_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    description TEXT NOT NULL,
    quantity INT NOT NULL DEFAULT 1,
    unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    tax_rate NUMERIC(5, 2) DEFAULT 18.00,
    amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00
);

CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice ON invoice_items(invoice_id);

-- --------------------------------------------------------------------
-- 14. PAYMENTS & TRANSACTION SETTLEMENTS
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    payment_number VARCHAR(64) NOT NULL,
    invoice_id UUID REFERENCES invoices(id) ON DELETE RESTRICT,
    work_order_id UUID REFERENCES work_orders(id) ON DELETE RESTRICT,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
    payment_method VARCHAR(32) NOT NULL CHECK (payment_method IN ('cash', 'bank_transfer', 'upi', 'razorpay', 'cheque')),
    razorpay_order_id VARCHAR(128),
    razorpay_payment_id VARCHAR(128),
    razorpay_signature VARCHAR(255),
    status VARCHAR(32) DEFAULT 'success' CHECK (status IN ('pending', 'success', 'failed', 'refunded')),
    transaction_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    verified_at TIMESTAMPTZ,
    notes TEXT,
    receipt_storage_path TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_payments_tenant_number UNIQUE(tenant_id, payment_number)
);

CREATE INDEX IF NOT EXISTS idx_payments_tenant_id ON payments(tenant_id);
CREATE INDEX IF NOT EXISTS idx_payments_invoice ON payments(invoice_id);
CREATE INDEX IF NOT EXISTS idx_payments_customer ON payments(customer_id);

CREATE TABLE IF NOT EXISTS payment_allocations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
    invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
    amount_allocated NUMERIC(14, 2) NOT NULL CHECK (amount_allocated > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_allocations_payment ON payment_allocations(payment_id);
CREATE INDEX IF NOT EXISTS idx_payment_allocations_invoice ON payment_allocations(invoice_id);

-- --------------------------------------------------------------------
-- 15. DOUBLE-ENTRY FINANCIAL LEDGER JOURNAL & AUDITED ADJUSTMENTS
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ledger_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    entry_number VARCHAR(64) NOT NULL,
    transaction_date DATE NOT NULL DEFAULT CURRENT_DATE,
    account_category VARCHAR(64) NOT NULL CHECK (account_category IN (
        'Accounts Receivable', 'Cash & Bank', 'Sales Revenue', 'Advance Payments', 'Direct Billing Revenue', 'Staff Payouts'
    )),
    entry_type VARCHAR(10) NOT NULL CHECK (entry_type IN ('debit', 'credit')),
    amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
    reference_type VARCHAR(32) NOT NULL CHECK (reference_type IN ('invoice', 'payment', 'payout', 'adjustment', 'refund', 'credit_note')),
    reference_id UUID NOT NULL,
    description TEXT NOT NULL,
    created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_tenant_date ON ledger_entries(tenant_id, transaction_date);
CREATE INDEX IF NOT EXISTS idx_ledger_reference ON ledger_entries(reference_type, reference_id);

CREATE TABLE IF NOT EXISTS refunds (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    refund_number VARCHAR(64) NOT NULL,
    payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
    reason TEXT NOT NULL,
    status VARCHAR(32) DEFAULT 'completed' CHECK (status IN ('pending', 'completed', 'failed')),
    processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_refunds_tenant_number UNIQUE(tenant_id, refund_number)
);

CREATE INDEX IF NOT EXISTS idx_refunds_tenant ON refunds(tenant_id);

CREATE TABLE IF NOT EXISTS credit_notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    credit_note_number VARCHAR(64) NOT NULL,
    invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
    reason TEXT NOT NULL,
    issued_date DATE NOT NULL DEFAULT CURRENT_DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_credit_notes_tenant_number UNIQUE(tenant_id, credit_note_number)
);

CREATE INDEX IF NOT EXISTS idx_credit_notes_tenant ON credit_notes(tenant_id);

-- Idempotency registry for payment webhooks
CREATE TABLE IF NOT EXISTS payment_webhook_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    gateway VARCHAR(32) NOT NULL CHECK (gateway IN ('razorpay', 'stripe', 'cashfree')),
    event_id VARCHAR(128) NOT NULL,
    event_type VARCHAR(64) NOT NULL,
    payload_hash VARCHAR(64) NOT NULL,
    payload JSONB NOT NULL,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_webhook_gateway_event UNIQUE(gateway, event_id)
);

CREATE INDEX IF NOT EXISTS idx_webhook_events_lookup ON payment_webhook_events(gateway, event_id);

-- --------------------------------------------------------------------
-- 16. CUSTOMER PORTALS & CONTRACT SIGNATURES
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS customer_portals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    work_order_id UUID NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    access_token_hash VARCHAR(255) NOT NULL UNIQUE,
    contract_title VARCHAR(255) NOT NULL,
    contract_html TEXT NOT NULL,
    contract_status VARCHAR(32) DEFAULT 'pending' CHECK (contract_status IN ('pending', 'signed', 'expired')),
    signed_at TIMESTAMPTZ,
    signer_name VARCHAR(255),
    signer_ip VARCHAR(45),
    signature_image_storage_path TEXT,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_customer_portals_token ON customer_portals(access_token_hash);
CREATE INDEX IF NOT EXISTS idx_customer_portals_order ON customer_portals(work_order_id);

-- --------------------------------------------------------------------
-- 17. CLOUD FILE STORAGE REGISTRY
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS file_storage_objects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    reference_type VARCHAR(32) NOT NULL CHECK (reference_type IN (
        'contract', 'deliverable_photo', 'deliverable_video', 'invoice_pdf', 'receipt_pdf', 'quotation_pdf', 'gear_receipt'
    )),
    reference_id UUID,
    file_name VARCHAR(255) NOT NULL,
    file_size_bytes BIGINT NOT NULL,
    mime_type VARCHAR(128) NOT NULL,
    storage_provider VARCHAR(32) DEFAULT 'cloudflare_r2' CHECK (storage_provider IN ('cloudflare_r2', 'aws_s3', 'supabase_storage')),
    storage_path TEXT NOT NULL UNIQUE,
    is_public BOOLEAN NOT NULL DEFAULT FALSE,
    uploaded_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_storage_tenant_id ON file_storage_objects(tenant_id);
CREATE INDEX IF NOT EXISTS idx_storage_reference ON file_storage_objects(reference_type, reference_id);

-- --------------------------------------------------------------------
-- 18. AUDIT LOGS (IMMUTABLE FORENSIC TRAIL)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    actor_email VARCHAR(255),
    action VARCHAR(64) NOT NULL,
    entity_type VARCHAR(64) NOT NULL,
    entity_id VARCHAR(64) NOT NULL,
    correlation_id VARCHAR(64),
    old_values JSONB,
    new_values JSONB,
    ip_address VARCHAR(45),
    user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant_time ON audit_logs(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);

-- --------------------------------------------------------------------
-- 19. AUTOMATED TIMESTAMP UPDATE TRIGGERS
-- --------------------------------------------------------------------
DO $$ BEGIN
  CREATE TRIGGER set_timestamp_organizations BEFORE UPDATE ON organizations FOR EACH ROW EXECUTE PROCEDURE trigger_set_timestamp();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER set_timestamp_organization_settings BEFORE UPDATE ON organization_settings FOR EACH ROW EXECUTE PROCEDURE trigger_set_timestamp();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER set_timestamp_subscriptions BEFORE UPDATE ON subscriptions FOR EACH ROW EXECUTE PROCEDURE trigger_set_timestamp();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER set_timestamp_users BEFORE UPDATE ON users FOR EACH ROW EXECUTE PROCEDURE trigger_set_timestamp();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER set_timestamp_memberships BEFORE UPDATE ON memberships FOR EACH ROW EXECUTE PROCEDURE trigger_set_timestamp();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER set_timestamp_customers BEFORE UPDATE ON customers FOR EACH ROW EXECUTE PROCEDURE trigger_set_timestamp();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER set_timestamp_enquiries BEFORE UPDATE ON enquiries FOR EACH ROW EXECUTE PROCEDURE trigger_set_timestamp();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER set_timestamp_quotations BEFORE UPDATE ON quotations FOR EACH ROW EXECUTE PROCEDURE trigger_set_timestamp();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER set_timestamp_work_orders BEFORE UPDATE ON work_orders FOR EACH ROW EXECUTE PROCEDURE trigger_set_timestamp();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER set_timestamp_work_order_events BEFORE UPDATE ON work_order_events FOR EACH ROW EXECUTE PROCEDURE trigger_set_timestamp();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER set_timestamp_work_order_deliverables BEFORE UPDATE ON work_order_deliverables FOR EACH ROW EXECUTE PROCEDURE trigger_set_timestamp();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER set_timestamp_equipment BEFORE UPDATE ON equipment FOR EACH ROW EXECUTE PROCEDURE trigger_set_timestamp();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER set_timestamp_invoices BEFORE UPDATE ON invoices FOR EACH ROW EXECUTE PROCEDURE trigger_set_timestamp();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER set_timestamp_customer_portals BEFORE UPDATE ON customer_portals FOR EACH ROW EXECUTE PROCEDURE trigger_set_timestamp();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- --------------------------------------------------------------------
-- 20. ROW LEVEL SECURITY (RLS) POLICIES & ENFORCEMENT
-- --------------------------------------------------------------------

-- Enable and Force RLS on all tenant-bound business tables
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;

ALTER TABLE organization_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_settings FORCE ROW LEVEL SECURITY;

ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions FORCE ROW LEVEL SECURITY;

ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships FORCE ROW LEVEL SECURITY;

ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions FORCE ROW LEVEL SECURITY;

ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers FORCE ROW LEVEL SECURITY;

ALTER TABLE enquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE enquiries FORCE ROW LEVEL SECURITY;

ALTER TABLE quotations ENABLE ROW LEVEL SECURITY;
ALTER TABLE quotations FORCE ROW LEVEL SECURITY;

ALTER TABLE quotation_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE quotation_items FORCE ROW LEVEL SECURITY;

ALTER TABLE work_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE work_orders FORCE ROW LEVEL SECURITY;

ALTER TABLE work_order_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE work_order_events FORCE ROW LEVEL SECURITY;

ALTER TABLE work_order_deliverables ENABLE ROW LEVEL SECURITY;
ALTER TABLE work_order_deliverables FORCE ROW LEVEL SECURITY;

ALTER TABLE equipment ENABLE ROW LEVEL SECURITY;
ALTER TABLE equipment FORCE ROW LEVEL SECURITY;

ALTER TABLE staff_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_assignments FORCE ROW LEVEL SECURITY;

ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices FORCE ROW LEVEL SECURITY;

ALTER TABLE invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_items FORCE ROW LEVEL SECURITY;

ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments FORCE ROW LEVEL SECURITY;

ALTER TABLE payment_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_allocations FORCE ROW LEVEL SECURITY;

ALTER TABLE ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_entries FORCE ROW LEVEL SECURITY;

ALTER TABLE refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE refunds FORCE ROW LEVEL SECURITY;

ALTER TABLE credit_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE credit_notes FORCE ROW LEVEL SECURITY;

ALTER TABLE payment_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_webhook_events FORCE ROW LEVEL SECURITY;

ALTER TABLE customer_portals ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_portals FORCE ROW LEVEL SECURITY;

ALTER TABLE file_storage_objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE file_storage_objects FORCE ROW LEVEL SECURITY;

ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;

-- ─── RLS Isolation Policies ───

-- 1. Organizations
DROP POLICY IF EXISTS tenant_isolation_organizations ON organizations;
CREATE POLICY tenant_isolation_organizations ON organizations
    FOR ALL
    USING (is_super_admin() OR id = current_tenant_id())
    WITH CHECK (is_super_admin() OR id = current_tenant_id());

-- 2. Organization Settings
DROP POLICY IF EXISTS tenant_isolation_org_settings ON organization_settings;
CREATE POLICY tenant_isolation_org_settings ON organization_settings
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

-- 3. Subscriptions
DROP POLICY IF EXISTS tenant_isolation_subscriptions ON subscriptions;
CREATE POLICY tenant_isolation_subscriptions ON subscriptions
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

-- 4. Memberships
DROP POLICY IF EXISTS tenant_isolation_memberships ON memberships;
CREATE POLICY tenant_isolation_memberships ON memberships
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

-- 5. Sessions
DROP POLICY IF EXISTS tenant_isolation_sessions ON sessions;
CREATE POLICY tenant_isolation_sessions ON sessions
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

-- 6. Customers Master
DROP POLICY IF EXISTS tenant_isolation_customers ON customers;
CREATE POLICY tenant_isolation_customers ON customers
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

-- 7. Enquiries
DROP POLICY IF EXISTS tenant_isolation_enquiries ON enquiries;
CREATE POLICY tenant_isolation_enquiries ON enquiries
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

-- 8. Quotations & Items
DROP POLICY IF EXISTS tenant_isolation_quotations ON quotations;
CREATE POLICY tenant_isolation_quotations ON quotations
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_quotation_items ON quotation_items;
CREATE POLICY tenant_isolation_quotation_items ON quotation_items
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

-- 9. Work Orders & Events & Deliverables
DROP POLICY IF EXISTS tenant_isolation_work_orders ON work_orders;
CREATE POLICY tenant_isolation_work_orders ON work_orders
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_work_order_events ON work_order_events;
CREATE POLICY tenant_isolation_work_order_events ON work_order_events
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_work_order_deliverables ON work_order_deliverables;
CREATE POLICY tenant_isolation_work_order_deliverables ON work_order_deliverables
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

-- 10. Equipment & Staff Assignments
DROP POLICY IF EXISTS tenant_isolation_equipment ON equipment;
CREATE POLICY tenant_isolation_equipment ON equipment
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_staff_assignments ON staff_assignments;
CREATE POLICY tenant_isolation_staff_assignments ON staff_assignments
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

-- 11. Invoices & Items
DROP POLICY IF EXISTS tenant_isolation_invoices ON invoices;
CREATE POLICY tenant_isolation_invoices ON invoices
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_invoice_items ON invoice_items;
CREATE POLICY tenant_isolation_invoice_items ON invoice_items
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

-- 12. Financials: Payments, Allocations, Ledger, Refunds, Credit Notes
DROP POLICY IF EXISTS tenant_isolation_payments ON payments;
CREATE POLICY tenant_isolation_payments ON payments
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_payment_allocations ON payment_allocations;
CREATE POLICY tenant_isolation_payment_allocations ON payment_allocations
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_ledger_entries ON ledger_entries;
CREATE POLICY tenant_isolation_ledger_entries ON ledger_entries
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_refunds ON refunds;
CREATE POLICY tenant_isolation_refunds ON refunds
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_credit_notes ON credit_notes;
CREATE POLICY tenant_isolation_credit_notes ON credit_notes
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_webhook_events ON payment_webhook_events;
CREATE POLICY tenant_isolation_webhook_events ON payment_webhook_events
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

-- 13. Customer Portals, Files & Audit Logs
DROP POLICY IF EXISTS tenant_isolation_customer_portals ON customer_portals;
CREATE POLICY tenant_isolation_customer_portals ON customer_portals
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_file_storage ON file_storage_objects;
CREATE POLICY tenant_isolation_file_storage ON file_storage_objects
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_audit_logs ON audit_logs;
CREATE POLICY tenant_isolation_audit_logs ON audit_logs
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

-- --------------------------------------------------------------------
-- 21. ROLE PRIVILEGES & SECURITY LOCKDOWNS
-- --------------------------------------------------------------------

-- Authenticator role: Can connect and assume app_user or app_service_role
GRANT USAGE ON SCHEMA public TO app_authenticator;

-- App User role: Normal operational tenant access
GRANT USAGE ON SCHEMA public TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_user;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_user;

-- Explicitly revoke access to platform-level tables from normal tenant users
REVOKE ALL ON platform_users FROM app_user;
REVOKE ALL ON subscription_plans FROM app_user;
REVOKE ALL ON password_credentials FROM app_user;

-- Explicitly ban app_user from schema alteration or table creation
REVOKE CREATE ON SCHEMA public FROM app_user;

-- App Service Role: Superuser maintenance / migration execution role
GRANT USAGE ON SCHEMA public TO app_service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO app_service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO app_service_role;

-- --------------------------------------------------------------------
-- 22. FINANCIAL IMMUTABILITY TRIGGERS
-- --------------------------------------------------------------------

-- Ledger Entries: Append-only immutability
CREATE OR REPLACE FUNCTION enforce_financial_immutability()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'CRITICAL SECURITY VIOLATION: Financial records in % are immutable. Mutations are forbidden. Use credit notes, reversals, or adjustments instead.', TG_TABLE_NAME;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DO $$ BEGIN
  CREATE TRIGGER trg_prevent_ledger_mutation
      BEFORE UPDATE OR DELETE ON ledger_entries
      FOR EACH ROW EXECUTE PROCEDURE enforce_financial_immutability();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER trg_prevent_credit_note_mutation
      BEFORE UPDATE OR DELETE ON credit_notes
      FOR EACH ROW EXECUTE PROCEDURE enforce_financial_immutability();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Payments: Completed transactions cannot be deleted or mutated
CREATE OR REPLACE FUNCTION enforce_payment_immutability()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD.status = 'success' THEN
        RAISE EXCEPTION 'CRITICAL SECURITY VIOLATION: Completed payments cannot be deleted or modified. Use a refund transaction instead.';
    END IF;
    RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DO $$ BEGIN
  CREATE TRIGGER trg_prevent_payment_delete_or_edit
      BEFORE UPDATE OR DELETE ON payments
      FOR EACH ROW EXECUTE PROCEDURE enforce_payment_immutability();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- --------------------------------------------------------------------
-- 23. CROSS-TENANT INTEGRITY ENFORCEMENT
-- --------------------------------------------------------------------

-- Function to verify that related foreign entities belong to the same tenant
CREATE OR REPLACE FUNCTION enforce_cross_tenant_fk_integrity()
RETURNS TRIGGER AS $$
DECLARE
    target_tenant UUID;
BEGIN
    -- For Work Orders, check customer tenant
    IF TG_TABLE_NAME = 'work_orders' AND NEW.customer_id IS NOT NULL THEN
        SELECT tenant_id INTO target_tenant FROM customers WHERE id = NEW.customer_id;
        IF target_tenant IS NOT NULL AND target_tenant <> NEW.tenant_id THEN
            RAISE EXCEPTION 'CROSS-TENANT VIOLATION: Customer % belongs to tenant %, but work order belongs to tenant %', NEW.customer_id, target_tenant, NEW.tenant_id;
        END IF;
    END IF;

    -- For Invoices, check customer tenant
    IF TG_TABLE_NAME = 'invoices' AND NEW.customer_id IS NOT NULL THEN
        SELECT tenant_id INTO target_tenant FROM customers WHERE id = NEW.customer_id;
        IF target_tenant IS NOT NULL AND target_tenant <> NEW.tenant_id THEN
            RAISE EXCEPTION 'CROSS-TENANT VIOLATION: Customer % belongs to tenant %, but invoice belongs to tenant %', NEW.customer_id, target_tenant, NEW.tenant_id;
        END IF;
    END IF;

    -- For Payments, check customer tenant
    IF TG_TABLE_NAME = 'payments' AND NEW.customer_id IS NOT NULL THEN
        SELECT tenant_id INTO target_tenant FROM customers WHERE id = NEW.customer_id;
        IF target_tenant IS NOT NULL AND target_tenant <> NEW.tenant_id THEN
            RAISE EXCEPTION 'CROSS-TENANT VIOLATION: Customer % belongs to tenant %, but payment belongs to tenant %', NEW.customer_id, target_tenant, NEW.tenant_id;
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$ BEGIN
  CREATE TRIGGER trg_fk_tenant_check_work_orders
      BEFORE INSERT OR UPDATE ON work_orders
      FOR EACH ROW EXECUTE PROCEDURE enforce_cross_tenant_fk_integrity();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER trg_fk_tenant_check_invoices
      BEFORE INSERT OR UPDATE ON invoices
      FOR EACH ROW EXECUTE PROCEDURE enforce_cross_tenant_fk_integrity();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER trg_fk_tenant_check_payments
      BEFORE INSERT OR UPDATE ON payments
      FOR EACH ROW EXECUTE PROCEDURE enforce_cross_tenant_fk_integrity();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ====================================================================
-- END OF MIGRATION 00009_phase2a_multitenant_core.sql
-- ====================================================================
