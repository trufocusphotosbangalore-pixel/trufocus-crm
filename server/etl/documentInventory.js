/**
 * TRUFOCUS STUDIO ERP — PHASE 3A DOCUMENT & STORAGE INVENTORY
 * 
 * Catalogs embedded base64 assets, documents, and external links from legacy data.
 * Computes SHA-256 content hashes, detects duplicates, and generates
 * Cloudflare R2 / AWS S3 target storage migration mapping.
 */

import crypto from 'crypto';

/**
 * Detects if a string is a base64 data URI or raw base64 string.
 */
function parseBase64(str) {
  if (typeof str !== 'string' || str.length < 50) return null;

  // Data URI pattern: data:image/png;base64,xxxx
  const dataUriMatch = str.match(/^data:([a-zA-Z0-9/+-]+);base64,(.+)$/s);
  if (dataUriMatch) {
    try {
      const mimeType = dataUriMatch[1];
      const buffer = Buffer.from(dataUriMatch[2], 'base64');
      return { mimeType, buffer };
    } catch {
      return null;
    }
  }

  // Raw base64 check
  if (/^[A-Za-z0-9+/=]+$/.test(str.replace(/\s+/g, ''))) {
    try {
      const buffer = Buffer.from(str, 'base64');
      if (buffer.length > 32) {
        let mimeType = 'application/octet-stream';
        // Check magic bytes
        if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4E && buffer[3] === 0x47) {
          mimeType = 'image/png';
        } else if (buffer[0] === 0xFF && buffer[1] === 0xD8 && buffer[2] === 0xFF) {
          mimeType = 'image/jpeg';
        } else if (buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46) {
          mimeType = 'application/pdf';
        }
        return { mimeType, buffer };
      }
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Builds complete document and file inventory across all legacy records.
 */
export function buildDocumentInventory({
  businessProfile = {},
  customerPortals = [],
  workOrders = [],
  tenantId = '9b1deb4d-3b7d-4a11-9a79-22a07c30d001'
} = {}) {
  const binaryAssets = [];
  const externalLinks = [];
  const shaIndex = new Map(); // sha256 -> binaryAsset

  let totalRawBytes = 0;
  let totalUniqueBytes = 0;
  let duplicateCount = 0;

  // Helper to catalog an asset
  const catalogItem = ({ entityType, entityId, fieldName, value }) => {
    if (!value || typeof value !== 'string') return;

    const base64Info = parseBase64(value);
    if (base64Info) {
      const { mimeType, buffer } = base64Info;
      const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
      const byteSize = buffer.length;
      totalRawBytes += byteSize;

      const ext = mimeType === 'image/png' ? 'png' : (mimeType === 'image/jpeg' ? 'jpg' : (mimeType === 'application/pdf' ? 'pdf' : 'bin'));
      const targetR2Key = `tenants/${tenantId}/assets/${fieldName}_${sha256.slice(0, 16)}.${ext}`;

      const asset = {
        id: `doc-${sha256.slice(0, 12)}`,
        entity_type: entityType,
        entity_id: entityId,
        field_name: fieldName,
        mime_type: mimeType,
        byte_size: byteSize,
        sha256,
        target_r2_key: targetR2Key,
        is_duplicate: false,
        primary_asset_id: null
      };

      if (shaIndex.has(sha256)) {
        duplicateCount++;
        asset.is_duplicate = true;
        asset.primary_asset_id = shaIndex.get(sha256).id;
      } else {
        totalUniqueBytes += byteSize;
        shaIndex.set(sha256, asset);
      }

      binaryAssets.push(asset);
    } else if (value.startsWith('http://') || value.startsWith('https://')) {
      externalLinks.push({
        entity_type: entityType,
        entity_id: entityId,
        field_name: fieldName,
        url: value,
        domain: new URL(value).hostname
      });
    }
  };

  // 1. Scan Business Profile
  if (businessProfile) {
    const profileId = businessProfile.id || 'business_profile_main';
    const candidateFields = [
      'logo_url', 'dark_logo_url', 'white_logo_url', 'favicon_url',
      'qr_code_url', 'cover_image_url'
    ];
    for (const f of candidateFields) {
      catalogItem({
        entityType: 'business_profile',
        entityId: profileId,
        fieldName: f,
        value: businessProfile[f]
      });
    }
  }

  // 2. Scan Customer Portals
  for (const portal of customerPortals) {
    catalogItem({
      entityType: 'customer_portal',
      entityId: portal.id,
      fieldName: 'qr_code_url',
      value: portal.qr_code_url
    });
    catalogItem({
      entityType: 'customer_portal',
      entityId: portal.id,
      fieldName: 'share_link',
      value: portal.share_link
    });
  }

  // 3. Scan Work Orders
  for (const wo of workOrders) {
    catalogItem({
      entityType: 'work_order',
      entityId: wo.id,
      fieldName: 'contract_url',
      value: wo.contract_url
    });
    catalogItem({
      entityType: 'work_order',
      entityId: wo.id,
      fieldName: 'pinterest_link',
      value: wo.pinterest_link
    });
    catalogItem({
      entityType: 'work_order',
      entityId: wo.id,
      fieldName: 'google_map_link',
      value: wo.google_map_link
    });
  }

  // Sort assets deterministically
  binaryAssets.sort((a, b) => a.id.localeCompare(b.id));
  externalLinks.sort((a, b) => a.url.localeCompare(b.url));

  return {
    metrics: {
      total_binary_assets: binaryAssets.length,
      unique_binary_assets: shaIndex.size,
      duplicate_binary_assets: duplicateCount,
      total_raw_bytes: totalRawBytes,
      total_unique_bytes: totalUniqueBytes,
      total_external_links: externalLinks.length,
      storage_reduction_bytes: totalRawBytes - totalUniqueBytes
    },
    binary_assets: binaryAssets,
    external_links: externalLinks,
    r2_migration_plan: Array.from(shaIndex.values()).map(asset => ({
      sha256: asset.sha256,
      target_bucket_key: asset.target_r2_key,
      mime_type: asset.mime_type,
      size_bytes: asset.byte_size,
      original_entity: `${asset.entity_type}:${asset.field_name}`
    }))
  };
}
