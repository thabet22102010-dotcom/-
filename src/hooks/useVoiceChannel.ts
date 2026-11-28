import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { VALIDATION_LIMITS, type VoiceParticipant } from '../types/chat';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun4.l.google.com:19302' },
  ],
};

function generateShortId(prefix: string, length = 10): string {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return `${prefix}_${out}`;
}

export interface ActiveVoiceSession {
  serverId: string;
  channelId: string;
  channelName: string;
}

interface PeerState {
  pc: RTCPeerConnection;
  audioEl: HTMLAudioElement;
  signalUnsub: Unsubscribe;
  candidatesUnsub: Unsubscribe | null;
  pendingCandidates: RTCIceCandidateInit[];
  remoteDescSet: boolean;
  currentCallId: string | null;
  lastOfferSdp: string | null;
  lastAnswerSdp: string | null;
  processedCandidateIds: Set<string>;
}

interface VoiceSignalDoc {
  id: string;
  callerId: string;
  calleeId: string;
  callId: string;
  offer?: { type: 'offer'; sdp: string };
  answer?: { type: 'answer'; sdp: string };
}

interface IceCandidateDoc {
  id: string;
  senderId: string;
  callId: string;
  candidate: string;
  sdpMid: string;
  sdpMLineIndex: number;
}

export function useVoiceChannel(user: User | null) {
  const [activeVoice, setActiveVoice] = useState<ActiveVoiceSession | null>(null);
  const [joiningChannelId, setJoiningChannelId] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isDeafened, setIsDeafened] = useState(false);
  const [speakingMap, setSpeakingMap] = useState<Record<string, boolean>>({});
  const [participants, setParticipants] = useState<VoiceParticipant[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const activeVoiceRef = useRef<ActiveVoiceSession | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, PeerState>>(new Map());
  const participantsUnsubRef = useRef<Unsubscribe | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analysersRef = useRef<Map<string, { analyser: AnalyserNode; source: MediaStreamAudioSourceNode; data: Uint8Array<ArrayBuffer> }>>(new Map());
  const speakingTimerRef = useRef<number | null>(null);
  const lastLocalSpeakingRef = useRef(false);
  const lastLocalSpeechAtRef = useRef(0);
  const isMutedRef = useRef(false);
  const isDeafenedRef = useRef(false);

  const clearError = useCallback(() => setErrorMessage(null), []);

  const attachAudioAnalyser = useCallback((uid: string, stream: MediaStream) => {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      const prev = analysersRef.current.get(uid);
      if (prev) {
        try {
          prev.source.disconnect();
        } catch {
          // Ignore disconnect errors
        }
      }

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.6;
      source.connect(analyser);

      const data = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      analysersRef.current.set(uid, { analyser, source, data });
    } catch {
      // Ignore Web Audio setup failures on unsupported browsers
    }
  }, []);

  const detachAudioAnalyser = useCallback((uid: string) => {
    const entry = analysersRef.current.get(uid);
    if (entry) {
      try {
        entry.source.disconnect();
      } catch {
        // Ignore
      }
      analysersRef.current.delete(uid);
    }
  }, []);

  const closePeer = useCallback(
    (peerUid: string) => {
      const peer = peersRef.current.get(peerUid);
      if (!peer) return;
      try {
        peer.signalUnsub();
      } catch {
        // Ignore
      }
      if (peer.candidatesUnsub) {
        try {
          peer.candidatesUnsub();
        } catch {
          // Ignore
        }
      }
      try {
        peer.pc.close();
      } catch {
        // Ignore
      }
      try {
        peer.audioEl.srcObject = null;
        peer.audioEl.remove();
      } catch {
        // Ignore
      }
      detachAudioAnalyser(peerUid);
      peersRef.current.delete(peerUid);
      setSpeakingMap((prev) => {
        if (!prev[peerUid]) return prev;
        const next = { ...prev };
        delete next[peerUid];
        return next;
      });
    },
    [detachAudioAnalyser]
  );

  const cleanupLocalResources = useCallback(() => {
    if (speakingTimerRef.current !== null) {
      window.clearInterval(speakingTimerRef.current);
      speakingTimerRef.current = null;
    }

    if (participantsUnsubRef.current) {
      participantsUnsubRef.current();
      participantsUnsubRef.current = null;
    }

    Array.from(peersRef.current.keys()).forEach((peerUid) => closePeer(peerUid));

    if (user) {
      detachAudioAnalyser(user.uid);
    }

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
    }

    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }

    lastLocalSpeakingRef.current = false;
    setParticipants([]);
    setSpeakingMap({});
    setIsMuted(false);
    setIsDeafened(false);
    isMutedRef.current = false;
    isDeafenedRef.current = false;
  }, [closePeer, detachAudioAnalyser, user]);

  const leaveChannel = useCallback(async () => {
    const current = activeVoiceRef.current;
    activeVoiceRef.current = null;
    setActiveVoice(null);
    cleanupLocalResources();

    if (current && user) {
      const participantPath = `servers/${current.serverId}/channels/${current.channelId}/voiceParticipants/${user.uid}`;
      try {
        await deleteDoc(
          doc(
            db,
            'servers',
            current.serverId,
            'channels',
            current.channelId,
            'voiceParticipants',
            user.uid
          )
        );
      } catch {
        // Best effort cleanup on leave (e.g. if user was kicked or channel deleted)
        console.warn('Voice participant cleanup failed at', participantPath);
      }
    }
  }, [cleanupLocalResources, user]);

  // Ensure peer connection for a remote participant
  const setupPeerConnection = useCallback(
    (session: ActiveVoiceSession, currentUser: User, peerUid: string) => {
      if (peersRef.current.has(peerUid) || !localStreamRef.current) return;

      const isCaller = currentUser.uid < peerUid;
      const roomId = [currentUser.uid, peerUid].sort().join('__');
      const signalPath = `servers/${session.serverId}/channels/${session.channelId}/voiceSignals/${roomId}`;
      const signalRef = doc(
        db,
        'servers',
        session.serverId,
        'channels',
        session.channelId,
        'voiceSignals',
        roomId
      );
      const candidatesCol = collection(
        db,
        'servers',
        session.serverId,
        'channels',
        session.channelId,
        'voiceSignals',
        roomId,
        'candidates'
      );

      const pc = new RTCPeerConnection(RTC_CONFIG);
      const audioEl = document.createElement('audio');
      audioEl.autoplay = true;
      audioEl.setAttribute('playsinline', 'true');
      audioEl.muted = isDeafenedRef.current;

      localStreamRef.current.getTracks().forEach((track) => {
        pc.addTrack(track, localStreamRef.current!);
      });

      const state: PeerState = {
        pc,
        audioEl,
        signalUnsub: () => {},
        candidatesUnsub: null,
        pendingCandidates: [],
        remoteDescSet: false,
        currentCallId: null,
        lastOfferSdp: null,
        lastAnswerSdp: null,
        processedCandidateIds: new Set(),
      };

      peersRef.current.set(peerUid, state);

      pc.ontrack = (event) => {
        const [remoteStream] = event.streams;
        if (!remoteStream) return;
        audioEl.srcObject = remoteStream;
        audioEl.muted = isDeafenedRef.current;
        audioEl.play().catch(() => {});
        attachAudioAnalyser(peerUid, remoteStream);
      };

      pc.onicecandidate = async (event) => {
        if (!event.candidate || !state.currentCallId) return;
        const candId = generateShortId('ice', 10);
        const candPath = `${signalPath}/candidates/${candId}`;
        try {
          await setDoc(doc(candidatesCol, candId), {
            id: candId,
            senderId: currentUser.uid,
            callId: state.currentCallId,
            candidate: event.candidate.candidate,
            sdpMid: event.candidate.sdpMid ?? '',
            sdpMLineIndex: event.candidate.sdpMLineIndex ?? 0,
            createdAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, candPath);
        }
      };

      const attachCandidatesListener = (callId: string) => {
        if (state.candidatesUnsub) {
          state.candidatesUnsub();
          state.candidatesUnsub = null;
        }
        const q = query(candidatesCol, where('senderId', '==', peerUid));
        state.candidatesUnsub = onSnapshot(
          q,
          (snapshot) => {
            snapshot.docChanges().forEach((change) => {
              if (change.type !== 'added') return;
              const data = change.doc.data() as IceCandidateDoc;
              if (data.callId !== callId) return;
              if (state.processedCandidateIds.has(data.id)) return;
              state.processedCandidateIds.add(data.id);

              const iceInit: RTCIceCandidateInit = {
                candidate: data.candidate,
                sdpMid: data.sdpMid || null,
                sdpMLineIndex: data.sdpMLineIndex,
              };

              if (state.remoteDescSet) {
                pc.addIceCandidate(new RTCIceCandidate(iceInit)).catch(() => {});
              } else {
                state.pendingCandidates.push(iceInit);
              }
            });
          },
          (err) => {
            // Room might have been removed while leaving
            if (activeVoiceRef.current?.channelId === session.channelId) {
              handleFirestoreError(err, OperationType.LIST, `${signalPath}/candidates`);
            }
          }
        );
      };

      const flushPendingCandidates = async () => {
        const queued = state.pendingCandidates.splice(0);
        for (const c of queued) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(c));
          } catch {
            // Ignore transient candidate error
          }
        }
      };

      if (isCaller) {
        const callId = generateShortId('call', 8);
        state.currentCallId = callId;

        (async () => {
          try {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            if (!offer.sdp) return;

            await setDoc(signalRef, {
              id: roomId,
              callerId: currentUser.uid,
              calleeId: peerUid,
              callId,
              offer: { type: 'offer', sdp: offer.sdp },
              updatedAt: serverTimestamp(),
            });

            attachCandidatesListener(callId);

            state.signalUnsub = onSnapshot(
              signalRef,
              async (snap) => {
                if (!snap.exists()) return;
                const data = snap.data() as VoiceSignalDoc;
                if (data.callId !== callId || !data.answer?.sdp) return;
                if (state.lastAnswerSdp === data.answer.sdp) return;
                state.lastAnswerSdp = data.answer.sdp;

                try {
                  await pc.setRemoteDescription(
                    new RTCSessionDescription({ type: 'answer', sdp: data.answer.sdp })
                  );
                  state.remoteDescSet = true;
                  await flushPendingCandidates();
                } catch {
                  // Ignore closed state errors
                }
              },
              (err) => {
                if (activeVoiceRef.current?.channelId === session.channelId) {
                  handleFirestoreError(err, OperationType.GET, signalPath);
                }
              }
            );
          } catch (err) {
            if (activeVoiceRef.current?.channelId === session.channelId) {
              handleFirestoreError(err, OperationType.WRITE, signalPath);
            }
          }
        })();
      } else {
        state.signalUnsub = onSnapshot(
          signalRef,
          async (snap) => {
            if (!snap.exists()) return;
            const data = snap.data() as VoiceSignalDoc;
            if (!data.offer?.sdp || data.calleeId !== currentUser.uid) return;
            if (state.lastOfferSdp === data.offer.sdp) return;

            state.lastOfferSdp = data.offer.sdp;
            state.currentCallId = data.callId;
            state.remoteDescSet = false;
            state.pendingCandidates = [];

            try {
              attachCandidatesListener(data.callId);
              await pc.setRemoteDescription(
                new RTCSessionDescription({ type: 'offer', sdp: data.offer.sdp })
              );
              state.remoteDescSet = true;
              await flushPendingCandidates();

              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              if (!answer.sdp) return;

              await updateDoc(signalRef, {
                answer: { type: 'answer', sdp: answer.sdp },
                updatedAt: serverTimestamp(),
              });
            } catch (err) {
              if (activeVoiceRef.current?.channelId === session.channelId) {
                handleFirestoreError(err, OperationType.UPDATE, signalPath);
              }
            }
          },
          (err) => {
            if (activeVoiceRef.current?.channelId === session.channelId) {
              handleFirestoreError(err, OperationType.GET, signalPath);
            }
          }
        );
      }
    },
    [attachAudioAnalyser]
  );

  const joinChannel = useCallback(
    async (session: ActiveVoiceSession) => {
      if (!user) return;
      setErrorMessage(null);

      // Clicking the already-active voice channel keeps user connected
      if (
        activeVoiceRef.current?.serverId === session.serverId &&
        activeVoiceRef.current?.channelId === session.channelId
      ) {
        return;
      }

      setJoiningChannelId(session.channelId);

      try {
        if (activeVoiceRef.current) {
          await leaveChannel();
        }

        const participantsPath = `servers/${session.serverId}/channels/${session.channelId}/voiceParticipants`;
        const participantsCol = collection(
          db,
          'servers',
          session.serverId,
          'channels',
          session.channelId,
          'voiceParticipants'
        );

        // Enforce maximum 5 participants in voice channel
        const currentSnap = await getDocs(participantsCol);
        const alreadyIn = currentSnap.docs.some((d) => d.id === user.uid);
        if (!alreadyIn && currentSnap.size >= VALIDATION_LIMITS.MAX_VOICE_PARTICIPANTS) {
          setErrorMessage('القناة الصوتية ممتلئة (الحد الأقصى 5 أشخاص).');
          return;
        }

        // Request microphone permission ONLY when joining
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          setErrorMessage('المتصفح لا يدعم الوصول إلى المايكروفون.');
          return;
        }

        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
        } catch {
          setErrorMessage('يرجى السماح بالوصول إلى المايكروفون للانضمام إلى القناة الصوتية.');
          return;
        }

        localStreamRef.current = stream;
        isMutedRef.current = false;
        isDeafenedRef.current = false;
        setIsMuted(false);
        setIsDeafened(false);

        const displayName =
          (user.displayName || user.email?.split('@')[0] || 'مستخدم')
            .trim()
            .slice(0, VALIDATION_LIMITS.DISPLAY_NAME_MAX_LEN) || 'مستخدم';
        const photoURL = (user.photoURL || '').slice(0, VALIDATION_LIMITS.PHOTO_URL_MAX_LEN);

        const myParticipantRef = doc(participantsCol, user.uid);
        try {
          await setDoc(myParticipantRef, {
            uid: user.uid,
            displayName,
            photoURL,
            isMuted: false,
            isDeafened: false,
            isSpeaking: false,
            joinedAt: serverTimestamp(),
          });
        } catch (err) {
          stream.getTracks().forEach((t) => t.stop());
          localStreamRef.current = null;
          handleFirestoreError(err, OperationType.CREATE, `${participantsPath}/${user.uid}`);
        }

        activeVoiceRef.current = session;
        setActiveVoice(session);

        attachAudioAnalyser(user.uid, stream);

        // Start voice activity detection loop
        speakingTimerRef.current = window.setInterval(() => {
          const nextMap: Record<string, boolean> = {};
          const now = Date.now();

          analysersRef.current.forEach((entry, uid) => {
            if (uid === user.uid && (isMutedRef.current || isDeafenedRef.current)) {
              nextMap[uid] = false;
              return;
            }
            if (uid !== user.uid && isDeafenedRef.current) {
              nextMap[uid] = false;
              return;
            }
            entry.analyser.getByteFrequencyData(entry.data);
            let sum = 0;
            for (let i = 0; i < entry.data.length; i++) {
              sum += entry.data[i];
            }
            const avg = sum / entry.data.length;
            nextMap[uid] = avg > 14;
          });

          const localNow = Boolean(nextMap[user.uid]);
          if (localNow) {
            lastLocalSpeechAtRef.current = now;
          }
          const debouncedLocal = localNow || now - lastLocalSpeechAtRef.current < 380;
          nextMap[user.uid] = debouncedLocal;

          setSpeakingMap(nextMap);

          if (debouncedLocal !== lastLocalSpeakingRef.current && activeVoiceRef.current) {
            lastLocalSpeakingRef.current = debouncedLocal;
            updateDoc(myParticipantRef, { isSpeaking: debouncedLocal }).catch(() => {});
          }
        }, 120);

        // Subscribe to voice channel participants for peer mesh signaling
        participantsUnsubRef.current = onSnapshot(
          participantsCol,
          (snapshot) => {
            const list = snapshot.docs.map((d) => d.data() as VoiceParticipant);
            setParticipants(list);

            const activeUids = new Set(list.map((p) => p.uid));
            // Close connections for peers who left
            Array.from(peersRef.current.keys()).forEach((peerUid) => {
              if (!activeUids.has(peerUid)) {
                closePeer(peerUid);
              }
            });

            // Open connections for peers who are present
            list.forEach((p) => {
              if (p.uid !== user.uid && !peersRef.current.has(p.uid)) {
                setupPeerConnection(session, user, p.uid);
              }
            });
          },
          (err) => {
            handleFirestoreError(err, OperationType.LIST, participantsPath);
          }
        );
      } finally {
        setJoiningChannelId(null);
      }
    },
    [attachAudioAnalyser, closePeer, leaveChannel, setupPeerConnection, user]
  );

  const toggleMute = useCallback(async () => {
    const session = activeVoiceRef.current;
    if (!session || !user) return;
    const nextMuted = !isMutedRef.current;
    isMutedRef.current = nextMuted;
    setIsMuted(nextMuted);

    const effectiveMuted = nextMuted || isDeafenedRef.current;
    localStreamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = !effectiveMuted;
    });

    const ref = doc(
      db,
      'servers',
      session.serverId,
      'channels',
      session.channelId,
      'voiceParticipants',
      user.uid
    );
    try {
      await updateDoc(ref, {
        isMuted: nextMuted,
        ...(effectiveMuted ? { isSpeaking: false } : {}),
      });
    } catch {
      // Ignore if left
    }
  }, [user]);

  const toggleDeafen = useCallback(async () => {
    const session = activeVoiceRef.current;
    if (!session || !user) return;
    const nextDeafened = !isDeafenedRef.current;
    isDeafenedRef.current = nextDeafened;
    setIsDeafened(nextDeafened);

    // Mute or unmute all remote audio elements
    peersRef.current.forEach((peer) => {
      peer.audioEl.muted = nextDeafened;
    });

    const effectiveMuted = isMutedRef.current || nextDeafened;
    localStreamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = !effectiveMuted;
    });

    const ref = doc(
      db,
      'servers',
      session.serverId,
      'channels',
      session.channelId,
      'voiceParticipants',
      user.uid
    );
    try {
      await updateDoc(ref, {
        isDeafened: nextDeafened,
        ...(effectiveMuted ? { isSpeaking: false } : {}),
      });
    } catch {
      // Ignore if left
    }
  }, [user]);

  // Leave automatically if user signs out
  useEffect(() => {
    if (!user && activeVoiceRef.current) {
      leaveChannel();
    }
  }, [user, leaveChannel]);

  // Clean up on unmount or browser close
  useEffect(() => {
    const handlePageHide = () => {
      const current = activeVoiceRef.current;
      if (current && user) {
        deleteDoc(
          doc(
            db,
            'servers',
            current.serverId,
            'channels',
            current.channelId,
            'voiceParticipants',
            user.uid
          )
        ).catch(() => {});
      }
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      window.removeEventListener('pagehide', handlePageHide);
      leaveChannel();
    };
  }, [leaveChannel, user]);

  return {
    activeVoice,
    joiningChannelId,
    isMuted,
    isDeafened,
    speakingMap,
    participants,
    errorMessage,
    clearError,
    joinChannel,
    leaveChannel,
    toggleMute,
    toggleDeafen,
  };
}
