import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { WebSocketServer } from 'ws';
import { io as createClient } from 'socket.io-client';

import { loadEnv } from '../config/env.js';
import { connectDB } from '../config/db.js';
import { createApp } from '../app.js';
import { seedUsers } from '../seed.js';
import { TranscriptSegment } from '../models/TranscriptSegment.js';
import { buildTranscriptText } from '../services/momService.js';
import { setupMeetingSocket } from '../sockets/meetingSocket.js';

const FAKE_ASSEMBLYAI_KEY = 'aai_test_secret_key_must_never_leak';

let mongod;
let appServer;
let baseUrl;
let fakeSttHttpServer;
let fakeWss;
let fakeSttUrl;
const originalFetch = globalThis.fetch;

let adminToken;
let organizerToken;
let organizer2Token;
let participant1Token;
let participant2Token;
let participant1User;

let groqCallCount = 0;

// Fake AssemblyAI server state reset before each test.
let fakeBehavior = 'normal'; // 'normal' | 'refuse-all'
let fakeConnections = [];
let receivedAuthHeaders = [];
let receivedQueryParams = [];
let receivedAudioChunks = [];
let receivedTerminateCount = 0;
let onFakeConnection = null;

async function apiRequest(path, { method = 'GET', token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await originalFetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  assert.equal(
    text.includes(FAKE_ASSEMBLYAI_KEY),
    false,
    'ASSEMBLYAI_API_KEY leaked in HTTP response'
  );
  return { status: res.status, data: text ? JSON.parse(text) : {} };
}

async function loginAs(email, password) {
  const res = await apiRequest('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  return res.data;
}

function connectSocket(token) {
  return new Promise((resolve, reject) => {
    const socket = createClient(baseUrl, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
    });

    // Guard every incoming socket event to confirm the API key never leaks.
    socket.onAny((_event, ...args) => {
      const serialized = JSON.stringify(args);
      assert.equal(
        serialized.includes(FAKE_ASSEMBLYAI_KEY),
        false,
        'ASSEMBLYAI_API_KEY leaked over socket'
      );
    });

    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

function waitForEvent(socket, eventName, predicate = () => true, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(eventName, listener);
      reject(new Error(`Timed out waiting for socket event: ${eventName}`));
    }, timeoutMs);

    function listener(payload) {
      if (!predicate(payload)) return;
      clearTimeout(timer);
      socket.off(eventName, listener);
      resolve(payload);
    }

    socket.on(eventName, listener);
  });
}

async function createMeeting(title) {
  const res = await apiRequest('/api/meetings', {
    method: 'POST',
    token: organizerToken,
    body: {
      title,
      scheduledAt: '2026-12-22T10:00:00.000Z',
      agenda: 'AssemblyAI streaming test',
      participants: [participant1User._id],
    },
  });
  assert.equal(res.status, 201);
  return res.data.meeting;
}

describe('Phase 3b: Real AssemblyAI Streaming & Audio Pipeline (Fake WS Server)', () => {
  before(async () => {
    process.env.NODE_ENV = 'test';
    mongod = await MongoMemoryServer.create();

    // Start local fake AssemblyAI WS server.
    fakeSttHttpServer = http.createServer();
    fakeWss = new WebSocketServer({ noServer: true });

    fakeSttHttpServer.on('upgrade', (req, socket, head) => {
      if (fakeBehavior === 'refuse-all') {
        socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
        socket.destroy();
        return;
      }

      fakeWss.handleUpgrade(req, socket, head, (ws) => {
        const parsedUrl = new URL(req.url, 'http://127.0.0.1');
        receivedAuthHeaders.push(req.headers.authorization || '');
        receivedQueryParams.push(Object.fromEntries(parsedUrl.searchParams.entries()));
        fakeConnections.push(ws);

        ws.send(JSON.stringify({ type: 'Begin', id: 'fake-session-1' }));

        ws.on('message', (data, isBinary) => {
          if (isBinary) {
            receivedAudioChunks.push(Buffer.from(data));
          } else {
            const msg = JSON.parse(data.toString());
            if (msg.type === 'Terminate') {
              receivedTerminateCount += 1;
              onFakeConnection?.onTerminate?.(ws);
            }
          }
        });

        onFakeConnection?.onConnect?.(ws, fakeConnections.length);
      });
    });

    await new Promise((resolve) => fakeSttHttpServer.listen(0, '127.0.0.1', resolve));
    const { port: fakePort } = fakeSttHttpServer.address();
    fakeSttUrl = `ws://127.0.0.1:${fakePort}/v3/ws`;

    process.env.MONGODB_URI = mongod.getUri();
    process.env.JWT_SECRET = 'phase3b-test-jwt-secret-at-least-32-chars';
    process.env.JWT_EXPIRES_IN = '4h';
    process.env.CLIENT_ORIGIN = 'http://localhost:5173';
    process.env.STT_PROVIDER = 'assemblyai';
    process.env.ASSEMBLYAI_API_KEY = FAKE_ASSEMBLYAI_KEY;
    process.env.ASSEMBLYAI_WS_URL = fakeSttUrl;
    process.env.STT_END_TIMEOUT_MS = '1500';
    process.env.GROQ_API_KEY = 'gsk_fake_key_for_phase3b';

    globalThis.fetch = async (url, options) => {
      if (url.toString().startsWith('https://api.groq.com')) {
        groqCallCount += 1;
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    summary: 'Phase 3b summary',
                    keyDiscussionPoints: ['Audio streamed'],
                    decisions: [],
                    actionItems: [],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return originalFetch(url, options);
    };

    const env = loadEnv();
    await connectDB(env.MONGODB_URI);
    await seedUsers();

    const app = createApp(env);
    appServer = http.createServer(app);
    setupMeetingSocket(appServer, env);

    await new Promise((resolve) => appServer.listen(0, '127.0.0.1', resolve));
    const { port } = appServer.address();
    baseUrl = `http://127.0.0.1:${port}`;

    adminToken = (await loginAs('admin@hrms.local', 'Admin@123')).token;
    organizerToken = (await loginAs('organizer@hrms.local', 'Organizer@123')).token;

    const p1 = await loginAs('participant@hrms.local', 'Participant@123');
    participant1Token = p1.token;
    participant1User = p1.user;

    await apiRequest('/api/users', {
      method: 'POST',
      token: adminToken,
      body: {
        name: 'Other Organizer 3b',
        email: 'org2-p3b@hrms.local',
        password: 'Password@123',
        role: 'organizer',
      },
    });
    organizer2Token = (await loginAs('org2-p3b@hrms.local', 'Password@123')).token;

    await apiRequest('/api/users', {
      method: 'POST',
      token: adminToken,
      body: {
        name: 'Uninvited 3b',
        email: 'p2-p3b@hrms.local',
        password: 'Password@123',
        role: 'participant',
      },
    });
    participant2Token = (await loginAs('p2-p3b@hrms.local', 'Password@123')).token;
  });

  beforeEach(() => {
    fakeBehavior = 'normal';
    fakeConnections = [];
    receivedAuthHeaders = [];
    receivedQueryParams = [];
    receivedAudioChunks = [];
    receivedTerminateCount = 0;
    onFakeConnection = null;
    groqCallCount = 0;
  });

  after(async () => {
    globalThis.fetch = originalFetch;
    if (fakeWss) await new Promise((resolve) => fakeWss.close(resolve));
    if (fakeSttHttpServer) await new Promise((resolve) => fakeSttHttpServer.close(resolve));
    if (appServer) await new Promise((resolve) => appServer.close(resolve));
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
  });

  it('connects with Authorization header + query params, streams organizer audio, deduplicates formatted finals, and saves PENDING', async () => {
    const meeting = await createMeeting('Streaming & Diarization');

    const orgSocket = await connectSocket(organizerToken);
    const partSocket = await connectSocket(participant1Token);
    const otherOrgSocket = await connectSocket(organizer2Token);
    const uninvitedSocket = await connectSocket(participant2Token);

    try {
      orgSocket.emit('meeting:join', { meetingId: meeting._id });
      partSocket.emit('meeting:join', { meetingId: meeting._id });
      await Promise.all([
        waitForEvent(orgSocket, 'meeting:state'),
        waitForEvent(partSocket, 'meeting:state'),
      ]);

      const fakeConnectedPromise = new Promise((resolve) => {
        onFakeConnection = {
          onConnect: (ws) => resolve(ws),
          onTerminate: (ws) => ws.send(JSON.stringify({ type: 'Termination' })),
        };
      });

      const livePromise = waitForEvent(partSocket, 'meeting:status', (s) => s.status === 'Live');
      orgSocket.emit('meeting:start', { meetingId: meeting._id });
      await livePromise;

      const fakeWs = await fakeConnectedPromise;

      // Verify AssemblyAI Authorization header & query parameters.
      assert.equal(receivedAuthHeaders[0], FAKE_ASSEMBLYAI_KEY);
      assert.equal(receivedQueryParams[0].sample_rate, '16000');
      assert.equal(receivedQueryParams[0].encoding, 'pcm_s16le');
      assert.equal(receivedQueryParams[0].speech_model, 'assemblyai-stt-3-7-realtime');
      assert.equal(receivedQueryParams[0].speaker_labels, 'true');
      assert.equal(receivedQueryParams[0].max_speakers, '3');

      // Send valid 1600-byte PCM16 chunk from organizer.
      const validPcm = Buffer.alloc(1600, 7);
      orgSocket.emit('audio:chunk', { meetingId: meeting._id, audio: validPcm });

      // Unauthorized users must be blocked (FORBIDDEN emitted once) and never forwarded.
      const partErrPromise = waitForEvent(partSocket, 'meeting:error');
      partSocket.emit('audio:chunk', { meetingId: meeting._id, audio: Buffer.alloc(1600, 1) });
      partSocket.emit('audio:chunk', { meetingId: meeting._id, audio: Buffer.alloc(1600, 2) });
      const partErr = await partErrPromise;
      assert.equal(partErr.code, 'FORBIDDEN');

      let extraPartErrs = 0;
      partSocket.on('meeting:error', () => {
        extraPartErrs += 1;
      });
      partSocket.emit('audio:chunk', { meetingId: meeting._id, audio: Buffer.alloc(1600, 3) });

      const otherOrgErrPromise = waitForEvent(otherOrgSocket, 'meeting:error');
      otherOrgSocket.emit('audio:chunk', { meetingId: meeting._id, audio: Buffer.alloc(1600, 4) });
      assert.equal((await otherOrgErrPromise).code, 'FORBIDDEN');

      const uninvitedErrPromise = waitForEvent(uninvitedSocket, 'meeting:error');
      uninvitedSocket.emit('audio:chunk', { meetingId: meeting._id, audio: Buffer.alloc(1600, 5) });
      assert.equal((await uninvitedErrPromise).code, 'FORBIDDEN');

      // Oversized (>64KB) and non-binary chunks from organizer must be ignored.
      orgSocket.emit('audio:chunk', { meetingId: meeting._id, audio: Buffer.alloc(70000, 9) });
      orgSocket.emit('audio:chunk', { meetingId: meeting._id, audio: 'not-binary' });

      await new Promise((resolve) => setTimeout(resolve, 120));
      assert.equal(receivedAudioChunks.length, 1);
      assert.equal(receivedAudioChunks[0].length, 1600);
      assert.equal(extraPartErrs, 0);

      // Partial turn then duplicate unformatted + formatted finals for turn_order 0.
      const partialPromise = waitForEvent(partSocket, 'transcript:partial');
      fakeWs.send(
        JSON.stringify({
          type: 'Turn',
          turn_order: 0,
          speaker_label: 'A',
          end_of_turn: false,
          transcript: 'Hello',
        })
      );
      const partial = await partialPromise;
      assert.equal(partial.text, 'Hello');

      const finalPromise = waitForEvent(
        partSocket,
        'transcript:final',
        (seg) => seg.turnOrder === 0
      );
      // Unformatted end_of_turn=true should be skipped, formatted one saved once.
      fakeWs.send(
        JSON.stringify({
          type: 'Turn',
          turn_order: 0,
          speaker_label: 'A',
          end_of_turn: true,
          turn_is_formatted: false,
          transcript: 'hello everyone',
          words: [{ start: 100, end: 500 }],
        })
      );
      fakeWs.send(
        JSON.stringify({
          type: 'Turn',
          turn_order: 0,
          speaker_label: 'A',
          end_of_turn: true,
          turn_is_formatted: true,
          transcript: 'Hello everyone.',
          words: [{ start: 100, end: 500 }],
        })
      );
      const finalSeg = await finalPromise;
      assert.equal(finalSeg.text, 'Hello everyone.');
      assert.equal(finalSeg.startMs, 100);
      assert.equal(finalSeg.endMs, 500);

      // Short turn with PENDING speaker label.
      const pendingPromise = waitForEvent(
        partSocket,
        'transcript:final',
        (seg) => seg.turnOrder === 1
      );
      fakeWs.send(
        JSON.stringify({
          type: 'Turn',
          turn_order: 1,
          speaker_label: 'PENDING',
          end_of_turn: true,
          turn_is_formatted: true,
          transcript: 'Yes.',
          words: [{ start: 600, end: 750 }],
        })
      );
      const pendingSeg = await pendingPromise;
      assert.equal(pendingSeg.speakerLabel, 'PENDING');

      const segmentsInDb = await TranscriptSegment.find({ meetingId: meeting._id }).sort({
        turnOrder: 1,
      });
      assert.equal(segmentsInDb.length, 2);
      assert.match(buildTranscriptText(segmentsInDb, {}), /Unknown speaker: Yes\./);

      const transcriptRes = await apiRequest(`/api/meetings/${meeting._id}/transcript`, {
        token: participant1Token,
      });
      assert.equal(transcriptRes.status, 200);
      assert.equal(transcriptRes.data.segments.length, 2);

      const uninvitedTranscriptRes = await apiRequest(`/api/meetings/${meeting._id}/transcript`, {
        token: participant2Token,
      });
      assert.equal(uninvitedTranscriptRes.status, 403);

      const completedPromise = waitForEvent(
        partSocket,
        'meeting:status',
        (s) => s.status === 'Completed'
      );
      orgSocket.emit('meeting:end', { meetingId: meeting._id });
      await completedPromise;
    } finally {
      orgSocket.close();
      partSocket.close();
      otherOrgSocket.close();
      uninvitedSocket.close();
    }
  });

  it('sends Terminate on end and flushes a final turn arriving after Terminate before Completed', async () => {
    const meeting = await createMeeting('Late Turn Flush');
    const orgSocket = await connectSocket(organizerToken);

    try {
      orgSocket.emit('meeting:join', { meetingId: meeting._id });
      await waitForEvent(orgSocket, 'meeting:state');

      onFakeConnection = {
        onTerminate: (ws) => {
          ws.send(
            JSON.stringify({
              type: 'Turn',
              turn_order: 0,
              speaker_label: 'B',
              end_of_turn: true,
              turn_is_formatted: true,
              transcript: 'Final flushed sentence.',
              words: [{ start: 200, end: 900 }],
            })
          );
          setTimeout(() => {
            ws.send(JSON.stringify({ type: 'Termination' }));
          }, 40);
        },
      };

      const livePromise = waitForEvent(orgSocket, 'meeting:status', (s) => s.status === 'Live');
      orgSocket.emit('meeting:start', { meetingId: meeting._id });
      await livePromise;

      const completedPromise = waitForEvent(
        orgSocket,
        'meeting:status',
        (s) => s.status === 'Completed'
      );
      orgSocket.emit('meeting:end', { meetingId: meeting._id });
      await completedPromise;

      assert.equal(receivedTerminateCount, 1);
      const saved = await TranscriptSegment.find({ meetingId: meeting._id });
      assert.equal(saved.length, 1);
      assert.equal(saved[0].text, 'Final flushed sentence.');
    } finally {
      orgSocket.close();
    }
  });

  it('reconnects after unexpected STT drop and offsets turnOrder so earlier turns are not overwritten', async () => {
    const meeting = await createMeeting('Reconnect Offset');
    const orgSocket = await connectSocket(organizerToken);
    const partSocket = await connectSocket(participant1Token);

    try {
      orgSocket.emit('meeting:join', { meetingId: meeting._id });
      partSocket.emit('meeting:join', { meetingId: meeting._id });
      await Promise.all([
        waitForEvent(orgSocket, 'meeting:state'),
        waitForEvent(partSocket, 'meeting:state'),
      ]);

      onFakeConnection = {
        onConnect: (ws, connNum) => {
          if (connNum === 1) {
            setTimeout(() => {
              ws.send(
                JSON.stringify({
                  type: 'Turn',
                  turn_order: 0,
                  speaker_label: 'A',
                  end_of_turn: true,
                  turn_is_formatted: true,
                  transcript: 'Before drop.',
                  words: [{ start: 10, end: 100 }],
                })
              );
              setTimeout(() => ws.close(), 50);
            }, 30);
          } else if (connNum === 2) {
            setTimeout(() => {
              // Provider restarts turn_order at 0 on the new connection.
              ws.send(
                JSON.stringify({
                  type: 'Turn',
                  turn_order: 0,
                  speaker_label: 'B',
                  end_of_turn: true,
                  turn_is_formatted: true,
                  transcript: 'After reconnect.',
                  words: [{ start: 20, end: 150 }],
                })
              );
            }, 30);
          }
        },
        onTerminate: (ws) => ws.send(JSON.stringify({ type: 'Termination' })),
      };

      const recoverableErrPromise = waitForEvent(
        partSocket,
        'stt:error',
        (e) => e.recoverable === true
      );
      const firstFinalPromise = waitForEvent(
        partSocket,
        'transcript:final',
        (s) => s.text === 'Before drop.'
      );
      const secondFinalPromise = waitForEvent(
        partSocket,
        'transcript:final',
        (s) => s.text === 'After reconnect.'
      );

      orgSocket.emit('meeting:start', { meetingId: meeting._id });

      const firstFinal = await firstFinalPromise;
      const errEvt = await recoverableErrPromise;
      const secondFinal = await secondFinalPromise;

      assert.equal(errEvt.recoverable, true);
      assert.equal(firstFinal.turnOrder, 0);
      assert.equal(secondFinal.turnOrder, 1);

      const allSaved = await TranscriptSegment.find({ meetingId: meeting._id }).sort({
        turnOrder: 1,
      });
      assert.equal(allSaved.length, 2);
      assert.equal(allSaved[0].text, 'Before drop.');
      assert.equal(allSaved[1].text, 'After reconnect.');

      const completedPromise = waitForEvent(
        orgSocket,
        'meeting:status',
        (s) => s.status === 'Completed'
      );
      orgSocket.emit('meeting:end', { meetingId: meeting._id });
      await completedPromise;
    } finally {
      orgSocket.close();
      partSocket.close();
    }
  });

  it('emits recoverable=false when all reconnects fail, keeps meeting Live, and still allows End', async () => {
    fakeBehavior = 'refuse-all';
    const meeting = await createMeeting('Total STT Outage');
    const orgSocket = await connectSocket(organizerToken);

    try {
      orgSocket.emit('meeting:join', { meetingId: meeting._id });
      await waitForEvent(orgSocket, 'meeting:state');

      const fatalErrPromise = waitForEvent(
        orgSocket,
        'stt:error',
        (e) => e.recoverable === false,
        6000
      );
      const livePromise = waitForEvent(orgSocket, 'meeting:status', (s) => s.status === 'Live');

      orgSocket.emit('meeting:start', { meetingId: meeting._id });
      await livePromise;

      const fatalErr = await fatalErrPromise;
      assert.equal(fatalErr.recoverable, false);

      // Organizer can still end cleanly; 0 segments -> noSpeechDetected=true & Groq skipped.
      const completedPromise = waitForEvent(
        orgSocket,
        'meeting:status',
        (s) => s.status === 'Completed'
      );
      orgSocket.emit('meeting:end', { meetingId: meeting._id });
      const completed = await completedPromise;
      assert.equal(completed.noSpeechDetected, true);
      assert.equal(groqCallCount, 0);
    } finally {
      orgSocket.close();
    }
  });

  it('never forwards audio:chunk from participant, different organizer, or uninvited user', async () => {
    const meeting = await createMeeting('Audio RBAC Isolation');
    const orgSocket = await connectSocket(organizerToken);
    const partSocket = await connectSocket(participant1Token);
    const otherOrgSocket = await connectSocket(organizer2Token);
    const uninvitedSocket = await connectSocket(participant2Token);

    try {
      orgSocket.emit('meeting:join', { meetingId: meeting._id });
      await waitForEvent(orgSocket, 'meeting:state');

      onFakeConnection = {
        onTerminate: (ws) => ws.send(JSON.stringify({ type: 'Termination' })),
      };
      const livePromise = waitForEvent(orgSocket, 'meeting:status', (s) => s.status === 'Live');
      orgSocket.emit('meeting:start', { meetingId: meeting._id });
      await livePromise;

      for (const badSocket of [partSocket, otherOrgSocket, uninvitedSocket]) {
        const errPromise = waitForEvent(badSocket, 'meeting:error');
        badSocket.emit('audio:chunk', { meetingId: meeting._id, audio: Buffer.alloc(1600, 1) });
        const err = await errPromise;
        assert.equal(err.code, 'FORBIDDEN');
      }

      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(receivedAudioChunks.length, 0);

      const completedPromise = waitForEvent(
        orgSocket,
        'meeting:status',
        (s) => s.status === 'Completed'
      );
      orgSocket.emit('meeting:end', { meetingId: meeting._id });
      await completedPromise;
    } finally {
      orgSocket.close();
      partSocket.close();
      otherOrgSocket.close();
      uninvitedSocket.close();
    }
  });

  it('ignores oversized and non-binary audio:chunk payloads', async () => {
    const meeting = await createMeeting('Chunk Validation');
    const orgSocket = await connectSocket(organizerToken);

    try {
      orgSocket.emit('meeting:join', { meetingId: meeting._id });
      await waitForEvent(orgSocket, 'meeting:state');

      onFakeConnection = {
        onTerminate: (ws) => ws.send(JSON.stringify({ type: 'Termination' })),
      };
      const livePromise = waitForEvent(orgSocket, 'meeting:status', (s) => s.status === 'Live');
      orgSocket.emit('meeting:start', { meetingId: meeting._id });
      await livePromise;

      orgSocket.emit('audio:chunk', { meetingId: meeting._id, audio: Buffer.alloc(65 * 1024, 2) });
      orgSocket.emit('audio:chunk', { meetingId: meeting._id, audio: 'not-binary-text' });
      orgSocket.emit('audio:chunk', { meetingId: meeting._id, audio: { bad: true } });

      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(receivedAudioChunks.length, 0);

      const completedPromise = waitForEvent(
        orgSocket,
        'meeting:status',
        (s) => s.status === 'Completed'
      );
      orgSocket.emit('meeting:end', { meetingId: meeting._id });
      await completedPromise;
    } finally {
      orgSocket.close();
    }
  });

  it('never exposes ASSEMBLYAI_API_KEY in any socket event or HTTP response', async () => {
    const meeting = await createMeeting('API Key Isolation');
    const orgSocket = await connectSocket(organizerToken);

    try {
      const seenSocketPayloads = [];
      orgSocket.onAny((event, ...args) => {
        seenSocketPayloads.push(JSON.stringify({ event, args }));
      });

      orgSocket.emit('meeting:join', { meetingId: meeting._id });
      await waitForEvent(orgSocket, 'meeting:state');

      onFakeConnection = {
        onConnect: (ws) => {
          setTimeout(() => {
            ws.send(JSON.stringify({ type: 'Error', error: FAKE_ASSEMBLYAI_KEY }));
          }, 20);
        },
        onTerminate: (ws) => ws.send(JSON.stringify({ type: 'Termination' })),
      };

      const sttErrPromise = waitForEvent(orgSocket, 'stt:error');
      orgSocket.emit('meeting:start', { meetingId: meeting._id });
      await sttErrPromise;

      const meetingHttp = await apiRequest(`/api/meetings/${meeting._id}`, {
        token: organizerToken,
      });
      assert.equal(meetingHttp.status, 200);
      assert.equal(JSON.stringify(meetingHttp.data).includes(FAKE_ASSEMBLYAI_KEY), false);

      for (const entry of seenSocketPayloads) {
        assert.equal(entry.includes(FAKE_ASSEMBLYAI_KEY), false);
      }

      const completedPromise = waitForEvent(
        orgSocket,
        'meeting:status',
        (s) => s.status === 'Completed'
      );
      orgSocket.emit('meeting:end', { meetingId: meeting._id });
      await completedPromise;
    } finally {
      orgSocket.close();
    }
  });
});
