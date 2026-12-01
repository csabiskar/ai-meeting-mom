import WebSocket from 'ws';
import { getEnv } from '../config/env.js';
import { TranscriptSegment } from '../models/TranscriptSegment.js';

const MAX_QUEUE_BYTES = 64 * 1024; // ~2 seconds of 16kHz 16-bit mono PCM audio
const MAX_WS_BUFFERED_BYTES = 256 * 1024;
const MAX_RECONNECT_ATTEMPTS = 2;
const RECONNECT_DELAY_MS = 1000;

// Exported so automated tests can replace or clear it (empty array = silent meeting).
export const MOCK_SCRIPT = [
  {
    speakerLabel: 'A',
    text: 'Good morning everyone, let us review the onboarding checklist for Q4.',
    wordIntervalMs: 80,
  },
  {
    speakerLabel: 'B',
    text: 'Thanks, I updated the IT provisioning steps and shared the timeline.',
    wordIntervalMs: 80,
  },
  {
    speakerLabel: 'A',
    text: 'Great, please assign the buddy pairing task before Friday.',
    wordIntervalMs: 80,
  },
  {
    speakerLabel: 'B',
    text: 'Will do, I will send the final summary after this meeting.',
    wordIntervalMs: 80,
  },
];

// Active sessions keyed by meetingId string.
const activeSessions = new Map();

export function hasActiveSession(meetingId) {
  const session = activeSessions.get(meetingId.toString());
  return Boolean(session && !session.closing);
}

export function isSessionOrganizer(meetingId, userId) {
  const session = activeSessions.get(meetingId.toString());
  if (!session || !userId) return false;
  return session.organizerId === userId.toString();
}

function startMockSession(meetingId, organizerId, { onPartial, onFinal, onError }) {
  const session = {
    provider: 'mock',
    organizerId: organizerId ? organizerId.toString() : null,
    timers: [],
    inFlight: new Set(),
    closing: false,
    endPromise: null,
  };
  activeSessions.set(meetingId, session);

  const scriptSnapshot = MOCK_SCRIPT.map((item) => ({ ...item }));
  let elapsedMs = 150;

  scriptSnapshot.forEach((turn, turnOrder) => {
    const words = turn.text.trim().split(/\s+/).filter(Boolean);
    const stepMs = turn.wordIntervalMs ?? 60;
    const turnStartMs = elapsedMs;

    words.forEach((_word, index) => {
      const partialText = words.slice(0, index + 1).join(' ');
      const timer = setTimeout(() => {
        if (session.closing) return;
        Promise.resolve(
          onPartial({
            turnOrder,
            speakerLabel: turn.speakerLabel,
            text: partialText,
          })
        ).catch((err) => onError?.(err));
      }, elapsedMs);

      session.timers.push(timer);
      elapsedMs += stepMs;
    });

    const finalTimer = setTimeout(() => {
      if (session.closing) return;
      const writePromise = Promise.resolve(
        onFinal({
          turnOrder,
          speakerLabel: turn.speakerLabel,
          text: turn.text,
          startMs: turnStartMs,
          endMs: elapsedMs,
        })
      )
        .catch((err) => onError?.(err))
        .finally(() => session.inFlight.delete(writePromise));
      session.inFlight.add(writePromise);
    }, elapsedMs + 20);

    session.timers.push(finalTimer);
    elapsedMs += 120;
  });
}

async function computeNextTurnOffset(meetingId, session) {
  const latest = await TranscriptSegment.findOne({ meetingId })
    .sort({ turnOrder: -1 })
    .select('turnOrder');
  const dbNext = latest ? latest.turnOrder + 1 : 0;
  return Math.max(dbNext, session.highestTurnOrder + 1);
}

function buildAssemblyAiUrl(invitedCount) {
  const { ASSEMBLYAI_WS_URL } = getEnv();
  const url = new URL(ASSEMBLYAI_WS_URL);
  url.searchParams.set('sample_rate', '16000');
  url.searchParams.set('encoding', 'pcm_s16le');
  url.searchParams.set('speech_model', 'assemblyai-stt-3-7-realtime');
  url.searchParams.set('speaker_labels', 'true');
  url.searchParams.set('max_speakers', String(Math.min(10, (invitedCount || 0) + 2)));
  return url.toString();
}

function handleTurnMessage(msg, session) {
  const { onPartial, onFinal, onError } = session.callbacks;
  const providerTurn =
    typeof msg.turn_order === 'number' ? msg.turn_order : session.localTurnCounter;
  const turnOrder = session.turnOffset + providerTurn;
  const speakerLabel =
    typeof msg.speaker_label === 'string' && msg.speaker_label.trim()
      ? msg.speaker_label.trim()
      : 'PENDING';
  const text = typeof msg.transcript === 'string' ? msg.transcript.trim() : '';

  if (!msg.end_of_turn) {
    if (text) {
      Promise.resolve(onPartial({ turnOrder, speakerLabel, text })).catch(() => {});
    }
    return;
  }

  // Skip unformatted end-of-turn duplicates if both unformatted and formatted finals arrive.
  if (msg.turn_is_formatted === false) {
    return;
  }

  if (typeof msg.turn_order !== 'number') {
    session.localTurnCounter += 1;
  }

  if (!text) return;

  const words = Array.isArray(msg.words) ? msg.words : [];
  const startMs = words.length > 0 ? (words[0].start ?? null) : null;
  const endMs = words.length > 0 ? (words[words.length - 1].end ?? null) : null;

  session.highestTurnOrder = Math.max(session.highestTurnOrder, turnOrder);

  const writePromise = Promise.resolve(
    onFinal({ turnOrder, speakerLabel, text, startMs, endMs })
  )
    .catch(() => {
      onError?.({ message: 'Failed to save transcript turn', recoverable: true });
    })
    .finally(() => {
      session.inFlight.delete(writePromise);
    });

  session.inFlight.add(writePromise);
}

async function openAssemblyAiSocket(meetingId, session) {
  if (session.closing) return;

  session.turnOffset = await computeNextTurnOffset(meetingId, session);
  session.localTurnCounter = 0;

  if (session.closing) return;

  const { ASSEMBLYAI_API_KEY } = getEnv();
  const wsUrl = buildAssemblyAiUrl(session.invitedCount);

  const ws = new WebSocket(wsUrl, {
    headers: {
      Authorization: ASSEMBLYAI_API_KEY,
    },
  });
  session.ws = ws;

  let socketFailed = false;

  function handleUnexpectedDrop() {
    if (socketFailed || session.closing || session.ws !== ws) return;
    socketFailed = true;

    if (session.reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
      session.reconnectAttempts += 1;
      session.callbacks.onError?.({
        message: 'Speech-to-text connection lost. Reconnecting...',
        recoverable: true,
      });
      session.reconnectTimer = setTimeout(() => {
        session.reconnectTimer = null;
        openAssemblyAiSocket(meetingId, session).catch(() => {
          session.callbacks.onError?.({
            message: 'Speech-to-text connection lost',
            recoverable: false,
          });
        });
      }, RECONNECT_DELAY_MS);
    } else {
      session.callbacks.onError?.({
        message: 'Speech-to-text connection lost',
        recoverable: false,
      });
    }
  }

  ws.on('open', () => {
    if (session.closing) {
      ws.close();
      return;
    }
    session.reconnectAttempts = 0;
    while (session.queue.length > 0 && ws.readyState === WebSocket.OPEN) {
      const chunk = session.queue.shift();
      session.queueBytes -= chunk.length;
      if (ws.bufferedAmount <= MAX_WS_BUFFERED_BYTES) {
        ws.send(chunk);
      }
    }
  });

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'Turn') {
        handleTurnMessage(msg, session);
      } else if (msg.type === 'Termination') {
        session.resolveTermination?.();
      } else if (msg.type === 'Error') {
        session.callbacks.onError?.({
          message: 'Speech-to-text connection lost',
          recoverable: true,
        });
      }
    } catch {
      // Ignore malformed frames cleanly.
    }
  });

  ws.on('error', () => {
    handleUnexpectedDrop();
  });

  ws.on('close', () => {
    session.resolveTermination?.();
    handleUnexpectedDrop();
  });
}

async function startAssemblyAiSession(meetingId, organizerId, invitedCount, callbacks) {
  const session = {
    provider: 'assemblyai',
    ws: null,
    organizerId: organizerId.toString(),
    invitedCount,
    callbacks,
    turnOffset: 0,
    highestTurnOrder: -1,
    localTurnCounter: 0,
    queue: [],
    queueBytes: 0,
    inFlight: new Set(),
    closing: false,
    reconnectAttempts: 0,
    reconnectTimer: null,
    resolveTermination: null,
    endPromise: null,
  };
  activeSessions.set(meetingId, session);
  await openAssemblyAiSocket(meetingId, session);
}

export async function startSession(meetingId, organizerId, invitedCount, callbacks) {
  const key = meetingId.toString();
  if (activeSessions.has(key)) {
    await endSession(key);
  }

  const { STT_PROVIDER } = getEnv();
  if (STT_PROVIDER === 'assemblyai') {
    await startAssemblyAiSession(key, organizerId, invitedCount, callbacks);
    return;
  }

  startMockSession(key, organizerId, callbacks);
}

export function sendAudio(meetingId, buffer, userId) {
  const session = activeSessions.get(meetingId.toString());
  if (!session || session.closing) return;
  if (!userId || session.organizerId !== userId.toString()) return;
  if (session.provider !== 'assemblyai') return;

  const ws = session.ws;
  if (!ws || ws.readyState === WebSocket.CONNECTING) {
    session.queue.push(buffer);
    session.queueBytes += buffer.length;
    while (session.queueBytes > MAX_QUEUE_BYTES && session.queue.length > 0) {
      const dropped = session.queue.shift();
      session.queueBytes -= dropped.length;
    }
    return;
  }

  if (ws.readyState === WebSocket.OPEN) {
    if (ws.bufferedAmount > MAX_WS_BUFFERED_BYTES) return;
    ws.send(buffer);
  }
}

export async function endSession(meetingId) {
  const key = meetingId.toString();
  const session = activeSessions.get(key);
  if (!session) return;
  if (session.endPromise) return session.endPromise;

  session.closing = true;

  session.endPromise = (async () => {
    if (session.provider === 'mock') {
      for (const timer of session.timers) {
        clearTimeout(timer);
      }
      await Promise.allSettled([...session.inFlight]);
      activeSessions.delete(key);
      return;
    }

    if (session.reconnectTimer) {
      clearTimeout(session.reconnectTimer);
      session.reconnectTimer = null;
    }

    const ws = session.ws;
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      const { STT_END_TIMEOUT_MS } = getEnv();
      await new Promise((resolve) => {
        const timeout = setTimeout(resolve, STT_END_TIMEOUT_MS);
        session.resolveTermination = () => {
          clearTimeout(timeout);
          resolve();
        };
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'Terminate' }));
        } else {
          // Socket never opened; no Terminate frame can be sent.
          clearTimeout(timeout);
          resolve();
        }
      });
    }

    // Wait for any final turns received before/during Termination to finish saving.
    await Promise.allSettled([...session.inFlight]);

    if (ws && ws.readyState !== WebSocket.CLOSED && ws.readyState !== WebSocket.CLOSING) {
      ws.close();
    }
    activeSessions.delete(key);
  })();

  return session.endPromise;
}
