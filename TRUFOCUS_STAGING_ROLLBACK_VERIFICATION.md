# TRUFOCUS STUDIO ERP — STAGING ROLLBACK & TEARDOWN RUNBOOK
**Verification Timestamp:** 2026-10-03T14:51:20.446Z  
**Recovery Time Objective (RTO):** < 15 Minutes  

---

## 1. TEARDOWN SEQUENCE

In the event of an operational anomaly or when staging testing concludes:

1. **Step 1 (Frontend):** Terminate Netlify site distribution `trufocus-crm-netlify.netlify.app` (Duration: ~1 min).
2. **Step 2 (DNS):** Withdraw CNAME record `api-staging.trufocus.photos` from Cloudflare DNS (Duration: ~1 min).
3. **Step 3 (API Compute):** Stop staging Fastify container cluster (Duration: ~2 min).
4. **Step 4 (Database):** Execute `DROP DATABASE trufocus_staging;` on staging DB host (Duration: ~2 min).
5. **Step 5 (Redis Cache):** Flush staging Redis keys: `redis-cli -n 1 KEYS "trufocus:staging:*" | xargs redis-cli -n 1 DEL` (Duration: ~1 min).
6. **Step 6 (R2 Storage):** Purge staging bucket `trufocus-storage-staging` (Duration: ~3 min).

**ROLLBACK IMPACT ON PRODUCTION:** `ZERO PRODUCTION IMPACT (100% AIR-GAPPED)`
