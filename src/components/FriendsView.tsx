import React, { useEffect, useRef, useState } from 'react';
import {
  BellOff,
  BellRing,
  Check,
  Copy,
  MessageSquare,
  SendHorizontal,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import {
  VALIDATION_LIMITS,
  type DirectMessage,
  type DirectMessageThread,
  type FriendRequest,
  type ReadState,
  type UserFriend,
} from '../types/chat';

interface FriendsSidebarProps {
  currentUid: string;
  friends: UserFriend[];
  incomingRequests: FriendRequest[];
  outgoingRequests: FriendRequest[];
  dmThreads: Record<string, DirectMessageThread>;
  readStates: Record<string, ReadState>;
  selectedFriendUid: string | null;
  onSelectFriend: (friend: UserFriend) => void;
  onSendRequest: (targetUid: string) => Promise<void>;
  onAcceptRequest: (req: FriendRequest) => Promise<void>;
  onDeclineOrCancelRequest: (requestId: string) => Promise<void>;
  onInviteFriend: (friend: UserFriend) => void;
  onRemoveFriend: (friend: UserFriend) => void;
  onNotifyToast: (msg: string) => void;
}

export const FriendsSidebar: React.FC<FriendsSidebarProps> = ({
  currentUid,
  friends,
  incomingRequests,
  outgoingRequests,
  dmThreads,
  readStates,
  selectedFriendUid,
  onSelectFriend,
  onSendRequest,
  onAcceptRequest,
  onDeclineOrCancelRequest,
  onInviteFriend,
  onRemoveFriend,
  onNotifyToast,
}) => {
  const [tab, setTab] = useState<'friends' | 'requests'>('friends');
  const [friendIdInput, setFriendIdInput] = useState('');
  const [sendingReq, setSendingReq] = useState(false);
  const [copiedId, setCopiedId] = useState(false);

  const handleCopyId = async () => {
    try {
      await navigator.clipboard.writeText(currentUid);
      setCopiedId(true);
      onNotifyToast('تم نسخ معرّفك الفريد (ID)');
      setTimeout(() => setCopiedId(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = friendIdInput.trim();
    if (!trimmed || sendingReq) return;
    setSendingReq(true);
    try {
      await onSendRequest(trimmed);
      setFriendIdInput('');
      onNotifyToast('تم إرسال طلب الصداقة بنجاح');
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'تعذّر إرسال طلب الصداقة');
    } finally {
      setSendingReq(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-white/[0.06] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Users className="h-4 w-4 text-indigo-500 shrink-0" />
          <span className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">
            الأصدقاء والرسائل
          </span>
        </div>
      </div>

      {/* My Unique ID Card */}
      <div className="p-3 border-b border-slate-200 dark:border-white/[0.06] space-y-2.5 shrink-0">
        <div>
          <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
            معرّفك الفريد (ID) للمشاركة
          </span>
          <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B0E14] px-2.5 py-1.5">
            <code
              dir="ltr"
              className="flex-1 text-[11px] font-mono text-slate-700 dark:text-slate-300 truncate select-all"
            >
              {currentUid}
            </code>
            <button
              type="button"
              onClick={handleCopyId}
              title="نسخ المعرّف"
              aria-label="نسخ المعرّف"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/20 transition-colors cursor-pointer"
            >
              {copiedId ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>

        {/* Add Friend by ID */}
        <form onSubmit={handleSubmitRequest} className="space-y-1.5">
          <label
            htmlFor="add-friend-id-input"
            className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400"
          >
            إضافة صديق بالآي دي
          </label>
          <div className="flex items-center gap-1.5">
            <input
              id="add-friend-id-input"
              type="text"
              dir="ltr"
              value={friendIdInput}
              onChange={(e) => setFriendIdInput(e.target.value)}
              placeholder="ألصق آي دي الصديق..."
              className="flex-1 min-w-0 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B0E14] px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button
              type="submit"
              disabled={sendingReq || !friendIdInput.trim()}
              title="إرسال طلب صداقة"
              aria-label="إرسال طلب صداقة"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <UserPlus className="h-4 w-4" />
            </button>
          </div>
        </form>
      </div>

      {/* Tabs: Friends / Requests */}
      <div className="px-2.5 pt-2.5 shrink-0">
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-[#0B0E14]">
          <button
            type="button"
            onClick={() => setTab('friends')}
            className={`rounded-lg py-1.5 px-2 text-xs font-semibold transition-colors cursor-pointer ${
              tab === 'friends'
                ? 'bg-white dark:bg-[#171C28] text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            الأصدقاء ({friends.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('requests')}
            className={`rounded-lg py-1.5 px-2 text-xs font-semibold transition-colors flex items-center justify-center gap-1 cursor-pointer ${
              tab === 'requests'
                ? 'bg-white dark:bg-[#171C28] text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <span>الطلبات</span>
            {incomingRequests.length > 0 && (
              <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white tabular-nums">
                {incomingRequests.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
        {tab === 'friends' ? (
          friends.length === 0 ? (
            <div className="py-8 px-3 text-center text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              لا يوجد أصدقاء بعد. انسخ معرّفك وشاركه مع أصدقائك أو أضف صديقًا عبر الآي دي بالأعلى.
            </div>
          ) : (
            friends.map((friend) => {
              const thread = dmThreads[friend.dmId];
              const totalCount = thread?.messageCount || 0;
              const readCount = readStates[friend.dmId]?.lastReadCount ?? 0;
              const unreadCount =
                selectedFriendUid === friend.uid ? 0 : Math.max(0, totalCount - readCount);
              const isSelected = selectedFriendUid === friend.uid;

              return (
                <div
                  key={friend.uid}
                  className={`group flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 transition-colors ${
                    isSelected
                      ? 'bg-indigo-600/15 text-indigo-700 dark:bg-indigo-500/20 dark:text-white'
                      : 'hover:bg-slate-200/60 dark:hover:bg-white/[0.04] text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectFriend(friend)}
                    className="flex-1 flex items-center gap-2.5 min-w-0 text-right cursor-pointer"
                  >
                    <Avatar src={friend.photoURL} name={friend.displayName} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold truncate">{friend.displayName}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {thread?.lastMessageText || 'محادثة خاصة'}
                      </p>
                    </div>
                  </button>

                  {unreadCount > 0 && (
                    <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-indigo-600 px-1.5 text-[10px] font-bold text-white tabular-nums shrink-0">
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}

                  <div className="flex items-center gap-0.5 shrink-0 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity">
                    <button
                      type="button"
                      onClick={() => onInviteFriend(friend)}
                      title="دعوة إلى سيرفر"
                      aria-label={`دعوة ${friend.displayName} إلى سيرفر`}
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-indigo-500/15 hover:text-indigo-500 cursor-pointer"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveFriend(friend)}
                      title="إزالة الصديق"
                      aria-label={`إزالة ${friend.displayName}`}
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-red-500/15 hover:text-red-500 cursor-pointer"
                    >
                      <UserMinus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )
        ) : (
          <div className="space-y-4">
            <div>
              <p className="px-1.5 pb-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                الطلبات الواردة ({incomingRequests.length})
              </p>
              {incomingRequests.length === 0 ? (
                <p className="px-1.5 text-xs text-slate-500 dark:text-slate-400">
                  لا توجد طلبات واردة.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {incomingRequests.map((req) => (
                    <div
                      key={req.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171C28] p-2.5"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Avatar src={req.fromPhotoURL} name={req.fromName} size="sm" />
                        <span className="text-xs font-bold truncate">{req.fromName}</span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onAcceptRequest(req)}
                          title="قبول"
                          aria-label={`قبول طلب ${req.fromName}`}
                          className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeclineOrCancelRequest(req.id)}
                          title="رفض"
                          aria-label={`رفض طلب ${req.fromName}`}
                          className="flex h-7 w-7 items-center justify-center rounded-lg bg-red-500/15 text-red-500 hover:bg-red-500 hover:text-white cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <p className="px-1.5 pb-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                الطلبات المرسلة ({outgoingRequests.length})
              </p>
              {outgoingRequests.length === 0 ? (
                <p className="px-1.5 text-xs text-slate-500 dark:text-slate-400">
                  لا توجد طلبات معلقة.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {outgoingRequests.map((req) => (
                    <div
                      key={req.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171C28] p-2.5"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Avatar src={req.toPhotoURL} name={req.toName} size="sm" />
                        <span className="text-xs font-semibold truncate">{req.toName}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeclineOrCancelRequest(req.id)}
                        title="إلغاء الطلب"
                        aria-label={`إلغاء طلب ${req.toName}`}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-red-500/15 hover:text-red-500 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

interface DirectMessagePaneProps {
  currentUid: string;
  friend: UserFriend | null;
  messages: DirectMessage[];
  loading: boolean;
  isMutedDm: boolean;
  onToggleMuteDm: () => void;
  onInviteFriend: (friend: UserFriend) => void;
  onSendMessage: (text: string) => Promise<void>;
  onDeleteMessage: (messageId: string) => Promise<void>;
  formatTime: (ts: DirectMessage['createdAt']) => string;
}

export const DirectMessagePane: React.FC<DirectMessagePaneProps> = ({
  currentUid,
  friend,
  messages,
  loading,
  isMutedDm,
  onToggleMuteDm,
  onInviteFriend,
  onSendMessage,
  onDeleteMessage,
  formatTime,
}) => {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const dmEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    dmEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, friend?.uid]);

  if (!friend) {
    return (
      <div className="flex-1 flex items-center justify-center p-6">
        <div className="max-w-md text-center space-y-3">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-500/10 text-indigo-500">
            <MessageSquare className="h-7 w-7" />
          </div>
          <h2 className="font-display text-xl font-bold">المحادثات الخاصة والأصدقاء</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            اختر صديقًا من القائمة الجانبية لبدء محادثة خاصة فورية، أو أضف أصدقاء جدد باستخدام معرّفهم الفريد (ID).
          </p>
        </div>
      </div>
    );
  }

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setText('');
    try {
      await onSendMessage(trimmed);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Sub-header for DM friend actions */}
      <div className="px-4 sm:px-6 py-2.5 border-b border-slate-200 dark:border-white/[0.06] bg-slate-50/70 dark:bg-[#11151E] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <Avatar src={friend.photoURL} name={friend.displayName} size="sm" />
          <div className="min-w-0">
            <p className="text-sm font-bold truncate text-slate-900 dark:text-white">
              {friend.displayName}
            </p>
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
              {friend.uid}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleMuteDm}
            title={isMutedDm ? 'إلغاء كتم إشعارات المحادثة' : 'كتم إشعارات المحادثة'}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[36px] ${
              isMutedDm
                ? 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                : 'border-slate-200 dark:border-white/10 bg-white dark:bg-[#171C28] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10'
            }`}
          >
            {isMutedDm ? <BellOff className="h-3.5 w-3.5" /> : <BellRing className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{isMutedDm ? 'مكتوم' : 'كتم التنبيهات'}</span>
          </button>

          <button
            type="button"
            onClick={() => onInviteFriend(friend)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[36px]"
          >
            <UserCheck className="h-3.5 w-3.5" />
            <span>دعوة لسيرفر</span>
          </button>
        </div>
      </div>

      {/* Messages feed */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-4">
        {loading ? (
          <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            جارٍ تحميل المحادثة...
          </div>
        ) : messages.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            لا توجد رسائل بعد مع {friend.displayName}. اكتب أول رسالة الآن!
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = msg.senderId === currentUid;
            return (
              <article
                key={msg.id}
                className="group flex items-start justify-between gap-3 rounded-xl px-2.5 py-2 -mx-2.5 hover:bg-slate-100/70 dark:hover:bg-white/[0.03] transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <Avatar src={msg.senderPhotoURL} name={msg.senderName} size="md" className="mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-2 mb-0.5">
                      <span className="text-sm font-bold text-slate-900 dark:text-white">
                        {msg.senderName}
                      </span>
                      <span aria-hidden="true" className="text-slate-300 dark:text-white/20 text-xs">
                        ·
                      </span>
                      <time className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {formatTime(msg.createdAt)}
                      </time>
                    </div>
                    <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap break-words">
                      {msg.text}
                    </p>
                  </div>
                </div>

                {isMine && (
                  <button
                    type="button"
                    title="حذف الرسالة"
                    aria-label="حذف الرسالة"
                    onClick={() => onDeleteMessage(msg.id)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 hover:bg-red-500/15 hover:text-red-500 transition-all cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </article>
            );
          })
        )}
        <div ref={dmEndRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="px-4 sm:px-6 pb-4 pt-2 border-t border-slate-200 dark:border-white/[0.06] bg-white dark:bg-[#141821] shrink-0"
      >
        <div className="flex items-end gap-2.5 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0E1219] px-3.5 py-2.5 focus-within:ring-2 focus-within:ring-indigo-500/70 transition-shadow">
          <textarea
            rows={1}
            maxLength={VALIDATION_LIMITS.MESSAGE_TEXT_MAX_LEN}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder={`أرسل رسالة خاصة إلى ${friend.displayName}`}
            className="flex-1 resize-none bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none max-h-36 py-1.5 leading-relaxed"
          />
          <button
            type="submit"
            disabled={sending || !text.trim()}
            aria-label="إرسال الرسالة الخاصة"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <SendHorizontal className="h-4 w-4 rotate-180" />
          </button>
        </div>
      </form>
    </div>
  );
};
