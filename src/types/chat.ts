import type { Timestamp } from 'firebase/firestore';

export const VALIDATION_LIMITS = {
  ID_MAX_LEN: 128,
  DISPLAY_NAME_MAX_LEN: 80,
  PHOTO_URL_MAX_LEN: 500,
  SERVER_NAME_MAX_LEN: 60,
  CHANNEL_NAME_MAX_LEN: 50,
  CHANNEL_DESC_MAX_LEN: 200,
  MESSAGE_TEXT_MAX_LEN: 2000,
  INVITE_CODE_MIN_LEN: 6,
  INVITE_CODE_MAX_LEN: 32,
  MAX_VOICE_PARTICIPANTS: 5,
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

export interface UserMembership {
  serverId: string;
  userId: string;
  serverName: string;
  serverIconColor: string;
  role: MemberRole;
  joinedAt: Timestamp | null;
}

export interface ChatServer {
  id: string;
  name: string;
  iconColor: string;
  ownerId: string;
  defaultInviteCode: string;
  createdAt: Timestamp | null;
}

export interface ServerMember {
  uid: string;
  displayName: string;
  photoURL: string;
  role: MemberRole;
  inviteCode?: string;
  joinedAt: Timestamp | null;
}

export interface TextChannel {
  id: string;
  serverId: string;
  name: string;
  description: string;
  type?: ChannelType;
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
