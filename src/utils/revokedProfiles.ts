/**
 * Profile ids that only the removed hard-coded login backdoor ever created
 * (it also wrote them to the Firestore `profiles` collection). They are never
 * a verified identity: saved sessions with these ids are discarded, and a real
 * Firebase login must never resolve to one of these profile documents.
 */
export const REVOKED_BACKDOOR_PROFILE_IDS: ReadonlySet<string> = new Set([
  'usr_master_admin',
  'usr_photographer',
  'usr_sales',
  'usr_editor',
])

export function isRevokedBackdoorProfileId(id: string | null | undefined): boolean {
  return Boolean(id && REVOKED_BACKDOOR_PROFILE_IDS.has(id))
}
