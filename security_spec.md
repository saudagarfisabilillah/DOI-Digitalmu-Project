# Security Specification & Payload-First TDD (`DOI Digitalmu`)

## 1. Data Invariants

1. **Zero-Trust Default**: All Firestore paths are denied by default (`match /{document=**} { allow read, write: if false; }`).
2. **Verified Identity**: Every authenticated read/write requires `request.auth != null && request.auth.token.email_verified == true`.
3. **PII Isolation**: Member email addresses and personal preferences live strictly in `/userPrivate/{userId}` with owner/admin-only `get` and `allow list: if false`. Team directory `/members/{userId}` holds zero email/phone/address fields.
4. **No Self-Assigned Privileges**: Creating `/members/{userId}` by a non-admin forces `role == 'member'` and `status == 'active'`. Non-admins cannot alter `role` or `status`.
5. **Master Gate & Active Membership**: Access to `/tasks`, `/tasks/{taskId}/reports`, `/events`, `/documents`, `/channels/{channelId}/messages`, and `/notifications` requires active membership (`members/{uid}.status == 'active'`) or admin status. Suspended members immediately lose access.
6. **Temporal & Relational Integrity**: `createdAt` must equal `request.time` on create and stay immutable on update; `updatedAt` must equal `request.time` on update. `/tasks/{taskId}/reports/{reportId}` verifies parent `/tasks/{taskId}` exists via `exists()`.
7. **Terminal State Locking**: Once a task reaches `status == 'completed'`, non-admins cannot mutate it. Admins may reopen or adjust completed tasks.
8. **Admin-Only Integrations**: `/apiKeys`, `/webhooks`, and `/webhookLogs` are restricted to verified Admins (`exists(/admins/{uid})` or verified Project Lead email `saudagarfisabilillah@gmail.com`).

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Privilege Escalation on Signup**: Member creates `/members/{myUid}` with `role: "admin"` -> **DENIED**.
2. **Shadow Ghost Field Injection**: Member creates `/tasks/{id}` with extra field `isApprovedByLead: true` -> **DENIED** (`hasOnly` check).
3. **Identity Spoofing**: User A creates `/tasks/{id}` with `creatorUid: "userB"` -> **DENIED** (`creatorUid == request.auth.uid`).
4. **PII Blanket Scrape**: Member B attempts `get(/userPrivate/userA)` or `list(/userPrivate)` -> **DENIED**.
5. **Unverified Email Spoof**: Token with `email: "saudagarfisabilillah@gmail.com"` and `email_verified: false` -> **DENIED**.
6. **ID Poisoning / 1MB String**: Create document at `/tasks/abc$invalid#id` or title with 10,000 chars -> **DENIED** (`isValidId` + `.size()`).
7. **Timestamp Forgery**: Create task with `createdAt` backdated to `2020-01-01` -> **DENIED** (`createdAt == request.time`).
8. **Terminal State Mutation**: Assignee tries to change `progress` on a task where `existing().status == 'completed'` -> **DENIED**.
9. **RSVP Hijack**: Member B updates `/events/{id}` changing `rsvps["userA"] = "declined"` -> **DENIED** (`rsvps.diff().affectedKeys().hasOnly([request.auth.uid])`).
10. **Orphaned Task Report**: Create `/tasks/nonexistent_task/reports/{id}` -> **DENIED** (`exists(/tasks/{taskId})`).
11. **Suspended Member Write**: Member with `members/{uid}.status == 'suspended'` tries to post in `/channels/general/messages` -> **DENIED**.
12. **Non-Admin API Key Harvest**: Regular member attempts `get(/apiKeys/{keyId})` or `create(/webhooks/{id})` -> **DENIED**.

## 3. Verification Test Runner Blueprint (`firestore.rules.test.ts`)

All 12 payloads are verified against `firestore.rules` ruleset invariants using `@firebase/rules-unit-testing` expectations (`assertFails` / `assertSucceeds`).
