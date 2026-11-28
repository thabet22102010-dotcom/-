import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  type Timestamp,
} from 'firebase/firestore';
import {
  Crown,
  Hash,
  Headphones,
  Link2,
  LogOut,
  Menu,
  MessageSquarePlus,
  Mic,
  MicOff,
  Moon,
  PhoneOff,
  Plus,
  SendHorizontal,
  ShieldAlert,
  Sun,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './lib/firebase';
import {
  createChannel,
  createNewInvite,
  createServer,
  deleteChannel,
  deleteMessage,
  deleteServer,
  joinServerByInvite,
  kickMember,
  leaveServer,
  lookupInvite,
  removeStaleMembership,
  sendMessage,
  syncUserProfile,
} from './lib/chatService';
import {
  VALIDATION_LIMITS,
  type ChannelType,
  type ChatMessage,
  type ChatServer,
  type ServerInvite,
  type ServerMember,
  type TextChannel,
  type UserMembership,
  type VoiceParticipant,
} from './types/chat';
import { useVoiceChannel } from './hooks/useVoiceChannel';
import { AuthScreen } from './components/AuthScreen';
import { Avatar } from './components/Avatar';
import {
  ConfirmActionModal,
  CreateChannelModal,
  CreateServerModal,
  InviteFriendsModal,
  JoinInviteModal,
} from './components/Modals';
import { OfflineBanner } from './components/OfflineBanner';
import { PWAInstallButton } from './components/PWAInstallButton';

function formatMessageTime(ts: Timestamp | null): string {
  if (!ts) return 'الآن';
  const date = ts.toDate();
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  const timeStr = new Intl.DateTimeFormat('ar-SA', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);

  if (sameDay) return timeStr;

  const dateStr = new Intl.DateTimeFormat('ar-SA', {
    month: 'short',
    day: 'numeric',
  }).format(date);

  return `${dateStr} · ${timeStr}`;
}

export default function App() {
  // Theme state (default: dark mode for comfortable night chat)
  const [isDark, setIsDark] = useState<boolean>(() => {
    const saved = localStorage.getItem('majlis_theme');
    return saved ? saved === 'dark' : true;
  });

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('majlis_theme', isDark ? 'dark' : 'light');
  }, [isDark]);

  // Auth state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Invite URL param handling
  const [pendingInviteCode, setPendingInviteCode] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('invite');
  });

  // Navigation & data state
  const [memberships, setMemberships] = useState<UserMembership[]>([]);
  const [membershipsLoaded, setMembershipsLoaded] = useState(false);
  const [selectedServerId, setSelectedServerId] = useState<string | null>(null);
  const [activeServer, setActiveServer] = useState<ChatServer | null>(null);
  const [channels, setChannels] = useState<TextChannel[]>([]);
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);
  const [members, setMembers] = useState<ServerMember[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);

  // Composer state
  const [messageInput, setMessageInput] = useState('');
  const [sending, setSending] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Responsive drawer & panel state
  const [showMembersPanel, setShowMembersPanel] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [mobileMembersOpen, setMobileMembersOpen] = useState(false);

  // Modals state
  const [showCreateServer, setShowCreateServer] = useState(false);
  const [showCreateChannel, setShowCreateChannel] = useState(false);
  const [createChannelDefaultType, setCreateChannelDefaultType] = useState<ChannelType>('text');
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    destructive?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const [voiceParticipantsByChannel, setVoiceParticipantsByChannel] = useState<
    Record<string, VoiceParticipant[]>
  >({});

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const voice = useVoiceChannel(user);

  const notify = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  useEffect(() => {
    if (voice.errorMessage) {
      notify(voice.errorMessage);
      voice.clearError();
    }
  }, [voice.errorMessage, voice.clearError, notify]);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        await syncUserProfile(nextUser);
      } else {
        setMemberships([]);
        setMembershipsLoaded(false);
        setSelectedServerId(null);
        setActiveServer(null);
        setChannels([]);
        setSelectedChannelId(null);
        setMembers([]);
        setMessages([]);
      }
    });
    return () => unsub();
  }, []);

  // Automatically open Join Modal when signed in with ?invite=CODE
  useEffect(() => {
    if (authReady && user && pendingInviteCode) {
      setShowJoinModal(true);
    }
  }, [authReady, user, pendingInviteCode]);

  // Listen to user's server memberships
  useEffect(() => {
    if (!authReady || !user) return;
    const path = `users/${user.uid}/memberships`;
    const q = query(collection(db, 'users', user.uid, 'memberships'), orderBy('joinedAt', 'asc'));

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const list: UserMembership[] = snapshot.docs.map((d) => d.data() as UserMembership);
        setMemberships(list);
        setMembershipsLoaded(true);

        setSelectedServerId((prev) => {
          if (prev && list.some((m) => m.serverId === prev)) {
            return prev;
          }
          return list.length > 0 ? list[0].serverId : null;
        });
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );

    return () => unsub();
  }, [authReady, user]);

  // Listen to active server document
  useEffect(() => {
    if (!authReady || !user || !selectedServerId) {
      setActiveServer(null);
      return;
    }

    const path = `servers/${selectedServerId}`;
    const unsub = onSnapshot(
      doc(db, 'servers', selectedServerId),
      (snap) => {
        if (!snap.exists()) {
          setActiveServer(null);
          // Clean up stale membership if owner deleted server
          removeStaleMembership({ serverId: selectedServerId, uid: user.uid }).catch(() => {});
          return;
        }
        setActiveServer(snap.data() as ChatServer);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, path);
      }
    );

    return () => unsub();
  }, [authReady, user, selectedServerId]);

  // Listen to channels of active server
  useEffect(() => {
    if (!authReady || !user || !selectedServerId) {
      setChannels([]);
      setSelectedChannelId(null);
      return;
    }

    const path = `servers/${selectedServerId}/channels`;
    const q = query(
      collection(db, 'servers', selectedServerId, 'channels'),
      orderBy('createdAt', 'asc')
    );

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs.map((d) => d.data() as TextChannel);
        setChannels(list);
        const textOnly = list.filter((c) => c.type !== 'voice');
        setSelectedChannelId((prev) => {
          if (prev && textOnly.some((c) => c.id === prev)) return prev;
          return textOnly.length > 0 ? textOnly[0].id : null;
        });
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );

    return () => unsub();
  }, [authReady, user, selectedServerId]);

  const textChannels = useMemo(
    () => channels.filter((c) => c.type !== 'voice'),
    [channels]
  );

  const voiceChannels = useMemo(
    () => channels.filter((c) => c.type === 'voice'),
    [channels]
  );

  // Listen to active voice participants for every voice channel in the selected server
  useEffect(() => {
    if (!authReady || !user || !selectedServerId || voiceChannels.length === 0) {
      setVoiceParticipantsByChannel({});
      return;
    }

    const unsubs = voiceChannels.map((vc) => {
      const path = `servers/${selectedServerId}/channels/${vc.id}/voiceParticipants`;
      const q = query(
        collection(db, 'servers', selectedServerId, 'channels', vc.id, 'voiceParticipants'),
        orderBy('joinedAt', 'asc')
      );
      return onSnapshot(
        q,
        (snapshot) => {
          const list = snapshot.docs.map((d) => d.data() as VoiceParticipant);
          setVoiceParticipantsByChannel((prev) => ({
            ...prev,
            [vc.id]: list,
          }));
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, path);
        }
      );
    });

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, user, selectedServerId, voiceChannels]);

  // Listen to members of active server
  useEffect(() => {
    if (!authReady || !user || !selectedServerId) {
      setMembers([]);
      return;
    }

    const path = `servers/${selectedServerId}/members`;
    const q = query(
      collection(db, 'servers', selectedServerId, 'members'),
      orderBy('joinedAt', 'asc')
    );

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        setMembers(snapshot.docs.map((d) => d.data() as ServerMember));
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );

    return () => unsub();
  }, [authReady, user, selectedServerId]);

  // Listen to real-time messages of active channel
  useEffect(() => {
    if (!authReady || !user || !selectedServerId || !selectedChannelId) {
      setMessages([]);
      setMessagesLoading(false);
      return;
    }

    setMessagesLoading(true);
    const path = `servers/${selectedServerId}/channels/${selectedChannelId}/messages`;
    const q = query(
      collection(db, 'servers', selectedServerId, 'channels', selectedChannelId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(150)
    );

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        setMessages(snapshot.docs.map((d) => d.data() as ChatMessage));
        setMessagesLoading(false);
      },
      (error) => {
        setMessagesLoading(false);
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );

    return () => unsub();
  }, [authReady, user, selectedServerId, selectedChannelId]);

  // Auto-scroll to latest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, selectedChannelId]);

  const activeChannel = useMemo(
    () => channels.find((c) => c.id === selectedChannelId) || null,
    [channels, selectedChannelId]
  );

  const isServerOwner = Boolean(user && activeServer && activeServer.ownerId === user.uid);

  const ownerMembers = useMemo(() => members.filter((m) => m.role === 'owner'), [members]);
  const regularMembers = useMemo(() => members.filter((m) => m.role !== 'owner'), [members]);

  // Handlers
  const handleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('popup-closed-by-user')) {
        setAuthError('تم إغلاق نافذة تسجيل الدخول قبل الإتمام.');
      } else if (msg.includes('unauthorized-domain')) {
        setAuthError('هذا النطاق غير مضاف في قائمة النطاقات المصرح بها في Firebase Auth.');
      } else {
        setAuthError('تعذّر تسجيل الدخول بحساب Google. حاول مرة أخرى.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const handleCreateServer = async (name: string, color: string) => {
    if (!user) return;
    const { serverId, channelId } = await createServer({ name, iconColor: color, user });
    setSelectedServerId(serverId);
    setSelectedChannelId(channelId);
    setMobileNavOpen(false);
    notify(`تم إنشاء سيرفر "${name}" بنجاح`);
  };

  const handleCreateChannel = async (name: string, description: string, type: ChannelType) => {
    if (!user || !selectedServerId) return;
    const channelId = await createChannel({
      serverId: selectedServerId,
      name,
      description,
      type,
      user,
    });
    if (type !== 'voice') {
      setSelectedChannelId(channelId);
    }
    setMobileNavOpen(false);
    notify(
      type === 'voice'
        ? `تم إنشاء القناة الصوتية "${name.replace(/\s+/g, '-')}"`
        : `تم إنشاء قناة #${name.replace(/\s+/g, '-')}`
    );
  };

  const handleJoinInvite = async (invite: ServerInvite) => {
    if (!user) return;
    const serverId = await joinServerByInvite({ invite, user });
    setSelectedServerId(serverId);
    setPendingInviteCode(null);
    if (window.location.search.includes('invite=')) {
      window.history.replaceState({}, '', '/');
    }
    setMobileNavOpen(false);
    notify(`انضممت إلى سيرفر "${invite.serverName}"`);
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!user || !selectedServerId || !selectedChannelId || sending) return;
    const text = messageInput.trim();
    if (!text) return;

    setSending(true);
    setMessageInput('');
    try {
      await sendMessage({
        serverId: selectedServerId,
        channelId: selectedChannelId,
        text,
        user,
      });
    } finally {
      setSending(false);
    }
  };

  const handleComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#0B0E14] text-slate-500 dark:text-slate-400">
        <div className="text-center space-y-3">
          <div className="mx-auto h-10 w-10 rounded-xl bg-indigo-600/20 flex items-center justify-center">
            <img src="/icon.svg" alt="مجلس" className="h-7 w-7 rounded-lg" />
          </div>
          <p className="text-sm font-medium">جارٍ تجهيز مجلس...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthScreen
          onSignIn={handleSignIn}
          signingIn={signingIn}
          error={authError}
          pendingInviteCode={pendingInviteCode}
          isDark={isDark}
          onToggleTheme={() => setIsDark((d) => !d)}
        />
        <OfflineBanner />
      </>
    );
  }

  const renderMemberRow = (member: ServerMember) => {
    const canKick = isServerOwner && member.uid !== user.uid && member.role !== 'owner';
    return (
      <div
        key={member.uid}
        className="group flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 hover:bg-slate-200/60 dark:hover:bg-white/[0.05] transition-colors"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Avatar src={member.photoURL} name={member.displayName} size="sm" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold truncate text-slate-900 dark:text-slate-100">
                {member.displayName}
              </span>
              {member.role === 'owner' && (
                <Crown className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-label="مالك السيرفر" />
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {member.role === 'owner' ? 'مالك السيرفر' : member.uid === user.uid ? 'أنت' : 'عضو'}
            </p>
          </div>
        </div>

        {canKick && (
          <button
            type="button"
            title={`طرد ${member.displayName}`}
            aria-label={`طرد ${member.displayName}`}
            onClick={() =>
              setConfirmState({
                title: `طرد ${member.displayName}`,
                description: `هل أنت متأكد من طرد "${member.displayName}" من سيرفر "${activeServer?.name}"؟ سيفقد الوصول إلى جميع القنوات والرسائل فورًا.`,
                confirmLabel: 'طرد العضو',
                onConfirm: async () => {
                  await kickMember({ serverId: selectedServerId!, targetUid: member.uid });
                  notify(`تم طرد ${member.displayName} من السيرفر`);
                },
              })
            }
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 hover:bg-red-500/15 hover:text-red-500 transition-all cursor-pointer"
          >
            <UserMinus className="h-4 w-4" />
          </button>
        )}
      </div>
    );
  };

  const NavigationColumns = (
    <div className="flex h-full">
      {/* Column 1 (Rightmost in RTL): Server Rail */}
      <aside
        aria-label="قائمة السيرفرات"
        className="w-[72px] shrink-0 flex flex-col items-center py-3 gap-2.5 bg-slate-200/80 dark:bg-[#080B10] border-l border-slate-200 dark:border-white/[0.06] overflow-y-auto"
      >
        <button
          type="button"
          title="إنشاء سيرفر جديد"
          aria-label="إنشاء سيرفر جديد"
          onClick={() => setShowCreateServer(true)}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white dark:bg-[#161B26] text-emerald-600 dark:text-emerald-400 border border-slate-200 dark:border-white/10 hover:rounded-xl hover:bg-emerald-600 hover:text-white dark:hover:bg-emerald-600 dark:hover:text-white transition-all cursor-pointer"
        >
          <Plus className="h-5 w-5" />
        </button>

        <button
          type="button"
          title="الانضمام عبر رابط دعوة"
          aria-label="الانضمام عبر رابط دعوة"
          onClick={() => setShowJoinModal(true)}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white dark:bg-[#161B26] text-indigo-600 dark:text-indigo-400 border border-slate-200 dark:border-white/10 hover:rounded-xl hover:bg-indigo-600 hover:text-white dark:hover:bg-indigo-600 dark:hover:text-white transition-all cursor-pointer"
        >
          <Link2 className="h-5 w-5" />
        </button>

        <div className="w-8 h-px bg-slate-300 dark:bg-white/10 my-1 shrink-0" />

        <div className="flex-1 flex flex-col items-center gap-2.5 w-full px-2">
          {memberships.map((m) => {
            const active = m.serverId === selectedServerId;
            return (
              <div key={m.serverId} className="relative flex items-center justify-center w-full">
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute right-0 h-8 w-1 rounded-l-full bg-indigo-500"
                  />
                )}
                <button
                  type="button"
                  title={m.serverName}
                  aria-label={m.serverName}
                  onClick={() => {
                    setSelectedServerId(m.serverId);
                    setSelectedChannelId(null);
                  }}
                  style={{ backgroundColor: m.serverIconColor }}
                  className={`flex h-12 w-12 shrink-0 items-center justify-center text-base font-bold text-white transition-all cursor-pointer ${
                    active
                      ? 'rounded-xl ring-2 ring-indigo-400 ring-offset-2 ring-offset-slate-200 dark:ring-offset-[#080B10]'
                      : 'rounded-2xl opacity-85 hover:opacity-100 hover:rounded-xl'
                  }`}
                >
                  {m.serverName.trim().charAt(0)}
                </button>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setIsDark((d) => !d)}
          title={isDark ? 'الوضع الفاتح' : 'الوضع المظلم'}
          aria-label={isDark ? 'تفعيل الوضع الفاتح' : 'تفعيل الوضع المظلم'}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-300 dark:border-white/10 bg-white dark:bg-[#161B26] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
        >
          {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </aside>

      {/* Column 2: Channels Sidebar */}
      <aside
        aria-label="القنوات النصية"
        className="w-64 shrink-0 flex flex-col bg-slate-100 dark:bg-[#11151E] border-l border-slate-200 dark:border-white/[0.06]"
      >
        {activeServer ? (
          <>
            <div className="h-14 px-4 flex items-center justify-between gap-2 border-b border-slate-200 dark:border-white/[0.06] shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-display text-sm font-bold truncate text-slate-900 dark:text-white">
                  {activeServer.name}
                </span>
                {isServerOwner && (
                  <Crown className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-label="أنت مالك السيرفر" />
                )}
              </div>
              <button
                type="button"
                title="دعوة أصدقاء"
                aria-label="دعوة أصدقاء"
                onClick={() => setShowInviteModal(true)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/10 transition-colors cursor-pointer"
              >
                <UserPlus className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
              {/* Text Channels Section */}
              <div>
                <div className="px-1.5 pb-1.5 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    القنوات النصية
                  </span>
                  <button
                    type="button"
                    title="إنشاء قناة نصية"
                    aria-label="إنشاء قناة نصية"
                    onClick={() => {
                      setCreateChannelDefaultType('text');
                      setShowCreateChannel(true);
                    }}
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>

                <div className="space-y-1">
                  {textChannels.map((ch) => {
                    const isSelected = ch.id === selectedChannelId;
                    return (
                      <div
                        key={ch.id}
                        className={`group flex items-center justify-between gap-1 rounded-xl px-2.5 py-2 transition-colors ${
                          isSelected
                            ? 'bg-indigo-600/15 text-indigo-700 dark:bg-indigo-500/20 dark:text-white font-semibold'
                            : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-white/[0.04] hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedChannelId(ch.id);
                            setMobileNavOpen(false);
                          }}
                          className="flex-1 flex items-center gap-2 min-w-0 text-right cursor-pointer min-h-[28px]"
                        >
                          <Hash className="h-4 w-4 shrink-0 opacity-75" />
                          <span className="text-sm truncate">{ch.name}</span>
                        </button>
                        {isServerOwner && textChannels.length > 1 && (
                          <button
                            type="button"
                            title={`حذف قناة ${ch.name}`}
                            aria-label={`حذف قناة ${ch.name}`}
                            onClick={() =>
                              setConfirmState({
                                title: `حذف قناة #${ch.name}`,
                                description: 'هل تريد حذف هذه القناة النصية نهائيًا؟',
                                confirmLabel: 'حذف القناة',
                                onConfirm: async () => {
                                  await deleteChannel({
                                    serverId: selectedServerId!,
                                    channelId: ch.id,
                                  });
                                  notify(`تم حذف قناة #${ch.name}`);
                                },
                              })
                            }
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 hover:bg-red-500/15 hover:text-red-500 transition-all cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Voice Channels Section */}
              <div>
                <div className="px-1.5 pb-1.5 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    القنوات الصوتية
                  </span>
                  <button
                    type="button"
                    title="إنشاء قناة صوتية"
                    aria-label="إنشاء قناة صوتية"
                    onClick={() => {
                      setCreateChannelDefaultType('voice');
                      setShowCreateChannel(true);
                    }}
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>

                {voiceChannels.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setCreateChannelDefaultType('voice');
                      setShowCreateChannel(true);
                    }}
                    className="w-full rounded-xl border border-dashed border-slate-300 dark:border-white/10 px-3 py-2 text-xs text-slate-500 dark:text-slate-400 hover:border-indigo-500/40 hover:text-indigo-500 transition-colors text-right flex items-center gap-2 cursor-pointer"
                  >
                    <Headphones className="h-3.5 w-3.5 shrink-0" />
                    <span>إضافة قناة صوتية</span>
                  </button>
                ) : (
                  <div className="space-y-1.5">
                    {voiceChannels.map((vc) => {
                      const vcParticipants = voiceParticipantsByChannel[vc.id] || [];
                      const isJoinedHere =
                        voice.activeVoice?.serverId === selectedServerId &&
                        voice.activeVoice?.channelId === vc.id;
                      const isJoiningHere = voice.joiningChannelId === vc.id;
                      const isFull =
                        !isJoinedHere &&
                        vcParticipants.length >= VALIDATION_LIMITS.MAX_VOICE_PARTICIPANTS;

                      return (
                        <div key={vc.id} className="space-y-1">
                          <div
                            className={`group flex items-center justify-between gap-1 rounded-xl px-2.5 py-2 transition-colors ${
                              isJoinedHere
                                ? 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300 font-semibold'
                                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-white/[0.04] hover:text-slate-900 dark:hover:text-slate-200'
                            }`}
                          >
                            <button
                              type="button"
                              disabled={isJoiningHere || isFull}
                              onClick={() =>
                                voice.joinChannel({
                                  serverId: selectedServerId!,
                                  channelId: vc.id,
                                  channelName: vc.name,
                                })
                              }
                              className="flex-1 flex items-center justify-between gap-2 min-w-0 text-right cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed min-h-[28px]"
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <Headphones className="h-4 w-4 shrink-0 opacity-85" />
                                <span className="text-sm truncate">{vc.name}</span>
                              </span>
                              <span className="text-[11px] font-mono tabular-nums opacity-75 shrink-0">
                                {isJoiningHere
                                  ? '...'
                                  : `${vcParticipants.length}/${VALIDATION_LIMITS.MAX_VOICE_PARTICIPANTS}`}
                              </span>
                            </button>

                            {isServerOwner && (
                              <button
                                type="button"
                                title={`حذف قناة ${vc.name}`}
                                aria-label={`حذف قناة ${vc.name}`}
                                onClick={() =>
                                  setConfirmState({
                                    title: `حذف القناة الصوتية ${vc.name}`,
                                    description: 'هل تريد حذف هذه القناة الصوتية نهائيًا؟',
                                    confirmLabel: 'حذف القناة',
                                    onConfirm: async () => {
                                      if (isJoinedHere) {
                                        await voice.leaveChannel();
                                      }
                                      await deleteChannel({
                                        serverId: selectedServerId!,
                                        channelId: vc.id,
                                      });
                                      notify(`تم حذف القناة الصوتية "${vc.name}"`);
                                    },
                                  })
                                }
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 hover:bg-red-500/15 hover:text-red-500 transition-all cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>

                          {/* Active Voice Participants in this channel */}
                          {vcParticipants.length > 0 && (
                            <div className="pr-5 pl-1 space-y-1">
                              {vcParticipants.map((p) => {
                                const speaking =
                                  (isJoinedHere ? voice.speakingMap[p.uid] : undefined) ??
                                  p.isSpeaking;
                                return (
                                  <div
                                    key={p.uid}
                                    className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 transition-all ${
                                      speaking
                                        ? 'ring-2 ring-emerald-400 bg-emerald-500/10 text-slate-900 dark:text-white'
                                        : 'text-slate-600 dark:text-slate-300'
                                    }`}
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      <Avatar
                                        src={p.photoURL}
                                        name={p.displayName}
                                        size="sm"
                                        className={`!h-6 !w-6 !text-[10px] ${
                                          speaking ? 'ring-2 ring-emerald-400' : ''
                                        }`}
                                      />
                                      <span className="text-xs font-medium truncate">
                                        {p.displayName}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0 text-slate-400">
                                      {(p.isMuted || p.isDeafened) && (
                                        <MicOff className="h-3.5 w-3.5 text-red-400" aria-label="مكتوم" />
                                      )}
                                      {p.isDeafened && (
                                        <VolumeX className="h-3.5 w-3.5 text-red-400" aria-label="صوت مكتوم" />
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Active Voice Connection Dock inside Sidebar */}
            {voice.activeVoice && (
              <div className="px-3 py-2.5 border-t border-slate-200 dark:border-white/[0.06] bg-emerald-500/10 dark:bg-emerald-950/30 space-y-2 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Volume2 className="h-4 w-4 shrink-0 text-emerald-500" />
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                        متصل بالصوت
                      </p>
                      <p className="text-xs font-semibold truncate text-slate-800 dark:text-slate-200">
                        {voice.activeVoice.channelName}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={voice.leaveChannel}
                    title="الخروج من القناة الصوتية"
                    aria-label="الخروج من القناة الصوتية"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-red-500/15 text-red-500 hover:bg-red-500 hover:text-white transition-colors cursor-pointer"
                  >
                    <PhoneOff className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={voice.toggleMute}
                    className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 px-2 text-xs font-semibold transition-colors cursor-pointer ${
                      voice.isMuted || voice.isDeafened
                        ? 'bg-red-500/20 text-red-600 dark:text-red-300'
                        : 'bg-white dark:bg-[#181E2B] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/10'
                    }`}
                  >
                    {voice.isMuted || voice.isDeafened ? (
                      <MicOff className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <Mic className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span className="truncate">
                      {voice.isMuted || voice.isDeafened ? 'إلغاء الكتم' : 'كتم المايك'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={voice.toggleDeafen}
                    className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 px-2 text-xs font-semibold transition-colors cursor-pointer ${
                      voice.isDeafened
                        ? 'bg-red-500/20 text-red-600 dark:text-red-300'
                        : 'bg-white dark:bg-[#181E2B] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/10'
                    }`}
                  >
                    {voice.isDeafened ? (
                      <VolumeX className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span className="truncate">
                      {voice.isDeafened ? 'تشغيل الصوت' : 'كتم الصوت'}
                    </span>
                  </button>
                </div>
              </div>
            )}

            <div className="px-3 py-2.5 border-t border-slate-200 dark:border-white/[0.06] flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowInviteModal(true)}
                className="flex-1 flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171C28] py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UserPlus className="h-3.5 w-3.5 text-indigo-500" />
                <span>دعوة أصدقاء</span>
              </button>

              {isServerOwner ? (
                <button
                  type="button"
                  title="حذف السيرفر"
                  aria-label="حذف السيرفر"
                  onClick={() =>
                    setConfirmState({
                      title: `حذف سيرفر ${activeServer.name}`,
                      description: 'سيؤدي حذف السيرفر إلى إزالته من قائمتك وحظر الوصول إليه للجميع. هل تريد المتابعة؟',
                      confirmLabel: 'حذف السيرفر',
                      onConfirm: async () => {
                        await deleteServer({ serverId: activeServer.id, uid: user.uid });
                        notify('تم حذف السيرفر');
                      },
                    })
                  }
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-red-500/20 text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  title="مغادرة السيرفر"
                  aria-label="مغادرة السيرفر"
                  onClick={() =>
                    setConfirmState({
                      title: `مغادرة ${activeServer.name}`,
                      description: 'هل تريد مغادرة هذا السيرفر؟ ستحتاج إلى رابط دعوة للعودة لاحقًا.',
                      confirmLabel: 'مغادرة',
                      onConfirm: async () => {
                        await leaveServer({ serverId: activeServer.id, uid: user.uid });
                        notify('تمت مغادرة السيرفر');
                      },
                    })
                  }
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 dark:border-white/10 text-slate-500 hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-5 text-center">
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">
              لا يوجد سيرفر محدد
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              أنشئ سيرفرًا جديدًا أو انضم عبر رابط دعوة من القائمة الجانبية.
            </p>
          </div>
        )}

        {/* Current User Footer */}
        <div className="p-3 bg-slate-200/70 dark:bg-[#0D1017] border-t border-slate-200 dark:border-white/[0.06] space-y-2.5 shrink-0">
          <PWAInstallButton className="w-full" />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <Avatar
                src={user.photoURL || ''}
                name={user.displayName || 'مستخدم'}
                size="sm"
              />
              <div className="min-w-0">
                <p className="text-xs font-bold truncate text-slate-900 dark:text-white">
                  {user.displayName || 'مستخدم'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  متصل
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              title="تسجيل الخروج"
              aria-label="تسجيل الخروج"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-red-500/10 hover:text-red-500 transition-colors cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>
    </div>
  );

  return (
    <div className="h-dvh w-full flex overflow-hidden bg-slate-50 dark:bg-[#0B0E14] text-slate-900 dark:text-slate-100">
      {/* Desktop Navigation Columns (Servers + Channels) */}
      <div className="hidden md:flex h-full shrink-0">{NavigationColumns}</div>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div className="relative z-10 flex h-full shadow-2xl">{NavigationColumns}</div>
          <div
            className="flex-1 bg-black/60 backdrop-blur-sm"
            onClick={() => setMobileNavOpen(false)}
          />
        </div>
      )}

      {/* Column 3 (Center): Active Channel & Real-Time Messages */}
      <main className="flex-1 min-w-0 flex flex-col bg-white dark:bg-[#141821]">
        {/* Top Channel Header */}
        <header className="h-14 px-4 flex items-center justify-between gap-3 border-b border-slate-200 dark:border-white/[0.06] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="فتح قائمة السيرفرات والقنوات"
              className="flex md:hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>

            {activeChannel ? (
              <div className="flex items-center gap-2 min-w-0">
                <Hash className="h-5 w-5 shrink-0 text-slate-400" />
                <h1 className="font-display text-base font-bold truncate text-slate-900 dark:text-white">
                  {activeChannel.name}
                </h1>
                {activeChannel.description && (
                  <>
                    <span className="hidden sm:inline text-slate-300 dark:text-white/15" aria-hidden="true">
                      |
                    </span>
                    <span className="hidden sm:inline text-xs text-slate-500 dark:text-slate-400 truncate max-w-md">
                      {activeChannel.description}
                    </span>
                  </>
                )}
              </div>
            ) : (
              <h1 className="font-display text-base font-bold text-slate-900 dark:text-white">
                مجلس
              </h1>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeServer && (
              <>
                <button
                  type="button"
                  onClick={() => setShowInviteModal(true)}
                  className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[36px]"
                >
                  <UserPlus className="h-3.5 w-3.5 text-indigo-500" />
                  <span>دعوة</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (window.innerWidth < 1024) {
                      setMobileMembersOpen((v) => !v);
                    } else {
                      setShowMembersPanel((v) => !v);
                    }
                  }}
                  aria-label="إظهار أو إخفاء قائمة الأعضاء"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[36px]"
                >
                  <Users className="h-4 w-4" />
                  <span className="tabular-nums">{members.length}</span>
                </button>
              </>
            )}
          </div>
        </header>

        {/* Active Voice Call Strip (visible on both desktop and mobile while connected) */}
        {voice.activeVoice && (
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-white/[0.06] bg-slate-100/90 dark:bg-[#0F141D] flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2.5 flex-wrap min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                <Headphones className="h-4 w-4" />
                <span>{voice.activeVoice.channelName}</span>
                <span className="font-mono tabular-nums opacity-75">
                  ({voice.participants.length}/{VALIDATION_LIMITS.MAX_VOICE_PARTICIPANTS})
                </span>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {voice.participants.map((p) => {
                  const speaking = voice.speakingMap[p.uid] ?? p.isSpeaking;
                  return (
                    <div
                      key={p.uid}
                      className={`flex items-center gap-1.5 rounded-xl px-2 py-1 text-xs transition-all ${
                        speaking
                          ? 'ring-2 ring-emerald-400 bg-emerald-500/15 text-slate-900 dark:text-white font-semibold'
                          : 'border border-slate-200 dark:border-white/10 bg-white dark:bg-[#161B26] text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <Avatar
                        src={p.photoURL}
                        name={p.displayName}
                        size="sm"
                        className={`!h-6 !w-6 !text-[10px] ${
                          speaking ? 'ring-2 ring-emerald-400' : ''
                        }`}
                      />
                      <span className="max-w-[96px] truncate">{p.displayName}</span>
                      {(p.isMuted || p.isDeafened) && (
                        <MicOff className="h-3 w-3 text-red-400 shrink-0" />
                      )}
                      {p.isDeafened && (
                        <VolumeX className="h-3 w-3 text-red-400 shrink-0" />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={voice.toggleMute}
                title="كتم المايكروفون"
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[36px] cursor-pointer ${
                  voice.isMuted || voice.isDeafened
                    ? 'bg-red-500/15 text-red-600 dark:text-red-300 border border-red-500/30'
                    : 'border border-slate-200 dark:border-white/10 bg-white dark:bg-[#161B26] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/10'
                }`}
              >
                {voice.isMuted || voice.isDeafened ? (
                  <MicOff className="h-3.5 w-3.5" />
                ) : (
                  <Mic className="h-3.5 w-3.5" />
                )}
                <span>{voice.isMuted || voice.isDeafened ? 'إلغاء كتم المايك' : 'كتم المايكروفون'}</span>
              </button>

              <button
                type="button"
                onClick={voice.toggleDeafen}
                title="كتم الصوت"
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[36px] cursor-pointer ${
                  voice.isDeafened
                    ? 'bg-red-500/15 text-red-600 dark:text-red-300 border border-red-500/30'
                    : 'border border-slate-200 dark:border-white/10 bg-white dark:bg-[#161B26] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/10'
                }`}
              >
                {voice.isDeafened ? (
                  <VolumeX className="h-3.5 w-3.5" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5" />
                )}
                <span>{voice.isDeafened ? 'إلغاء كتم الصوت' : 'كتم الصوت'}</span>
              </button>

              <button
                type="button"
                onClick={voice.leaveChannel}
                title="الخروج"
                className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-500 transition-colors whitespace-nowrap shrink-0 min-h-[36px] cursor-pointer"
              >
                <PhoneOff className="h-3.5 w-3.5" />
                <span>الخروج</span>
              </button>
            </div>
          </div>
        )}

        {/* Center Viewport Content */}
        {!membershipsLoaded ? (
          <div className="flex-1 flex items-center justify-center p-8 text-sm text-slate-500 dark:text-slate-400">
            جارٍ تحميل سيرفراتك...
          </div>
        ) : !activeServer ? (
          <div className="flex-1 flex items-center justify-center p-6">
            <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-[#11151E] p-8 text-center">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-500/10 text-indigo-500">
                <MessageSquarePlus className="h-7 w-7" />
              </div>
              <h2 className="font-display text-2xl font-bold mb-2">مرحبًا بك في مجلس</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed mb-6">
                لم تنضم إلى أي سيرفر بعد. أنشئ سيرفرك الأول الآن وادعُ أصدقاءك عبر رابط خاص، أو انضم إلى سيرفر قائم باستخدام رمز الدعوة.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowCreateServer(true)}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white hover:bg-indigo-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span>إنشاء سيرفر جديد</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowJoinModal(true)}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#181D27] px-5 py-3 text-sm font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Link2 className="h-4 w-4" />
                  <span>الانضمام برابط دعوة</span>
                </button>
              </div>
            </div>
          </div>
        ) : !activeChannel ? (
          <div className="flex-1 flex items-center justify-center p-6 text-center">
            <div className="space-y-4">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                لا توجد قنوات نصية في هذا السيرفر بعد.
              </p>
              <button
                type="button"
                onClick={() => setShowCreateChannel(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 transition-colors cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>إنشاء قناة نصية</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Message Feed */}
            <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-4">
              {/* Channel Intro */}
              <div className="pb-5 mb-2 border-b border-slate-200 dark:border-white/[0.06]">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/10 text-indigo-500">
                  <Hash className="h-6 w-6" />
                </div>
                <h2 className="font-display text-xl font-bold mb-1">
                  مرحبًا بك في قناة #{activeChannel.name}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {activeChannel.description || 'هذه بداية المحادثة في هذه القناة النصية. الرسائل هنا محمية ومحصورة بأعضاء السيرفر فقط.'}
                </p>
              </div>

              {messagesLoading ? (
                <div className="space-y-3 py-4">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="flex items-start gap-3 animate-pulse">
                      <div className="h-10 w-10 rounded-full bg-slate-200 dark:bg-white/10 shrink-0" />
                      <div className="space-y-2 flex-1">
                        <div className="h-3 w-32 rounded bg-slate-200 dark:bg-white/10" />
                        <div className="h-4 w-3/4 rounded bg-slate-200 dark:bg-white/10" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : messages.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  لا توجد رسائل بعد. اكتب أول رسالة لبدء الحديث!
                </div>
              ) : (
                messages.map((msg) => {
                  const isSenderOwner = activeServer.ownerId === msg.senderId;
                  const canDelete = isServerOwner || msg.senderId === user.uid;

                  return (
                    <article
                      key={msg.id}
                      className="group flex items-start justify-between gap-3 rounded-xl px-2.5 py-2 -mx-2.5 hover:bg-slate-100/70 dark:hover:bg-white/[0.03] transition-colors"
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <Avatar
                          src={msg.senderPhotoURL}
                          name={msg.senderName}
                          size="md"
                          className="mt-0.5"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-2 mb-0.5">
                            <span className="text-sm font-bold text-slate-900 dark:text-white">
                              {msg.senderName}
                            </span>
                            {isSenderOwner && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                                <Crown className="h-3 w-3" />
                                <span>المالك</span>
                              </span>
                            )}
                            <span aria-hidden="true" className="text-slate-300 dark:text-white/20 text-xs">
                              ·
                            </span>
                            <time className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              {formatMessageTime(msg.createdAt)}
                            </time>
                          </div>
                          <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap break-words">
                            {msg.text}
                          </p>
                        </div>
                      </div>

                      {canDelete && (
                        <button
                          type="button"
                          title="حذف الرسالة"
                          aria-label="حذف الرسالة"
                          onClick={() =>
                            setConfirmState({
                              title: 'حذف الرسالة',
                              description: 'هل أنت متأكد من حذف هذه الرسالة؟ لا يمكن التراجع عن هذا الإجراء.',
                              confirmLabel: 'حذف الرسالة',
                              onConfirm: async () => {
                                await deleteMessage({
                                  serverId: selectedServerId!,
                                  channelId: selectedChannelId!,
                                  messageId: msg.id,
                                });
                                notify('تم حذف الرسالة');
                              },
                            })
                          }
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 hover:bg-red-500/15 hover:text-red-500 transition-all cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </article>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Message Composer */}
            <form
              onSubmit={handleSendMessage}
              className="px-4 sm:px-6 pb-4 pt-2 border-t border-slate-200 dark:border-white/[0.06] bg-white dark:bg-[#141821] shrink-0"
            >
              <div className="flex items-end gap-2.5 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0E1219] px-3.5 py-2.5 focus-within:ring-2 focus-within:ring-indigo-500/70 transition-shadow">
                <textarea
                  rows={1}
                  maxLength={VALIDATION_LIMITS.MESSAGE_TEXT_MAX_LEN}
                  value={messageInput}
                  onChange={(e) => setMessageInput(e.target.value)}
                  onKeyDown={handleComposerKeyDown}
                  placeholder={`أرسل رسالة في #${activeChannel.name}`}
                  className="flex-1 resize-none bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none max-h-36 py-1.5 leading-relaxed"
                />
                <button
                  type="submit"
                  disabled={sending || !messageInput.trim()}
                  aria-label="إرسال الرسالة"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <SendHorizontal className="h-4 w-4 rotate-180" />
                </button>
              </div>
              {messageInput.length > 1700 && (
                <p className="mt-1.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 text-left">
                  {messageInput.length} / {VALIDATION_LIMITS.MESSAGE_TEXT_MAX_LEN}
                </p>
              )}
            </form>
          </>
        )}
      </main>

      {/* Column 4 (Leftmost in RTL): Members Sidebar */}
      {activeServer && showMembersPanel && (
        <aside
          aria-label="قائمة الأعضاء"
          className="hidden lg:flex w-60 shrink-0 flex-col bg-slate-100 dark:bg-[#11151E] border-r border-slate-200 dark:border-white/[0.06]"
        >
          <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-white/[0.06] shrink-0">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
              الأعضاء · <span className="tabular-nums">{members.length}</span>
            </span>
            {isServerOwner && (
              <span className="inline-flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400 font-medium">
                <ShieldAlert className="h-3.5 w-3.5" />
                <span>إدارة</span>
              </span>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-5">
            {ownerMembers.length > 0 && (
              <div>
                <p className="px-2 mb-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  المالك — <span className="tabular-nums">{ownerMembers.length}</span>
                </p>
                <div className="space-y-1">{ownerMembers.map(renderMemberRow)}</div>
              </div>
            )}

            {regularMembers.length > 0 && (
              <div>
                <p className="px-2 mb-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  الأعضاء — <span className="tabular-nums">{regularMembers.length}</span>
                </p>
                <div className="space-y-1">{regularMembers.map(renderMemberRow)}</div>
              </div>
            )}
          </div>
        </aside>
      )}

      {/* Mobile Members Slide-over Drawer */}
      {activeServer && mobileMembersOpen && (
        <div className="fixed inset-0 z-40 flex justify-end lg:hidden">
          <div
            className="flex-1 bg-black/60 backdrop-blur-sm"
            onClick={() => setMobileMembersOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] h-full flex flex-col bg-slate-100 dark:bg-[#11151E] border-r border-slate-200 dark:border-white/[0.06] shadow-2xl">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-white/[0.06]">
              <span className="text-sm font-bold">
                الأعضاء · <span className="tabular-nums">{members.length}</span>
              </span>
              <button
                type="button"
                onClick={() => setMobileMembersOpen(false)}
                aria-label="إغلاق قائمة الأعضاء"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-5">
              {ownerMembers.length > 0 && (
                <div>
                  <p className="px-2 mb-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    المالك — <span className="tabular-nums">{ownerMembers.length}</span>
                  </p>
                  <div className="space-y-1">{ownerMembers.map(renderMemberRow)}</div>
                </div>
              )}
              {regularMembers.length > 0 && (
                <div>
                  <p className="px-2 mb-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    الأعضاء — <span className="tabular-nums">{regularMembers.length}</span>
                  </p>
                  <div className="space-y-1">{regularMembers.map(renderMemberRow)}</div>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Toast Notification */}
      {toastMsg && (
        <div
          role="status"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-900 dark:bg-[#1C2230] px-4 py-2.5 text-xs font-semibold text-white shadow-xl"
        >
          {toastMsg}
        </div>
      )}

      {/* Modals */}
      {showCreateServer && (
        <CreateServerModal
          onClose={() => setShowCreateServer(false)}
          onCreate={handleCreateServer}
        />
      )}

      {showCreateChannel && activeServer && (
        <CreateChannelModal
          serverName={activeServer.name}
          defaultType={createChannelDefaultType}
          onClose={() => setShowCreateChannel(false)}
          onCreate={handleCreateChannel}
        />
      )}

      {showInviteModal && activeServer && (
        <InviteFriendsModal
          serverName={activeServer.name}
          inviteCode={activeServer.defaultInviteCode}
          onRegenerate={() =>
            createNewInvite({
              serverId: activeServer.id,
              serverName: activeServer.name,
              serverIconColor: activeServer.iconColor,
              isOwner: isServerOwner,
              user,
            })
          }
          onClose={() => setShowInviteModal(false)}
        />
      )}

      {showJoinModal && (
        <JoinInviteModal
          initialCode={pendingInviteCode}
          onLookup={lookupInvite}
          onJoin={handleJoinInvite}
          onClose={() => {
            setShowJoinModal(false);
            setPendingInviteCode(null);
            if (window.location.search.includes('invite=')) {
              window.history.replaceState({}, '', '/');
            }
          }}
        />
      )}

      {confirmState && (
        <ConfirmActionModal
          title={confirmState.title}
          description={confirmState.description}
          confirmLabel={confirmState.confirmLabel}
          destructive={confirmState.destructive}
          onConfirm={confirmState.onConfirm}
          onClose={() => setConfirmState(null)}
        />
      )}

      <OfflineBanner />
    </div>
  );
}
