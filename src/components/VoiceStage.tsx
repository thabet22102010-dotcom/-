import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  HeadphoneOff,
  Headphones,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Monitor,
  MonitorOff,
  PhoneOff,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Avatar } from './Avatar';
import type { RemotePeerMedia } from '../hooks/useVoiceChannel';
import { VALIDATION_LIMITS, type VoiceParticipant } from '../types/chat';

interface StreamVideoProps {
  stream: MediaStream | null;
  mirrored?: boolean;
  className?: string;
}

const StreamVideo: React.FC<StreamVideoProps> = ({
  stream,
  mirrored = false,
  className = '',
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    if (stream) {
      el.play().catch(() => {});
    }
  }, [stream]);

  return (
    <video
      ref={videoRef}
      autoPlay
      playsInline
      muted
      className={`w-full h-full object-cover bg-[#080B10] ${mirrored ? '-scale-x-100' : ''} ${className}`}
    />
  );
};

interface VoiceStageProps {
  channelName: string;
  currentUid: string;
  participants: VoiceParticipant[];
  speakingMap: Record<string, boolean>;
  isMuted: boolean;
  isDeafened: boolean;
  serverMuted: boolean;
  serverDeafened: boolean;
  isCameraOn: boolean;
  isScreenSharing: boolean;
  localCameraStream: MediaStream | null;
  localScreenStream: MediaStream | null;
  remoteMediaMap: Record<string, RemotePeerMedia>;
  onToggleMute: () => void;
  onToggleDeafen: () => void;
  onToggleCamera: () => void;
  onToggleScreenShare: () => void;
  onLeave: () => void;
}

interface MediaTile {
  key: string;
  uid: string;
  displayName: string;
  photoURL: string;
  kind: 'camera' | 'screen' | 'avatar';
  stream: MediaStream | null;
  mirrored: boolean;
  isSpeaking: boolean;
  isMuted: boolean;
  isDeafened: boolean;
  serverMuted: boolean;
  serverDeafened: boolean;
}

export const VoiceStage: React.FC<VoiceStageProps> = ({
  channelName,
  currentUid,
  participants,
  speakingMap,
  isMuted,
  isDeafened,
  serverMuted,
  serverDeafened,
  isCameraOn,
  isScreenSharing,
  localCameraStream,
  localScreenStream,
  remoteMediaMap,
  onToggleMute,
  onToggleDeafen,
  onToggleCamera,
  onToggleScreenShare,
  onLeave,
}) => {
  const [expanded, setExpanded] = useState(true);
  const [spotlightKey, setSpotlightKey] = useState<string | null>(null);

  const tiles: MediaTile[] = [];
  for (const p of participants) {
    const isLocal = p.uid === currentUid;
    const isSpeaking = speakingMap[p.uid] ?? p.isSpeaking;
    const pMuted = isLocal ? isMuted : p.isMuted;
    const pDeafened = isLocal ? isDeafened : p.isDeafened;
    const pServerMuted = isLocal ? serverMuted : Boolean(p.serverMuted);
    const pServerDeafened = isLocal ? serverDeafened : Boolean(p.serverDeafened);

    const camStream = isLocal
      ? localCameraStream
      : remoteMediaMap[p.uid]?.cameraStream || null;
    const scrStream = isLocal
      ? localScreenStream
      : remoteMediaMap[p.uid]?.screenStream || null;

    const showCam = isLocal ? isCameraOn && Boolean(camStream) : Boolean(p.isCameraOn && camStream);
    const showScr = isLocal
      ? isScreenSharing && Boolean(scrStream)
      : Boolean(p.isScreenSharing && scrStream);

    if (showScr) {
      tiles.push({
        key: `${p.uid}__screen`,
        uid: p.uid,
        displayName: `${p.displayName} (مشاركة الشاشة)`,
        photoURL: p.photoURL,
        kind: 'screen',
        stream: scrStream,
        mirrored: false,
        isSpeaking,
        isMuted: pMuted,
        isDeafened: pDeafened,
        serverMuted: pServerMuted,
        serverDeafened: pServerDeafened,
      });
    }

    tiles.push({
      key: `${p.uid}__main`,
      uid: p.uid,
      displayName: p.displayName,
      photoURL: p.photoURL,
      kind: showCam ? 'camera' : 'avatar',
      stream: showCam ? camStream : null,
      mirrored: isLocal && showCam,
      isSpeaking,
      isMuted: pMuted,
      isDeafened: pDeafened,
      serverMuted: pServerMuted,
      serverDeafened: pServerDeafened,
    });
  }

  const hasAnyVideo = tiles.some((t) => t.kind === 'camera' || t.kind === 'screen');
  const activeSpotlight = spotlightKey ? tiles.find((t) => t.key === spotlightKey) || null : null;

  return (
    <section
      aria-label="منصة القناة الصوتية والمرئية"
      className="border-b border-slate-200 dark:border-white/[0.06] bg-slate-100/95 dark:bg-[#0D1119] shrink-0"
    >
      {/* Top strip */}
      <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400">
            <Headphones className="h-4 w-4 shrink-0" />
            <span className="truncate">{channelName}</span>
            <span className="font-mono tabular-nums opacity-75">
              ({participants.length}/{VALIDATION_LIMITS.MAX_VOICE_PARTICIPANTS})
            </span>
          </div>
          {(serverMuted || serverDeafened) && (
            <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
              {serverDeafened ? '· معزول الصوت من المالك' : '· مكتوم من المالك'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={onToggleMute}
            disabled={serverMuted || serverDeafened}
            title={isMuted || isDeafened ? 'إلغاء كتم المايك' : 'كتم المايكروفون'}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[36px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
              isMuted || isDeafened
                ? 'bg-red-500/15 text-red-600 dark:text-red-300 border border-red-500/30'
                : 'border border-slate-200 dark:border-white/10 bg-white dark:bg-[#161B26] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/10'
            }`}
          >
            {isMuted || isDeafened ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">
              {isMuted || isDeafened ? 'إلغاء الكتم' : 'كتم المايك'}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleDeafen}
            disabled={serverDeafened}
            title={isDeafened ? 'إلغاء عزل الصوت' : 'عزل الصوت (Deafen)'}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[36px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
              isDeafened
                ? 'bg-red-500/15 text-red-600 dark:text-red-300 border border-red-500/30'
                : 'border border-slate-200 dark:border-white/10 bg-white dark:bg-[#161B26] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/10'
            }`}
          >
            {isDeafened ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">
              {isDeafened ? 'إلغاء العزل' : 'عزل الصوت'}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleCamera}
            title={isCameraOn ? 'إيقاف الكاميرا' : 'تشغيل الكاميرا'}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[36px] cursor-pointer ${
              isCameraOn
                ? 'bg-indigo-600 text-white hover:bg-indigo-500'
                : 'border border-slate-200 dark:border-white/10 bg-white dark:bg-[#161B26] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/10'
            }`}
          >
            {isCameraOn ? <Video className="h-3.5 w-3.5" /> : <VideoOff className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">
              {isCameraOn ? 'إيقاف الكاميرا' : 'الكاميرا'}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleScreenShare}
            title={isScreenSharing ? 'إيقاف مشاركة الشاشة' : 'مشاركة الشاشة'}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[36px] cursor-pointer ${
              isScreenSharing
                ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                : 'border border-slate-200 dark:border-white/10 bg-white dark:bg-[#161B26] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/10'
            }`}
          >
            {isScreenSharing ? <Monitor className="h-3.5 w-3.5" /> : <MonitorOff className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">
              {isScreenSharing ? 'إيقاف المشاركة' : 'مشاركة الشاشة'}
            </span>
          </button>

          <button
            type="button"
            onClick={onLeave}
            title="الخروج من القناة الصوتية"
            className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-500 transition-colors whitespace-nowrap shrink-0 min-h-[36px] cursor-pointer"
          >
            <PhoneOff className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">خروج</span>
          </button>

          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            aria-label={expanded ? 'تصغير منصة الصوت' : 'توسيع منصة الصوت'}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#161B26] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/10 cursor-pointer"
          >
            {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Video / Participant Stage */}
      {expanded && (
        <div className="px-4 pb-3">
          {activeSpotlight ? (
            <div className="space-y-2.5">
              <div className="relative w-full h-64 sm:h-80 rounded-2xl overflow-hidden border border-slate-300 dark:border-white/10 bg-[#080B10]">
                {activeSpotlight.stream ? (
                  <StreamVideo
                    stream={activeSpotlight.stream}
                    mirrored={activeSpotlight.mirrored}
                    className={activeSpotlight.kind === 'screen' ? '!object-contain' : ''}
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <Avatar src={activeSpotlight.photoURL} name={activeSpotlight.displayName} size="lg" />
                  </div>
                )}

                <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/80 via-black/40 to-transparent flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white truncate">
                    {activeSpotlight.displayName}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSpotlightKey(null)}
                    className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1 text-xs font-medium text-white hover:bg-white/25 cursor-pointer"
                  >
                    <Minimize2 className="h-3.5 w-3.5" />
                    <span>إلغاء التكبير</span>
                  </button>
                </div>
              </div>
            </div>
          ) : hasAnyVideo ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-80 overflow-y-auto">
              {tiles.map((tile) => (
                <div
                  key={tile.key}
                  className={`relative rounded-xl overflow-hidden border bg-slate-900 ${
                    tile.kind === 'screen' ? 'sm:col-span-2 aspect-video max-h-60' : 'aspect-video max-h-48'
                  } ${
                    tile.isSpeaking
                      ? 'border-emerald-400 ring-2 ring-emerald-400/70'
                      : 'border-slate-300 dark:border-white/10'
                  }`}
                >
                  {tile.stream ? (
                    <StreamVideo
                      stream={tile.stream}
                      mirrored={tile.mirrored}
                      className={tile.kind === 'screen' ? '!object-contain' : ''}
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-[#121722]">
                      <Avatar src={tile.photoURL} name={tile.displayName} size="lg" />
                    </div>
                  )}

                  <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/85 via-black/45 to-transparent flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-xs font-semibold text-white truncate">
                        {tile.displayName}
                      </span>
                      {(tile.isMuted || tile.isDeafened) && (
                        <MicOff className="h-3.5 w-3.5 text-red-400 shrink-0" />
                      )}
                      {tile.isDeafened && (
                        <HeadphoneOff className="h-3.5 w-3.5 text-red-400 shrink-0" />
                      )}
                    </div>

                    {tile.stream && (
                      <button
                        type="button"
                        onClick={() => setSpotlightKey(tile.key)}
                        aria-label="تكبير العرض"
                        className="flex h-7 w-7 items-center justify-center rounded-lg bg-black/50 text-white hover:bg-black/75 cursor-pointer"
                      >
                        <Maximize2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-2 flex-wrap">
              {participants.map((p) => {
                const isLocal = p.uid === currentUid;
                const speaking = speakingMap[p.uid] ?? p.isSpeaking;
                const pMuted = isLocal ? isMuted : p.isMuted;
                const pDeafened = isLocal ? isDeafened : p.isDeafened;
                return (
                  <div
                    key={p.uid}
                    className={`flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs transition-all ${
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
                    <span className="max-w-[110px] truncate">{p.displayName}</span>
                    {(pMuted || pDeafened) && (
                      <MicOff className="h-3.5 w-3.5 text-red-400 shrink-0" aria-label="المايك مكتوم" />
                    )}
                    {pDeafened && (
                      <HeadphoneOff
                        className="h-3.5 w-3.5 text-red-400 shrink-0"
                        aria-label="معزول الصوت"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
