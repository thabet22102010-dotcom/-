import React, { useEffect, useState } from 'react';
import {
  Ban,
  Check,
  Copy,
  Hash,
  Headphones,
  Link2,
  RefreshCw,
  ShieldBan,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import {
  SERVER_COLOR_PALETTE,
  VALIDATION_LIMITS,
  type ChannelType,
  type ServerBan,
  type ServerInvite,
  type ServerMember,
  type UserFriend,
  type UserMembership,
} from '../types/chat';

interface BaseModalProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}

const BaseModal: React.FC<BaseModalProps> = ({ title, onClose, children }) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141923] text-slate-900 dark:text-slate-100 p-6 shadow-2xl">
        <div className="flex items-center justify-between gap-4 mb-5">
          <h2 className="font-display text-lg font-bold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق النافذة"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
};

/* ---------------- Create Server Modal ---------------- */
export const CreateServerModal: React.FC<{
  onClose: () => void;
  onCreate: (name: string, color: string) => Promise<void>;
}> = ({ onClose, onCreate }) => {
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(SERVER_COLOR_PALETTE[0]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('يرجى إدخال اسم السيرفر');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onCreate(trimmed, color);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر إنشاء السيرفر');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <BaseModal title="إنشاء سيرفر جديد" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label htmlFor="server-name-input" className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-2">
            اسم السيرفر
          </label>
          <input
            id="server-name-input"
            type="text"
            autoFocus
            maxLength={VALIDATION_LIMITS.SERVER_NAME_MAX_LEN}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="مثال: مجتمع المطورين العرب"
            className="w-full rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0B0E14] px-4 py-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div>
          <span className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-2.5">
            لون أيقونة السيرفر
          </span>
          <div className="flex flex-wrap items-center gap-2.5">
            {SERVER_COLOR_PALETTE.map((swatch) => (
              <button
                key={swatch}
                type="button"
                onClick={() => setColor(swatch)}
                aria-label={`اختيار اللون ${swatch}`}
                style={{ backgroundColor: swatch }}
                className={`h-9 w-9 rounded-xl transition-transform cursor-pointer flex items-center justify-center ${
                  color === swatch ? 'ring-2 ring-offset-2 ring-indigo-400 dark:ring-offset-[#141923] scale-105' : 'opacity-80 hover:opacity-100'
                }`}
              >
                {color === swatch && <Check className="h-4 w-4 text-white" />}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <p className="text-xs font-medium text-red-500">{error}</p>
        )}

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-4 py-2.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors cursor-pointer"
          >
            إلغاء
          </button>
          <button
            type="submit"
            disabled={submitting || !name.trim()}
            className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            {submitting ? 'جارٍ الإنشاء...' : 'إنشاء السيرفر'}
          </button>
        </div>
      </form>
    </BaseModal>
  );
};

/* ---------------- Create Channel Modal ---------------- */
export const CreateChannelModal: React.FC<{
  serverName: string;
  defaultType?: ChannelType;
  onClose: () => void;
  onCreate: (name: string, description: string, type: ChannelType) => Promise<void>;
}> = ({ serverName, defaultType = 'text', onClose, onCreate }) => {
  const [channelType, setChannelType] = useState<ChannelType>(defaultType);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('يرجى إدخال اسم القناة');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onCreate(trimmed, description.trim(), channelType);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر إنشاء القناة');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <BaseModal
      title={channelType === 'voice' ? `إنشاء قناة صوتية في ${serverName}` : `إنشاء قناة نصية في ${serverName}`}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <span className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-2">
            نوع القناة
          </span>
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-[#0B0E14] border border-slate-200 dark:border-white/10">
            <button
              type="button"
              onClick={() => setChannelType('text')}
              className={`flex items-center justify-center gap-2 rounded-lg py-2 px-3 text-xs font-semibold transition-colors cursor-pointer ${
                channelType === 'text'
                  ? 'bg-white dark:bg-[#181E2B] text-indigo-600 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Hash className="h-4 w-4 shrink-0" />
              <span>قناة نصية</span>
            </button>
            <button
              type="button"
              onClick={() => setChannelType('voice')}
              className={`flex items-center justify-center gap-2 rounded-lg py-2 px-3 text-xs font-semibold transition-colors cursor-pointer ${
                channelType === 'voice'
                  ? 'bg-white dark:bg-[#181E2B] text-indigo-600 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Headphones className="h-4 w-4 shrink-0" />
              <span>قناة صوتية</span>
            </button>
          </div>
        </div>

        <div>
          <label htmlFor="channel-name-input" className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-2">
            اسم القناة
          </label>
          <div className="relative">
            {channelType === 'voice' ? (
              <Headphones className="absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            ) : (
              <Hash className="absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            )}
            <input
              id="channel-name-input"
              type="text"
              autoFocus
              maxLength={VALIDATION_LIMITS.CHANNEL_NAME_MAX_LEN}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={channelType === 'voice' ? 'مثال: مجلس-الصوت' : 'مثال: النقاش-التقني'}
              className="w-full rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0B0E14] pr-10 pl-4 py-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>

        <div>
          <label htmlFor="channel-desc-input" className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-2">
            وصف القناة (اختياري)
          </label>
          <input
            id="channel-desc-input"
            type="text"
            maxLength={VALIDATION_LIMITS.CHANNEL_DESC_MAX_LEN}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="موضوع المحادثة في هذه القناة"
            className="w-full rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0B0E14] px-4 py-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        {error && <p className="text-xs font-medium text-red-500">{error}</p>}

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-4 py-2.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors cursor-pointer"
          >
            إلغاء
          </button>
          <button
            type="submit"
            disabled={submitting || !name.trim()}
            className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            {submitting ? 'جارٍ الإنشاء...' : 'إنشاء القناة'}
          </button>
        </div>
      </form>
    </BaseModal>
  );
};

/* ---------------- Invite Friends Modal ---------------- */
export const InviteFriendsModal: React.FC<{
  serverName: string;
  inviteCode: string;
  onRegenerate: () => Promise<string>;
  onClose: () => void;
}> = ({ serverName, inviteCode, onRegenerate, onClose }) => {
  const [currentCode, setCurrentCode] = useState(inviteCode);
  const [copied, setCopied] = useState(false);
  const [regenerating, setRegenerating] = useState(false);

  const inviteUrl = `${window.location.origin}/?invite=${currentCode}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored
    }
  };

  const handleRegenerate = async () => {
    setRegenerating(true);
    try {
      const nextCode = await onRegenerate();
      setCurrentCode(nextCode);
    } finally {
      setRegenerating(false);
    }
  };

  return (
    <BaseModal title={`دعوة أصدقاء إلى ${serverName}`} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          أرسل هذا الرابط لأصدقائك ليتمكنوا من الانضمام إلى السيرفر وقراءة القنوات والمشاركة في المحادثات فورًا.
        </p>

        <div className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0B0E14] p-2">
          <input
            type="text"
            readOnly
            dir="ltr"
            value={inviteUrl}
            onClick={(e) => (e.target as HTMLInputElement).select()}
            className="flex-1 bg-transparent px-2 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none"
          />
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'تم النسخ' : 'نسخ الرابط'}</span>
          </button>
        </div>

        <div className="flex items-center justify-between pt-2 text-xs text-slate-500 dark:text-slate-400">
          <span>رمز الدعوة: <strong className="font-mono text-slate-800 dark:text-slate-200">{currentCode}</strong></span>
          <button
            type="button"
            onClick={handleRegenerate}
            disabled={regenerating}
            className="inline-flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400 hover:underline disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${regenerating ? 'animate-spin' : ''}`} />
            <span>إنشاء رابط جديد</span>
          </button>
        </div>
      </div>
    </BaseModal>
  );
};

/* ---------------- Join via Invite Modal ---------------- */
export const JoinInviteModal: React.FC<{
  initialCode?: string | null;
  onLookup: (rawInput: string) => Promise<ServerInvite | null>;
  onJoin: (invite: ServerInvite) => Promise<void>;
  onClose: () => void;
}> = ({ initialCode, onLookup, onJoin, onClose }) => {
  const [input, setInput] = useState(initialCode || '');
  const [preview, setPreview] = useState<ServerInvite | null>(null);
  const [loading, setLoading] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!initialCode) return;
    let active = true;
    setLoading(true);
    setError(null);
    onLookup(initialCode)
      .then((res) => {
        if (!active) return;
        if (res) {
          setPreview(res);
        } else {
          setError('رابط الدعوة غير صالح أو منتهي الصلاحية.');
        }
      })
      .catch(() => {
        if (active) setError('تعذّر التحقق من رابط الدعوة.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [initialCode, onLookup]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    setLoading(true);
    setError(null);
    setPreview(null);
    try {
      const found = await onLookup(input);
      if (found) {
        setPreview(found);
      } else {
        setError('لم يتم العثور على دعوة صالحة بهذا الرمز.');
      }
    } catch {
      setError('حدث خطأ أثناء البحث عن الدعوة.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmJoin = async () => {
    if (!preview) return;
    setJoining(true);
    setError(null);
    try {
      await onJoin(preview);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر الانضمام إلى السيرفر');
    } finally {
      setJoining(false);
    }
  };

  return (
    <BaseModal title="الانضمام إلى سيرفر عبر دعوة" onClose={onClose}>
      <div className="space-y-5">
        <form onSubmit={handleSearch} className="space-y-3">
          <label htmlFor="invite-input" className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
            رابط الدعوة أو الرمز
          </label>
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Link2 className="absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                id="invite-input"
                type="text"
                dir="ltr"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="https://.../?invite=ABC123"
                className="w-full rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0B0E14] pr-10 pl-3 py-2.5 text-sm font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-white/5 px-4 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-white/10 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {loading ? 'تحقق...' : 'تحقق'}
            </button>
          </div>
        </form>

        {error && (
          <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs font-medium text-red-500">
            {error}
          </p>
        )}

        {preview && (
          <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0B0E14] p-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div
                style={{ backgroundColor: preview.serverIconColor }}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-base font-bold text-white"
              >
                {preview.serverName.charAt(0)}
              </div>
              <div className="min-w-0">
                <p className="text-xs text-slate-500 dark:text-slate-400">تمت دعوتك إلى سيرفر</p>
                <p className="text-sm font-bold truncate">{preview.serverName}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleConfirmJoin}
              disabled={joining}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <UserPlus className="h-4 w-4" />
              <span>{joining ? 'جارٍ الانضمام...' : 'انضمام'}</span>
            </button>
          </div>
        )}
      </div>
    </BaseModal>
  );
};

/* ---------------- Confirm Action Modal ---------------- */
export const ConfirmActionModal: React.FC<{
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}> = ({ title, description, confirmLabel, destructive = true, onConfirm, onClose }) => {
  const [submitting, setSubmitting] = useState(false);

  const handleConfirm = async () => {
    setSubmitting(true);
    try {
      await onConfirm();
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <BaseModal title={title} onClose={onClose}>
      <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-6">
        {description}
      </p>
      <div className="flex items-center justify-end gap-3">
        <button
          type="button"
          onClick={onClose}
          disabled={submitting}
          className="rounded-xl px-4 py-2.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors cursor-pointer"
        >
          إلغاء
        </button>
        <button
          type="button"
          onClick={handleConfirm}
          disabled={submitting}
          className={`rounded-xl px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50 transition-colors cursor-pointer ${
            destructive
              ? 'bg-red-600 hover:bg-red-500'
              : 'bg-indigo-600 hover:bg-indigo-500'
          }`}
        >
          {submitting ? 'جارٍ التنفيذ...' : confirmLabel}
        </button>
      </div>
    </BaseModal>
  );
};

/* ---------------- Invite Friend To Server Modal ---------------- */
export const InviteFriendToServerModal: React.FC<{
  friend: UserFriend;
  memberships: UserMembership[];
  onInvite: (membership: UserMembership) => Promise<void>;
  onClose: () => void;
}> = ({ friend, memberships, onInvite, onClose }) => {
  const [sendingServerId, setSendingServerId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activeServers = memberships.filter((m) => !m.kicked);

  return (
    <BaseModal title={`دعوة ${friend.displayName} إلى سيرفر`} onClose={onClose}>
      <div className="space-y-4">
        {activeServers.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-400">
            لست عضوًا في أي سيرفر حاليًا. أنشئ سيرفرًا أولًا لدعوة أصدقائك إليه.
          </p>
        ) : (
          <div className="space-y-2 max-h-72 overflow-y-auto">
            {activeServers.map((m) => (
              <div
                key={m.serverId}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0B0E14] p-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    style={{ backgroundColor: m.serverIconColor }}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white"
                  >
                    {m.serverName.charAt(0)}
                  </div>
                  <span className="text-sm font-bold truncate">{m.serverName}</span>
                </div>
                <button
                  type="button"
                  disabled={sendingServerId !== null}
                  onClick={async () => {
                    setSendingServerId(m.serverId);
                    setError(null);
                    try {
                      await onInvite(m);
                      onClose();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'تعذّر إرسال الدعوة');
                    } finally {
                      setSendingServerId(null);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>{sendingServerId === m.serverId ? 'جارٍ الإرسال...' : 'إرسال دعوة'}</span>
                </button>
              </div>
            ))}
          </div>
        )}

        {error && <p className="text-xs font-medium text-red-500">{error}</p>}
      </div>
    </BaseModal>
  );
};

/* ---------------- Remove Member Choice Modal (Soft Kick vs Permanent Ban) ---------------- */
export const RemoveMemberChoiceModal: React.FC<{
  member: ServerMember;
  serverName: string;
  onSoftKick: () => Promise<void>;
  onPermanentBan: () => Promise<void>;
  onClose: () => void;
}> = ({ member, serverName, onSoftKick, onPermanentBan, onClose }) => {
  const [submitting, setSubmitting] = useState<'kick' | 'ban' | null>(null);

  return (
    <BaseModal title={`إدارة عضوية ${member.displayName}`} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          اختر طريقة إزالة <strong>{member.displayName}</strong> من سيرفر <strong>{serverName}</strong>:
        </p>

        <div className="space-y-2.5">
          <button
            type="button"
            disabled={submitting !== null}
            onClick={async () => {
              setSubmitting('kick');
              try {
                await onSoftKick();
                onClose();
              } finally {
                setSubmitting(null);
              }
            }}
            className="w-full text-right rounded-xl border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/15 p-3.5 transition-colors disabled:opacity-50 cursor-pointer"
          >
            <div className="flex items-center gap-2 text-sm font-bold text-amber-700 dark:text-amber-300 mb-1">
              <UserMinus className="h-4 w-4 shrink-0" />
              <span>{submitting === 'kick' ? 'جارٍ الإخراج...' : 'إخراج عادي من السيرفر'}</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              يُزال العضو من السيرفر فورًا، لكن يبقى السيرفر ظاهرًا في قائمته ويستطيع إعادة الدخول بضغطة واحدة بدون رابط دعوة.
            </p>
          </button>

          <button
            type="button"
            disabled={submitting !== null}
            onClick={async () => {
              setSubmitting('ban');
              try {
                await onPermanentBan();
                onClose();
              } finally {
                setSubmitting(null);
              }
            }}
            className="w-full text-right rounded-xl border border-red-500/30 bg-red-500/10 hover:bg-red-500/15 p-3.5 transition-colors disabled:opacity-50 cursor-pointer"
          >
            <div className="flex items-center gap-2 text-sm font-bold text-red-600 dark:text-red-400 mb-1">
              <Ban className="h-4 w-4 shrink-0" />
              <span>{submitting === 'ban' ? 'جارٍ الحظر...' : 'حظر نهائي من السيرفر'}</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              يُمنع العضو من الدخول إلى السيرفر نهائيًا (حتى عبر روابط الدعوة)، ويختفي السيرفر من قائمته.
            </p>
          </button>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting !== null}
            className="rounded-xl px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer"
          >
            إلغاء
          </button>
        </div>
      </div>
    </BaseModal>
  );
};

/* ---------------- Banned Members Modal ---------------- */
export const BannedMembersModal: React.FC<{
  serverName: string;
  bans: ServerBan[];
  onUnban: (uid: string) => Promise<void>;
  onClose: () => void;
}> = ({ serverName, bans, onUnban, onClose }) => {
  const [unbanningUid, setUnbanningUid] = useState<string | null>(null);

  return (
    <BaseModal title={`المحظورون في ${serverName}`} onClose={onClose}>
      <div className="space-y-3">
        {bans.length === 0 ? (
          <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
            لا يوجد أعضاء محظورون حاليًا.
          </div>
        ) : (
          <div className="space-y-2 max-h-72 overflow-y-auto">
            {bans.map((ban) => (
              <div
                key={ban.uid}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0B0E14] px-3.5 py-2.5"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <ShieldBan className="h-4 w-4 text-red-500 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold truncate">{ban.displayName}</p>
                    <p className="text-[11px] font-mono text-slate-500 truncate">{ban.uid}</p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={unbanningUid === ban.uid}
                  onClick={async () => {
                    setUnbanningUid(ban.uid);
                    try {
                      await onUnban(ban.uid);
                    } finally {
                      setUnbanningUid(null);
                    }
                  }}
                  className="rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#171C28] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {unbanningUid === ban.uid ? 'جارٍ الرفع...' : 'رفع الحظر'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </BaseModal>
  );
};

