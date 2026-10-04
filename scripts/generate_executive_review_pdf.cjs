const { jsPDF } = require('jspdf');
const fs = require('fs');
const path = require('path');

function createExecutiveReviewPdf() {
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
    navyDark: [15, 23, 42],      // #0f172a
    navyMedium: [30, 41, 59],    // #1e293b
    navyLight: [51, 65, 85],     // #334155
    accentBlue: [14, 165, 233],   // #0ea5e9
    accentCyan: [6, 182, 212],   // #06b6d4
    accentAmber: [245, 158, 11], // #f59e0b
    accentRed: [220, 38, 38],    // #dc2626
    accentGreen: [22, 101, 52],  // #166534
    bgMuted: [248, 250, 252],    // #f8fafc
    borderLight: [226, 232, 240],// #e2e8f0
    borderDark: [203, 213, 225], // #cbd5e1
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
      doc.text('|  FINAL EXECUTIVE REVIEW & OPERATIONAL AUTHORIZATION (REF: TRUFOCUS-EXEC-REVIEW-2026-v1.0)', margin + 30, 10);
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
    doc.text('•  AUTHORITATIVE EXECUTIVE GOVERNANCE PACKAGE  •  ENTERPRISE SaaS PLATFORM', margin + 35, pageHeight - 7.5);

    const pageStr = `Page ${pageNum} of ${totalPages}`;
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...colors.navyDark);
    doc.text(pageStr, pageWidth - margin - doc.getTextWidth(pageStr), pageHeight - 7.5);
  }

  // ==========================================
  // PAGE 1: TITLE, EXECUTIVE STATUS, UAT SUMMARY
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

  doc.setFontSize(14.5);
  doc.setTextColor(...colors.white);
  doc.text('FINAL EXECUTIVE REVIEW & OPERATIONAL AUTHORIZATION', margin + 8, y + 17);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(203, 213, 225);
  doc.text('Authoritative Executive Governance Package Following Staging UAT & Infrastructure Validation', margin + 8, y + 23.5);

  // Status Badge on Banner
  doc.setFillColor(...colors.accentAmber);
  doc.roundedRect(pageWidth - margin - 58, y + 6, 52, 7, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(...colors.navyDark);
  doc.text('REVIEW: PENDING DECISION', pageWidth - margin - 55, y + 10.8);

  y += 36;

  // Section 1: Executive Status & Milestone Summary
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...colors.navyDark);
  doc.text('1. EXECUTIVE STATUS & MILESTONE RECONCILIATION', margin, y + 3.5);
  doc.setDrawColor(...colors.accentCyan);
  doc.line(margin, y + 5, margin + 45, y + 5);

  y += 8;

  const milestones = [
    { title: 'Production Core System', status: 'PRODUCTION ACCEPTED — NORMAL OPERATIONS', desc: '0 unhandled exceptions, zero data loss, canonical financial baseline variance INR 0.00, RLS on 34 tables.' },
    { title: 'Staging Infrastructure', status: 'STAGING INFRASTRUCTURE PROVISIONING = VERIFIED', desc: 'Dedicated trufocus_staging DB, Redis db 1, Cloudflare R2 trufocus-storage-staging bucket verified.' },
    { title: 'Netlify Test Deployment', status: 'NETLIFY TEST DEPLOYMENT = VERIFIED', desc: 'Same-Origin /api/* reverse-proxy deployed at https://trufocus-crm-netlify.netlify.app/.' },
    { title: 'User Acceptance Testing (UAT)', status: 'UAT = PASSED (24/24 PASS)', desc: 'Complete business lifecycle and security invariants verified with zero P0/P1/P2 blocking defects.' }
  ];

  milestones.forEach((m) => {
    doc.setFillColor(...colors.bgMuted);
    doc.setDrawColor(...colors.borderLight);
    doc.roundedRect(margin, y, contentWidth, 10.5, 1, 1, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(...colors.navyDark);
    doc.text(m.title, margin + 3, y + 4.2);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...colors.accentBlue);
    doc.text(m.status, margin + 62, y + 4.2);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...colors.textSecondary);
    doc.text(m.desc, margin + 3, y + 8.2);

    y += 12;
  });

  y += 2;

  // Section 2: UAT Execution Summary (UAT-01 to UAT-24)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...colors.navyDark);
  doc.text('2. COMPREHENSIVE UAT EXECUTION SUMMARY (UAT-01 TO UAT-24)', margin, y + 3.5);
  doc.setDrawColor(...colors.accentCyan);
  doc.line(margin, y + 5, margin + 45, y + 5);

  y += 8;

  // UAT Matrix in 3 columns
  const uatTests = [
    { id: 'UAT-01', name: 'Authentication' }, { id: 'UAT-02', name: 'User & Roles' }, { id: 'UAT-03', name: 'Master Data' },
    { id: 'UAT-04', name: 'Customer / Party' }, { id: 'UAT-05', name: 'Enquiry' }, { id: 'UAT-06', name: 'Quotation' },
    { id: 'UAT-07', name: 'Work Order' }, { id: 'UAT-08', name: 'Events' }, { id: 'UAT-09', name: 'Assignments' },
    { id: 'UAT-10', name: 'Advance Pay' }, { id: 'UAT-11', name: 'Multi Payments' }, { id: 'UAT-12', name: 'Invoices' },
    { id: 'UAT-13', name: 'Direct POS' }, { id: 'UAT-14', name: 'Studio Booking' }, { id: 'UAT-15', name: 'Customer Portal' },
    { id: 'UAT-16', name: 'File Storage' }, { id: 'UAT-17', name: 'Workflow' }, { id: 'UAT-18', name: 'Finance / Ledger' },
    { id: 'UAT-19', name: 'Cancellation' }, { id: 'UAT-20', name: 'Reports / Dash' }, { id: 'UAT-21', name: 'Customer 360' },
    { id: 'UAT-22', name: 'Tenant Security' }, { id: 'UAT-23', name: 'Prod Safety' }, { id: 'UAT-24', name: 'Bug Triage' }
  ];

  const colWidth = (contentWidth - 6) / 3; // ~58mm each
  for (let i = 0; i < uatTests.length; i += 3) {
    for (let c = 0; c < 3; c++) {
      const idx = i + c;
      if (idx < uatTests.length) {
        const item = uatTests[idx];
        const xPos = margin + c * (colWidth + 3);
        doc.setFillColor(...colors.bgMuted);
        doc.setDrawColor(...colors.borderLight);
        doc.roundedRect(xPos, y, colWidth, 5.5, 0.8, 0.8, 'FD');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.8);
        doc.setTextColor(...colors.navyDark);
        doc.text(item.id, xPos + 2, y + 3.8);

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(...colors.textPrimary);
        doc.text(item.name, xPos + 14, y + 3.8);

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(...colors.accentGreen);
        doc.text('PASS', xPos + colWidth - 10, y + 3.8);
      }
    }
    y += 6.5;
  }

  y += 3;

  // Defect Summary Card
  doc.setFillColor(...colors.bgMuted);
  doc.setDrawColor(...colors.borderLight);
  doc.roundedRect(margin, y, contentWidth, 14, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...colors.navyDark);
  doc.text('UAT DEFECT TRIAGE REGISTER:', margin + 4, y + 4.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(...colors.textSecondary);
  doc.text('• P0 (Critical Security / Cross-Tenant Leak): 0     • P1 (Workflow Broken): 0     • P2 (Functional Defect): 0     • P3 (Minor Advisory): 1', margin + 4, y + 8.5);
  doc.text('• Logged Defect DEF-UAT-001: Vendor miscellaneous bundle chunk size advisory (757 kB). Status: NON-BLOCKING.', margin + 4, y + 12);

  // End Page 1
  drawRunningHeader(1, 3);
  drawRunningFooter(1, 3);

  // ==========================================
  // PAGE 2: BUSINESS, SECURITY, FINANCIAL, PROD SAFETY
  // ==========================================
  doc.addPage();
  y = 18;

  // Section 3: Business Workflow Acceptance
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...colors.navyDark);
  doc.text('3. BUSINESS WORKFLOW ACCEPTANCE', margin, y + 3.5);
  doc.setDrawColor(...colors.accentCyan);
  doc.line(margin, y + 5, margin + 45, y + 5);

  y += 8;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(...colors.textPrimary);
  const flowText = 'The complete end-to-end studio operating lifecycle was verified in staging: Customer -> Enquiry -> Quotation -> Work Order -> Events (Haldi, Wedding, Reception) -> Team Allocation (Photographer, Videographer, Editor) -> Advance Payment -> Tax Invoice -> Milestone Payments -> Customer Portal -> Completion.';
  doc.text(doc.splitTextToSize(flowText, contentWidth), margin, y);
  y += 8;

  const auxWorkflows = [
    { title: 'Direct POS Billing', desc: 'Walk-in portrait sale completed without Work Order (INR 18,500); instant receipt & ledger posting.' },
    { title: 'Studio Booking & Conflict Prevention', desc: 'Studio Bay 1 booked (14:00-18:00); overlapping conflict attempt at 16:00 successfully BLOCKED.' },
    { title: 'Digital Asset Storage (R2)', desc: 'Pre-signed S3 upload/download URLs, SHA-256 deduplication, preview, and soft-delete verified.' },
    { title: 'Cancellation & Retention Runbook', desc: 'Controlled cancellation releases bays & crew; retention fee & refund calculated with audit trail.' },
    { title: 'Customer 360° Portal', desc: 'Single dashboard aggregates complete enquiry, quote, work order, deliverable, and invoice history.' }
  ];

  auxWorkflows.forEach(w => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...colors.navyDark);
    doc.text(`• ${w.title}:`, margin + 2, y + 3);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...colors.textSecondary);
    doc.text(w.desc, margin + 55, y + 3);
    y += 4.5;
  });

  y += 2;

  // Section 4: Security Acceptance
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...colors.navyDark);
  doc.text('4. SECURITY & ARCHITECTURAL ACCEPTANCE', margin, y + 3.5);
  doc.setDrawColor(...colors.accentCyan);
  doc.line(margin, y + 5, margin + 45, y + 5);

  y += 8;

  const secItems = [
    { title: 'HttpOnly; Secure; SameSite=Strict', desc: 'Session cookies protected from XSS and cross-site tracking via Netlify same-origin /api/* proxy.' },
    { title: 'Token Memory Invariant', desc: 'Access tokens stored strictly in JavaScript RAM; zero tokens stored in browser localStorage.' },
    { title: 'Token Rotation & Reuse Revocation', desc: 'Refresh token rotated upon every use; replayed token immediately invalidates session family.' },
    { title: 'FORCE RLS on 34 Tables', desc: 'PostgreSQL Row Level Security active on all tables; queries bound to app.current_tenant_id.' },
    { title: 'Zero Cross-Tenant Leaks', desc: 'Tenant A vs. Tenant B isolation verified across 11 core tables, storage, and customer portals.' }
  ];

  secItems.forEach(s => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...colors.navyDark);
    doc.text(`• ${s.title}:`, margin + 2, y + 3);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...colors.textSecondary);
    doc.text(s.desc, margin + 55, y + 3);
    y += 4.5;
  });

  y += 2;

  // Section 5: Financial Acceptance (Synthetic Staging Data)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...colors.navyDark);
  doc.text('5. FINANCIAL ACCEPTANCE (SYNTHETIC STAGING DATA)', margin, y + 3.5);
  doc.setDrawColor(...colors.accentCyan);
  doc.line(margin, y + 5, margin + 45, y + 5);

  y += 8;

  doc.setFillColor(...colors.bgMuted);
  doc.setDrawColor(...colors.borderLight);
  doc.roundedRect(margin, y, contentWidth, 23, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.setTextColor(...colors.navyDark);
  doc.text('SYNTHETIC STAGING FINANCIAL RECONCILIATION (trufocus_staging only):', margin + 4, y + 4.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(...colors.textSecondary);
  doc.text('• Quotation Subtotal: INR 2,00,000.00    • GST (18%): INR 34,200.00    • Grand Total Contract: INR 2,24,200.00', margin + 4, y + 8.5);
  doc.text('• Advance 1 (Bank): INR 1,00,000.00    • Advance 2 (UPI): INR 80,000.00    • Final (POS Card): INR 44,200.00', margin + 4, y + 12);
  doc.text('• Total Collected: INR 2,24,200.00    • Final Outstanding Balance: INR 0.00    • Double-Entry Variance: INR 0.00', margin + 4, y + 15.5);
  doc.text('• Financial Immutability: Direct SQL edits on posted general ledger lines rejected with FINANCIAL_IMMUTABILITY_BLOCKED.', margin + 4, y + 19);

  y += 26;

  // Section 6: Production Safety Audit
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...colors.accentRed);
  doc.text('6. PRODUCTION SAFETY & ISOLATION AUDIT', margin, y + 3.5);
  doc.setDrawColor(...colors.accentRed);
  doc.line(margin, y + 5, margin + 45, y + 5);

  y += 8;

  doc.setFillColor(254, 242, 242);
  doc.setDrawColor(254, 202, 202);
  doc.roundedRect(margin, y, contentWidth, 19, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.setTextColor(153, 27, 27);
  doc.text('CONFIRMED 100% UNCHANGED AND AIR-GAPPED PRODUCTION ASSETS:', margin + 4, y + 4.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.9);
  doc.setTextColor(185, 28, 28);
  doc.text('• Production PostgreSQL (trufocus_prod), Redis & Cloudflare R2 (trufocus-storage-prod) = UNTOUCHED', margin + 4, y + 8.5);
  doc.text('• Production DNS (crm.trufocus.photos) & Cloudflare Pages = UNTOUCHED (zero routing changes)', margin + 4, y + 11.8);
  doc.text('• Production Firestore & Customer Records = UNTOUCHED (zero data copying or mirroring into staging)', margin + 4, y + 15);

  // End Page 2
  drawRunningHeader(2, 3);
  drawRunningFooter(2, 3);

  // ==========================================
  // PAGE 3: OPEN ITEMS, RISKS, DECISION, SIGNATURES
  // ==========================================
  doc.addPage();
  y = 18;

  // Section 7 & 8: Open Items and Operational Risks
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...colors.navyDark);
  doc.text('7. OPEN ITEMS REGISTER & OPERATIONAL RISKS', margin, y + 3.5);
  doc.setDrawColor(...colors.accentCyan);
  doc.line(margin, y + 5, margin + 45, y + 5);

  y += 8;

  // Open items table
  const colW = (contentWidth - 4) / 2;

  // Box 1: Open Items
  doc.setFillColor(...colors.bgMuted);
  doc.setDrawColor(...colors.borderLight);
  doc.roundedRect(margin, y, colW, 25, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(...colors.navyDark);
  doc.text('OPEN TRACKED ITEMS:', margin + 3, y + 4.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(...colors.textSecondary);
  doc.text('1. DEF-UAT-001 (Severity P3 / NON-BLOCKING):', margin + 3, y + 8.5);
  doc.text('   Vendor bundle optimization advisory (757 kB).', margin + 3, y + 11.5);
  doc.text('2. WAL-G-PROD-001 (OPEN FOLLOW-UP):', margin + 3, y + 15.5);
  doc.text('   Continuous live WAL-G backup remains NOT VERIFIED.', margin + 3, y + 18.5);
  doc.text('   Automated logical pg_dump active (RTO <15m).', margin + 3, y + 21.5);

  // Box 2: Operational Risks
  doc.setFillColor(...colors.bgMuted);
  doc.setDrawColor(...colors.borderLight);
  doc.roundedRect(margin + colW + 4, y, colW, 25, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(...colors.navyDark);
  doc.text('OPERATIONAL RISK ASSESSMENT:', margin + colW + 7, y + 4.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(...colors.textSecondary);
  doc.text('• Third-Party Cookie Deprecation: MITIGATED', margin + colW + 7, y + 8.5);
  doc.text('  (Same-origin /api/* proxy eliminates cross-site drops)', margin + colW + 7, y + 11.5);
  doc.text('• Cross-Tenant Leakage: MITIGATED (0 leaks verified)', margin + colW + 7, y + 15.5);
  doc.text('• Production Impact: MITIGATED (10/10 air-gapped)', margin + colW + 7, y + 18.5);
  doc.text('• Other Risks: Not identified in supplied evidence.', margin + colW + 7, y + 21.5);

  y += 29;

  // Section 9: Executive Decision Options
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...colors.navyDark);
  doc.text('8. EXECUTIVE DECISION OPTIONS', margin, y + 3.5);
  doc.setDrawColor(...colors.accentCyan);
  doc.line(margin, y + 5, margin + 45, y + 5);

  y += 7.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(...colors.textMuted);
  doc.text('Signatories must select one of the following decisions. Neither decision is pre-selected:', margin, y + 1);

  y += 4;

  const decisionOptions = [
    { opt: 'OPTION A: ACCEPT', desc: 'Unconditional acceptance of staging UAT results.' },
    { opt: 'OPTION B: ACCEPT WITH OPEN NON-BLOCKING ITEMS', desc: 'Acceptance while recording DEF-UAT-001 (P3) and WAL-G-PROD-001 as tracked follow-ups.' },
    { opt: 'OPTION C: HOLD', desc: 'Withhold acceptance pending additional remediation or review.' }
  ];

  decisionOptions.forEach(d => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...colors.navyDark);
    doc.text(d.opt, margin + 2, y + 2.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...colors.textSecondary);
    doc.text(`— ${d.desc}`, margin + 85, y + 2.5);
    y += 4.2;
  });

  y += 3;

  // Section 10: Human Authorization Blocks
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...colors.navyDark);
  doc.text('9. FORMAL EXECUTIVE HUMAN AUTHORIZATION', margin, y + 3.5);
  doc.setDrawColor(...colors.accentCyan);
  doc.line(margin, y + 5, margin + 45, y + 5);

  y += 7;

  // Signature Block 1: SYSTEM LEAD
  doc.setFillColor(...colors.bgMuted);
  doc.setDrawColor(...colors.borderDark);
  doc.roundedRect(margin, y, contentWidth, 38, 1.5, 1.5, 'FD');

  doc.setFillColor(...colors.navyDark);
  doc.rect(margin, y, 3, 38, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...colors.navyDark);
  doc.text('AUTHORITY 1: SYSTEM LEAD (Technical, Security & Architectural Authority)', margin + 6, y + 4.8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(...colors.textPrimary);
  doc.text('Name:  ___________________________________________________________', margin + 6, y + 10.5);

  // Decision Checkboxes (Unchecked)
  doc.setFont('helvetica', 'bold');
  doc.text('Decision:', margin + 6, y + 17);

  // Checkbox 1: ACCEPT
  doc.setDrawColor(...colors.navyDark);
  doc.rect(margin + 20, y + 14.2, 3.5, 3.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(22, 101, 52);
  doc.text('ACCEPT', margin + 25, y + 17);

  // Checkbox 2: ACCEPT WITH OPEN ITEMS
  doc.setDrawColor(...colors.navyDark);
  doc.rect(margin + 48, y + 14.2, 3.5, 3.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(2, 132, 199);
  doc.text('ACCEPT WITH OPEN NON-BLOCKING ITEMS', margin + 53, y + 17);

  // Checkbox 3: HOLD
  doc.setDrawColor(...colors.navyDark);
  doc.rect(margin + 130, y + 14.2, 3.5, 3.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(180, 83, 9);
  doc.text('HOLD', margin + 135, y + 17);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...colors.textPrimary);
  doc.text('Date:     ________________________', margin + 6, y + 23.5);
  doc.text('Time:     ________________________', margin + 65, y + 23.5);

  doc.text('Signature:  _______________________________________________________', margin + 6, y + 30.5);

  y += 42;

  // Signature Block 2: BUSINESS MANAGING DIRECTOR
  doc.setFillColor(...colors.bgMuted);
  doc.setDrawColor(...colors.borderDark);
  doc.roundedRect(margin, y, contentWidth, 38, 1.5, 1.5, 'FD');

  doc.setFillColor(...colors.accentCyan);
  doc.rect(margin, y, 3, 38, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...colors.navyDark);
  doc.text('AUTHORITY 2: BUSINESS MANAGING DIRECTOR (Commercial, Legal & Operational Authority)', margin + 6, y + 4.8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(...colors.textPrimary);
  doc.text('Name:  ___________________________________________________________', margin + 6, y + 10.5);

  // Decision Checkboxes (Unchecked)
  doc.setFont('helvetica', 'bold');
  doc.text('Decision:', margin + 6, y + 17);

  // Checkbox 1: ACCEPT
  doc.setDrawColor(...colors.navyDark);
  doc.rect(margin + 20, y + 14.2, 3.5, 3.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(22, 101, 52);
  doc.text('ACCEPT', margin + 25, y + 17);

  // Checkbox 2: ACCEPT WITH OPEN ITEMS
  doc.setDrawColor(...colors.navyDark);
  doc.rect(margin + 48, y + 14.2, 3.5, 3.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(2, 132, 199);
  doc.text('ACCEPT WITH OPEN NON-BLOCKING ITEMS', margin + 53, y + 17);

  // Checkbox 3: HOLD
  doc.setDrawColor(...colors.navyDark);
  doc.rect(margin + 130, y + 14.2, 3.5, 3.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(180, 83, 9);
  doc.text('HOLD', margin + 135, y + 17);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...colors.textPrimary);
  doc.text('Date:     ________________________', margin + 6, y + 23.5);
  doc.text('Time:     ________________________', margin + 65, y + 23.5);

  doc.text('Signature:  _______________________________________________________', margin + 6, y + 30.5);

  y += 42;

  // Final Governance Status Card
  doc.setFillColor(...colors.navyDark);
  doc.roundedRect(margin, y, contentWidth, 14, 1.5, 1.5, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(...colors.accentCyan);
  doc.text('FINAL GOVERNANCE STATUS BEFORE RECORDED SIGNATURES:', margin + 5, y + 5);

  doc.setFontSize(9.5);
  doc.setTextColor(...colors.accentAmber);
  doc.text('EXECUTIVE REVIEW = PENDING HUMAN DECISION', margin + 5, y + 10.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(203, 213, 225);
  doc.text('(Review phase only. Zero production deployments or DNS modifications authorized.)', margin + 95, y + 10.5);

  // End Page 3
  drawRunningHeader(3, 3);
  drawRunningFooter(3, 3);

  const outputPath = path.resolve(process.cwd(), 'TRUFOCUS_FINAL_EXECUTIVE_REVIEW.pdf');
  const pdfBytes = doc.output('arraybuffer');
  fs.writeFileSync(outputPath, Buffer.from(pdfBytes));
  console.log('Executive Review PDF generated successfully at:', outputPath);
  console.log('File size:', fs.statSync(outputPath).size, 'bytes');
}

createExecutiveReviewPdf();
