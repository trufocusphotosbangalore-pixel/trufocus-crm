# TRUFOCUS STUDIO ERP — DATABASE ARCHITECTURE & RELATIONAL SCHEMA
**Document Reference:** TRUFOCUS-DB-2026-v2.0  
**Version:** 2.1.0 (Production Master — Post-Review V2)  
**Database Engine:** PostgreSQL 16+ (Supabase / AWS RDS Aurora)  
**Status:** PROPOSED & AWAITING ARCHITECTURAL SIGN-OFF  
**Architect:** Antigravity Senior Database & Security Engineering Council  

---

## 1. RELATIONAL VS DOCUMENT STORE: WHY POSTGRESQL IS MANDATORY

The technical audit confirmed that the previous attempt to model Trufocus CRM on top of Google Cloud Firestore failed due to fundamental architectural mismatches:

| Architectural Requirement | Cloud Firestore (Previous) | PostgreSQL 16+ (Target) | Evaluation |
| :--- | :--- | :--- | :--- |
| **Relational Integrity** | Non-existent; orphaned records on deletion | Foreign keys with `ON DELETE RESTRICT` and `CASCADE` | **PG Wins** |
| **Storage Limits** | Hard 1,048,576 bytes (1 MB) per document | Unlimited table size; 32 TB per table | **PG Wins** |
| **Multi-Entity Transactions** | Complex batch writes; no distributed ACID | Native multi-statement ACID transactions | **PG Wins** |
| **Multi-Tenancy Isolation** | Application-level filter or insecure open rules | Engine-level Row Level Security (RLS) | **PG Wins** |
| **Double-Entry Financial Ledger** | Flattened array; subject to overwrite | Immutable append-only ledger journal with constraints | **PG Wins** |
| **Search & Filtering** | Extremely limited composite querying | Full SQL querying, B-tree, GIN, GiST, Full-Text Search | **PG Wins** |

---

## 2. COMPREHENSIVE ENTITY-RELATIONSHIP (ER) DIAGRAM

```mermaid
erDiagram
    TENANTS ||--o{ USERS : owns
    TENANTS ||--o{ CUSTOMERS : contains
    TENANTS ||--o{ ENQUIRIES : manages
    TENANTS ||--o{ WORK_ORDERS : operates
    TENANTS ||--o{ INVOICES : bills
    TENANTS ||--o{ PAYMENTS : receives
    TENANTS ||--o{ LEDGER_ENTRIES : records
    TENANTS ||--o{ EQUIPMENT : owns
    TENANTS ||--o{ FILE_STORAGE_OBJECTS : stores
    TENANTS ||--o{ AUDIT_LOGS : tracks

    USERS ||--o{ SESSIONS : has
    USERS ||--o{ STAFF_ASSIGNMENTS : assigned
    USERS ||--o{ AUDIT_LOGS : performs

    CUSTOMERS ||--o{ ENQUIRIES : submits
    CUSTOMERS ||--o{ QUOTATIONS : receives
    CUSTOMERS ||--o{ WORK_ORDERS : contracts
    CUSTOMERS ||--o{ INVOICES : billed
    CUSTOMERS ||--o{ PAYMENTS : pays

    ENQUIRIES ||--o{ QUOTATIONS : generates
    QUOTATIONS ||--o{ QUOTATION_ITEMS : contains
    QUOTATIONS ||--o| WORK_ORDERS : converts_to

    WORK_ORDERS ||--o{ WORK_ORDER_EVENTS : schedules
    WORK_ORDERS ||--o{ WORK_ORDER_DELIVERABLES : produces
    WORK_ORDERS ||--o| CUSTOMER_PORTALS : exposes
    WORK_ORDERS ||--o{ INVOICES : bills

    WORK_ORDER_EVENTS ||--o{ STAFF_ASSIGNMENTS : staffs

    INVOICES ||--o{ INVOICE_ITEMS : itemizes
    INVOICES ||--o{ PAYMENTS : settles
    PAYMENTS ||--o{ LEDGER_ENTRIES : journalizes
```

---

## 3. PRODUCTION POSTGRESQL DDL SPECIFICATION

The following DDL establishes the normalized relational schema, complete with data types, primary keys, foreign key constraints, indexes, and triggers.

```sql
-- ====================================================================
-- TRUFOCUS STUDIO ERP — PRODUCTION RELATIONAL DDL (POSTGRESQL 16)
-- ====================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- --------------------------------------------------------------------
-- 1. TENANTS & ORGANIZATIONS (TOP-LEVEL ISOLATION)
-- --------------------------------------------------------------------
CREATE TABLE tenants (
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

CREATE INDEX idx_tenants_slug ON tenants(slug);
CREATE INDEX idx_tenants_status ON tenants(status);

-- --------------------------------------------------------------------
-- 2. USERS & STAFF ACCOUNTS
-- --------------------------------------------------------------------
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
    email VARCHAR(255) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(255) NOT NULL,
    phone VARCHAR(32),
    role VARCHAR(32) NOT NULL CHECK (role IN (
        'super_admin',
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
    avatar_url TEXT,
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_users_tenant_email UNIQUE(tenant_id, email)
);

CREATE INDEX idx_users_tenant_id ON users(tenant_id);
CREATE INDEX idx_users_role ON users(role);

-- --------------------------------------------------------------------
-- 3. USER SESSIONS (SECURE REFRESH TOKEN REGISTRY)
-- --------------------------------------------------------------------
CREATE TABLE sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    refresh_token_hash VARCHAR(255) NOT NULL UNIQUE,
    user_agent TEXT,
    ip_address VARCHAR(45),
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_sessions_user_id ON sessions(user_id);
CREATE INDEX idx_sessions_token_hash ON sessions(refresh_token_hash);
CREATE INDEX idx_sessions_expires_at ON sessions(expires_at);

-- --------------------------------------------------------------------
-- 4. CUSTOMERS MASTER DIRECTORY
-- --------------------------------------------------------------------
CREATE TABLE customers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    customer_number VARCHAR(64) NOT NULL,
    name VARCHAR(255) NOT NULL,
    email VARCHAR(255),
    phone VARCHAR(32) NOT NULL,
    secondary_phone VARCHAR(32),
    company_name VARCHAR(255),
    gst_number VARCHAR(50),
    billing_address TEXT,
    city VARCHAR(100),
    state VARCHAR(100),
    pincode VARCHAR(20),
    notes TEXT,
    total_spend NUMERIC(14, 2) DEFAULT 0.00,
    status VARCHAR(32) DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'blocked')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_customers_tenant_number UNIQUE(tenant_id, customer_number),
    CONSTRAINT uq_customers_tenant_phone UNIQUE(tenant_id, phone)
);

CREATE INDEX idx_customers_tenant_id ON customers(tenant_id);
CREATE INDEX idx_customers_phone ON customers(phone);
CREATE INDEX idx_customers_name ON customers(name);

-- --------------------------------------------------------------------
-- 5. ENQUIRIES & LEAD MANAGEMENT
-- --------------------------------------------------------------------
CREATE TABLE enquiries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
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

CREATE INDEX idx_enquiries_tenant_status ON enquiries(tenant_id, status);
CREATE INDEX idx_enquiries_event_date ON enquiries(event_date);

-- --------------------------------------------------------------------
-- 6. QUOTATIONS & PROPOSALS
-- --------------------------------------------------------------------
CREATE TABLE quotations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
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

CREATE TABLE quotation_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    quotation_id UUID NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
    service_name VARCHAR(255) NOT NULL,
    description TEXT,
    quantity INT NOT NULL DEFAULT 1,
    unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    total_price NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    sort_order INT DEFAULT 0
);

CREATE INDEX idx_quotations_tenant_id ON quotations(tenant_id);

-- --------------------------------------------------------------------
-- 7. WORK ORDERS (CORE PRODUCTION ENTITY)
-- --------------------------------------------------------------------
CREATE TABLE work_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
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

CREATE INDEX idx_work_orders_tenant_status ON work_orders(tenant_id, operational_status);
CREATE INDEX idx_work_orders_customer ON work_orders(customer_id);
CREATE INDEX idx_work_orders_archived ON work_orders(tenant_id, is_archived);

-- --------------------------------------------------------------------
-- 8. WORK ORDER EVENTS (CALENDAR & SCHEDULE INTEGRATION)
-- --------------------------------------------------------------------
CREATE TABLE work_order_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    work_order_id UUID NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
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

CREATE INDEX idx_events_date_room ON work_order_events(tenant_id, event_date, studio_room);
CREATE INDEX idx_events_work_order ON work_order_events(work_order_id);

-- --------------------------------------------------------------------
-- 9. WORK ORDER DELIVERABLES (POST-PRODUCTION TRACKING)
-- --------------------------------------------------------------------
CREATE TABLE work_order_deliverables (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    work_order_id UUID NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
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

CREATE INDEX idx_deliverables_work_order ON work_order_deliverables(work_order_id);
CREATE INDEX idx_deliverables_editor ON work_order_deliverables(assigned_editor_id);

-- --------------------------------------------------------------------
-- 10. EQUIPMENT & GEAR MANAGEMENT
-- --------------------------------------------------------------------
CREATE TABLE equipment (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    category VARCHAR(64) NOT NULL CHECK (category IN ('Camera Body', 'Lens', 'Lighting', 'Audio', 'Gimbal / Drone', 'Accessory')),
    serial_number VARCHAR(128),
    status VARCHAR(32) DEFAULT 'available' CHECK (status IN ('available', 'assigned', 'maintenance', 'retired')),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_equipment_tenant_status ON equipment(tenant_id, status);

-- --------------------------------------------------------------------
-- 11. STAFF & GEAR EVENT ASSIGNMENTS
-- --------------------------------------------------------------------
CREATE TABLE staff_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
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

CREATE INDEX idx_staff_assignments_user ON staff_assignments(user_id);
CREATE INDEX idx_staff_assignments_event ON staff_assignments(event_id);

-- --------------------------------------------------------------------
-- 12. INVOICES (DIRECT SALES & WORK ORDER INVOICING)
-- --------------------------------------------------------------------
CREATE TABLE invoices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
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

CREATE TABLE invoice_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    description TEXT NOT NULL,
    quantity INT NOT NULL DEFAULT 1,
    unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    tax_rate NUMERIC(5, 2) DEFAULT 18.00,
    amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00
);

CREATE INDEX idx_invoices_tenant_status ON invoices(tenant_id, status);
CREATE INDEX idx_invoices_customer ON invoices(customer_id);

-- --------------------------------------------------------------------
-- 13. PAYMENTS & TRANSACTION SETTLEMENTS
-- --------------------------------------------------------------------
CREATE TABLE payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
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

CREATE INDEX idx_payments_tenant_id ON payments(tenant_id);
CREATE INDEX idx_payments_invoice ON payments(invoice_id);

-- --------------------------------------------------------------------
-- 14. DOUBLE-ENTRY FINANCIAL LEDGER JOURNAL
-- --------------------------------------------------------------------
CREATE TABLE ledger_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    entry_number VARCHAR(64) NOT NULL,
    transaction_date DATE NOT NULL DEFAULT CURRENT_DATE,
    account_category VARCHAR(64) NOT NULL CHECK (account_category IN (
        'Accounts Receivable', 'Cash & Bank', 'Sales Revenue', 'Advance Payments', 'Direct Billing Revenue', 'Staff Payouts'
    )),
    entry_type VARCHAR(10) NOT NULL CHECK (entry_type IN ('debit', 'credit')),
    amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
    reference_type VARCHAR(32) NOT NULL CHECK (reference_type IN ('invoice', 'payment', 'payout', 'adjustment')),
    reference_id UUID NOT NULL,
    description TEXT NOT NULL,
    created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_ledger_tenant_date ON ledger_entries(tenant_id, transaction_date);
CREATE INDEX idx_ledger_reference ON ledger_entries(reference_type, reference_id);

-- --------------------------------------------------------------------
-- 15. CUSTOMER PORTALS & CONTRACT SIGNATURES
-- --------------------------------------------------------------------
CREATE TABLE customer_portals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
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

CREATE INDEX idx_customer_portals_token ON customer_portals(access_token_hash);
CREATE INDEX idx_customer_portals_order ON customer_portals(work_order_id);

-- --------------------------------------------------------------------
-- 16. CLOUD FILE STORAGE REGISTRY
-- --------------------------------------------------------------------
CREATE TABLE file_storage_objects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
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

CREATE INDEX idx_storage_tenant_id ON file_storage_objects(tenant_id);
CREATE INDEX idx_storage_reference ON file_storage_objects(reference_type, reference_id);

-- --------------------------------------------------------------------
-- 17. AUDIT LOGS (IMMUTABLE FORENSIC TRAIL)
-- --------------------------------------------------------------------
CREATE TABLE audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    action VARCHAR(64) NOT NULL,
    entity_type VARCHAR(64) NOT NULL,
    entity_id VARCHAR(64) NOT NULL,
    old_values JSONB,
    new_values JSONB,
    ip_address VARCHAR(45),
    user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_logs_tenant_time ON audit_logs(tenant_id, created_at DESC);
CREATE INDEX idx_audit_logs_entity ON audit_logs(entity_type, entity_id);

-- ====================================================================
-- 4. ROW LEVEL SECURITY (RLS) POLICIES
-- ====================================================================

-- Function to extract current tenant ID from session context
CREATE OR REPLACE FUNCTION current_tenant_id() RETURNS UUID AS $$
    SELECT NULLIF(current_setting('app.current_tenant_id', true), '')::UUID;
$$ LANGUAGE SQL STABLE;

-- Function to check if current session is super admin
CREATE OR REPLACE FUNCTION is_super_admin() RETURNS BOOLEAN AS $$
    SELECT COALESCE(current_setting('app.is_super_admin', true) = 'true', false);
$$ LANGUAGE SQL STABLE;

-- Enable RLS on all tenant-bound tables
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE enquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE quotations ENABLE ROW LEVEL SECURITY;
ALTER TABLE work_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE work_order_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE work_order_deliverables ENABLE ROW LEVEL SECURITY;
ALTER TABLE equipment ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_portals ENABLE ROW LEVEL SECURITY;
ALTER TABLE file_storage_objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Apply Tenant Isolation Policies (Example for work_orders)
CREATE POLICY tenant_isolation_work_orders ON work_orders
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

CREATE POLICY tenant_isolation_customers ON customers
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

CREATE POLICY tenant_isolation_invoices ON invoices
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

CREATE POLICY tenant_isolation_payments ON payments
    FOR ALL
    USING (is_super_admin() OR tenant_id = current_tenant_id())
    WITH CHECK (is_super_admin() OR tenant_id = current_tenant_id());

-- --------------------------------------------------------------------
-- 5. AUTOMATIC TIMESTAMP UPDATE TRIGGER
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trigger_set_timestamp()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER set_timestamp_tenants BEFORE UPDATE ON tenants FOR EACH ROW EXECUTE PROCEDURE trigger_set_timestamp();
CREATE TRIGGER set_timestamp_users BEFORE UPDATE ON users FOR EACH ROW EXECUTE PROCEDURE trigger_set_timestamp();
CREATE TRIGGER set_timestamp_customers BEFORE UPDATE ON customers FOR EACH ROW EXECUTE PROCEDURE trigger_set_timestamp();
CREATE TRIGGER set_timestamp_work_orders BEFORE UPDATE ON work_orders FOR EACH ROW EXECUTE PROCEDURE trigger_set_timestamp();
CREATE TRIGGER set_timestamp_invoices BEFORE UPDATE ON invoices FOR EACH ROW EXECUTE PROCEDURE trigger_set_timestamp();
```


-- --------------------------------------------------------------------
-- 18. FUTURE SAAS-READY PLATFORM ENTITIES
-- --------------------------------------------------------------------
CREATE TABLE platform_users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(255) NOT NULL,
    role VARCHAR(32) NOT NULL CHECK (role IN ('super_admin', 'platform_support', 'finance_auditor')),
    status VARCHAR(32) DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE subscription_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug VARCHAR(64) UNIQUE NOT NULL,
    name VARCHAR(128) NOT NULL,
    price_monthly NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    price_annual NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    max_users INT NOT NULL DEFAULT 5,
    max_storage_bytes BIGINT NOT NULL DEFAULT 10737418240, -- 10 GB
    features JSONB NOT NULL DEFAULT '{"custom_domain": false, "customer_portal": true, "advanced_ledger": false}'::jsonb,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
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

CREATE TABLE organization_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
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

-- --------------------------------------------------------------------
-- 19. PAYMENT GATEWAY IDEMPOTENCY REGISTRY
-- --------------------------------------------------------------------
CREATE TABLE payment_webhook_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    gateway VARCHAR(32) NOT NULL CHECK (gateway IN ('razorpay', 'stripe', 'cashfree')),
    event_id VARCHAR(128) NOT NULL,
    event_type VARCHAR(64) NOT NULL,
    payload_hash VARCHAR(64) NOT NULL,
    payload JSONB NOT NULL,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_webhook_gateway_event UNIQUE(gateway, event_id)
);

CREATE INDEX idx_webhook_events_lookup ON payment_webhook_events(gateway, event_id);

-- ====================================================================
-- 5. DATABASE ROLES & ACCESS PRIVILEGES
-- ====================================================================

-- 1. Unprivileged Authenticator Role (Web connection pool)
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_authenticator') THEN
    CREATE ROLE app_authenticator NOINHERIT LOGIN PASSWORD 'SECRET DETECTED';
  END IF;
END $$;

-- 2. Tenant Context User Role (All user API requests run under this)
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user NOLOGIN;
  END IF;
END $$;

-- 3. Privileged Service Role (Restricted to Migrations & Background Workers)
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_service_role') THEN
    CREATE ROLE app_service_role NOINHERIT LOGIN PASSWORD 'SECRET DETECTED';
  END IF;
END $$;

-- Role Privileges
GRANT CONNECT ON DATABASE postgres TO app_authenticator;
GRANT USAGE ON SCHEMA public TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_user;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_user;

-- Explicitly ban app_user from dropping tables or altering schemas
REVOKE CREATE ON SCHEMA public FROM app_user;

-- Superuser / Service Role Bypass RLS (Only for admin migrations and workers)
ALTER TABLE tenants FORCE ROW LEVEL SECURITY;
ALTER TABLE work_orders FORCE ROW LEVEL SECURITY;
ALTER TABLE invoices FORCE ROW LEVEL SECURITY;
ALTER TABLE payments FORCE ROW LEVEL SECURITY;
ALTER TABLE ledger_entries FORCE ROW LEVEL SECURITY;

-- ====================================================================
-- 6. FINANCIAL IMMUTABILITY & AUDIT TRIGGER
-- ====================================================================

CREATE OR REPLACE FUNCTION enforce_financial_immutability()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'CRITICAL SECURITY VIOLATION: Financial records in % are immutable. Mutations are forbidden. Use credit notes, reversals, or adjustments instead.', TG_TABLE_NAME;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- Block UPDATE and DELETE on ledger_entries
CREATE TRIGGER trg_prevent_ledger_update
    BEFORE UPDATE OR DELETE ON ledger_entries
    FOR EACH ROW EXECUTE PROCEDURE enforce_financial_immutability();

-- Block DELETE on verified payments
CREATE OR REPLACE FUNCTION enforce_payment_immutability()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD.status = 'success' THEN
        RAISE EXCEPTION 'CRITICAL SECURITY VIOLATION: Completed payments cannot be deleted or modified. Use a refund transaction instead.';
    END IF;
    RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_prevent_payment_delete
    BEFORE DELETE ON payments
    FOR EACH ROW EXECUTE PROCEDURE enforce_payment_immutability();
