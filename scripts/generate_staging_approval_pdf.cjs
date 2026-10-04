const { jsPDF } = require('jspdf');
const fs = require('fs');
const path = require('path');

function createStagingApprovalPdf() {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 14;
  const contentWidth = pageWidth - margin * 2; // 182mm

  const colors = {
    navyDark: [15, 23, 42],      // #0f172a slate-900
    navyMedium: [30, 41, 59],    // #1e293b slate-800
    navyLight: [51, 65, 85],     // #334155 slate-700
    accentBlue: [14, 165, 233],   // #0ea5e9 sky-500
    accentCyan: [6, 182, 212],   // #06b6d4 cyan-500
    accentAmber: [245, 158, 11], // #f59e0b amber-500
    accentRed: [220, 38, 38],    // #dc2626 red-600
    accentGreen: [22, 101, 52],  // #166534 green-800
    bgMuted: [248, 250, 252],    // #f8fafc slate-50
    borderLight: [226, 232, 240],// #e2e8f0 slate-200
    borderDark: [203, 213, 225], // #cbd5e1 slate-300
    textPrimary: [15, 23, 42],
    textSecondary: [71, 85, 105],
    textMuted: [100, 116, 139],
    white: [255, 255, 255]
  };

  function drawRunningHeader(pageNum, totalPages) {
    if (pageNum > 1) {
      doc.setFillColor(...colors.navyDark);
      doc.rect(margin, 12, contentWidth, 0.6, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(...colors.navyDark);
      doc.text('TRUFOCUS.PHOTOS', margin, 10);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...colors.textMuted);
      doc.text('|  FINAL STAGING INFRASTRUCTURE APPROVAL  (REF: TRUFOCUS-STAGING-GATE-2026-v1.0)', margin + 30, 10);
    }
  }

  function drawRunningFooter(pageNum, totalPages) {
    doc.setDrawColor(...colors.borderLight);
    doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...colors.navyMedium);
    doc.text('TRUFOCUS STUDIO ERP', margin, pageHeight - 7.5);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...colors.textMuted);
    doc.text('•  PRE-PROVISIONING GOVERNANCE GATE  •  AIR-GAPPED NON-PRODUCTION', margin + 35, pageHeight - 7.5);

    const pageStr = `Page ${pageNum} of ${totalPages}`;
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...colors.navyDark);
    doc.text(pageStr, pageWidth - margin - doc.getTextWidth(pageStr), pageHeight - 7.5);
  }

  // ==========================================
  // PAGE 1: TITLE, SCOPE, COMPONENTS, PROD PROTECTION
  // ==========================================
  let y = 14;

  // Header Banner
  doc.setFillColor(...colors.navyDark);
  doc.roundedRect(margin, y, contentWidth, 31, 2, 2, 'F');

  // Decorative Accent bar on banner
  doc.setFillColor(...colors.accentCyan);
  doc.rect(margin, y, 4, 31, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...colors.accentCyan);
  doc.text('TRUFOCUS.PHOTOS  •  ENTERPRISE STUDIO ERP GOVERNANCE', margin + 8, y + 8);

  doc.setFontSize(15);
  doc.setTextColor(...colors.white);
  doc.text('FINAL STAGING INFRASTRUCTURE APPROVAL', margin + 8, y + 17);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(203, 213, 225);
  doc.text('Formal Authorization Gate for Isolated Staging Provisioning (Netlify Test Frontend Target)', margin + 8, y + 23.5);

  // Status Badge on Banner
  doc.setFillColor(...colors.accentAmber);
  doc.roundedRect(pageWidth - margin - 52, y + 6, 46, 7, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...colors.navyDark);
  doc.text('GATE: HOLD (PENDING)', pageWidth - margin - 49, y + 10.8);

  y += 36;

  // Metadata Card
  doc.setFillColor(...colors.bgMuted);
  doc.setDrawColor(...colors.borderLight);
  doc.roundedRect(margin, y, contentWidth, 16, 1.5, 1.5, 'FD');

  doc.setFontSize(7.8);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...colors.navyMedium);
  doc.text('Document Ref:', margin + 4, y + 5.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...colors.textPrimary);
  doc.text('TRUFOCUS-STAGING-GATE-2026-v1.0', margin + 28, y + 5.5);

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...colors.navyMedium);
  doc.text('Date & Time:', margin + 98, y + 5.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...colors.textPrimary);
  doc.text('2026-10-03  (IST)', margin + 118, y + 5.5);

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...colors.navyMedium);
  doc.text('Test Frontend:', margin + 4, y + 11.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...colors.accentBlue);
  doc.text('https://trufocus-crm-netlify.netlify.app/', margin + 28, y + 11.5);

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...colors.navyMedium);
  doc.text('Target API:', margin + 98, y + 11.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...colors.accentBlue);
  doc.text('https://api-staging.trufocus.photos', margin + 118, y + 11.5);

  y += 21;

  // Section 1: Executive Summary & Governance Objective
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...colors.navyDark);
  doc.text('1. EXECUTIVE SUMMARY & GOVERNANCE OBJECTIVE', margin, y + 3.5);
  doc.setDrawColor(...colors.accentCyan);
  doc.line(margin, y + 5, margin + 45, y + 5);

  y += 8;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...colors.textPrimary);
  const execSummary = 
    'This formal governance document authorizes the engineering team to provision a dedicated, isolated STAGING ENVIRONMENT for testing the Trufocus Studio ERP web interface on Netlify. This authorization is STRICTLY LIMITED to non-production staging components. It is NOT a production cutover authorization and DOES NOT permit modifying production systems, databases, or live customer channels.';
  const splitExec = doc.splitTextToSize(execSummary, contentWidth);
  doc.text(splitExec, margin, y);
  y += splitExec.length * 3.6 + 4;

  // Section 2: Staging Components to be Provisioned
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...colors.navyDark);
  doc.text('2. STAGING COMPONENTS TO BE PROVISIONED', margin, y + 3.5);
  doc.setDrawColor(...colors.accentCyan);
  doc.line(margin, y + 5, margin + 45, y + 5);

  y += 8;

  const components = [
    { title: 'Staging Fastify API Engine', host: 'https://api-staging.trufocus.photos', desc: 'Containerized Node.js 24 runtime; independent 256-bit secrets; zero shared memory with production API.' },
    { title: 'Staging PostgreSQL Database', host: 'Database: trufocus_staging', desc: 'Dedicated cloud PostgreSQL instance; exact production schema parity; FORCE RLS enforced across all 34 tables.' },
    { title: 'Staging Redis Cache & Token Vault', host: 'Redis: db 1 (prefix trufocus:staging:)', desc: 'Dedicated staging Redis instance; isolated key namespace; zero shared session tokens or rate-limit keys.' },
    { title: 'Staging Cloudflare R2 Storage', host: 'Bucket: trufocus-storage-staging', desc: 'S3-compatible bucket; pre-signed URLs (TTL 900s); MIME & SHA-256 integrity validation; 30-day lifecycle.' },
    { title: 'Netlify Frontend API Proxy', host: 'Route: /api/* -> api-staging.trufocus.photos', desc: 'Same-Origin Reverse Proxy pattern; guarantees first-party cookie handling and eliminates third-party cookie drops.' }
  ];

  components.forEach((c) => {
    doc.setFillColor(...colors.bgMuted);
    doc.setDrawColor(...colors.borderLight);
    doc.roundedRect(margin, y, contentWidth, 11, 1, 1, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...colors.navyDark);
    doc.text(c.title, margin + 3, y + 4.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(...colors.accentBlue);
    doc.text(c.host, margin + 68, y + 4.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...colors.textSecondary);
    doc.text(c.desc, margin + 3, y + 8.5);

    y += 12.5;
  });

  y += 2;

  // Section 3: Absolute Production Protection (Zero-Touch Mandate)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...colors.accentRed);
  doc.text('3. PRODUCTION PROTECTION — ZERO-TOUCH MANDATE', margin, y + 3.5);
  doc.setDrawColor(...colors.accentRed);
  doc.line(margin, y + 5, margin + 50, y + 5);

  y += 8;

  // Critical Warning Callout
  doc.setFillColor(254, 242, 242);
  doc.setDrawColor(252, 165, 165);
  doc.roundedRect(margin, y, contentWidth, 23, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(153, 27, 27);
  doc.text('ABSOLUTE PROHIBITION ON PRODUCTION INTERFERENCE:', margin + 4, y + 5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(185, 28, 28);
  const prodItems = [
    '• Production PostgreSQL (trufocus_prod) = UNTOUCHED (zero schema changes, zero connections).',
    '• Production Redis & Cloudflare R2 (trufocus-storage-prod) = UNTOUCHED (zero shared keys or buckets).',
    '• Production DNS (crm.trufocus.photos) & Cloudflare Pages = UNTOUCHED (zero routing changes).',
    '• Production Customer Records & Financial Baseline = UNTOUCHED (zero data copying or mirroring).',
    '• Live Razorpay, WhatsApp Business API & SMTP = UNTOUCHED (live keys strictly barred from staging).'
  ];
  let py = y + 9;
  prodItems.forEach(item => {
    doc.text(item, margin + 4, py);
    py += 3.3;
  });

  // End Page 1
  drawRunningHeader(1, 3);
  drawRunningFooter(1, 3);

  // ==========================================
  // PAGE 2: DATA POLICY, MULTI-TENANT, SECURITY, ROLLBACK
  // ==========================================
  doc.addPage();
  y = 18;

  // Section 4: Data Policy & Synthetic Dataset Requirements
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...colors.navyDark);
  doc.text('4. DATA POLICY & SYNTHETIC DATASET REQUIREMENTS', margin, y + 3.5);
  doc.setDrawColor(...colors.accentCyan);
  doc.line(margin, y + 5, margin + 50, y + 5);

  y += 8;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(...colors.textPrimary);
  const dataPolicyText = 
    'Staging operates exclusively on 100% synthetic, deterministic demo fixtures. Copying live customer records, phone numbers, client emails, contracts, invoices, or payment transactions from production is STRICTLY PROHIBITED.';
  const splitData = doc.splitTextToSize(dataPolicyText, contentWidth);
  doc.text(splitData, margin, y);
  y += splitData.length * 3.6 + 2;

  // Synthetic Dataset Box
  doc.setFillColor(...colors.bgMuted);
  doc.setDrawColor(...colors.borderLight);
  doc.roundedRect(margin, y, contentWidth, 23, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...colors.navyDark);
  doc.text('MANDATORY STAGING FIXTURES (scripts/seed_staging_data.sql):', margin + 4, y + 4.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(...colors.textSecondary);
  doc.text('• 1 Staging Tenant: tenant_trufocus_staging ("Trufocus Studio Staging Lab")', margin + 4, y + 8.5);
  doc.text('• 3 Staging Roles: staging.owner@trufocus.photos, staging.manager@trufocus.photos, staging.photographer@trufocus.photos', margin + 4, y + 12);
  doc.text('• Operational Entities: 5 synthetic customers, 2 enquiries, 2 quotations, 2 work orders with event & crew assignments', margin + 4, y + 15.5);
  doc.text('• Financial Entities: 1 synthetic invoice, advance receipts, balanced ledger lines (variance INR 0.00), 1 POS sale, 1 portal token', margin + 4, y + 19);

  y += 27;

  // Section 5: Multi-Tenant Isolation Test (Tenant A vs Tenant B)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...colors.navyDark);
  doc.text('5. MULTI-TENANT ISOLATION TEST (TENANT A vs TENANT B)', margin, y + 3.5);
  doc.setDrawColor(...colors.accentCyan);
  doc.line(margin, y + 5, margin + 50, y + 5);

  y += 8;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(...colors.textPrimary);
  const mtDesc = 'Before opening staging for user testing, automated test suite test/multi-tenant-staging.spec.js must execute to verify PostgreSQL Row Level Security (FORCE RLS) across two distinct staging tenants:';
  doc.text(doc.splitTextToSize(mtDesc, contentWidth), margin, y);
  y += 5.5;

  const mtTests = [
    { rule: 'Read Isolation', check: 'Tenant A session querying customers, work orders, or invoices returns 0 records belonging to Tenant B.' },
    { rule: 'Write Isolation', check: 'Tenant A attempting INSERT, UPDATE, or DELETE on Tenant B records is rejected with RLS permission denied.' },
    { rule: 'Storage Isolation', check: 'Pre-signed R2 URL generator refuses to mint download/upload URLs for storage keys outside Tenant A namespace.' },
    { rule: 'Financial Isolation', check: 'Tenant A cannot inspect, modify, or reconcile invoices or double-entry ledger lines of Tenant B.' },
    { rule: 'Portal Token Isolation', check: 'One-time customer portal access tokens issued for Tenant B cannot be claimed or resolved by Tenant A.' }
  ];

  mtTests.forEach(t => {
    // Draw clean check box
    doc.setDrawColor(...colors.accentCyan);
    doc.rect(margin + 2, y + 0.8, 3, 3);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...colors.navyMedium);
    doc.text(`${t.rule}:`, margin + 7, y + 3.2);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...colors.textSecondary);
    doc.text(t.check, margin + 38, y + 3.2);
    y += 4.5;
  });

  y += 3;

  // Section 6: Security Requirements & Authentication Parity
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...colors.navyDark);
  doc.text('6. SECURITY ARCHITECTURE & AUTHENTICATION PARITY', margin, y + 3.5);
  doc.setDrawColor(...colors.accentCyan);
  doc.line(margin, y + 5, margin + 50, y + 5);

  y += 8;

  const secControls = [
    { title: 'Cookie Hardening', desc: 'Refresh tokens delivered strictly via HttpOnly; Secure; SameSite=Strict cookies scoped to /api/v1/auth.' },
    { title: 'Token Memory Invariant', desc: 'Access tokens stored strictly in JavaScript execution memory; zero token storage in localStorage or sessionStorage.' },
    { title: 'Rotation & Reuse Detection', desc: 'Refresh tokens rotated on every use; instant session revocation triggered upon token reuse detection.' },
    { title: 'FORCE RLS on 34 Tables', desc: 'PostgreSQL Row Level Security active on all staging tables, binding queries to current_setting(\'app.current_tenant_id\').' },
    { title: 'Financial Immutability', desc: 'Triggers forbid updates or deletions of posted general ledger entries; double-entry balance enforced.' }
  ];

  secControls.forEach(s => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...colors.navyDark);
    doc.text(`• ${s.title}:`, margin + 2, y + 3);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...colors.textSecondary);
    doc.text(s.desc, margin + 44, y + 3);
    y += 4.5;
  });

  y += 2;

  // Section 7: Payments, Notifications & Rollback Runbook
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...colors.navyDark);
  doc.text('7. PAYMENT, NOTIFICATION & ROLLBACK RUNBOOK', margin, y + 3.5);
  doc.setDrawColor(...colors.accentCyan);
  doc.line(margin, y + 5, margin + 50, y + 5);

  y += 8;

  doc.setFillColor(...colors.bgMuted);
  doc.setDrawColor(...colors.borderLight);
  doc.roundedRect(margin, y, contentWidth, 26, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...colors.navyDark);
  doc.text('INTEGRATION SAFETY CONTROLS:', margin + 4, y + 4.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(...colors.textSecondary);
  doc.text('• Razorpay Sandbox Mode: Locked strictly to test keys (rzp_test_...). Live payments are architecturally blocked.', margin + 4, y + 8.5);
  doc.text('• Notification Blackhole: WhatsApp, SMS, and email routed to Mailtrap / mock sinks. Zero messages to real studio clients.', margin + 4, y + 12);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...colors.navyDark);
  doc.text('SUB-15-MINUTE ROLLBACK & TEARDOWN PROCEDURE:', margin + 4, y + 17);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(...colors.textSecondary);
  doc.text('1. Delete Netlify site  2. Withdraw api-staging CNAME  3. Terminate Fastify container  4. DROP DATABASE trufocus_staging;', margin + 4, y + 21);
  doc.text('Rollback has ZERO technical impact on production uptime, databases, or users (Recovery Time Objective: <15 minutes).', margin + 4, y + 24.5);

  // End Page 2
  drawRunningHeader(2, 3);
  drawRunningFooter(2, 3);

  // ==========================================
  // PAGE 3: AUTHORIZATION SCOPE, SIGNATURE BLOCKS, FINAL STATUS
  // ==========================================
  doc.addPage();
  y = 18;

  // Section 8: Authorization Scope Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...colors.navyDark);
  doc.text('8. AUTHORIZATION SCOPE BOUNDARIES', margin, y + 3.5);
  doc.setDrawColor(...colors.accentCyan);
  doc.line(margin, y + 5, margin + 45, y + 5);

  y += 8;

  // Two Column Box: Authorized vs Strictly Prohibited
  const colW = (contentWidth - 4) / 2;

  // Authorized Box
  doc.setFillColor(240, 253, 244);
  doc.setDrawColor(187, 247, 208);
  doc.roundedRect(margin, y, colW, 43, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(22, 101, 52);
  doc.text('ACTIONS AUTHORIZED BY THIS GATE:', margin + 4, y + 5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.9);
  doc.setTextColor(21, 128, 61);
  const authActions = [
    '[+] Provisioning isolated staging Fastify container',
    '[+] Creating PostgreSQL database trufocus_staging',
    '[+] Initializing staging Redis (db 1 / prefix)',
    '[+] Creating staging R2 bucket trufocus-storage-staging',
    '[+] Adding Cloudflare CNAME api-staging.trufocus.photos',
    '[+] Configuring Netlify test frontend (/api/* proxy)',
    '[+] Seeding synthetic demo dataset (zero real data)',
    '[+] Executing multi-tenant RLS & security tests'
  ];
  let ay = y + 9;
  authActions.forEach(a => {
    doc.text(a, margin + 4, ay);
    ay += 4.2;
  });

  // Prohibited Box
  doc.setFillColor(254, 242, 242);
  doc.setDrawColor(254, 202, 202);
  doc.roundedRect(margin + colW + 4, y, colW, 43, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(153, 27, 27);
  doc.text('ACTIONS STRICTLY PROHIBITED:', margin + colW + 8, y + 5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.9);
  doc.setTextColor(185, 28, 28);
  const prohibActions = [
    '[!] NO production PostgreSQL schema changes',
    '[!] NO production data migration or copying',
    '[!] NO production DNS (crm.trufocus.photos) changes',
    '[!] NO production application deployments or restarts',
    '[!] NO connecting staging to production databases',
    '[!] NO activating live Razorpay payment processing',
    '[!] NO activating live customer WhatsApp/email delivery',
    '[!] NO altering or deleting legacy CRM / Firestore'
  ];
  let py2 = y + 9;
  prohibActions.forEach(p => {
    doc.text(p, margin + colW + 8, py2);
    py2 += 4.2;
  });

  y += 48;

  // Section 9: Formal Dual Human Approval Section
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...colors.navyDark);
  doc.text('9. DUAL HUMAN APPROVAL & SIGNATURE BLOCKS', margin, y + 3.5);
  doc.setDrawColor(...colors.accentCyan);
  doc.line(margin, y + 5, margin + 50, y + 5);

  y += 8;

  // Instruction Notice
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(...colors.textMuted);
  doc.text('Dual authorization is mandatory. Both signatories must explicitly select their decision and sign below. Neither decision is pre-selected.', margin, y + 1);

  y += 5;

  // Signature Block 1: SYSTEM LEAD
  doc.setFillColor(...colors.bgMuted);
  doc.setDrawColor(...colors.borderDark);
  doc.roundedRect(margin, y, contentWidth, 42, 2, 2, 'FD');

  doc.setFillColor(...colors.navyDark);
  doc.rect(margin, y, 3, 42, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...colors.navyDark);
  doc.text('AUTHORITY 1: SYSTEM LEAD (Technical & Security Authority)', margin + 6, y + 5.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.3);
  doc.setTextColor(...colors.textPrimary);
  doc.text('Name:   ___________________________________________________________', margin + 6, y + 11.5);
  doc.text('Title:      ___________________________________________________________', margin + 6, y + 16.5);

  // Decision Checkboxes (Unchecked)
  doc.setFont('helvetica', 'bold');
  doc.text('Decision:', margin + 6, y + 23);

  // Checkbox 1: APPROVE
  doc.setDrawColor(...colors.navyDark);
  doc.rect(margin + 24, y + 20, 3.8, 3.8);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(22, 101, 52);
  doc.text('APPROVE STAGING PROVISIONING', margin + 30, y + 23);

  // Checkbox 2: HOLD
  doc.setDrawColor(...colors.navyDark);
  doc.rect(margin + 98, y + 20, 3.8, 3.8);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(180, 83, 9);
  doc.text('HOLD', margin + 104, y + 23);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...colors.textPrimary);
  doc.text('Date:      ________________________', margin + 6, y + 29.5);
  doc.text('Time:     ________________________', margin + 70, y + 29.5);

  doc.text('Signature:  _______________________________________________________', margin + 6, y + 36.5);

  y += 46;

  // Signature Block 2: BUSINESS MANAGING DIRECTOR
  doc.setFillColor(...colors.bgMuted);
  doc.setDrawColor(...colors.borderDark);
  doc.roundedRect(margin, y, contentWidth, 42, 2, 2, 'FD');

  doc.setFillColor(...colors.accentCyan);
  doc.rect(margin, y, 3, 42, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...colors.navyDark);
  doc.text('AUTHORITY 2: BUSINESS MANAGING DIRECTOR (Operational & Commercial Authority)', margin + 6, y + 5.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.3);
  doc.setTextColor(...colors.textPrimary);
  doc.text('Name:   ___________________________________________________________', margin + 6, y + 11.5);
  doc.text('Title:      ___________________________________________________________', margin + 6, y + 16.5);

  // Decision Checkboxes (Unchecked)
  doc.setFont('helvetica', 'bold');
  doc.text('Decision:', margin + 6, y + 23);

  // Checkbox 1: APPROVE
  doc.setDrawColor(...colors.navyDark);
  doc.rect(margin + 24, y + 20, 3.8, 3.8);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(22, 101, 52);
  doc.text('APPROVE STAGING PROVISIONING', margin + 30, y + 23);

  // Checkbox 2: HOLD
  doc.setDrawColor(...colors.navyDark);
  doc.rect(margin + 98, y + 20, 3.8, 3.8);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(180, 83, 9);
  doc.text('HOLD', margin + 104, y + 23);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...colors.textPrimary);
  doc.text('Date:      ________________________', margin + 6, y + 29.5);
  doc.text('Time:     ________________________', margin + 70, y + 29.5);

  doc.text('Signature:  _______________________________________________________', margin + 6, y + 36.5);

  y += 46;

  // Final Governance Status Card
  doc.setFillColor(...colors.navyDark);
  doc.roundedRect(margin, y, contentWidth, 16, 2, 2, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...colors.accentCyan);
  doc.text('CURRENT GOVERNANCE STATUS BEFORE RECORDED SIGNATURES:', margin + 6, y + 5.5);

  doc.setFontSize(10.5);
  doc.setTextColor(...colors.accentAmber);
  doc.text('STAGING PROVISIONING = HOLD', margin + 6, y + 12);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(203, 213, 225);
  doc.text('(Awaiting physical execution of both signatures. Zero infrastructure will be created until authorized.)', margin + 78, y + 12);

  // End Page 3
  drawRunningHeader(3, 3);
  drawRunningFooter(3, 3);

  const outputPath = path.resolve(process.cwd(), 'TRUFOCUS_STAGING_HUMAN_APPROVAL_GATE.pdf');
  const pdfBytes = doc.output('arraybuffer');
  fs.writeFileSync(outputPath, Buffer.from(pdfBytes));
  console.log('Polished PDF generated successfully at:', outputPath);
  console.log('File size:', fs.statSync(outputPath).size, 'bytes');
}

createStagingApprovalPdf();
