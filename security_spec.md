# Security Specification — Forja Gym Management System

## 1. Data Invariants
1. **Authorized Single-Gym Administrators**: Only verified Google accounts whose email is in `['mauri24serassio@gmail.com', 'EMAIL_DEL_DUEÑO_DEL_GIMNASIO']` may create, read, or mutate `/gyms/{gymId}` or any subcollection (`plans`, `members`, `routines`, `transactions`, `attendance`, `messages`). `isGymOwnerPath(gymId)` and `/gyms/{gymId}` creation both enforce this email allowlist plus `request.auth.uid == gymId`.
2. **Master Gate Isolation**: Every gym subcollection checks `get(/databases/$(database)/documents/gyms/$(gymId)).data.ownerId == request.auth.uid`, `isGymOwnerPath(gymId)`, and `incoming().ownerId == request.auth.uid`.
3. **Member Portal Split & Anti-Enumeration (`portalByDni/{dniKey}`)**:
   - Document IDs are 64-char SHA-256 hashes of `DNI + 4-digit PIN`, preventing brute-force DNI enumeration.
   - `allow list` is `false`.
   - `create` and `update` are separated: `create` requires an authorized admin (`isAdmin()`) with `incoming().ownerId == request.auth.uid`; `update` additionally enforces `resource.data.ownerId == request.auth.uid` and `incoming().ownerId == existing().ownerId`.
4. **Portal Messages Parent Ownership (`portalByDni/{dniKey}/messages`)**: Only an authorized admin (`isAdmin()`) can `create` messages, and only when the parent `/portalByDni/{dniKey}` document belongs to `request.auth.uid` (`ownerId == request.auth.uid`). Members holding the hashed key can read (`get`/`list`) only messages whose `targetPortalKey == dniKey` and update ONLY `read: true`.
5. **Full Routine Exercise List Validation**: `isValidRoutine` and `isValidPortalSummary` validate every item in `exercises` / `routineExercises` (indices `0..24`), not only index `0`.
6. **Referential & Financial Integrity**: Transactions and attendance entries referencing a non-empty `memberId` require the target member document to exist. Transactions are immutable (no client `update`). Timestamps must equal `request.time`.

## 2. Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Create**: Creating `/gyms/user1/members/m1` with `request.auth == null`.
2. **Unverified Email Bypass**: Creating `/gyms/user1` with `email_verified: false`.
3. **Cross-Tenant Member List Scraping**: Attempting `list` on `/gyms/user1/members` without authorized admin ownership.
4. **OwnerId Spoofing on Create**: Authorized admin creating `/gyms/user1/members/m1` with `ownerId: "user2"`.
5. **OwnerId Mutation on Update**: Updating `/gyms/user1/members/m1` changing `ownerId` to `"user2"`.
6. **Shadow / Ghost Field Injection**: Creating a member with an extra undeclared key `isAdmin: true`.
7. **ID Poisoning**: Creating `/gyms/user1/members/bad$id!` or a >128 char document ID.
8. **Negative/Zero Transaction Amount**: Creating a transaction with `amount: -500` or `amount: 0`.
9. **Client Timestamp Forgery**: Creating a transaction with a client-supplied past timestamp instead of `request.time`.
10. **Invalid DateKey Format**: Creating an attendance record with `dateKey: "09-12-2026"` instead of `YYYY-MM-DD`.
11. **Ledger Tampering (Update on Immutable Transaction)**: Attempting `update` on `/gyms/user1/transactions/tx1`.
12. **Orphaned Member Reference**: Creating a transaction with `memberId: "missing_member_id"`.
13. **Unauthorized Google Account Creating Gym**: Verified Google user `intruso@gmail.com` attempting `create` on `/gyms/attacker_uid`.
14. **Unauthorized Google Account Writing Portal**: Verified Google user `intruso@gmail.com` attempting `create` or `update` on `/portalByDni/{portalHash}`.
15. **Portal Update OwnerId Mismatch**: Updating `/portalByDni/{portalHash}` when `resource.data.ownerId != request.auth.uid`.
16. **Portal Message Parent Owner Mismatch**: Creating `/portalByDni/{portalHash}/messages/msg_1` when parent `/portalByDni/{portalHash}` is missing or owned by another UID.
17. **Invalid Exercise Beyond Index 0**: Creating `/gyms/user1/routines/rt_1` with a valid `exercises[0]` and an invalid `exercises[1]` (`sets: 0` or `mediaUrl: "http://unsafe"`).
