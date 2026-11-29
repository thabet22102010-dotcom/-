import type { Timestamp } from 'firebase/firestore';

export const VALIDATION_LIMITS = {
  ID_MAX_LEN: 128,
  PAIR_ID_MAX_LEN: 260,
  DISPLAY_NAME_MAX_LEN: 80,
  PHOTO_URL_MAX_LEN: 500,
  SERVER_NAME_MAX_LEN: 60,
  CHANNEL_NAME_MAX_LEN: 50,
  CHANNEL_DESC_MAX_LEN: 200,
  MESSAGE_TEXT_MAX_LEN: 2000,
  LAST_MESSAGE_TEXT_MAX_LEN: 160,
  INVITE_CODE_MIN_LEN: 6,
  INVITE_CODE_MAX_LEN: 32,
  MAX_VOICE_PARTICIPANTS: 5,
  MAX_MUTED_SERVERS: 100,
  MAX_MUTED_CHANNELS: 200,
  MAX_MUTED_DMS: 200,
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  HEX_COLOR_PATTERN: /^#[0-9a-fA-F]{6}$/,
} as const;

export const SERVER_COLOR_PALETTE = [
  '#5865F2', // Indigo
  '#0EA5E9', // Sky
  '#10B981', // Emerald
  '#F59E0B', // Amber
  '#EC4899', // Rose
  '#8B5CF6', // Violet
  '#EF4444', // Crimson
  '#14B8A6', // Teal
] as const;

export type MemberRole = 'owner' | 'member';
export type ChannelType = 'text' | 'voice';
export type NotificationType = 'friend_request' | 'server_invite' | 'dm_message';

export interface UserProfile {
  uid: string;
  displayName: string;
  photoURL: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface UserMembership {
  serverId: string;
  userId: string;
  serverName: string;
  serverIconColor: string;
  role: MemberRole;
  kicked?: boolean;
  joinedAt: Timestamp | null;
}

export interface UserFriend {
  uid: string;
  displayName: string;
  photoURL: string;
  dmId: string;
  createdAt: Timestamp | null;
}

export interface FriendRequest {
  id: string;
  fromUid: string;
  fromName: string;
  fromPhotoURL: string;
  toUid: string;
  toName: string;
  toPhotoURL: string;
  status: 'pending';
  createdAt: Timestamp | null;
}

export interface DirectMessageThread {
  id: string;
  participants: string[];
  messageCount: number;
  lastMessageText?: string;
  lastMessageSenderId?: string;
  lastMessageSenderName?: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface DirectMessage {
  id: string;
  dmId: string;
  senderId: string;
  senderName: string;
  senderPhotoURL: string;
  text: string;
  createdAt: Timestamp | null;
}

export interface UserNotification {
  id: string;
  recipientId: string;
  type: NotificationType;
  title: string;
  body: string;
  fromUid: string;
  fromName: string;
  fromPhotoURL: string;
  serverId?: string;
  serverName?: string;
  serverIconColor?: string;
  inviteCode?: string;
  dmId?: string;
  read: boolean;
  createdAt: Timestamp | null;
}

export interface NotificationSettings {
  enableServerMessages: boolean;
  enableDirectMessages: boolean;
  enableFriendRequests: boolean;
  enableServerInvites: boolean;
  enableBrowserNotifications: boolean;
  mutedServerIds: string[];
  mutedChannelIds: string[];
  mutedDmIds: string[];
  updatedAt?: Timestamp | null;
}

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  enableServerMessages: true,
  enableDirectMessages: true,
  enableFriendRequests: true,
  enableServerInvites: true,
  enableBrowserNotifications: false,
  mutedServerIds: [],
  mutedChannelIds: [],
  mutedDmIds: [],
};

export interface ReadState {
  targetId: string;
  lastReadCount: number;
  updatedAt: Timestamp | null;
}

export interface ChatServer {
  id: string;
  name: string;
  iconColor: string;
  ownerId: string;
  defaultInviteCode: string;
  createdAt: Timestamp | null;
}

export interface ServerBan {
  uid: string;
  displayName: string;
  bannedBy: string;
  createdAt: Timestamp | null;
}

export interface ServerMember {
  uid: string;
  displayName: string;
  photoURL: string;
  role: MemberRole;
  inviteCode?: string;
  serverMuted?: boolean;
  serverDeafened?: boolean;
  joinedAt: Timestamp | null;
}

export interface TextChannel {
  id: string;
  serverId: string;
  name: string;
  description: string;
  type?: ChannelType;
  messageCount?: number;
  lastMessageAt?: Timestamp | null;
  lastMessageSenderId?: string;
  lastMessageSenderName?: string;
  lastMessageText?: string;
  createdBy: string;
  createdAt: Timestamp | null;
}

export interface VoiceParticipant {
  uid: string;
  displayName: string;
  photoURL: string;
  isMuted: boolean;
  isDeafened: boolean;
  isSpeaking: boolean;
  isCameraOn?: boolean;
  isScreenSharing?: boolean;
  serverMuted?: boolean;
  serverDeafened?: boolean;
  joinedAt: Timestamp | null;
}

export interface ChatMessage {
  id: string;
  serverId: string;
  channelId: string;
  senderId: string;
  senderName: string;
  senderPhotoURL: string;
  text: string;
  createdAt: Timestamp | null;
}

export interface ServerInvite {
  code: string;
  serverId: string;
  serverName: string;
  serverIconColor: string;
  createdBy: string;
  active: boolean;
  createdAt: Timestamp | null;
}
