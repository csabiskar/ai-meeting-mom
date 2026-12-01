import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../hooks/useAuth.jsx';
import { useSocket } from '../hooks/useSocket.js';
import { useAudioCapture } from '../hooks/useAudioCapture.js';
import { useActiveSpeaker } from '../hooks/useActiveSpeaker.js';
import Navbar from '../components/Navbar.jsx';
import MeetingLobby from '../components/MeetingLobby.jsx';
import LiveMeetingStage from '../components/LiveMeetingStage.jsx';
import PostMeetingView from '../components/PostMeetingView.jsx';

export default function MeetingRoomPage() {
  const { id: meetingId } = useParams();
  const { user, token } = useAuth();
  const navigate = useNavigate();

  const [meeting, setMeeting] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);

  const [status, setStatus] = useState('Scheduled');
  const statusRef = useRef('Scheduled');
  statusRef.current = status;

  const [startedAt, setStartedAt] = useState(null);
  const [endedAt, setEndedAt] = useState(null);
  const [speakerMap, setSpeakerMap] = useState({});
  const [segments, setSegments] = useState([]);
  const [partials, setPartials] = useState({});
  const [noSpeechDetected, setNoSpeechDetected] = useState(false);
  const [failureReason, setFailureReason] = useState('');
  const [momFinalized, setMomFinalized] = useState(false);

  const [mom, setMom] = useState(null);
  const [loadingMom, setLoadingMom] = useState(false);
  const [momError, setMomError] = useState('');

  const [notice, setNotice] = useState('');
  const [sttError, setSttError] = useState(null);
  const [meetingError, setMeetingError] = useState('');
  const [micChecked, setMicChecked] = useState(false);
  const [checkingMic, setCheckingMic] = useState(false);
  const [starting, setStarting] = useState(false);

  const emitVolatileRef = useRef(null);
  const { activeSpeaker, notifySpeech } = useActiveSpeaker();

  const {
    isCapturing,
    micError,
    clearMicError,
    start: startCapture,
    stop: stopCapture,
  } = useAudioCapture({
    onChunk: (audioBuffer) => {
      if (statusRef.current !== 'Live') return;
      emitVolatileRef.current?.('audio:chunk', { meetingId, audio: audioBuffer });
    },
  });

  const fetchMom = useCallback(async () => {
    setLoadingMom(true);
    setMomError('');
    try {
      const data = await api.getMom(meetingId);
      setMom(data.mom);
      setMomFinalized(Boolean(data.mom?.isFinalized));
    } catch (err) {
      if (err.status !== 404) {
        setMomError(err.message);
      }
      setMom(null);
    } finally {
      setLoadingMom(false);
    }
  }, [meetingId]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError('');

    api
      .getMeeting(meetingId)
      .then((data) => {
        if (cancelled) return;
        setMeeting(data.meeting);
        setStatus(data.meeting.status);
        setStartedAt(data.meeting.startedAt || null);
        setEndedAt(data.meeting.endedAt || null);
        setSpeakerMap(data.meeting.speakerMap || {});
        setNoSpeechDetected(Boolean(data.meeting.noSpeechDetected));
        setFailureReason(data.meeting.failureReason || '');
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [meetingId]);

  const canFetchDraftMom = user && (user.role === 'admin' || meeting?.organizer?._id === user._id);

  const { connectionState, emit, emitVolatile } = useSocket({
    token: meeting ? token : '',
    meetingId: meeting ? meetingId : '',
    handlers: {
      'meeting:state': (state) => {
        setStatus(state.status);
        setStarting(false);
        setSpeakerMap(state.speakerMap || {});
        setSegments(state.segments || []);
        setPartials({});
        setNoSpeechDetected(Boolean(state.noSpeechDetected));
        setFailureReason(state.failureReason || '');
        setMomFinalized(Boolean(state.momFinalized));
        setMeetingError('');

        if (state.status !== 'Live') {
          stopCapture();
        }
        if (state.status === 'Completed' && !state.noSpeechDetected) {
          if (canFetchDraftMom || state.momFinalized) {
            fetchMom();
          }
        }
      },
      'meeting:status': (payload) => {
        setStatus(payload.status);
        setStarting(false);
        if (payload.startedAt) setStartedAt(payload.startedAt);
        if (payload.endedAt) setEndedAt(payload.endedAt);
        if (payload.status !== 'Live') {
          stopCapture();
        }
        const nextNoSpeech =
          payload.noSpeechDetected !== undefined ? Boolean(payload.noSpeechDetected) : noSpeechDetected;
        if (payload.noSpeechDetected !== undefined) {
          setNoSpeechDetected(nextNoSpeech);
        }
        if (payload.failureReason !== undefined) {
          setFailureReason(payload.failureReason || '');
        }
        if (payload.status === 'Completed' && !nextNoSpeech) {
          if (canFetchDraftMom || momFinalized) {
            fetchMom();
          }
        }
      },
      'mom:finalized': () => {
        setMomFinalized(true);
        fetchMom();
      },
      'transcript:partial': (partial) => {
        notifySpeech(partial.speakerLabel);
        setPartials((prev) => ({ ...prev, [partial.turnOrder]: partial }));
      },
      'transcript:final': (segment) => {
        notifySpeech(segment.speakerLabel);
        setPartials((prev) => {
          const next = { ...prev };
          delete next[segment.turnOrder];
          return next;
        });
        setSegments((prev) => {
          const exists = prev.some((s) => s.turnOrder === segment.turnOrder);
          if (exists) {
            return prev.map((s) => (s.turnOrder === segment.turnOrder ? segment : s));
          }
          return [...prev, segment];
        });
      },
      'meeting:speakers-updated': ({ speakerMap: updatedMap }) => {
        setSpeakerMap(updatedMap || {});
      },
      'meeting:notice': ({ message }) => {
        setNotice(message || '');
      },
      'stt:error': (payload) => {
        setSttError(payload || { message: 'Transcription stream failed', recoverable: true });
      },
      'meeting:error': ({ message }) => {
        setStarting(false);
        setMeetingError(message || 'Meeting error');
        if (statusRef.current !== 'Live') {
          stopCapture();
        }
      },
    },
  });

  emitVolatileRef.current = emitVolatile;

  async function handleCheckMic() {
    setCheckingMic(true);
    clearMicError();
    try {
      const ok = await startCapture();
      if (ok) {
        stopCapture();
        setMicChecked(true);
      } else {
        setMicChecked(false);
      }
    } finally {
      setCheckingMic(false);
    }
  }

  async function handleStartMeeting() {
    setStarting(true);
    clearMicError();
    setMeetingError('');
    setSttError(null);
    const granted = await startCapture();
    if (!granted) {
      setStarting(false);
      return;
    }
    emit('meeting:start', { meetingId });
  }

  function handleEndMeeting() {
    stopCapture();
    emit('meeting:end', { meetingId });
  }

  function handleToggleMic() {
    if (isCapturing) {
      stopCapture();
    } else {
      startCapture();
    }
  }

  function handleLeaveMeeting() {
    emit('meeting:leave', { meetingId });
    navigate('/');
  }

  function handleMapSpeaker(speakerLabel, userId, displayName) {
    emit('meeting:map-speaker', { meetingId, speakerLabel, userId, displayName });
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50">
        <Navbar />
        <div className="mx-auto max-w-6xl p-4 sm:p-6 text-sm text-slate-600">
          Loading meeting room...
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-screen bg-slate-50">
        <Navbar />
        <div className="mx-auto max-w-3xl p-4 sm:p-6 space-y-4">
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            {loadError}
          </div>
          <Link to="/" className="text-sm font-medium text-blue-600 hover:underline">
            ← Back to meetings
          </Link>
        </div>
      </div>
    );
  }

  const isOrganizer = meeting.organizer?._id === user._id;

  if (status === 'Scheduled') {
    return (
      <MeetingLobby
        meeting={meeting}
        user={user}
        isOrganizer={isOrganizer}
        connectionState={connectionState}
        micChecked={micChecked}
        checkingMic={checkingMic}
        starting={starting}
        micError={micError}
        meetingError={meetingError}
        onCheckMic={handleCheckMic}
        onStartMeeting={handleStartMeeting}
      />
    );
  }

  if (status === 'Live') {
    return (
      <LiveMeetingStage
        meeting={meeting}
        user={user}
        isOrganizer={isOrganizer}
        startedAt={startedAt}
        connectionState={connectionState}
        isCapturing={isCapturing}
        activeSpeaker={activeSpeaker}
        speakerMap={speakerMap}
        segments={segments}
        partials={partials}
        notice={notice}
        sttError={sttError}
        micError={micError}
        meetingError={meetingError}
        momAvailable={Boolean(mom && (canFetchDraftMom || momFinalized))}
        onToggleMic={handleToggleMic}
        onEndMeeting={handleEndMeeting}
        onLeaveMeeting={handleLeaveMeeting}
        onMapSpeaker={handleMapSpeaker}
      />
    );
  }

  return (
    <PostMeetingView
      meeting={meeting}
      user={user}
      isOrganizer={isOrganizer}
      status={status}
      startedAt={startedAt}
      endedAt={endedAt}
      noSpeechDetected={noSpeechDetected}
      failureReason={failureReason}
      mom={mom}
      loadingMom={loadingMom}
      momError={momError}
      segments={segments}
      speakerMap={speakerMap}
      connectionState={connectionState}
      notice={notice}
      sttError={sttError}
      meetingError={meetingError}
      onMomUpdated={(updatedMom) => {
        setMom(updatedMom);
        setMomFinalized(Boolean(updatedMom?.isFinalized));
      }}
      onMapSpeaker={handleMapSpeaker}
    />
  );
}
