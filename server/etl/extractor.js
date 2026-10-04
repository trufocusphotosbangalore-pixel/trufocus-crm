/**
 * TRUFOCUS STUDIO ERP — PHASE 3A DATA EXTRACTOR
 * 
 * Extracts and unbundles legacy data from snapshots or Firestore/LocalStorage
 * through the read-only legacy guard. Flattens legacy monolithic arrays into
 * canonical entity collections.
 */

import path from 'path';
import { loadSnapshot } from './snapshotManager.js';
import { createReadOnlyFirestoreProxy, createReadOnlyLocalStorageProxy, guardMetrics } from './legacyGuard.js';

/**
 * Extracts and unbundles all legacy collections into standard record arrays.
 */
export function extractLegacyData({
  snapshotPath = path.resolve(process.cwd(), 'data/snapshots/legacy_snapshot_20261003.json'),
  rawSnapshot = null,
  firestoreClient = null,
  localStorageStore = null
} = {}) {
  let collections = {};
  let source = 'snapshot';
  let snapshotId = null;
  let snapshotSha256 = null;

  if (rawSnapshot) {
    collections = rawSnapshot.payload?.collections || rawSnapshot.collections || {};
    snapshotId = rawSnapshot.snapshot_id || 'in-memory-snapshot';
    snapshotSha256 = rawSnapshot.sha256 || 'calculated-sha256';
    source = 'in_memory_snapshot';
  } else if (snapshotPath) {
    const loaded = loadSnapshot(snapshotPath);
    collections = loaded.payload?.collections || {};
    snapshotId = loaded.snapshot_id;
    snapshotSha256 = loaded.sha256;
    source = `snapshot_file:${path.basename(snapshotPath)}`;
  } else if (firestoreClient) {
    // If live Firestore client is provided, proxy through read-only guard
    const guardedFirestore = createReadOnlyFirestoreProxy(firestoreClient);
    // In live mode, collection data would be read here through guarded proxy
    source = 'live_firestore_guarded';
  }

  // Guard localStorage reads if provided
  if (localStorageStore) {
    const guardedStorage = createReadOnlyLocalStorageProxy(localStorageStore);
    // We could read keys starting with trufocus_
  }

  // Helper to flatten Firestore 'main' array wrappers
  const unbundleCollection = (raw) => {
    if (!raw) return [];
    if (!Array.isArray(raw)) {
      if (typeof raw === 'object' && raw.data) {
        return Array.isArray(raw.data) ? raw.data : [raw.data];
      }
      return [raw];
    }

    const flat = [];
    for (const item of raw) {
      if (item && item.id === 'main' && Array.isArray(item.data)) {
        // Monolithic array wrapper: [{ id: 'main', data: [...] }]
        flat.push(...item.data);
      } else if (item && typeof item === 'object' && item.data && typeof item.data === 'object' && !Array.isArray(item.data)) {
        // Doc wrapper: { id: 'acc_xxx', data: { ...fields } }
        flat.push({ ...item.data, _legacy_doc_id: item.id });
      } else if (item && typeof item === 'object') {
        flat.push(item);
      }
    }
    return flat;
  };

  const rawWorkOrders = unbundleCollection(collections.work_orders);
  const rawPayments = unbundleCollection(collections.finance_payments);
  const rawPortals = unbundleCollection(collections.customer_portals);
  const rawTeamMembers = unbundleCollection(collections.team_members);
  const rawEnquiries = unbundleCollection(collections.enquiries);
  const rawClientRequests = unbundleCollection(collections.client_requests);
  const rawPostProduction = unbundleCollection(collections.post_production);
  const rawSettings = unbundleCollection(collections.settings);

  // Business profile usually has single object in data
  let rawBusinessProfile = {};
  if (collections.business_profile) {
    if (Array.isArray(collections.business_profile) && collections.business_profile[0]?.data) {
      rawBusinessProfile = collections.business_profile[0].data;
    } else if (collections.business_profile.data) {
      rawBusinessProfile = collections.business_profile.data;
    } else {
      rawBusinessProfile = collections.business_profile;
    }
  }

  // Deduplicate raw team members (e.g. suresh appeared as both standalone doc and in 'main')
  const seenMemberIds = new Set();
  const dedupedTeamMembers = [];
  for (const member of rawTeamMembers) {
    const id = member.id || member._legacy_doc_id || member.email;
    if (id && !seenMemberIds.has(id)) {
      seenMemberIds.add(id);
      dedupedTeamMembers.push(member);
    }
  }

  const extractionSummary = {
    source,
    snapshot_id: snapshotId,
    snapshot_sha256: snapshotSha256,
    extracted_at: new Date().toISOString(),
    record_counts: {
      work_orders: rawWorkOrders.length,
      finance_payments: rawPayments.length,
      customer_portals: rawPortals.length,
      team_members: dedupedTeamMembers.length,
      enquiries: rawEnquiries.length,
      client_requests: rawClientRequests.length,
      post_production: rawPostProduction.length,
      settings: rawSettings.length,
      business_profile_present: Boolean(Object.keys(rawBusinessProfile).length)
    },
    guard_metrics: guardMetrics.getMetrics()
  };

  return {
    summary: extractionSummary,
    data: {
      work_orders: rawWorkOrders,
      finance_payments: rawPayments,
      customer_portals: rawPortals,
      team_members: dedupedTeamMembers,
      enquiries: rawEnquiries,
      client_requests: rawClientRequests,
      post_production: rawPostProduction,
      settings: rawSettings,
      business_profile: rawBusinessProfile
    }
  };
}
