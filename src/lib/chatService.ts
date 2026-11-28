import type { User } from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  deleteDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  VALIDATION_LIMITS,
  type ChannelType,
  type ServerInvite,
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

function safeDisplayName(user: User): string {
  const raw = (user.displayName || user.email?.split('@')[0] || 'مستخدم').trim();
  return raw.slice(0, VALIDATION_LIMITS.DISPLAY_NAME_MAX_LEN) || 'مستخدم';
}

function safePhotoURL(user: User): string {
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
    joinedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'servers', serverId, 'channels', channelId), {
    id: channelId,
    serverId,
    name: 'عام',
    description: 'القناة الرئيسية للدردشة والترحيب بالأعضاء',
    type: 'text',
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

  try {
    await setDoc(
      doc(db, 'servers', params.serverId, 'channels', params.channelId, 'messages', messageId),
      {
        id: messageId,
        serverId: params.serverId,
        channelId: params.channelId,
        senderId: params.user.uid,
        senderName: safeDisplayName(params.user),
        senderPhotoURL: safePhotoURL(params.user),
        text: cleanText,
        createdAt: serverTimestamp(),
      }
    );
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
  const path = `servers/${invite.serverId}/members/${user.uid}`;

  try {
    const existingMember = await getDoc(memberRef);
    if (existingMember.exists()) {
      // Ensure membership index exists too
      const existingIndex = await getDoc(membershipRef);
      if (!existingIndex.exists()) {
        await setDoc(membershipRef, {
          serverId: invite.serverId,
          userId: user.uid,
          serverName: invite.serverName,
          serverIconColor: invite.serverIconColor,
          role: (existingMember.data().role as 'owner' | 'member') || 'member',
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

    batch.set(membershipRef, {
      serverId: invite.serverId,
      userId: user.uid,
      serverName: invite.serverName,
      serverIconColor: invite.serverIconColor,
      role: 'member',
      joinedAt: serverTimestamp(),
    });

    await batch.commit();
    return invite.serverId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function kickMember(params: {
  serverId: string;
  targetUid: string;
}): Promise<void> {
  const path = `servers/${params.serverId}/members/${params.targetUid}`;
  const batch = writeBatch(db);
  batch.delete(doc(db, 'servers', params.serverId, 'members', params.targetUid));
  batch.delete(doc(db, 'users', params.targetUid, 'memberships', params.serverId));

  try {
    await batch.commit();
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
