/**
 * TRUFOCUS STUDIO ERP — PHASE 3A CUSTOMER DERIVATION & NORMALIZER
 * 
 * Derives normalized customer entities from legacy denormalized work_orders,
 * enquiries, and customer_portals. Implements strict deduplication classification:
 * EXACT_MATCH, LIKELY_DUPLICATE, AMBIGUOUS, and UNMATCHED.
 * 
 * CRITICAL RULE: AMBIGUOUS records (e.g. identical name with differing phone numbers)
 * are NEVER automatically merged.
 */

import crypto from 'crypto';

/**
 * Normalizes phone numbers to standard 10-digit format (Indian mobile).
 */
export function normalizePhone(rawPhone) {
  if (!rawPhone || typeof rawPhone !== 'string') return null;
  // Remove all non-digits
  let digits = rawPhone.replace(/\D/g, '');
  // Strip leading international code 91 if length is 12
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  }
  // Strip leading 0 if length is 11
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  if (digits.length === 10) {
    return digits;
  }
  return digits.length > 0 ? digits : null;
}

/**
 * Normalizes email address.
 */
export function normalizeEmail(rawEmail) {
  if (!rawEmail || typeof rawEmail !== 'string') return null;
  const clean = rawEmail.trim().toLowerCase();
  if (clean.includes('@') && clean.includes('.')) {
    return clean;
  }
  return null;
}

/**
 * Normalizes customer name (trimming whitespace, standardizing internal spaces).
 */
export function normalizeName(rawName) {
  if (!rawName || typeof rawName !== 'string') return 'Unknown Customer';
  return rawName.trim().replace(/\s+/g, ' ');
}

/**
 * Generates a deterministic customer ID from tenant + primary identifier.
 */
function generateDeterministicCustomerId(tenantId, identifier) {
  const hash = crypto.createHash('sha256').update(`${tenantId}:${identifier.toLowerCase()}`).digest('hex');
  // Format as standard UUID format for PostgreSQL compatibility
  return [
    hash.substring(0, 8),
    hash.substring(8, 12),
    '4' + hash.substring(13, 16), // version 4
    '8' + hash.substring(17, 20), // variant
    hash.substring(20, 32)
  ].join('-');
}

export const APPROVED_DISAMBIGUATION_RULES = [
  {
    name: 'maseeha',
    primary_phone: '9535408514',
    alternate_phone: '7204031353',
    matched_phones: ['9535408514', '7204031353'],
    display_name: 'Maseeha',
    decision_ref: 'PHASE_3B_ENGINEERING_DIRECTIVE_APPROVED'
  }
];

/**
 * Derives and deduplicates customer entities from legacy data sources.
 */
export function normalizeCustomers({
  workOrders = [],
  enquiries = [],
  customerPortals = [],
  financePayments = [],
  tenantId = '9b1deb4d-3b7d-4a11-9a79-22a07c30d001', // Trufocus studio tenant
  disambiguationRules = []
} = {}) {
  const customers = [];
  const phoneIndex = new Map(); // phone -> customer
  const emailIndex = new Map(); // email -> customer
  const nameIndex = new Map();  // name.toLowerCase() -> array of customers

  const auditLog = [];
  const metrics = {
    total_sources_scanned: 0,
    exact_matches: 0,
    likely_duplicates: 0,
    ambiguous: 0,
    disambiguated_merges: 0,
    unmatched: 0,
    unique_customers_created: 0
  };

  // Helper to extract customer candidates from work orders
  const candidates = [];

  for (const wo of workOrders) {
    metrics.total_sources_scanned++;
    candidates.push({
      source_type: 'work_order',
      source_id: wo.id,
      name: wo.customer_name,
      phone: wo.mobile,
      alternate_phone: wo.alternate_mobile || wo.whatsapp_number,
      email: wo.email,
      city: wo.city,
      venue: wo.venue,
      created_at: wo.created_at || new Date().toISOString()
    });
  }

  for (const enq of enquiries) {
    metrics.total_sources_scanned++;
    candidates.push({
      source_type: 'enquiry',
      source_id: enq.id,
      name: enq.name || enq.customer_name,
      phone: enq.phone || enq.mobile,
      alternate_phone: null,
      email: enq.email,
      city: enq.city,
      venue: enq.venue,
      created_at: enq.created_at || new Date().toISOString()
    });
  }

  for (const portal of customerPortals) {
    metrics.total_sources_scanned++;
    candidates.push({
      source_type: 'customer_portal',
      source_id: portal.id,
      name: portal.customer_name,
      phone: portal.mobile,
      alternate_phone: null,
      email: null,
      city: null,
      venue: null,
      created_at: portal.created_at || new Date().toISOString()
    });
  }

  // Process each candidate
  for (const cand of candidates) {
    const normName = normalizeName(cand.name);
    const normPhone = normalizePhone(cand.phone);
    const normAltPhone = normalizePhone(cand.alternate_phone);
    const normEmail = normalizeEmail(cand.email);
    const cleanCity = cand.city ? cand.city.trim() : null;

    let matchedCustomer = null;
    let matchType = 'UNMATCHED';
    let matchReason = '';
    let confidence = 0.0;

    // Check if candidate matches an approved disambiguation rule (e.g. Maseeha)
    const matchingRule = disambiguationRules.find(rule => 
      rule.name.toLowerCase() === normName.toLowerCase() &&
      (rule.matched_phones.includes(normPhone) || rule.matched_phones.includes(normAltPhone))
    );

    if (matchingRule) {
      // Check if the single customer entity for this rule already exists
      const existingDisambiguated = customers.find(c => 
        c.disambiguation_ref === matchingRule.decision_ref && 
        c.full_name.toLowerCase() === matchingRule.display_name.toLowerCase()
      );

      if (existingDisambiguated) {
        matchedCustomer = existingDisambiguated;
        matchType = 'DISAMBIGUATED_MERGE';
        matchReason = `Merged under approved directive ${matchingRule.decision_ref}: Primary ${matchingRule.primary_phone}, Alternate ${matchingRule.alternate_phone}`;
        confidence = 1.0;
        metrics.disambiguated_merges++;
      } else {
        // Create the single disambiguated customer entity with primary + alternate mobile
        const primaryKeyId = matchingRule.primary_phone;
        const customerId = generateDeterministicCustomerId(tenantId, primaryKeyId);

        const newCustomer = {
          id: customerId,
          tenant_id: tenantId,
          full_name: matchingRule.display_name,
          primary_phone: matchingRule.primary_phone,
          alternate_phone: matchingRule.alternate_phone,
          email: normEmail,
          city: cleanCity,
          created_at: cand.created_at,
          source_references: [{
            source_type: cand.source_type,
            source_id: cand.source_id,
            name_in_source: cand.name,
            historical_phone: cand.phone
          }],
          classification: 'DISAMBIGUATED_VERIFIED',
          ambiguity_flag: false,
          ambiguity_notes: null,
          disambiguation_ref: matchingRule.decision_ref
        };

        customers.push(newCustomer);
        metrics.unique_customers_created++;

        // Index under both primary and alternate phone numbers
        phoneIndex.set(matchingRule.primary_phone, newCustomer);
        phoneIndex.set(matchingRule.alternate_phone, newCustomer);
        if (normEmail) emailIndex.set(normEmail, newCustomer);
        const nameKey = matchingRule.display_name.toLowerCase();
        if (!nameIndex.has(nameKey)) {
          nameIndex.set(nameKey, []);
        }
        nameIndex.get(nameKey).push(newCustomer);

        auditLog.push({
          source_id: cand.source_id,
          source_type: cand.source_type,
          input_name: cand.name,
          input_phone: cand.phone,
          normalized_phone: normPhone,
          matched_customer_id: customerId,
          match_type: 'DISAMBIGUATED_INITIAL',
          confidence: 1.0,
          reason: `Created single customer entity under ${matchingRule.decision_ref} with primary ${matchingRule.primary_phone} and alternate ${matchingRule.alternate_phone}`
        });

        continue;
      }
    }

    if (!matchedCustomer) {
      // 1. Check EXACT MATCH by Primary Phone
      if (normPhone && phoneIndex.has(normPhone)) {
        matchedCustomer = phoneIndex.get(normPhone);
        matchType = 'EXACT_MATCH';
        matchReason = `Identical primary phone: ${normPhone}`;
        confidence = 1.0;
        metrics.exact_matches++;
      }
      // 2. Check EXACT MATCH by Email
      else if (normEmail && emailIndex.has(normEmail)) {
        matchedCustomer = emailIndex.get(normEmail);
        matchType = 'EXACT_MATCH';
        matchReason = `Identical email: ${normEmail}`;
        confidence = 1.0;
        metrics.exact_matches++;
      }
      // 3. Check Name Matches
      else if (nameIndex.has(normName.toLowerCase())) {
        const existingWithName = nameIndex.get(normName.toLowerCase());

        for (const existing of existingWithName) {
          // If phone numbers differ and both exist -> AMBIGUOUS! NEVER MERGE!
          if (normPhone && existing.primary_phone && normPhone !== existing.primary_phone) {
            matchType = 'AMBIGUOUS';
            matchReason = `Identical name '${normName}' but conflicting phones (Existing: ${existing.primary_phone} vs Candidate: ${normPhone})`;
            confidence = 0.4;
            metrics.ambiguous++;
            matchedCustomer = null; // Stays separate!
            break;
          }
          // If one has phone and one doesn't, but same city -> LIKELY DUPLICATE
          else if (cleanCity && existing.city && cleanCity.toLowerCase() === existing.city.toLowerCase()) {
            matchType = 'LIKELY_DUPLICATE';
            matchReason = `Identical name '${normName}' and matching city '${cleanCity}'`;
            confidence = 0.75;
            metrics.likely_duplicates++;
            // For dry-run, we keep them separate if phone missing, but record recommendation
            matchedCustomer = null;
            break;
          }
        }
      }
    }

    if (matchedCustomer && (matchType === 'EXACT_MATCH' || matchType === 'DISAMBIGUATED_MERGE')) {
      // Append source reference
      matchedCustomer.source_references.push({
        source_type: cand.source_type,
        source_id: cand.source_id,
        name_in_source: cand.name,
        historical_phone: cand.phone
      });
      // Backfill missing fields if candidate has them
      if (!matchedCustomer.email && normEmail) matchedCustomer.email = normEmail;
      if (!matchedCustomer.city && cleanCity) matchedCustomer.city = cleanCity;
      if (!matchedCustomer.alternate_phone && normAltPhone) matchedCustomer.alternate_phone = normAltPhone;

      auditLog.push({
        source_id: cand.source_id,
        source_type: cand.source_type,
        input_name: cand.name,
        input_phone: cand.phone,
        normalized_phone: normPhone,
        matched_customer_id: matchedCustomer.id,
        match_type: matchType,
        confidence,
        reason: matchReason
      });
    } else {
      // Create new customer entity
      const primaryKeyId = normPhone || normEmail || `${normName}_${cand.source_id}`;
      const customerId = generateDeterministicCustomerId(tenantId, primaryKeyId);

      const newCustomer = {
        id: customerId,
        tenant_id: tenantId,
        full_name: normName,
        primary_phone: normPhone,
        alternate_phone: normAltPhone,
        email: normEmail,
        city: cleanCity,
        created_at: cand.created_at,
        source_references: [{
          source_type: cand.source_type,
          source_id: cand.source_id,
          name_in_source: cand.name
        }],
        classification: matchType === 'AMBIGUOUS' ? 'AMBIGUOUS' : (matchType === 'LIKELY_DUPLICATE' ? 'LIKELY_DUPLICATE' : 'UNMATCHED'),
        ambiguity_flag: matchType === 'AMBIGUOUS',
        ambiguity_notes: matchType === 'AMBIGUOUS' ? matchReason : null
      };

      customers.push(newCustomer);
      metrics.unique_customers_created++;
      if (matchType === 'UNMATCHED') metrics.unmatched++;

      // Index customer
      if (normPhone) phoneIndex.set(normPhone, newCustomer);
      if (normEmail) emailIndex.set(normEmail, newCustomer);
      const nameKey = normName.toLowerCase();
      if (!nameIndex.has(nameKey)) {
        nameIndex.set(nameKey, []);
      }
      nameIndex.get(nameKey).push(newCustomer);

      auditLog.push({
        source_id: cand.source_id,
        source_type: cand.source_type,
        input_name: cand.name,
        input_phone: cand.phone,
        normalized_phone: normPhone,
        matched_customer_id: customerId,
        match_type: matchType,
        confidence: matchType === 'AMBIGUOUS' ? confidence : 1.0,
        reason: matchReason || 'Created new customer entity'
      });
    }
  }

  // Sort customers deterministically by ID
  customers.sort((a, b) => a.id.localeCompare(b.id));

  return {
    metrics,
    customers,
    auditLog,
    // Helper to find customer assigned to a specific work order or phone
    getCustomerForWorkOrder: (workOrderId) => {
      return customers.find(c => c.source_references.some(ref => ref.source_id === workOrderId));
    },
    getCustomerByPhone: (phone) => {
      const norm = normalizePhone(phone);
      return norm ? phoneIndex.get(norm) : null;
    }
  };
}
