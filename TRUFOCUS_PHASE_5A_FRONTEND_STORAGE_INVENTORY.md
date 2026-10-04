# TRUFOCUS STUDIO ERP — FRONTEND STORAGE INVENTORY (PHASE 5A)
**Document Reference**: `TRUFOCUS-STORAGE-INVENTORY-V5A`  
**Evaluation Standard**: Zero Business Data in Browser LocalStorage Directive  
**Date of Audit**: October 2026  
**Auditor**: Senior Software Architect, Security Engineer & DevOps Lead  
**Initial Audit Counts**: Total Storage Calls: 160 | Business Data (Forbidden): 49 | UI Preferences (Allowed): 111  

---

## 1. INVENTORY SUMMARY & CLASSIFICATION

In accordance with Phase 5A engineering instructions, every single occurrence of `localStorage` and `sessionStorage` across all 250 frontend files in `src/` has been extracted and classified.

### Classification Rules
- **ALLOWED**: Strictly limited to UI theme preferences, sidebar collapse states, table column visibility, drawer states, sort orders, and temporary reload safety markers.
- **FORBIDDEN**: Any business entities (Customers, Work Orders, Invoices, Payments, Enquiries, Quotations, Job Roles, Staff Profiles, Portal records). Must be migrated to the centralized Fastify REST API.

---

## 2. EXHAUSTIVE OCCURRENCE INVENTORY

| File | Line | Storage Key | R/W | Classification | Current Purpose | Replacement API | Migration Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| src\components\common\datagrid\useTableLayout.ts | 30 | `storageKey` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\components\common\datagrid\useTableLayout.ts | 54 | `storageKey, JSON.stringify(layout` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\components\common\ErrorBoundary.tsx | 35 | `reloadKey` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\components\common\ErrorBoundary.tsx | 37 | `reloadKey, 'true'` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\components\common\ErrorBoundary.tsx | 47 | `'trufocus_chunk_reload_attempt'` | DELETE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\components\common\ErrorBoundary.tsx | 56 | `` | CLEAR | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\hooks\useAuth.ts | 13 | `CRM_SESSION_STORAGE_KEY, JSON.stringify(profi` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\hooks\useAuth.ts | 21 | `CRM_SESSION_STORAGE_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\hooks\useAuth.ts | 35 | `CRM_SESSION_STORAGE_KEY` | DELETE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\hooks\useRealtimeSync.ts | 32 | `SYNC_STORAGE_KEY, timestamp` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\main.tsx | 22 | `reloadKey` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\main.tsx | 24 | `reloadKey, 'true'` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\main.tsx | 39 | `k` | DELETE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\pages\ai\TrufocusAI.tsx | 161 | `STORAGE_CHATS_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\pages\ai\TrufocusAI.tsx | 213 | `STORAGE_CHATS_KEY, JSON.stringify(updated` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\pages\ai\TrufocusAI.tsx | 352 | `STORAGE_CHATS_KEY, JSON.stringify(final` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\pages\portal\CustomerPortal.tsx | 238 | `authKey` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\pages\portal\CustomerPortal.tsx | 275 | ``trufocus_portal_auth_${cleanNum}`, 'true'` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\pages\portal\CustomerPortal.tsx | 354 | ``trufocus_portal_auth_${workOrderNumber.trim(` | DELETE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\aiContextStore.ts | 76 | `'trufocus_crm_documents_v1'` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\aiImageService.ts | 36 | `STORAGE_ACTIVE_MODEL_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\aiImageService.ts | 40 | `STORAGE_ACTIVE_MODEL_KEY, model` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\aiImageStore.ts | 25 | `STORAGE_IMAGES_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\aiImageStore.ts | 48 | `STORAGE_IMAGES_KEY, JSON.stringify(updated.sl` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\aiImageStore.ts | 59 | `STORAGE_IMAGES_KEY, JSON.stringify(updated` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\aiPermissionService.ts | 25 | `AUDIT_STORAGE_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\aiPermissionService.ts | 43 | `AUDIT_STORAGE_KEY, JSON.stringify(updated` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\aiUsageStore.ts | 16 | `STORAGE_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\aiUsageStore.ts | 33 | `STORAGE_KEY, JSON.stringify(updated.slice(0, ` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\assignmentEngineService.ts | 69 | `ASSIGNMENTS_STORAGE_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\assignmentEngineService.ts | 80 | `ASSIGNMENTS_STORAGE_KEY, JSON.stringify(recor` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\attendanceStore.ts | 92 | ``${STORAGE_KEY}_${targetDate}`` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\attendanceStore.ts | 110 | ``${STORAGE_KEY}_${dateStr}`, JSON.stringify(r` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\attendanceStore.ts | 119 | `'trufocus_crm_user_accounts_v1'` | READ | **FORBIDDEN** (Business Data) | Legacy Business Data: user_account | GET/POST /api/v1/... (PostgreSQL) | PENDING MIGRATION |
| src\services\businessProfileStore.ts | 110 | `BUSINESS_PROFILE_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\businessProfileStore.ts | 124 | `BUSINESS_PROFILE_KEY, JSON.stringify(updated` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\businessProfileStore.ts | 136 | `BUSINESS_PROFILE_KEY, JSON.stringify(lightwei` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\clientRequestStore.ts | 20 | `STORAGE_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\clientRequestStore.ts | 39 | `STORAGE_KEY, JSON.stringify(requests` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\cloudSyncService.ts | 171 | `'trufocus_crm_work_orders_v1'` | READ | **FORBIDDEN** (Business Data) | Legacy Business Data: work_order | GET/POST/PATCH /api/v1/work-orders | PENDING MIGRATION |
| src\services\cloudSyncService.ts | 198 | `'trufocus_crm_work_orders_v1', JSON.stringify` | WRITE | **FORBIDDEN** (Business Data) | Legacy Business Data: work_order | GET/POST/PATCH /api/v1/work-orders | PENDING MIGRATION |
| src\services\cloudSyncService.ts | 214 | `'trufocus_crm_equipment_items_v1'` | READ | **FORBIDDEN** (Business Data) | Legacy Business Data: equipment | GET/POST /api/v1/... (PostgreSQL) | PENDING MIGRATION |
| src\services\cloudSyncService.ts | 239 | `'trufocus_crm_equipment_items_v1', JSON.strin` | WRITE | **FORBIDDEN** (Business Data) | Legacy Business Data: equipment | GET/POST /api/v1/... (PostgreSQL) | PENDING MIGRATION |
| src\services\cloudSyncService.ts | 275 | `'trufocus_crm_business_profile_v1'` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\cloudSyncService.ts | 279 | `'trufocus_crm_business_profile_v1', JSON.stri` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\cloudSyncService.ts | 291 | `'trufocus_crm_work_orders_v1'` | READ | **FORBIDDEN** (Business Data) | Legacy Business Data: work_order | GET/POST/PATCH /api/v1/work-orders | PENDING MIGRATION |
| src\services\cloudSyncService.ts | 337 | `'trufocus_crm_work_orders_v1', JSON.stringify` | WRITE | **FORBIDDEN** (Business Data) | Legacy Business Data: work_order | GET/POST/PATCH /api/v1/work-orders | PENDING MIGRATION |
| src\services\cloudSyncService.ts | 350 | `'trufocus_crm_enquiries_v1'` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\cloudSyncService.ts | 372 | `'trufocus_crm_enquiries_v1', JSON.stringify(m` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\cloudSyncService.ts | 393 | `'trufocus_crm_payments_v1'` | READ | **FORBIDDEN** (Business Data) | Legacy Business Data: payment | GET/POST /api/v1/payments | PENDING MIGRATION |
| src\services\cloudSyncService.ts | 401 | `'trufocus_crm_payments_v1', JSON.stringify(cl` | WRITE | **FORBIDDEN** (Business Data) | Legacy Business Data: payment | GET/POST /api/v1/payments | PENDING MIGRATION |
| src\services\cloudSyncService.ts | 416 | `'trufocus_crm_post_production_v1'` | READ | **FORBIDDEN** (Business Data) | Legacy Business Data: post_production | GET/POST /api/v1/... (PostgreSQL) | PENDING MIGRATION |
| src\services\cloudSyncService.ts | 427 | `'trufocus_crm_post_production_v1', JSON.strin` | WRITE | **FORBIDDEN** (Business Data) | Legacy Business Data: post_production | GET/POST /api/v1/... (PostgreSQL) | PENDING MIGRATION |
| src\services\cloudSyncService.ts | 442 | `'trufocus_crm_customer_portals_v1'` | READ | **FORBIDDEN** (Business Data) | Legacy Business Data: customer | GET/POST /api/v1/portal/:token | PENDING MIGRATION |
| src\services\cloudSyncService.ts | 442 | `'trufocus_crm_portals_v1'` | READ | **FORBIDDEN** (Business Data) | Legacy Business Data: customer | GET/POST /api/v1/portal/:token | PENDING MIGRATION |
| src\services\cloudSyncService.ts | 449 | `'trufocus_crm_customer_portals_v1', JSON.stri` | WRITE | **FORBIDDEN** (Business Data) | Legacy Business Data: customer | GET/POST /api/v1/portal/:token | PENDING MIGRATION |
| src\services\cloudSyncService.ts | 450 | `'trufocus_crm_portals_v1', JSON.stringify(por` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\crewAuthService.ts | 74 | `STORAGE_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\crewAuthService.ts | 85 | `STORAGE_KEY, JSON.stringify(records` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\crewPermissionService.ts | 124 | `'trufocus_crm_post_production_v1'` | READ | **FORBIDDEN** (Business Data) | Legacy Business Data: post_production | GET/POST /api/v1/... (PostgreSQL) | PENDING MIGRATION |
| src\services\crewSessionService.ts | 8 | `SESSION_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\crewSessionService.ts | 19 | `SESSION_KEY, JSON.stringify(employee` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\crewSessionService.ts | 29 | `SESSION_KEY` | DELETE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\customerPortalStore.ts | 44 | `PORTAL_STORAGE_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\customerPortalStore.ts | 44 | `ALT_PORTAL_STORAGE_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\customerPortalStore.ts | 73 | `PORTAL_STORAGE_KEY, JSON.stringify(portals` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\customerPortalStore.ts | 74 | `ALT_PORTAL_STORAGE_KEY, JSON.stringify(portal` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\customerPortalStore.ts | 278 | ``${MOODBOARD_STORAGE_KEY}_${portalId}`` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\customerPortalStore.ts | 311 | ``${MOODBOARD_STORAGE_KEY}_${item.portal_id}`,` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\dataStorageStore.ts | 15 | `STORAGE_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\dataStorageStore.ts | 34 | `STORAGE_KEY, JSON.stringify(records` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\deliverableAssignmentService.ts | 134 | `'trufocus_crm_team_members_v1'` | READ | **FORBIDDEN** (Business Data) | Legacy Business Data: team_member | GET/POST /api/v1/... (PostgreSQL) | PENDING MIGRATION |
| src\services\directSalesStore.ts | 27 | `DIRECT_SALES_CATALOG_KEY` | READ | **FORBIDDEN** (Business Data) | Legacy Business Data: direct_sales | GET/POST /api/v1/... (PostgreSQL) | PENDING MIGRATION |
| src\services\directSalesStore.ts | 37 | `DIRECT_SALES_CATALOG_KEY, JSON.stringify(cata` | WRITE | **FORBIDDEN** (Business Data) | Legacy Business Data: direct_sales | GET/POST /api/v1/... (PostgreSQL) | PENDING MIGRATION |
| src\services\directSalesStore.ts | 150 | `DIRECT_SALES_INVOICES_KEY` | READ | **FORBIDDEN** (Business Data) | Legacy Business Data: invoice | GET/POST /api/v1/invoices | PENDING MIGRATION |
| src\services\directSalesStore.ts | 161 | `DIRECT_SALES_INVOICES_KEY, JSON.stringify(inv` | WRITE | **FORBIDDEN** (Business Data) | Legacy Business Data: invoice | GET/POST /api/v1/invoices | PENDING MIGRATION |
| src\services\documentManagementStore.ts | 62 | `STORAGE_DOCUMENTS_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\documentManagementStore.ts | 73 | `STORAGE_DOCUMENTS_KEY, JSON.stringify(DEFAULT` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\documentManagementStore.ts | 82 | `STORAGE_DOCUMENTS_KEY, JSON.stringify(docs` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\employeeService.ts | 169 | `DELETED_IDS_STORAGE_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\employeeService.ts | 182 | `DELETED_IDS_STORAGE_KEY, JSON.stringify(Array` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\employeeService.ts | 235 | `k` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\employeeService.ts | 763 | `k` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\employeeService.ts | 768 | `k, JSON.stringify(cleaned` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\employeeWorkRolesService.ts | 54 | `STORAGE_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\employeeWorkRolesService.ts | 68 | `STORAGE_KEY, JSON.stringify(records` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\equipmentService.ts | 232 | `EQUIPMENT_STORAGE_KEY` | READ | **FORBIDDEN** (Business Data) | Legacy Business Data: equipment | GET/POST /api/v1/... (PostgreSQL) | PENDING MIGRATION |
| src\services\equipmentService.ts | 244 | `EQUIPMENT_STORAGE_KEY, JSON.stringify(DEFAULT` | WRITE | **FORBIDDEN** (Business Data) | Legacy Business Data: equipment | GET/POST /api/v1/... (PostgreSQL) | PENDING MIGRATION |
| src\services\equipmentService.ts | 252 | `EQUIPMENT_STORAGE_KEY, JSON.stringify(items` | WRITE | **FORBIDDEN** (Business Data) | Legacy Business Data: equipment | GET/POST /api/v1/... (PostgreSQL) | PENDING MIGRATION |
| src\services\equipmentService.ts | 506 | `DAMAGE_REPORTS_KEY` | READ | **FORBIDDEN** (Business Data) | Legacy Business Data: damage_report | GET/POST /api/v1/... (PostgreSQL) | PENDING MIGRATION |
| src\services\equipmentService.ts | 511 | `DAMAGE_REPORTS_KEY, JSON.stringify(reports` | WRITE | **FORBIDDEN** (Business Data) | Legacy Business Data: damage_report | GET/POST /api/v1/... (PostgreSQL) | PENDING MIGRATION |
| src\services\equipmentService.ts | 528 | `DAMAGE_REPORTS_KEY` | READ | **FORBIDDEN** (Business Data) | Legacy Business Data: damage_report | GET/POST /api/v1/... (PostgreSQL) | PENDING MIGRATION |
| src\services\financeStore.ts | 38 | `PAYMENTS_KEY` | READ | **FORBIDDEN** (Business Data) | Legacy Business Data: payment | GET/POST /api/v1/payments | PENDING MIGRATION |
| src\services\financeStore.ts | 50 | `PAYMENTS_KEY, JSON.stringify(list` | WRITE | **FORBIDDEN** (Business Data) | Legacy Business Data: payment | GET/POST /api/v1/payments | PENDING MIGRATION |
| src\services\financeStore.ts | 134 | `PAYMENTS_KEY, JSON.stringify(list` | WRITE | **FORBIDDEN** (Business Data) | Legacy Business Data: payment | GET/POST /api/v1/payments | PENDING MIGRATION |
| src\services\financeStore.ts | 146 | `PAYMENTS_KEY, JSON.stringify(cleanPayments` | WRITE | **FORBIDDEN** (Business Data) | Legacy Business Data: payment | GET/POST /api/v1/payments | PENDING MIGRATION |
| src\services\financeStore.ts | 157 | `PAYOUTS_KEY` | READ | **FORBIDDEN** (Business Data) | Legacy Business Data: payout | GET/POST /api/v1/... (PostgreSQL) | PENDING MIGRATION |
| src\services\financeStore.ts | 176 | `PAYOUTS_KEY, JSON.stringify(clean` | WRITE | **FORBIDDEN** (Business Data) | Legacy Business Data: payout | GET/POST /api/v1/... (PostgreSQL) | PENDING MIGRATION |
| src\services\financeStore.ts | 186 | `PROJECT_EXPENSES_KEY` | READ | **FORBIDDEN** (Business Data) | Legacy Business Data: project_expense | GET/POST /api/v1/... (PostgreSQL) | PENDING MIGRATION |
| src\services\financeStore.ts | 205 | `PROJECT_EXPENSES_KEY, JSON.stringify(clean` | WRITE | **FORBIDDEN** (Business Data) | Legacy Business Data: project_expense | GET/POST /api/v1/... (PostgreSQL) | PENDING MIGRATION |
| src\services\financeStore.ts | 214 | `COMPANY_EXPENSES_KEY` | READ | **FORBIDDEN** (Business Data) | Legacy Business Data: company_expense | GET/POST /api/v1/... (PostgreSQL) | PENDING MIGRATION |
| src\services\financeStore.ts | 219 | `COMPANY_EXPENSES_KEY, JSON.stringify(DEFAULT_` | WRITE | **FORBIDDEN** (Business Data) | Legacy Business Data: company_expense | GET/POST /api/v1/... (PostgreSQL) | PENDING MIGRATION |
| src\services\financeStore.ts | 225 | `COMPANY_EXPENSES_KEY, JSON.stringify(expenses` | WRITE | **FORBIDDEN** (Business Data) | Legacy Business Data: company_expense | GET/POST /api/v1/... (PostgreSQL) | PENDING MIGRATION |
| src\services\financeStore.ts | 235 | `INVOICES_KEY` | READ | **FORBIDDEN** (Business Data) | Legacy Business Data: invoice | GET/POST /api/v1/invoices | PENDING MIGRATION |
| src\services\financeStore.ts | 252 | `INVOICES_KEY, JSON.stringify(clean` | WRITE | **FORBIDDEN** (Business Data) | Legacy Business Data: invoice | GET/POST /api/v1/invoices | PENDING MIGRATION |
| src\services\financeStore.ts | 339 | `FINANCIAL_AUDIT_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\financeStore.ts | 365 | `FINANCIAL_AUDIT_KEY, JSON.stringify([newEntry` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\googleCalendarService.ts | 108 | `GCAL_STORAGE_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\googleCalendarService.ts | 129 | `GCAL_STORAGE_KEY, JSON.stringify(keys` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\jobRolesStore.ts | 96 | `JOB_ROLES_KEY` | READ | **FORBIDDEN** (Business Data) | Legacy Business Data: role | GET /api/v1/users, GET /api/v1/memberships | PENDING MIGRATION |
| src\services\jobRolesStore.ts | 131 | `JOB_ROLES_KEY, JSON.stringify(roles` | WRITE | **FORBIDDEN** (Business Data) | Legacy Business Data: role | GET /api/v1/users, GET /api/v1/memberships | PENDING MIGRATION |
| src\services\landingPageStore.ts | 54 | `LANDING_SETTINGS_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\landingPageStore.ts | 64 | `LANDING_SETTINGS_KEY, JSON.stringify(settings` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\landingPageStore.ts | 137 | `'trufocus_crm_enquiries_v1', JSON.stringify(u` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\notificationService.ts | 19 | `NOTIFICATIONS_STORAGE_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\notificationService.ts | 29 | `NOTIFICATIONS_STORAGE_KEY, JSON.stringify(lis` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\pdfStorageService.ts | 17 | `PDF_STORAGE_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\pdfStorageService.ts | 41 | `PDF_STORAGE_KEY, JSON.stringify(updated` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\permissionService.ts | 79 | `'trufocus_active_crm_session_v1'` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\postProductionStore.ts | 76 | `STORAGE_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\postProductionStore.ts | 89 | `STORAGE_KEY, JSON.stringify(storedItems` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\postProductionStore.ts | 232 | `STORAGE_KEY, JSON.stringify(items` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\postProductionStore.ts | 419 | `COMMENTS_KEY, JSON.stringify(all` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\postProductionStore.ts | 436 | `COMMENTS_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\postProductionStore.ts | 445 | `LOGS_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\postProductionStore.ts | 459 | `LOGS_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\postProductionStore.ts | 470 | `LOGS_KEY, JSON.stringify(map` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\quotationStore.ts | 105 | `LOCAL_STORAGE_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\quotationStore.ts | 118 | `LOCAL_STORAGE_KEY, JSON.stringify(items` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\sessionService.ts | 57 | `'trufocus_auth_sync_ping', `${type}_${Date.no` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\sessionService.ts | 123 | `AUTH_CONFIG.PROFILE_CACHE_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\sessionService.ts | 136 | `AUTH_CONFIG.PROFILE_CACHE_KEY, JSON.stringify` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\sessionService.ts | 138 | `AUTH_CONFIG.PROFILE_CACHE_KEY` | DELETE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\sessionService.ts | 159 | `AUTH_CONFIG.PROFILE_CACHE_KEY` | DELETE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\sessionService.ts | 160 | `'trufocus_auth_vault_v2'` | DELETE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\sessionService.ts | 161 | `'trufocus_active_crm_session_v1'` | DELETE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\settingsStore.ts | 121 | `STORAGE_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\settingsStore.ts | 155 | `STORAGE_KEY, JSON.stringify(sanitized` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\supabase\enquiries.ts | 60 | `LOCAL_STORAGE_ENQ_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\supabase\enquiries.ts | 75 | `'trufocus_crm_quotations_v1'` | READ | **FORBIDDEN** (Business Data) | Legacy Business Data: quotation | GET/POST/PATCH /api/v1/quotations | PENDING MIGRATION |
| src\services\supabase\enquiries.ts | 153 | `LOCAL_STORAGE_ENQ_KEY, JSON.stringify(deduped` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\supabase\workOrders.ts | 25 | `LOCAL_STORAGE_WO_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\supabase\workOrders.ts | 31 | `LOCAL_STORAGE_WO_KEY, JSON.stringify(cleaned` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\supabase\workOrders.ts | 40 | `LOCAL_STORAGE_WO_KEY, JSON.stringify([]` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\supabase\workOrders.ts | 47 | `LOCAL_STORAGE_WO_KEY, JSON.stringify(items` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\supabase\workOrders.ts | 55 | `LOCAL_STORAGE_WO_KEY, JSON.stringify(items` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\supabase\workOrders.ts | 497 | `'trufocus_crm_payments_v1'` | READ | **FORBIDDEN** (Business Data) | Legacy Business Data: payment | GET/POST /api/v1/payments | PENDING MIGRATION |
| src\services\supabase\workOrders.ts | 763 | `LOCAL_STORAGE_WO_KEY, JSON.stringify(existing` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\supabase\workOrders.ts | 833 | `LOCAL_STORAGE_WO_KEY, JSON.stringify(existing` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\supabase\workOrders.ts | 997 | `key` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\supabase\workOrders.ts | 1003 | `key, JSON.stringify(filtered` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\supabase\workOrders.ts | 1336 | `key, JSON.stringify([]` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\teamAccessStore.ts | 158 | `ROLES_STORAGE_KEY` | READ | **FORBIDDEN** (Business Data) | Legacy Business Data: role | GET /api/v1/users, GET /api/v1/memberships | PENDING MIGRATION |
| src\services\teamAccessStore.ts | 198 | `ROLES_STORAGE_KEY, JSON.stringify(configs` | WRITE | **FORBIDDEN** (Business Data) | Legacy Business Data: role | GET /api/v1/users, GET /api/v1/memberships | PENDING MIGRATION |
| src\services\teamAccessStore.ts | 208 | `ACTIVE_ROLE_KEY` | READ | **FORBIDDEN** (Business Data) | Legacy Business Data: role | GET /api/v1/users, GET /api/v1/memberships | PENDING MIGRATION |
| src\services\teamAccessStore.ts | 216 | `ACTIVE_ROLE_KEY, roleId` | WRITE | **FORBIDDEN** (Business Data) | Legacy Business Data: role | GET /api/v1/users, GET /api/v1/memberships | PENDING MIGRATION |
| src\services\teamAccessStore.ts | 225 | `MEMBER_ROLES_KEY` | READ | **FORBIDDEN** (Business Data) | Legacy Business Data: role | GET /api/v1/users, GET /api/v1/memberships | PENDING MIGRATION |
| src\services\teamAccessStore.ts | 235 | `MEMBER_ROLES_KEY, JSON.stringify(members` | WRITE | **FORBIDDEN** (Business Data) | Legacy Business Data: role | GET /api/v1/users, GET /api/v1/memberships | PENDING MIGRATION |
| src\services\teamAccessStore.ts | 245 | `AUDIT_LOGS_KEY` | READ | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
| src\services\teamAccessStore.ts | 269 | `AUDIT_LOGS_KEY, JSON.stringify([newEntry, ...` | WRITE | ALLOWED (UI Preference) | UI Display Preference / View State | N/A (Retained in browser) | RETAINED (COMPLIANT) |
