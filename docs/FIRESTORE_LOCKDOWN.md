# Firestore lockdown runbook

Goal: stop the Firestore database being readable and writable by anyone.
Rules file: [`firestore.rules`](../firestore.rules).

Do the steps **in order**. Each step is safe on its own; only step 5 changes
who can access the data, and it can be rolled back in one click.

## 0. Prerequisites (done)

- Backups: `Downloads\Patch\trufocus-backup-database-and-local-2026-11-29.json`
  and `trufocus-backup-live-browser-2026-11-29.json` (keep private).
- The ₹1,00,000 payment (WO-2026-002, 14 Nov, receipt RCT-WO-2026-002-2) is
  back in the database. The app now merges local-only payments up to the
  database on sign-in, so opening the CRM after the write quota resets
  restores it; confirm it shows in Finances on a second device.

## 1. Deploy the app changes

The commit that adds this file also makes the app:
- sync and open realtime listeners only after a Firebase sign-in;
- treat failed reads as errors (never as "empty", never overwrite the cloud);
- merge payments / post-production / portals record-by-record instead of
  replacing the local copy;
- send the sign-in token on its direct REST fallback calls.

These work with the database open or locked.

## 2. Create a service account key for the Netlify functions

Firebase console → ⚙️ Project settings → **Service accounts** →
**Generate new private key**. A `.json` file downloads.
Treat it like a password: never commit it, never email it.

## 3. Add it to Netlify

Netlify → the site → **Site configuration → Environment variables** →
Add variable (scope: **Functions**):

| Key | Value (from the downloaded JSON) |
|---|---|
| `FIREBASE_SA_CLIENT_EMAIL` | `client_email` |
| `FIREBASE_SA_PRIVATE_KEY` | `private_key` (the whole `-----BEGIN PRIVATE KEY-----…` text) |

Then **Deploys → Trigger deploy → Deploy site** so functions pick them up.
Afterwards delete the downloaded `.json` from the computer.

## 4. Turn off self sign-up

Firebase console → Authentication → **Settings → User actions** →
untick **Enable create (sign-up)**. (Accounts are added by the owner in the
console; strangers then cannot create Firebase accounts with the public key.)

## 5. Publish the rules

Firebase console → Firestore Database → **Rules** → replace the editor
content with `firestore.rules` → **Publish**.

Optional check first: the **Rules Playground** on the same page — simulate a
`get` on `/databases/(default)/documents/work_orders/main` unauthenticated
(expect **denied**) and authenticated as `owner@trufocusphotos.com`
(expect **allowed**).

## 6. Test immediately

- Sign in to the live CRM as the owner: Dashboard, Work Orders, Finances load.
- Reload: still signed in, data still there.
- Submit the public enquiry form from a phone (not signed in): it shows the
  thank-you screen, and the enquiry appears in Enquiries.

## Rollback

Firebase console → Firestore → **Rules** → history (clock icon) → select the
previous version → **Publish**. Takes effect within about a minute.

## Adding a team member to the CRM later

1. Firebase console → Authentication → Users → **Add user**.
2. Add their email to `isStudioStaff()` in `firestore.rules` and publish.
