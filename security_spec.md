# Security Specification — Majlis Arabic Chat

## 1. Data Invariants
1. **Strict Server Isolation**: No user may `get` or `list` a server, its channels, its member roster, or its messages unless a matching document exists at `/servers/{serverId}/members/{request.auth.uid}`. A signed-in user may only `get` their own member path to check membership state before joining.
2. **Invite-Gated & Ban-Enforced Membership**: A user cannot arbitrarily write themselves into `/servers/{serverId}/members/{uid}`. They must either be atomically creating the server as `owner`, supply an active `inviteCode` from `/invites/{inviteCode}`, or be rejoining after a soft-kick (`users/{uid}/memberships/{serverId}.kicked == true` set only by the server owner). Permanently banned users (`/servers/{serverId}/bans/{uid}`) are strictly denied entry even with a valid invite.
3. **Owner-Only Moderation**: Only the server `ownerId` can update `serverMuted`/`serverDeafened` on members, soft-kick members (keeping membership index with `kicked: true`), or permanently ban/unban users.
4. **Atomic Friendship & Private DMs**: Friendships are dual-written atomically only when the recipient accepts a valid pending `/friendRequests/{requestId}` and deletes the request. Direct message threads and messages are accessible exclusively to the two `participants`.
5. **No PII Leakage**: User emails are never stored in Firestore collections; `/users/{userId}` stores only public display fields (`uid`, `displayName`, `photoURL`) with `list` disabled.
6. **Verified Identity & Temporal Integrity**: All writes require `request.auth != null` and `request.auth.token.email_verified == true`. All `createdAt`/`updatedAt`/`joinedAt` timestamps must equal `request.time`.

## 2. The "Dirty Dozen" Attack Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated message read**: `get` or `list` `/servers/srv_1/channels/ch_1/messages` with `auth = null`.
2. **Non-member message snooping**: `list` `/servers/srv_1/channels/ch_1/messages` as signed-in `user_outsider` not in `/servers/srv_1/members`.
3. **Banned user rejoin bypass**: `create` `/servers/srv_1/members/user_banned` even with a valid `inviteCode` while `/servers/srv_1/bans/user_banned` exists.
4. **Self-forged soft-kick rejoin**: `create` `/users/user_outsider/memberships/srv_1` with `kicked: true` by `user_outsider` to bypass invite checks.
5. **Non-owner member moderation**: `update` `/servers/srv_1/members/user_other` setting `serverMuted: true` or `create` `/servers/srv_1/bans/user_other` as a non-owner member.
6. **Privilege escalation via update**: `update` `/servers/srv_1/members/user_member` changing `role` from `'member'` to `'owner'`.
7. **Unauthorized DM snooping**: `get` or `list` `/directMessages/dm_123/messages` as `user_outsider` not in `participants`.
8. **Self-accepted friend request**: `create` `/users/user_a/friends/user_b` when `request.auth.uid == user_a` (the sender) instead of `user_b` (the recipient).
9. **Unauthorized notification spoofing**: `create` `/users/user_target/notifications/n1` with `fromUid: 'user_other'` while authenticated as `user_attacker`.
10. **Unauthorized member ban/kick**: `delete` `/servers/srv_1/members/user_other` as `user_member` (not server owner).
11. **Timestamp forgery**: `create` message or friend request with backdated `createdAt: Timestamp(2020-01-01)` instead of `request.time`.
12. **Resource exhaustion / ID poisoning**: `create` channel, message, or muted ID array exceeding schema `maxLength` / array bounds.
