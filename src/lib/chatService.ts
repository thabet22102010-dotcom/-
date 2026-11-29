import type { User } from 'firebase/auth';
import {
  deleteDoc,
  doc,
  getDoc,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  VALIDATION_LIMITS,
  type ChannelType,
  type FriendRequest,
  type NotificationSettings,
  type ServerInvite,
  type UserMembership,
  type UserProfile,
} from '../types/chat';

function generateSafeId(prefix: string, length = 12): string {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let suffix = '';
  for (let i = 0; i < length; i++) {
    suffix += chars[bytes[i] % chars.length];
  }
  return `${prefix}_${suffix}`;
}

export function getPairId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('__');
}

export function generateInviteCode(length = 10): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let code = '';
  for (let i = 0; i < length; i++) {
    code += chars[bytes[i] % chars.length];
  }
  return code;
}

export function extractInviteCode(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  try {
    if (trimmed.includes('://') || trimmed.includes('invite=')) {
      const url = new URL(trimmed.startsWith('http') ? trimmed : `https://example.com/${trimmed}`);
      const param = url.searchParams.get('invite');
      if (param) return param.trim();
    }
  } catch {
    // Fallback to raw code parsing
  }
  return trimmed.replace(/^.*invite=/, '').split('&')[0].trim();
}

export function safeDisplayName(user: User): string {
  const raw = (user.displayName || user.email?.split('@')[0] || 'مستخدم').trim();
  return raw.slice(0, VALIDATION_LIMITS.DISPLAY_NAME_MAX_LEN) || 'مستخدم';
}

export function safePhotoURL(user: User): string {
  return (user.photoURL || '').slice(0, VALIDATION_LIMITS.PHOTO_URL_MAX_LEN);
}

export async function syncUserProfile(user: User): Promise<void> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const displayName = safeDisplayName(user);
  const photoURL = safePhotoURL(user);

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        displayName,
        photoURL,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(
        userRef,
        {
          displayName,
          photoURL,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function createServer(params: {
  name: string;
  iconColor: string;
  user: User;
}): Promise<{ serverId: string; channelId: string; inviteCode: string }> {
  const cleanName = params.name.trim().slice(0, VALIDATION_LIMITS.SERVER_NAME_MAX_LEN);
  if (!cleanName) {
    throw new Error('اسم السيرفر مطلوب');
  }
  const iconColor = VALIDATION_LIMITS.HEX_COLOR_PATTERN.test(params.iconColor)
    ? params.iconColor
    : '#5865F2';

  const serverId = generateSafeId('srv', 14);
  const channelId = generateSafeId('ch', 12);
  const inviteCode = generateInviteCode(10);
  const displayName = safeDisplayName(params.user);
  const photoURL = safePhotoURL(params.user);

  const batch = writeBatch(db);

  batch.set(doc(db, 'servers', serverId), {
    id: serverId,
    name: cleanName,
    iconColor,
    ownerId: params.user.uid,
    defaultInviteCode: inviteCode,
    createdAt: serverTimestamp(),
  });

  batch.set(doc(db, 'servers', serverId, 'members', params.user.uid), {
    uid: params.user.uid,
    displayName,
    photoURL,
    role: 'owner',
    joinedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', params.user.uid, 'memberships', serverId), {
    serverId,
    userId: params.user.uid,
    serverName: cleanName,
    serverIconColor: iconColor,
    role: 'owner',
    kicked: false,
    joinedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'servers', serverId, 'channels', channelId), {
    id: channelId,
    serverId,
    name: 'عام',
    description: 'القناة الرئيسية للدردشة والترحيب بالأعضاء',
    type: 'text',
    messageCount: 0,
    createdBy: params.user.uid,
    createdAt: serverTimestamp(),
  });

  batch.set(doc(db, 'invites', inviteCode), {
    code: inviteCode,
    serverId,
    serverName: cleanName,
    serverIconColor: iconColor,
    createdBy: params.user.uid,
    active: true,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return { serverId, channelId, inviteCode };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `servers/${serverId}`);
  }
}

export async function createChannel(params: {
  serverId: string;
  name: string;
  description: string;
  type?: ChannelType;
  user: User;
}): Promise<string> {
  const cleanName = params.name
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, VALIDATION_LIMITS.CHANNEL_NAME_MAX_LEN);
  if (!cleanName) {
    throw new Error('اسم القناة مطلوب');
  }
  const cleanDesc = params.description.trim().slice(0, VALIDATION_LIMITS.CHANNEL_DESC_MAX_LEN);
  const channelId = generateSafeId('ch', 12);
  const channelType: ChannelType = params.type === 'voice' ? 'voice' : 'text';
  const path = `servers/${params.serverId}/channels/${channelId}`;

  try {
    await setDoc(doc(db, 'servers', params.serverId, 'channels', channelId), {
      id: channelId,
      serverId: params.serverId,
      name: cleanName,
      description: cleanDesc,
      type: channelType,
      messageCount: 0,
      createdBy: params.user.uid,
      createdAt: serverTimestamp(),
    });
    return channelId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteChannel(params: {
  serverId: string;
  channelId: string;
}): Promise<void> {
  const path = `servers/${params.serverId}/channels/${params.channelId}`;
  try {
    await deleteDoc(doc(db, 'servers', params.serverId, 'channels', params.channelId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function sendMessage(params: {
  serverId: string;
  channelId: string;
  text: string;
  user: User;
}): Promise<void> {
  const cleanText = params.text.trim().slice(0, VALIDATION_LIMITS.MESSAGE_TEXT_MAX_LEN);
  if (!cleanText) return;

  const messageId = generateSafeId('msg', 16);
  const path = `servers/${params.serverId}/channels/${params.channelId}/messages/${messageId}`;
  const senderName = safeDisplayName(params.user);
  const senderPhotoURL = safePhotoURL(params.user);

  const batch = writeBatch(db);
  batch.set(
    doc(db, 'servers', params.serverId, 'channels', params.channelId, 'messages', messageId),
    {
      id: messageId,
      serverId: params.serverId,
      channelId: params.channelId,
      senderId: params.user.uid,
      senderName,
      senderPhotoURL,
      text: cleanText,
      createdAt: serverTimestamp(),
    }
  );

  batch.update(doc(db, 'servers', params.serverId, 'channels', params.channelId), {
    messageCount: increment(1),
    lastMessageAt: serverTimestamp(),
    lastMessageSenderId: params.user.uid,
    lastMessageSenderName: senderName,
    lastMessageText: cleanText.slice(0, VALIDATION_LIMITS.LAST_MESSAGE_TEXT_MAX_LEN),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteMessage(params: {
  serverId: string;
  channelId: string;
  messageId: string;
}): Promise<void> {
  const path = `servers/${params.serverId}/channels/${params.channelId}/messages/${params.messageId}`;
  try {
    await deleteDoc(
      doc(db, 'servers', params.serverId, 'channels', params.channelId, 'messages', params.messageId)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function lookupInvite(rawCode: string): Promise<ServerInvite | null> {
  const code = extractInviteCode(rawCode);
  if (
    !code ||
    code.length < VALIDATION_LIMITS.INVITE_CODE_MIN_LEN ||
    code.length > VALIDATION_LIMITS.INVITE_CODE_MAX_LEN ||
    !VALIDATION_LIMITS.ID_PATTERN.test(code)
  ) {
    return null;
  }

  const path = `invites/${code}`;
  try {
    const snap = await getDoc(doc(db, 'invites', code));
    if (!snap.exists()) return null;
    const data = snap.data() as ServerInvite;
    if (!data.active) return null;
    return data;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createNewInvite(params: {
  serverId: string;
  serverName: string;
  serverIconColor: string;
  isOwner: boolean;
  user: User;
}): Promise<string> {
  const code = generateInviteCode(10);
  const path = `invites/${code}`;

  const batch = writeBatch(db);
  batch.set(doc(db, 'invites', code), {
    code,
    serverId: params.serverId,
    serverName: params.serverName.slice(0, VALIDATION_LIMITS.SERVER_NAME_MAX_LEN),
    serverIconColor: params.serverIconColor,
    createdBy: params.user.uid,
    active: true,
    createdAt: serverTimestamp(),
  });

  if (params.isOwner) {
    batch.update(doc(db, 'servers', params.serverId), {
      defaultInviteCode: code,
    });
  }

  try {
    await batch.commit();
    return code;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function joinServerByInvite(params: {
  invite: ServerInvite;
  user: User;
}): Promise<string> {
  const { invite, user } = params;
  const memberRef = doc(db, 'servers', invite.serverId, 'members', user.uid);
  const membershipRef = doc(db, 'users', user.uid, 'memberships', invite.serverId);
  const banRef = doc(db, 'servers', invite.serverId, 'bans', user.uid);
  const path = `servers/${invite.serverId}/members/${user.uid}`;

  try {
    const banSnap = await getDoc(banRef);
    if (banSnap.exists()) {
      throw new Error('تم حظرك نهائيًا من هذا السيرفر ولا يمكنك الانضمام إليه.');
    }

    const existingMember = await getDoc(memberRef);
    const existingIndex = await getDoc(membershipRef);

    if (existingMember.exists()) {
      if (!existingIndex.exists()) {
        await setDoc(membershipRef, {
          serverId: invite.serverId,
          userId: user.uid,
          serverName: invite.serverName,
          serverIconColor: invite.serverIconColor,
          role: (existingMember.data().role as 'owner' | 'member') || 'member',
          kicked: false,
          joinedAt: serverTimestamp(),
        });
      }
      return invite.serverId;
    }

    const batch = writeBatch(db);
    batch.set(memberRef, {
      uid: user.uid,
      displayName: safeDisplayName(user),
      photoURL: safePhotoURL(user),
      role: 'member',
      inviteCode: invite.code,
      joinedAt: serverTimestamp(),
    });

    if (existingIndex.exists()) {
      const wasKicked = existingIndex.data()?.kicked === true;
      batch.update(membershipRef, {
        ...(wasKicked ? { kicked: false } : {}),
        serverName: invite.serverName,
        serverIconColor: invite.serverIconColor,
      });
    } else {
      batch.set(membershipRef, {
        serverId: invite.serverId,
        userId: user.uid,
        serverName: invite.serverName,
        serverIconColor: invite.serverIconColor,
        role: 'member',
        kicked: false,
        joinedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return invite.serverId;
  } catch (error) {
    if (error instanceof Error && error.message.includes('حظرك')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function rejoinKickedServer(params: {
  membership: UserMembership;
  user: User;
}): Promise<string> {
  const { membership, user } = params;
  const serverId = membership.serverId;
  const memberRef = doc(db, 'servers', serverId, 'members', user.uid);
  const membershipRef = doc(db, 'users', user.uid, 'memberships', serverId);
  const banRef = doc(db, 'servers', serverId, 'bans', user.uid);
  const path = `servers/${serverId}/members/${user.uid}`;

  try {
    const banSnap = await getDoc(banRef);
    if (banSnap.exists()) {
      throw new Error('تم حظرك نهائيًا من هذا السيرفر.');
    }

    const batch = writeBatch(db);
    batch.set(memberRef, {
      uid: user.uid,
      displayName: safeDisplayName(user),
      photoURL: safePhotoURL(user),
      role: 'member',
      joinedAt: serverTimestamp(),
    });
    batch.update(membershipRef, {
      kicked: false,
    });
    await batch.commit();
    return serverId;
  } catch (error) {
    if (error instanceof Error && error.message.includes('حظرك')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function setMemberModeration(params: {
  serverId: string;
  targetUid: string;
  serverMuted: boolean;
  serverDeafened: boolean;
  voiceChannelId?: string | null;
}): Promise<void> {
  const path = `servers/${params.serverId}/members/${params.targetUid}`;
  try {
    await updateDoc(doc(db, 'servers', params.serverId, 'members', params.targetUid), {
      serverMuted: params.serverMuted,
      serverDeafened: params.serverDeafened,
    });

    if (params.voiceChannelId) {
      try {
        await updateDoc(
          doc(
            db,
            'servers',
            params.serverId,
            'channels',
            params.voiceChannelId,
            'voiceParticipants',
            params.targetUid
          ),
          {
            serverMuted: params.serverMuted,
            serverDeafened: params.serverDeafened,
            ...(params.serverMuted || params.serverDeafened
              ? { isMuted: true, isSpeaking: false }
              : {}),
            ...(params.serverDeafened ? { isDeafened: true } : {}),
          }
        );
      } catch {
        // Ignore if participant already left the voice channel
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function softKickMember(params: {
  serverId: string;
  targetUid: string;
  voiceChannelId?: string | null;
}): Promise<void> {
  const path = `servers/${params.serverId}/members/${params.targetUid}`;
  const batch = writeBatch(db);
  batch.delete(doc(db, 'servers', params.serverId, 'members', params.targetUid));
  batch.update(doc(db, 'users', params.targetUid, 'memberships', params.serverId), {
    kicked: true,
  });

  try {
    await batch.commit();
    if (params.voiceChannelId) {
      deleteDoc(
        doc(
          db,
          'servers',
          params.serverId,
          'channels',
          params.voiceChannelId,
          'voiceParticipants',
          params.targetUid
        )
      ).catch(() => {});
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function banMember(params: {
  serverId: string;
  targetUid: string;
  targetDisplayName: string;
  ownerUid: string;
  voiceChannelId?: string | null;
}): Promise<void> {
  const path = `servers/${params.serverId}/bans/${params.targetUid}`;
  const batch = writeBatch(db);
  batch.set(doc(db, 'servers', params.serverId, 'bans', params.targetUid), {
    uid: params.targetUid,
    displayName: params.targetDisplayName.slice(0, VALIDATION_LIMITS.DISPLAY_NAME_MAX_LEN) || 'عضو',
    bannedBy: params.ownerUid,
    createdAt: serverTimestamp(),
  });
  batch.delete(doc(db, 'servers', params.serverId, 'members', params.targetUid));
  batch.delete(doc(db, 'users', params.targetUid, 'memberships', params.serverId));

  try {
    await batch.commit();
    if (params.voiceChannelId) {
      deleteDoc(
        doc(
          db,
          'servers',
          params.serverId,
          'channels',
          params.voiceChannelId,
          'voiceParticipants',
          params.targetUid
        )
      ).catch(() => {});
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function unbanMember(params: {
  serverId: string;
  targetUid: string;
}): Promise<void> {
  const path = `servers/${params.serverId}/bans/${params.targetUid}`;
  try {
    await deleteDoc(doc(db, 'servers', params.serverId, 'bans', params.targetUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function leaveServer(params: {
  serverId: string;
  uid: string;
}): Promise<void> {
  const path = `servers/${params.serverId}/members/${params.uid}`;
  const batch = writeBatch(db);
  batch.delete(doc(db, 'servers', params.serverId, 'members', params.uid));
  batch.delete(doc(db, 'users', params.uid, 'memberships', params.serverId));

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteServer(params: {
  serverId: string;
  uid: string;
}): Promise<void> {
  const path = `servers/${params.serverId}`;
  const batch = writeBatch(db);
  batch.delete(doc(db, 'servers', params.serverId));
  batch.delete(doc(db, 'users', params.uid, 'memberships', params.serverId));

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function removeStaleMembership(params: {
  serverId: string;
  uid: string;
}): Promise<void> {
  const path = `users/${params.uid}/memberships/${params.serverId}`;
  try {
    await deleteDoc(doc(db, 'users', params.uid, 'memberships', params.serverId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/* ---------------- Friends & Direct Messages ---------------- */

export async function sendFriendRequest(params: {
  targetUid: string;
  user: User;
}): Promise<void> {
  const cleanTargetUid = params.targetUid.trim();
  if (!cleanTargetUid || !VALIDATION_LIMITS.ID_PATTERN.test(cleanTargetUid)) {
    throw new Error('معرّف المستخدم غير صالح.');
  }
  if (cleanTargetUid === params.user.uid) {
    throw new Error('لا يمكنك إضافة نفسك كصديق.');
  }

  const friendRef = doc(db, 'users', params.user.uid, 'friends', cleanTargetUid);
  const existingFriend = await getDoc(friendRef);
  if (existingFriend.exists()) {
    throw new Error('هذا المستخدم موجود بالفعل في قائمة أصدقائك.');
  }

  const targetProfileRef = doc(db, 'users', cleanTargetUid);
  let targetProfile: UserProfile | null = null;
  try {
    const snap = await getDoc(targetProfileRef);
    if (!snap.exists()) {
      throw new Error('لم يتم العثور على مستخدم بهذا المعرّف.');
    }
    targetProfile = snap.data() as UserProfile;
  } catch (error) {
    if (error instanceof Error && error.message.includes('لم يتم العثور')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.GET, `users/${cleanTargetUid}`);
  }

  const requestId = getPairId(params.user.uid, cleanTargetUid);
  const requestRef = doc(db, 'friendRequests', requestId);
  try {
    const existingReq = await getDoc(requestRef);
    if (existingReq.exists()) {
      const reqData = existingReq.data() as FriendRequest;
      if (reqData.fromUid === params.user.uid) {
        throw new Error('تم إرسال طلب صداقة لهذا المستخدم مسبقًا.');
      }
      throw new Error('لديك طلب صداقة وارد من هذا المستخدم بالفعل، يمكنك قبوله من قائمة الطلبات.');
    }
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('مسبقًا') || error.message.includes('بالفعل'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.GET, `friendRequests/${requestId}`);
  }

  const fromName = safeDisplayName(params.user);
  const fromPhotoURL = safePhotoURL(params.user);
  const notifId = generateSafeId('ntf', 14);

  const batch = writeBatch(db);
  batch.set(requestRef, {
    id: requestId,
    fromUid: params.user.uid,
    fromName,
    fromPhotoURL,
    toUid: cleanTargetUid,
    toName: targetProfile.displayName.slice(0, VALIDATION_LIMITS.DISPLAY_NAME_MAX_LEN),
    toPhotoURL: (targetProfile.photoURL || '').slice(0, VALIDATION_LIMITS.PHOTO_URL_MAX_LEN),
    status: 'pending',
    createdAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', cleanTargetUid, 'notifications', notifId), {
    id: notifId,
    recipientId: cleanTargetUid,
    type: 'friend_request',
    title: 'طلب صداقة جديد',
    body: `أرسل لك ${fromName} طلب صداقة`.slice(0, 240),
    fromUid: params.user.uid,
    fromName,
    fromPhotoURL,
    dmId: requestId,
    read: false,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `friendRequests/${requestId}`);
  }
}

export async function acceptFriendRequest(params: {
  request: FriendRequest;
  user: User;
}): Promise<string> {
  const { request, user } = params;
  const dmId = request.id;
  const myName = safeDisplayName(user);
  const myPhotoURL = safePhotoURL(user);

  const dmRef = doc(db, 'directMessages', dmId);
  let dmExists = false;
  try {
    const dmSnap = await getDoc(dmRef);
    dmExists = dmSnap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `directMessages/${dmId}`);
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'users', user.uid, 'friends', request.fromUid), {
    uid: request.fromUid,
    displayName: request.fromName,
    photoURL: request.fromPhotoURL,
    dmId,
    createdAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', request.fromUid, 'friends', user.uid), {
    uid: user.uid,
    displayName: myName,
    photoURL: myPhotoURL,
    dmId,
    createdAt: serverTimestamp(),
  });

  if (!dmExists) {
    batch.set(dmRef, {
      id: dmId,
      participants: [user.uid, request.fromUid].sort(),
      messageCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  batch.delete(doc(db, 'friendRequests', request.id));

  try {
    await batch.commit();
    return dmId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}/friends/${request.fromUid}`);
  }
}

export async function declineOrCancelFriendRequest(requestId: string): Promise<void> {
  const path = `friendRequests/${requestId}`;
  try {
    await deleteDoc(doc(db, 'friendRequests', requestId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function removeFriend(params: {
  uid: string;
  friendUid: string;
}): Promise<void> {
  const path = `users/${params.uid}/friends/${params.friendUid}`;
  const batch = writeBatch(db);
  batch.delete(doc(db, 'users', params.uid, 'friends', params.friendUid));
  batch.delete(doc(db, 'users', params.friendUid, 'friends', params.uid));

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function ensureDirectMessageThread(params: {
  uid: string;
  friendUid: string;
}): Promise<string> {
  const dmId = getPairId(params.uid, params.friendUid);
  const dmRef = doc(db, 'directMessages', dmId);
  try {
    const snap = await getDoc(dmRef);
    if (!snap.exists()) {
      await setDoc(dmRef, {
        id: dmId,
        participants: [params.uid, params.friendUid].sort(),
        messageCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return dmId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `directMessages/${dmId}`);
  }
}

export async function sendDirectMessage(params: {
  dmId: string;
  recipientUid: string;
  text: string;
  user: User;
}): Promise<void> {
  const cleanText = params.text.trim().slice(0, VALIDATION_LIMITS.MESSAGE_TEXT_MAX_LEN);
  if (!cleanText) return;

  const messageId = generateSafeId('dm', 16);
  const notifId = generateSafeId('ntf', 14);
  const senderName = safeDisplayName(params.user);
  const senderPhotoURL = safePhotoURL(params.user);
  const path = `directMessages/${params.dmId}/messages/${messageId}`;

  const batch = writeBatch(db);
  batch.set(doc(db, 'directMessages', params.dmId, 'messages', messageId), {
    id: messageId,
    dmId: params.dmId,
    senderId: params.user.uid,
    senderName,
    senderPhotoURL,
    text: cleanText,
    createdAt: serverTimestamp(),
  });

  batch.update(doc(db, 'directMessages', params.dmId), {
    messageCount: increment(1),
    lastMessageText: cleanText.slice(0, VALIDATION_LIMITS.LAST_MESSAGE_TEXT_MAX_LEN),
    lastMessageSenderId: params.user.uid,
    lastMessageSenderName: senderName,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', params.recipientUid, 'notifications', notifId), {
    id: notifId,
    recipientId: params.recipientUid,
    type: 'dm_message',
    title: `رسالة خاصة من ${senderName}`.slice(0, 120),
    body: cleanText.slice(0, 240),
    fromUid: params.user.uid,
    fromName: senderName,
    fromPhotoURL: senderPhotoURL,
    dmId: params.dmId,
    read: false,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteDirectMessage(params: {
  dmId: string;
  messageId: string;
}): Promise<void> {
  const path = `directMessages/${params.dmId}/messages/${params.messageId}`;
  try {
    await deleteDoc(doc(db, 'directMessages', params.dmId, 'messages', params.messageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function inviteFriendToServer(params: {
  friendUid: string;
  membership: UserMembership;
  user: User;
}): Promise<void> {
  const { friendUid, membership, user } = params;
  const serverPath = `servers/${membership.serverId}`;
  let inviteCode = '';

  try {
    const serverSnap = await getDoc(doc(db, 'servers', membership.serverId));
    if (serverSnap.exists()) {
      const code = serverSnap.data().defaultInviteCode as string | undefined;
      if (code) {
        const invSnap = await getDoc(doc(db, 'invites', code));
        if (invSnap.exists() && invSnap.data().active) {
          inviteCode = code;
        }
      }
    }

    if (!inviteCode) {
      inviteCode = await createNewInvite({
        serverId: membership.serverId,
        serverName: membership.serverName,
        serverIconColor: membership.serverIconColor,
        isOwner: membership.role === 'owner',
        user,
      });
    }

    const notifId = generateSafeId('ntf', 14);
    const senderName = safeDisplayName(user);
    const senderPhotoURL = safePhotoURL(user);

    await setDoc(doc(db, 'users', friendUid, 'notifications', notifId), {
      id: notifId,
      recipientId: friendUid,
      type: 'server_invite',
      title: `دعوة إلى سيرفر ${membership.serverName}`.slice(0, 120),
      body: `دعاك ${senderName} للانضمام إلى سيرفر "${membership.serverName}"`.slice(0, 240),
      fromUid: user.uid,
      fromName: senderName,
      fromPhotoURL: senderPhotoURL,
      serverId: membership.serverId,
      serverName: membership.serverName.slice(0, VALIDATION_LIMITS.SERVER_NAME_MAX_LEN),
      serverIconColor: membership.serverIconColor,
      inviteCode,
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, serverPath);
  }
}

/* ---------------- Notifications & Read States ---------------- */

export async function markNotificationRead(params: {
  uid: string;
  notifId: string;
}): Promise<void> {
  const path = `users/${params.uid}/notifications/${params.notifId}`;
  try {
    await updateDoc(doc(db, 'users', params.uid, 'notifications', params.notifId), {
      read: true,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markAllNotificationsRead(params: {
  uid: string;
  notifIds: string[];
}): Promise<void> {
  if (params.notifIds.length === 0) return;
  const batch = writeBatch(db);
  for (const id of params.notifIds.slice(0, 100)) {
    batch.update(doc(db, 'users', params.uid, 'notifications', id), { read: true });
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${params.uid}/notifications`);
  }
}

export async function deleteNotification(params: {
  uid: string;
  notifId: string;
}): Promise<void> {
  const path = `users/${params.uid}/notifications/${params.notifId}`;
  try {
    await deleteDoc(doc(db, 'users', params.uid, 'notifications', params.notifId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveNotificationSettings(params: {
  uid: string;
  settings: NotificationSettings;
}): Promise<void> {
  const path = `users/${params.uid}/settings/notifications`;
  try {
    await setDoc(doc(db, 'users', params.uid, 'settings', 'notifications'), {
      enableServerMessages: Boolean(params.settings.enableServerMessages),
      enableDirectMessages: Boolean(params.settings.enableDirectMessages),
      enableFriendRequests: Boolean(params.settings.enableFriendRequests),
      enableServerInvites: Boolean(params.settings.enableServerInvites),
      enableBrowserNotifications: Boolean(params.settings.enableBrowserNotifications),
      mutedServerIds: params.settings.mutedServerIds.slice(0, VALIDATION_LIMITS.MAX_MUTED_SERVERS),
      mutedChannelIds: params.settings.mutedChannelIds.slice(0, VALIDATION_LIMITS.MAX_MUTED_CHANNELS),
      mutedDmIds: params.settings.mutedDmIds.slice(0, VALIDATION_LIMITS.MAX_MUTED_DMS),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function markTargetRead(params: {
  uid: string;
  targetId: string;
  lastReadCount: number;
}): Promise<void> {
  const path = `users/${params.uid}/readStates/${params.targetId}`;
  try {
    await setDoc(doc(db, 'users', params.uid, 'readStates', params.targetId), {
      targetId: params.targetId,
      lastReadCount: Math.max(0, params.lastReadCount),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
