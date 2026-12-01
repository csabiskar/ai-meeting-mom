import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { io as createClient } from 'socket.io-client';

import { loadEnv } from '../config/env.js';
import { connectDB } from '../config/db.js';
import { createApp } from '../app.js';
import { seedUsers } from '../seed.js';
import { Meeting } from '../models/Meeting.js';
import { TranscriptSegment } from '../models/TranscriptSegment.js';
import { recoverInterruptedMeetings } from '../services/meetingRules.js';
import { MOCK_SCRIPT } from '../services/sttService.js';
import { setupMeetingSocket } from '../sockets/meetingSocket.js';

let mongod;
let server;
let baseUrl;
const originalFetch = globalThis.fetch;

let adminToken;
let organizerToken;
let organizerUser;
let organizer2Token;
let participant1Token;
let participant2Token;
let participant1User;

const DEFAULT_SCRIPT = [
  { speakerLabel: 'A', text: 'Hello team', wordIntervalMs: 15 },
  { speakerLabel: 'B', text: 'Hi there', wordIntervalMs: 15 },
];

function resetMockScript(turns = DEFAULT_SCRIPT) {
  MOCK_SCRIPT.splice(0, MOCK_SCRIPT.length, ...turns.map((t) => ({ ...t })));
}

async function apiRequest(path, { method = 'GET', token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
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
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', (err) => {
      socket.close();
      reject(err);
    });
  });
}

function waitForEvent(socket, eventName, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for socket event: ${eventName}`));
    }, timeoutMs);

    socket.once(eventName, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

async function createTestMeeting(title = 'Phase 3a Meeting') {
  const res = await apiRequest('/api/meetings', {
    method: 'POST',
    token: organizerToken,
    body: {
      title,
      scheduledAt: '2026-12-20T10:00:00.000Z',
      agenda: 'Socket & mock STT check',
      participants: [participant1User._id],
    },
  });
  assert.equal(res.status, 201);
  return res.data.meeting;
}

describe('Phase 3a: Socket.IO, Room RBAC & Mock STT', () => {
  before(async () => {
    process.env.NODE_ENV = 'test';
    globalThis.fetch = async (url, options) => {
      if (url.toString().startsWith('https://api.groq.com')) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    summary: 'Mock meeting summary',
                    keyDiscussionPoints: ['Mock discussion point'],
                    decisions: ['Mock decision'],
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

    mongod = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongod.getUri();
    process.env.JWT_SECRET = 'phase3a-test-jwt-secret-at-least-32-chars';
    process.env.JWT_EXPIRES_IN = '4h';
    process.env.CLIENT_ORIGIN = 'http://localhost:5173';
    process.env.STT_PROVIDER = 'mock';
    process.env.ORGANIZER_GRACE_SECONDS = '1';

    const env = loadEnv();
    await connectDB(env.MONGODB_URI);
    await seedUsers();

    const app = createApp(env);
    server = http.createServer(app);
    setupMeetingSocket(server, env);

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;

    adminToken = (await loginAs('admin@hrms.local', 'Admin@123')).token;
    const org1 = await loginAs('organizer@hrms.local', 'Organizer@123');
    organizerToken = org1.token;
    organizerUser = org1.user;

    const p1 = await loginAs('participant@hrms.local', 'Participant@123');
    participant1Token = p1.token;
    participant1User = p1.user;

    await apiRequest('/api/users', {
      method: 'POST',
      token: adminToken,
      body: {
        name: 'Other Organizer',
        email: 'org2-p3@hrms.local',
        password: 'Password@123',
        role: 'organizer',
      },
    });
    organizer2Token = (await loginAs('org2-p3@hrms.local', 'Password@123')).token;

    await apiRequest('/api/users', {
      method: 'POST',
      token: adminToken,
      body: {
        name: 'Uninvited User',
        email: 'p2-p3@hrms.local',
        password: 'Password@123',
        role: 'participant',
      },
    });
    participant2Token = (await loginAs('p2-p3@hrms.local', 'Password@123')).token;

    resetMockScript();
  });

  after(async () => {
    globalThis.fetch = originalFetch;
    if (server) await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
  });

  it('rejects socket connections with missing or invalid JWT', async () => {
    await assert.rejects(() => connectSocket(''), /Unauthorized/);
    await assert.rejects(() => connectSocket('not-a-real-jwt'), /Unauthorized/);
  });

  it('blocks uninvited participant from joining room and isolates transcript events', async () => {
    resetMockScript();
    const meeting = await createTestMeeting('Room Isolation');

    const orgSocket = await connectSocket(organizerToken);
    const invitedSocket = await connectSocket(participant1Token);
    const uninvitedSocket = await connectSocket(participant2Token);
    const adminSocket = await connectSocket(adminToken);

    try {
      // Uninvited user gets FORBIDDEN on join.
      const uninvitedErrPromise = waitForEvent(uninvitedSocket, 'meeting:error');
      uninvitedSocket.emit('meeting:join', { meetingId: meeting._id });
      const uninvitedErr = await uninvitedErrPromise;
      assert.equal(uninvitedErr.code, 'FORBIDDEN');

      // Track if uninvited socket ever receives transcript events.
      let uninvitedLeakCount = 0;
      uninvitedSocket.on('transcript:partial', () => {
        uninvitedLeakCount += 1;
      });
      uninvitedSocket.on('transcript:final', () => {
        uninvitedLeakCount += 1;
      });

      // Invited participant and admin receive meeting:state.
      const pStatePromise = waitForEvent(invitedSocket, 'meeting:state');
      invitedSocket.emit('meeting:join', { meetingId: meeting._id });
      const pState = await pStatePromise;
      assert.equal(pState.status, 'Scheduled');

      const aStatePromise = waitForEvent(adminSocket, 'meeting:state');
      adminSocket.emit('meeting:join', { meetingId: meeting._id });
      const aState = await aStatePromise;
      assert.equal(aState.status, 'Scheduled');

      const oStatePromise = waitForEvent(orgSocket, 'meeting:state');
      orgSocket.emit('meeting:join', { meetingId: meeting._id });
      await oStatePromise;

      // Start meeting and collect partial + final events on invited participant.
      const partials = [];
      const finals = [];
      invitedSocket.on('transcript:partial', (p) => partials.push(p));
      invitedSocket.on('transcript:final', (f) => finals.push(f));

      orgSocket.emit('meeting:start', { meetingId: meeting._id });
      await new Promise((resolve) => setTimeout(resolve, 500));

      assert.ok(partials.length > 0);
      assert.equal(finals.length, DEFAULT_SCRIPT.length);
      assert.equal(uninvitedLeakCount, 0);

      const savedCount = await TranscriptSegment.countDocuments({ meetingId: meeting._id });
      assert.equal(savedCount, DEFAULT_SCRIPT.length);
    } finally {
      orgSocket.close();
      invitedSocket.close();
      uninvitedSocket.close();
      adminSocket.close();
    }
  });

  it('rejects organizer-only socket actions from participant and other organizer', async () => {
    const meeting = await createTestMeeting('Organizer Only Socket Actions');

    const partSocket = await connectSocket(participant1Token);
    const otherOrgSocket = await connectSocket(organizer2Token);

    try {
      for (const action of ['meeting:start', 'meeting:end', 'meeting:map-speaker']) {
        const pErrPromise = waitForEvent(partSocket, 'meeting:error');
        partSocket.emit(action, {
          meetingId: meeting._id,
          speakerLabel: 'A',
          userId: participant1User._id,
        });
        const pErr = await pErrPromise;
        assert.equal(pErr.code, 'FORBIDDEN');

        const oErrPromise = waitForEvent(otherOrgSocket, 'meeting:error');
        otherOrgSocket.emit(action, {
          meetingId: meeting._id,
          speakerLabel: 'A',
          userId: participant1User._id,
        });
        const oErr = await oErrPromise;
        assert.equal(oErr.code, 'FORBIDDEN');
      }
    } finally {
      partSocket.close();
      otherOrgSocket.close();
    }
  });

  it('rejects organizer-only socket actions from an admin who scheduled the meeting', async () => {
    const res = await apiRequest('/api/meetings', {
      method: 'POST',
      token: adminToken,
      body: {
        title: 'Admin Scheduled Live Check',
        scheduledAt: new Date(Date.now() + 60_000).toISOString(),
        organizerId: organizerUser._id,
        participants: [participant1User._id],
      },
    });
    assert.equal(res.status, 201);
    const meeting = res.data.meeting;

    const adminSocket = await connectSocket(adminToken);
    try {
      for (const action of ['meeting:start', 'meeting:end', 'meeting:map-speaker']) {
        const errPromise = waitForEvent(adminSocket, 'meeting:error');
        adminSocket.emit(action, {
          meetingId: meeting._id,
          speakerLabel: 'A',
          userId: participant1User._id,
        });
        const err = await errPromise;
        assert.equal(err.code, 'FORBIDDEN');
      }
    } finally {
      adminSocket.close();
    }
  });

  it('prevents double start and double end with INVALID_STATE and supports live speaker mapping', async () => {
    resetMockScript();
    const meeting = await createTestMeeting('State Races & Speaker Mapping');

    const orgSocket = await connectSocket(organizerToken);
    const partSocket = await connectSocket(participant1Token);

    try {
      orgSocket.emit('meeting:join', { meetingId: meeting._id });
      partSocket.emit('meeting:join', { meetingId: meeting._id });
      await Promise.all([
        waitForEvent(orgSocket, 'meeting:state'),
        waitForEvent(partSocket, 'meeting:state'),
      ]);

      // Start once -> Live
      const livePromise = waitForEvent(partSocket, 'meeting:status');
      orgSocket.emit('meeting:start', { meetingId: meeting._id });
      const liveStatus = await livePromise;
      assert.equal(liveStatus.status, 'Live');

      // Second start -> INVALID_STATE
      const dupStartPromise = waitForEvent(orgSocket, 'meeting:error');
      orgSocket.emit('meeting:start', { meetingId: meeting._id });
      const dupStartErr = await dupStartPromise;
      assert.equal(dupStartErr.code, 'INVALID_STATE');

      // Map speaker -> room receives meeting:speakers-updated and persists
      const mapBroadcastPromise = waitForEvent(partSocket, 'meeting:speakers-updated');
      orgSocket.emit('meeting:map-speaker', {
        meetingId: meeting._id,
        speakerLabel: 'A',
        userId: participant1User._id,
      });
      const mapPayload = await mapBroadcastPromise;
      assert.equal(mapPayload.speakerMap.A.displayName, participant1User.name);

      const persisted = await Meeting.findById(meeting._id);
      assert.equal(persisted.speakerMap.A.displayName, participant1User.name);

      // End once -> Completed
      await new Promise((resolve) => setTimeout(resolve, 450));
      const statuses = [];
      partSocket.on('meeting:status', (s) => statuses.push(s));
      orgSocket.emit('meeting:end', { meetingId: meeting._id });
      await new Promise((resolve) => setTimeout(resolve, 150));

      assert.ok(statuses.some((s) => s.status === 'Generating MoM'));
      assert.ok(statuses.some((s) => s.status === 'Completed' && s.noSpeechDetected === false));

      // Second end -> INVALID_STATE
      const dupEndPromise = waitForEvent(orgSocket, 'meeting:error');
      orgSocket.emit('meeting:end', { meetingId: meeting._id });
      const dupEndErr = await dupEndPromise;
      assert.equal(dupEndErr.code, 'INVALID_STATE');
    } finally {
      orgSocket.close();
      partSocket.close();
    }
  });

  it('marks silent meetings as Completed with noSpeechDetected=true', async () => {
    resetMockScript([]); // Empty script = no speech
    const meeting = await createTestMeeting('Silent Meeting');
    const orgSocket = await connectSocket(organizerToken);

    try {
      orgSocket.emit('meeting:join', { meetingId: meeting._id });
      await waitForEvent(orgSocket, 'meeting:state');

      const livePromise = waitForEvent(orgSocket, 'meeting:status');
      orgSocket.emit('meeting:start', { meetingId: meeting._id });
      await livePromise;

      const statuses = [];
      orgSocket.on('meeting:status', (s) => statuses.push(s));
      orgSocket.emit('meeting:end', { meetingId: meeting._id });
      await new Promise((resolve) => setTimeout(resolve, 150));

      const completed = statuses.find((s) => s.status === 'Completed');
      assert.ok(completed);
      assert.equal(completed.noSpeechDetected, true);
    } finally {
      resetMockScript();
      orgSocket.close();
    }
  });

  it('hydrates previous segments when a socket joins/reconnects mid-meeting', async () => {
    resetMockScript();
    const meeting = await createTestMeeting('Reconnect Hydration');
    const orgSocket = await connectSocket(organizerToken);

    try {
      orgSocket.emit('meeting:join', { meetingId: meeting._id });
      await waitForEvent(orgSocket, 'meeting:state');

      orgSocket.emit('meeting:start', { meetingId: meeting._id });
      await new Promise((resolve) => setTimeout(resolve, 500));

      const lateSocket = await connectSocket(participant1Token);
      try {
        const statePromise = waitForEvent(lateSocket, 'meeting:state');
        lateSocket.emit('meeting:join', { meetingId: meeting._id });
        const state = await statePromise;

        assert.equal(state.status, 'Live');
        assert.equal(state.segments.length, DEFAULT_SCRIPT.length);
        assert.equal(state.segments[0].speakerLabel, 'A');
      } finally {
        lateSocket.close();
      }
    } finally {
      orgSocket.close();
    }
  });

  it('auto-ends live meeting after organizer disconnect grace period', async () => {
    resetMockScript();
    const meeting = await createTestMeeting('Organizer Grace Period');
    const orgSocket = await connectSocket(organizerToken);
    const partSocket = await connectSocket(participant1Token);

    try {
      orgSocket.emit('meeting:join', { meetingId: meeting._id });
      partSocket.emit('meeting:join', { meetingId: meeting._id });
      await Promise.all([
        waitForEvent(orgSocket, 'meeting:state'),
        waitForEvent(partSocket, 'meeting:state'),
      ]);

      const livePromise = waitForEvent(partSocket, 'meeting:status');
      orgSocket.emit('meeting:start', { meetingId: meeting._id });
      await livePromise;

      const noticePromise = waitForEvent(partSocket, 'meeting:notice');
      const statuses = [];
      partSocket.on('meeting:status', (s) => statuses.push(s));

      // Organizer disconnects abruptly.
      orgSocket.close();

      const notice = await noticePromise;
      assert.match(notice.message, /Organizer disconnected/i);

      // Wait slightly past ORGANIZER_GRACE_SECONDS=1
      await new Promise((resolve) => setTimeout(resolve, 1300));
      assert.ok(statuses.some((s) => s.status === 'Completed'));
    } finally {
      orgSocket.close();
      partSocket.close();
    }
  });

  it('recovers meetings left in Live or Generating MoM on startup', async () => {
    const m1 = await createTestMeeting('Interrupted Live');
    await Meeting.findByIdAndUpdate(m1._id, { status: 'Live' });

    const count = await recoverInterruptedMeetings();
    assert.ok(count >= 1);

    const updated = await Meeting.findById(m1._id);
    assert.equal(updated.status, 'Failed');
    assert.equal(updated.failureReason, 'Server restarted during meeting');
  });

  it('deletes transcript segments and notifies room when admin deletes a Live meeting', async () => {
    resetMockScript();
    const meeting = await createTestMeeting('Admin Delete Live');
    const orgSocket = await connectSocket(organizerToken);
    const partSocket = await connectSocket(participant1Token);

    try {
      orgSocket.emit('meeting:join', { meetingId: meeting._id });
      partSocket.emit('meeting:join', { meetingId: meeting._id });
      await Promise.all([
        waitForEvent(orgSocket, 'meeting:state'),
        waitForEvent(partSocket, 'meeting:state'),
      ]);

      orgSocket.emit('meeting:start', { meetingId: meeting._id });
      await new Promise((resolve) => setTimeout(resolve, 450));

      const beforeSegments = await TranscriptSegment.countDocuments({ meetingId: meeting._id });
      assert.ok(beforeSegments > 0);

      const deletedStatusPromise = waitForEvent(partSocket, 'meeting:status');
      const delRes = await apiRequest(`/api/meetings/${meeting._id}`, {
        method: 'DELETE',
        token: adminToken,
      });
      assert.equal(delRes.status, 200);

      const deletedStatus = await deletedStatusPromise;
      assert.equal(deletedStatus.status, 'Deleted');

      const afterSegments = await TranscriptSegment.countDocuments({ meetingId: meeting._id });
      assert.equal(afterSegments, 0);
    } finally {
      orgSocket.close();
      partSocket.close();
    }
  });
});
