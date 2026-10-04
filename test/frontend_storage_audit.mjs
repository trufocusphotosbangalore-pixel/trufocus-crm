/**
 * TRUFOCUS STUDIO ERP — PHASE 5 FRONTEND LOCALSTORAGE AUDIT SCANNER
 * Module: test/frontend_storage_audit.mjs
 * 
 * Audits frontend codebase for localStorage / sessionStorage usage:
 * - ALLOWED: UI theme, drawer state, column preferences, sidebar collapse
 * - FORBIDDEN: business records, customers, work orders, payments, invoices, ledger, files, auth tokens
 */

import fs from 'fs';
import path from 'path';

export function scanFrontendStorage(srcDir = 'src') {
  const root = path.resolve(process.cwd(), srcDir);
  const results = {
    totalFilesScanned: 0,
    storageUsages: [],
    allowedCount: 0,
    forbiddenCount: 0,
    forbiddenViolations: []
  };

  const ALLOWED_KEYS = [
    'theme',
    'sidebar',
    'collapsed',
    'column',
    'columns',
    'table_settings',
    'view_mode',
    'grid',
    'filter_pref',
    'recent_search',
    'drawer',
    'color-scheme',
    'trufocus_ui_preferences'
  ];

  const FORBIDDEN_BUSINESS_PATTERNS = [
    'customer',
    'work_order',
    'workorder',
    'payment',
    'invoice',
    'ledger',
    'deliverable',
    'enquiry',
    'quotation',
    'token',
    'jwt',
    'secret',
    'credential',
    'role',
    'permission'
  ];

  function walk(dir) {
    const files = fs.readdirSync(dir);
    for (const file of files) {
      const fullPath = path.join(dir, file);
      const stat = fs.statSync(fullPath);
      if (stat.isDirectory()) {
        walk(fullPath);
      } else if (/\.(ts|tsx|js|jsx)$/.test(file)) {
        results.totalFilesScanned++;
        const content = fs.readFileSync(fullPath, 'utf-8');
        const lines = content.split('\n');

        lines.forEach((line, idx) => {
          if (line.includes('localStorage') || line.includes('sessionStorage')) {
            const relPath = path.relative(process.cwd(), fullPath);
            const lowerLine = line.toLowerCase();

            // Check if forbidden pattern matches
            const matchedForbidden = FORBIDDEN_BUSINESS_PATTERNS.find(pat => lowerLine.includes(pat));
            const matchedAllowed = ALLOWED_KEYS.find(key => lowerLine.includes(key));

            // Legacy comments or type definitions vs actual storage write/read
            const isComment = line.trim().startsWith('//') || line.trim().startsWith('*');
            if (isComment) return;

            let classification = 'ALLOWED';
            let rationale = 'UI preference or display state';

            if (matchedForbidden && !matchedAllowed) {
              // Check if it's reading auth token from storage or business data
              if (lowerLine.includes('setitem') || lowerLine.includes('getitem')) {
                classification = 'FORBIDDEN';
                rationale = `Business data pattern '${matchedForbidden}' accessed via LocalStorage`;
                results.forbiddenCount++;
                results.forbiddenViolations.push({
                  file: relPath,
                  line: idx + 1,
                  code: line.trim(),
                  classification,
                  rationale
                });
              }
            } else {
              results.allowedCount++;
            }

            results.storageUsages.push({
              file: relPath,
              line: idx + 1,
              code: line.trim(),
              classification,
              rationale
            });
          }
        });
      }
    }
  }

  walk(root);
  return results;
}

// Standalone execution
if (process.argv[1] && process.argv[1].includes('frontend_storage_audit.mjs')) {
  console.log('Scanning frontend for LocalStorage / SessionStorage usage...');
  const res = scanFrontendStorage();
  console.log(`Scanned ${res.totalFilesScanned} files.`);
  console.log(`Allowed UI usages: ${res.allowedCount}`);
  console.log(`Forbidden business data violations: ${res.forbiddenCount}`);

  if (res.forbiddenViolations.length > 0) {
    console.error('VIOLATIONS DETECTED:', JSON.stringify(res.forbiddenViolations, null, 2));
    process.exit(1);
  } else {
    console.log('✅ FRONTEND STORAGE AUDIT CLEAN: No business records stored in LocalStorage.');
  }
}
