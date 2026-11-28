# Security Specification — Majlis Arabic Chat

## 1. Data Invariants
1. **Strict Server Isolation**: No user may `get` or `list` a server, its channels, its member roster, or its messages unless a matching document exists at `/servers/{serverId}/members/{request.auth.uid}`.
2. **Invite-Gated Membership**: A user cannot arbitrarily write themselves into `/servers/{serverId}/members/{uid}`. They must either be atomically creating the server as `owner`, or supply an active, valid `inviteCode` from `/invites/{inviteCode}` whose `serverId` matches.
3. **Atomic Dual-Write Integrity**: Creating or joining a server must atomically write both `/servers/{serverId}/members/{uid}` and `/users/{uid}/memberships/{serverId}` via `existsAfter`/`getAfter`.
4. **Owner Moderation Authority**: Only the server `ownerId` can kick non-owner members, delete channels, update server metadata, or delete any message in the server. Message authors may also delete their own messages while they remain members.
5. **No PII Leakage**: User emails are never stored in Firestore collections; user profile docs are readable only by their owner.
6. **Verified Identity & Temporal Integrity**: All writes require `request.auth != null` and `request.auth.token.email_verified == true`. All `createdAt`/`updatedAt`/`joinedAt` timestamps must equal `request.time`.

## 2. The "Dirty Dozen" Attack Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated message read**: `get` or `list` `/servers/srv_1/channels/ch_1/messages` with `auth = null`.
2. **Non-member message snooping**: `list` `/servers/srv_1/channels/ch_1/messages` as signed-in `user_outsider` not in `/servers/srv_1/members`.
3. **Non-member channel creation**: `create` `/servers/srv_1/channels/ch_hack` as `user_outsider`.
4. **Self-join without invite**: `create` `/servers/srv_1/members/user_outsider` with `role: 'member'` and missing or bogus `inviteCode`.
5. **Privilege escalation on join**: `create` `/servers/srv_1/members/user_outsider` with `role: 'owner'` on an existing server owned by `user_owner`.
6. **Privilege escalation via update**: `update` `/servers/srv_1/members/user_member` changing `role` from `'member'` to `'owner'`.
7. **Shadow field injection**: `create` message with extra field `{ isPinnedAdmin: true }` rejected by `hasOnly`.
8. **Sender spoofing**: `create` message with `senderId: 'user_owner'` while authenticated as `user_member`.
9. **Unauthorized message deletion**: `delete` `/servers/srv_1/channels/ch_1/messages/msg_owner` as `user_member` (not owner, not author).
10. **Unauthorized member kick**: `delete` `/servers/srv_1/members/user_other` as `user_member` (not server owner).
11. **Timestamp forgery**: `create` message with backdated `createdAt: Timestamp(2020-01-01)` instead of `request.time`.
12. **Resource exhaustion / ID poisoning**: `create` channel or message with 1,500-char ID or 5,000-char `text` exceeding `maxLength`.
