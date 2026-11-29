import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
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
import { safeDisplayName, safePhotoURL } from '../lib/chatService';
import {
  VALIDATION_LIMITS,
  type ServerMember,
  type VoiceParticipant,
} from '../types/chat';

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

export interface RemotePeerMedia {
  cameraStream: MediaStream | null;
  screenStream: MediaStream | null;
}

interface PeerState {
  pc: RTCPeerConnection;
  audioEl: HTMLAudioElement;
  audioSender: RTCRtpSender | null;
  cameraSender: RTCRtpSender | null;
  screenSender: RTCRtpSender | null;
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
  const [serverMuted, setServerMuted] = useState(false);
  const [serverDeafened, setServerDeafened] = useState(false);
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [localCameraStream, setLocalCameraStream] = useState<MediaStream | null>(null);
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [remoteMediaMap, setRemoteMediaMap] = useState<Record<string, RemotePeerMedia>>({});
  const [speakingMap, setSpeakingMap] = useState<Record<string, boolean>>({});
  const [participants, setParticipants] = useState<VoiceParticipant[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const activeVoiceRef = useRef<ActiveVoiceSession | null>(null);
  const localAudioStreamRef = useRef<MediaStream | null>(null);
  const localCameraStreamRef = useRef<MediaStream | null>(null);
  const localScreenStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, PeerState>>(new Map());
  const participantsUnsubRef = useRef<Unsubscribe | null>(null);
  const memberModUnsubRef = useRef<Unsubscribe | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analysersRef = useRef<
    Map<
      string,
      { analyser: AnalyserNode; source: MediaStreamAudioSourceNode; data: Uint8Array<ArrayBuffer> }
    >
  >(new Map());
  const speakingTimerRef = useRef<number | null>(null);
  const lastLocalSpeakingRef = useRef(false);
  const lastLocalSpeechAtRef = useRef(0);
  const isMutedRef = useRef(false);
  const isDeafenedRef = useRef(false);
  const serverMutedRef = useRef(false);
  const serverDeafenedRef = useRef(false);
  const wasMutedBeforeDeafenRef = useRef(false);

  const clearError = useCallback(() => setErrorMessage(null), []);

  const syncAudioHardwareState = useCallback(() => {
    const effectiveMuted =
      isMutedRef.current ||
      isDeafenedRef.current ||
      serverMutedRef.current ||
      serverDeafenedRef.current;
    const effectiveDeafened = isDeafenedRef.current || serverDeafenedRef.current;

    localAudioStreamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = !effectiveMuted;
    });

    peersRef.current.forEach((peer) => {
      peer.audioEl.muted = effectiveDeafened;
    });
  }, []);

  const attachAudioAnalyser = useCallback((uid: string, stream: MediaStream) => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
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
      setRemoteMediaMap((prev) => {
        if (!prev[peerUid]) return prev;
        const next = { ...prev };
        delete next[peerUid];
        return next;
      });
    },
    [detachAudioAnalyser]
  );

  const stopCameraTracks = useCallback(() => {
    if (localCameraStreamRef.current) {
      localCameraStreamRef.current.getTracks().forEach((t) => t.stop());
      localCameraStreamRef.current = null;
    }
    setLocalCameraStream(null);
    setIsCameraOn(false);
    peersRef.current.forEach((peer) => {
      peer.cameraSender?.replaceTrack(null).catch(() => {});
    });
  }, []);

  const stopScreenTracks = useCallback(() => {
    if (localScreenStreamRef.current) {
      localScreenStreamRef.current.getTracks().forEach((t) => t.stop());
      localScreenStreamRef.current = null;
    }
    setLocalScreenStream(null);
    setIsScreenSharing(false);
    peersRef.current.forEach((peer) => {
      peer.screenSender?.replaceTrack(null).catch(() => {});
    });
  }, []);

  const cleanupLocalResources = useCallback(() => {
    if (speakingTimerRef.current !== null) {
      window.clearInterval(speakingTimerRef.current);
      speakingTimerRef.current = null;
    }

    if (participantsUnsubRef.current) {
      participantsUnsubRef.current();
      participantsUnsubRef.current = null;
    }

    if (memberModUnsubRef.current) {
      memberModUnsubRef.current();
      memberModUnsubRef.current = null;
    }

    Array.from(peersRef.current.keys()).forEach((peerUid) => closePeer(peerUid));

    if (user) {
      detachAudioAnalyser(user.uid);
    }

    stopCameraTracks();
    stopScreenTracks();

    if (localAudioStreamRef.current) {
      localAudioStreamRef.current.getTracks().forEach((track) => track.stop());
      localAudioStreamRef.current = null;
    }

    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }

    lastLocalSpeakingRef.current = false;
    setParticipants([]);
    setSpeakingMap({});
    setRemoteMediaMap({});
    setIsMuted(false);
    setIsDeafened(false);
    setServerMuted(false);
    setServerDeafened(false);
    isMutedRef.current = false;
    isDeafenedRef.current = false;
    serverMutedRef.current = false;
    serverDeafenedRef.current = false;
    wasMutedBeforeDeafenRef.current = false;
  }, [closePeer, detachAudioAnalyser, stopCameraTracks, stopScreenTracks, user]);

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
        console.warn('Voice participant cleanup failed at', participantPath);
      }
    }
  }, [cleanupLocalResources, user]);

  const setupPeerConnection = useCallback(
    (session: ActiveVoiceSession, currentUser: User, peerUid: string) => {
      if (peersRef.current.has(peerUid) || !localAudioStreamRef.current) return;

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
      audioEl.muted = isDeafenedRef.current || serverDeafenedRef.current;

      const state: PeerState = {
        pc,
        audioEl,
        audioSender: null,
        cameraSender: null,
        screenSender: null,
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

      const syncTransceiverSenders = () => {
        const transceivers = pc.getTransceivers();
        const audioT = transceivers.find(
          (t) => t.receiver.track.kind === 'audio' || t.sender.track?.kind === 'audio'
        );
        const videoTs = transceivers.filter(
          (t) => t.receiver.track.kind === 'video' || t.sender.track?.kind === 'video'
        );
        if (audioT) state.audioSender = audioT.sender;
        if (videoTs[0]) state.cameraSender = videoTs[0].sender;
        if (videoTs[1]) state.screenSender = videoTs[1].sender;
      };

      const bindRemoteVideoTracks = () => {
        const videoTs = pc.getTransceivers().filter((t) => t.receiver.track.kind === 'video');
        const camTrack = videoTs[0]?.receiver.track ?? null;
        const screenTrack = videoTs[1]?.receiver.track ?? null;

        setRemoteMediaMap((prev) => ({
          ...prev,
          [peerUid]: {
            cameraStream: camTrack ? new MediaStream([camTrack]) : null,
            screenStream: screenTrack ? new MediaStream([screenTrack]) : null,
          },
        }));
      };

      pc.ontrack = (event) => {
        if (event.track.kind === 'audio') {
          const remoteAudioStream = event.streams[0] || new MediaStream([event.track]);
          audioEl.srcObject = remoteAudioStream;
          audioEl.muted = isDeafenedRef.current || serverDeafenedRef.current;
          audioEl.play().catch(() => {});
          attachAudioAnalyser(peerUid, remoteAudioStream);
        } else if (event.track.kind === 'video') {
          bindRemoteVideoTracks();
        }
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

        // Deterministic 3-transceiver order: [0] mic audio, [1] camera video, [2] screen video
        const micTrack = localAudioStreamRef.current.getAudioTracks()[0];
        if (micTrack) {
          state.audioSender = pc.addTrack(micTrack, localAudioStreamRef.current);
        } else {
          state.audioSender = pc.addTransceiver('audio', { direction: 'sendrecv' }).sender;
        }

        const camTransceiver = pc.addTransceiver('video', { direction: 'sendrecv' });
        state.cameraSender = camTransceiver.sender;
        const localCamTrack = localCameraStreamRef.current?.getVideoTracks()[0] ?? null;
        if (localCamTrack) {
          camTransceiver.sender.replaceTrack(localCamTrack).catch(() => {});
        }

        const screenTransceiver = pc.addTransceiver('video', { direction: 'sendrecv' });
        state.screenSender = screenTransceiver.sender;
        const localScreenTrack = localScreenStreamRef.current?.getVideoTracks()[0] ?? null;
        if (localScreenTrack) {
          screenTransceiver.sender.replaceTrack(localScreenTrack).catch(() => {});
        }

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
                  bindRemoteVideoTracks();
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

              const transceivers = pc.getTransceivers();
              const audioT = transceivers.find((t) => t.receiver.track.kind === 'audio');
              const videoTs = transceivers.filter((t) => t.receiver.track.kind === 'video');

              if (audioT) {
                audioT.direction = 'sendrecv';
                const micTrack = localAudioStreamRef.current?.getAudioTracks()[0] ?? null;
                if (micTrack) await audioT.sender.replaceTrack(micTrack);
              }
              if (videoTs[0]) {
                videoTs[0].direction = 'sendrecv';
                const camTrack = localCameraStreamRef.current?.getVideoTracks()[0] ?? null;
                if (camTrack) await videoTs[0].sender.replaceTrack(camTrack);
              }
              if (videoTs[1]) {
                videoTs[1].direction = 'sendrecv';
                const screenTrack = localScreenStreamRef.current?.getVideoTracks()[0] ?? null;
                if (screenTrack) await videoTs[1].sender.replaceTrack(screenTrack);
              }

              syncTransceiverSenders();
              bindRemoteVideoTracks();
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

        const currentSnap = await getDocs(participantsCol);
        const alreadyIn = currentSnap.docs.some((d) => d.id === user.uid);
        if (!alreadyIn && currentSnap.size >= VALIDATION_LIMITS.MAX_VOICE_PARTICIPANTS) {
          setErrorMessage('القناة الصوتية ممتلئة (الحد الأقصى 5 أشخاص).');
          return;
        }

        // Check server-level mute/deafen moderation state
        let initialServerMuted = false;
        let initialServerDeafened = false;
        try {
          const memberSnap = await getDoc(
            doc(db, 'servers', session.serverId, 'members', user.uid)
          );
          if (memberSnap.exists()) {
            const mData = memberSnap.data() as ServerMember;
            initialServerMuted = Boolean(mData.serverMuted);
            initialServerDeafened = Boolean(mData.serverDeafened);
          }
        } catch {
          // Ignore and default to false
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
        } catch (err) {
          const name = err instanceof Error ? err.name : '';
          if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
            setErrorMessage('لم يتم العثور على مايكروفون متصل بالجهاز.');
          } else {
            setErrorMessage('يرجى السماح بالوصول إلى المايكروفون للانضمام إلى القناة الصوتية.');
          }
          return;
        }

        localAudioStreamRef.current = stream;
        serverMutedRef.current = initialServerMuted;
        serverDeafenedRef.current = initialServerDeafened;
        isMutedRef.current = initialServerMuted || initialServerDeafened;
        isDeafenedRef.current = initialServerDeafened;
        wasMutedBeforeDeafenRef.current = false;

        setServerMuted(initialServerMuted);
        setServerDeafened(initialServerDeafened);
        setIsMuted(isMutedRef.current);
        setIsDeafened(isDeafenedRef.current);
        syncAudioHardwareState();

        const displayName = safeDisplayName(user);
        const photoURL = safePhotoURL(user);
        const myParticipantRef = doc(participantsCol, user.uid);

        try {
          await setDoc(myParticipantRef, {
            uid: user.uid,
            displayName,
            photoURL,
            isMuted: isMutedRef.current,
            isDeafened: isDeafenedRef.current,
            isSpeaking: false,
            isCameraOn: false,
            isScreenSharing: false,
            serverMuted: initialServerMuted,
            serverDeafened: initialServerDeafened,
            joinedAt: serverTimestamp(),
          });
        } catch (err) {
          stream.getTracks().forEach((t) => t.stop());
          localAudioStreamRef.current = null;
          handleFirestoreError(err, OperationType.CREATE, `${participantsPath}/${user.uid}`);
        }

        activeVoiceRef.current = session;
        setActiveVoice(session);

        attachAudioAnalyser(user.uid, stream);

        // Subscribe to server member moderation state in real time
        memberModUnsubRef.current = onSnapshot(
          doc(db, 'servers', session.serverId, 'members', user.uid),
          (memberSnap) => {
            if (!memberSnap.exists()) {
              // Kicked or banned while in voice
              leaveChannel();
              return;
            }
            const mData = memberSnap.data() as ServerMember;
            const nextServerMuted = Boolean(mData.serverMuted);
            const nextServerDeafened = Boolean(mData.serverDeafened);
            const changed =
              nextServerMuted !== serverMutedRef.current ||
              nextServerDeafened !== serverDeafenedRef.current;

            serverMutedRef.current = nextServerMuted;
            serverDeafenedRef.current = nextServerDeafened;
            setServerMuted(nextServerMuted);
            setServerDeafened(nextServerDeafened);

            if (changed) {
              if (nextServerDeafened) {
                isDeafenedRef.current = true;
                isMutedRef.current = true;
                setIsDeafened(true);
                setIsMuted(true);
                setErrorMessage('قام مالك السيرفر بعزل صوتك وكتم المايكروفون.');
              } else if (nextServerMuted) {
                isMutedRef.current = true;
                setIsMuted(true);
                setErrorMessage('قام مالك السيرفر بكتم المايكروفون الخاص بك.');
              } else {
                // Moderation lifted by owner
                isDeafenedRef.current = false;
                isMutedRef.current = false;
                setIsDeafened(false);
                setIsMuted(false);
              }
              syncAudioHardwareState();
              updateDoc(myParticipantRef, {
                isMuted: isMutedRef.current,
                isDeafened: isDeafenedRef.current,
                ...(isMutedRef.current || isDeafenedRef.current ? { isSpeaking: false } : {}),
              }).catch(() => {});
            }
          },
          () => {
            // If permission lost (kicked/banned), exit voice cleanly
            leaveChannel();
          }
        );

        // Voice activity detection loop
        speakingTimerRef.current = window.setInterval(() => {
          const nextMap: Record<string, boolean> = {};
          const now = Date.now();
          const localBlocked =
            isMutedRef.current ||
            isDeafenedRef.current ||
            serverMutedRef.current ||
            serverDeafenedRef.current;
          const remoteBlocked = isDeafenedRef.current || serverDeafenedRef.current;

          analysersRef.current.forEach((entry, uid) => {
            if (uid === user.uid && localBlocked) {
              nextMap[uid] = false;
              return;
            }
            if (uid !== user.uid && remoteBlocked) {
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
          const debouncedLocal =
            !localBlocked && (localNow || now - lastLocalSpeechAtRef.current < 380);
          nextMap[user.uid] = debouncedLocal;

          setSpeakingMap(nextMap);

          if (debouncedLocal !== lastLocalSpeakingRef.current && activeVoiceRef.current) {
            lastLocalSpeakingRef.current = debouncedLocal;
            updateDoc(myParticipantRef, { isSpeaking: debouncedLocal }).catch(() => {});
          }
        }, 120);

        participantsUnsubRef.current = onSnapshot(
          participantsCol,
          (snapshot) => {
            const list = snapshot.docs.map((d) => d.data() as VoiceParticipant);
            setParticipants(list);

            const activeUids = new Set(list.map((p) => p.uid));
            Array.from(peersRef.current.keys()).forEach((peerUid) => {
              if (!activeUids.has(peerUid)) {
                closePeer(peerUid);
              }
            });

            list.forEach((p) => {
              if (p.uid !== user.uid && !peersRef.current.has(p.uid)) {
                setupPeerConnection(session, user, p.uid);
              }
            });
          },
          (err) => {
            if (activeVoiceRef.current) {
              handleFirestoreError(err, OperationType.LIST, participantsPath);
            }
          }
        );
      } finally {
        setJoiningChannelId(null);
      }
    },
    [attachAudioAnalyser, closePeer, leaveChannel, setupPeerConnection, syncAudioHardwareState, user]
  );

  const toggleMute = useCallback(async () => {
    const session = activeVoiceRef.current;
    if (!session || !user) return;
    if (serverMutedRef.current || serverDeafenedRef.current) {
      setErrorMessage('تم كتم المايكروفون من قِبل مالك السيرفر.');
      return;
    }

    // If user is currently deafened and taps unmute, automatically un-deafen too
    if (isDeafenedRef.current) {
      isDeafenedRef.current = false;
      setIsDeafened(false);
    }

    const nextMuted = !isMutedRef.current;
    isMutedRef.current = nextMuted;
    setIsMuted(nextMuted);
    syncAudioHardwareState();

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
        isDeafened: isDeafenedRef.current,
        ...(nextMuted ? { isSpeaking: false } : {}),
      });
    } catch {
      // Ignore if left
    }
  }, [syncAudioHardwareState, user]);

  const toggleDeafen = useCallback(async () => {
    const session = activeVoiceRef.current;
    if (!session || !user) return;
    if (serverDeafenedRef.current) {
      setErrorMessage('تم عزل صوتك من قِبل مالك السيرفر.');
      return;
    }

    const nextDeafened = !isDeafenedRef.current;
    if (nextDeafened) {
      wasMutedBeforeDeafenRef.current = isMutedRef.current;
      isDeafenedRef.current = true;
      isMutedRef.current = true;
      setIsDeafened(true);
      setIsMuted(true);
    } else {
      isDeafenedRef.current = false;
      const restoredMuted = serverMutedRef.current || wasMutedBeforeDeafenRef.current;
      isMutedRef.current = restoredMuted;
      setIsDeafened(false);
      setIsMuted(restoredMuted);
    }

    syncAudioHardwareState();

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
        isDeafened: isDeafenedRef.current,
        isMuted: isMutedRef.current,
        ...(isDeafenedRef.current || isMutedRef.current ? { isSpeaking: false } : {}),
      });
    } catch {
      // Ignore if left
    }
  }, [syncAudioHardwareState, user]);

  const toggleCamera = useCallback(async () => {
    const session = activeVoiceRef.current;
    if (!session || !user) return;

    const myParticipantRef = doc(
      db,
      'servers',
      session.serverId,
      'channels',
      session.channelId,
      'voiceParticipants',
      user.uid
    );

    if (localCameraStreamRef.current) {
      stopCameraTracks();
      await updateDoc(myParticipantRef, { isCameraOn: false }).catch(() => {});
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMessage('المتصفح لا يدعم تشغيل الكاميرا.');
      return;
    }

    let camStream: MediaStream;
    try {
      camStream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: 'user',
        },
        audio: false,
      });
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setErrorMessage('لم يتم العثور على كاميرا متصلة بالجهاز.');
      } else {
        setErrorMessage('يرجى السماح بالوصول إلى الكاميرا من إعدادات المتصفح.');
      }
      return;
    }

    const camTrack = camStream.getVideoTracks()[0];
    if (!camTrack) {
      camStream.getTracks().forEach((t) => t.stop());
      setErrorMessage('تعذّر تشغيل الكاميرا.');
      return;
    }

    camTrack.onended = () => {
      stopCameraTracks();
      if (activeVoiceRef.current) {
        updateDoc(myParticipantRef, { isCameraOn: false }).catch(() => {});
      }
    };

    localCameraStreamRef.current = camStream;
    setLocalCameraStream(camStream);
    setIsCameraOn(true);

    peersRef.current.forEach((peer) => {
      peer.cameraSender?.replaceTrack(camTrack).catch(() => {});
    });

    await updateDoc(myParticipantRef, { isCameraOn: true }).catch(() => {});
  }, [stopCameraTracks, user]);

  const toggleScreenShare = useCallback(async () => {
    const session = activeVoiceRef.current;
    if (!session || !user) return;

    const myParticipantRef = doc(
      db,
      'servers',
      session.serverId,
      'channels',
      session.channelId,
      'voiceParticipants',
      user.uid
    );

    if (localScreenStreamRef.current) {
      stopScreenTracks();
      await updateDoc(myParticipantRef, { isScreenSharing: false }).catch(() => {});
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      setErrorMessage('المتصفح لا يدعم مشاركة الشاشة.');
      return;
    }

    let screenStream: MediaStream;
    try {
      screenStream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: 30, max: 60 },
        },
        audio: false,
      });
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name !== 'AbortError') {
        setErrorMessage('تم إلغاء مشاركة الشاشة أو رفض الإذن من المتصفح.');
      }
      return;
    }

    const screenTrack = screenStream.getVideoTracks()[0];
    if (!screenTrack) {
      screenStream.getTracks().forEach((t) => t.stop());
      return;
    }

    screenTrack.onended = () => {
      stopScreenTracks();
      if (activeVoiceRef.current) {
        updateDoc(myParticipantRef, { isScreenSharing: false }).catch(() => {});
      }
    };

    localScreenStreamRef.current = screenStream;
    setLocalScreenStream(screenStream);
    setIsScreenSharing(true);

    peersRef.current.forEach((peer) => {
      peer.screenSender?.replaceTrack(screenTrack).catch(() => {});
    });

    await updateDoc(myParticipantRef, { isScreenSharing: true }).catch(() => {});
  }, [stopScreenTracks, user]);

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
    serverMuted,
    serverDeafened,
    isCameraOn,
    isScreenSharing,
    localCameraStream,
    localScreenStream,
    remoteMediaMap,
    speakingMap,
    participants,
    errorMessage,
    clearError,
    joinChannel,
    leaveChannel,
    toggleMute,
    toggleDeafen,
    toggleCamera,
    toggleScreenShare,
  };
}
