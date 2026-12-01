import { describe, it, before, after, beforeEach } from 'node:test';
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
import { MoM } from '../models/MoM.js';
import { TranscriptSegment } from '../models/TranscriptSegment.js';
import { MOCK_SCRIPT } from '../services/sttService.js';
import { setupMeetingSocket } from '../sockets/meetingSocket.js';

const FAKE_GROQ_KEY = 'gsk_test_super_secret_key_must_never_leak';
const SECRET_TRANSCRIPT_PHRASE = 'CONFIDENTIAL_SALARY_NUMBER_999111';

let mongod;
let server;
let baseUrl;
const originalFetch = globalThis.fetch;

let groqHandler = async () => {
  throw new Error('Unexpected Groq call');
};
let groqCallCount = 0;

let adminToken;
let organizerToken;
let participant1Token;
let participant2Token;
let participant1User;
let participant2User;
let organizerUser;

function resetMockScript(turns) {
  MOCK_SCRIPT.splice(0, MOCK_SCRIPT.length, ...turns.map((t) => ({ ...t })));
}

function groqJsonResponse(contentObj, status = 200) {
  const content = typeof contentObj === 'string' ? contentObj : JSON.stringify(contentObj);
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function apiRequest(path, { method = 'GET', token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await originalFetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  assert.equal(text.includes(FAKE_GROQ_KEY), false, 'GROQ_API_KEY leaked in HTTP response');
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
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

function waitForEvent(socket, eventName, predicate = () => true, timeoutMs = 4000) {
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

async function createMeetingWithParticipants(title, participants = [participant1User._id]) {
  const res = await apiRequest('/api/meetings', {
    method: 'POST',
    token: organizerToken,
    body: {
      title,
      scheduledAt: '2026-12-21T10:00:00.000Z',
      agenda: 'MoM phase 4 test',
      participants,
    },
  });
  assert.equal(res.status, 201);
  return res.data.meeting;
}

async function runLiveMeetingToEnd(meetingId, scriptTurns) {
  resetMockScript(scriptTurns);
  const orgSocket = await connectSocket(organizerToken);
  try {
    orgSocket.emit('meeting:join', { meetingId });
    await waitForEvent(orgSocket, 'meeting:state');

    const livePromise = waitForEvent(orgSocket, 'meeting:status', (s) => s.status === 'Live');
    orgSocket.emit('meeting:start', { meetingId });
    await livePromise;

    if (scriptTurns.length > 0) {
      await waitForEvent(
        orgSocket,
        'transcript:final',
        (seg) => seg.turnOrder === scriptTurns.length - 1
      );
    }

    const donePromise = waitForEvent(
      orgSocket,
      'meeting:status',
      (s) => s.status === 'Completed' || s.status === 'Failed'
    );
    orgSocket.emit('meeting:end', { meetingId });
    return await donePromise;
  } finally {
    orgSocket.close();
  }
}

describe('Phase 4: Groq MoM Generation, Editing, Finalization & Action Items', () => {
  before(async () => {
    process.env.NODE_ENV = 'test';
    mongod = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongod.getUri();
    process.env.JWT_SECRET = 'phase4-test-jwt-secret-at-least-32-chars';
    process.env.JWT_EXPIRES_IN = '4h';
    process.env.CLIENT_ORIGIN = 'http://localhost:5173';
    process.env.STT_PROVIDER = 'mock';
    process.env.GROQ_API_KEY = FAKE_GROQ_KEY;
    process.env.GROQ_MODEL = 'openai/gpt-oss-120b';
    process.env.MAX_TRANSCRIPT_CHARS = '250';

    const env = loadEnv();
    await connectDB(env.MONGODB_URI);
    await seedUsers();

    // Stub global fetch only for Groq API calls; forward localhost API traffic.
    globalThis.fetch = async (url, options) => {
      if (url.toString().startsWith('https://api.groq.com')) {
        groqCallCount += 1;
        return groqHandler(url, options);
      }
      return originalFetch(url, options);
    };

    const app = createApp(env);
    server = http.createServer(app);
    setupMeetingSocket(server, env);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;

    adminToken = (await loginAs('admin@hrms.local', 'Admin@123')).token;

    const orgAuth = await loginAs('organizer@hrms.local', 'Organizer@123');
    organizerToken = orgAuth.token;
    organizerUser = orgAuth.user;

    const p1Auth = await loginAs('participant@hrms.local', 'Participant@123');
    participant1Token = p1Auth.token;
    participant1User = p1Auth.user;

    const p2Create = await apiRequest('/api/users', {
      method: 'POST',
      token: adminToken,
      body: {
        name: 'Second Participant',
        email: 'p2-p4@hrms.local',
        password: 'Password@123',
        role: 'participant',
      },
    });
    participant2User = p2Create.data.user;
    participant2Token = (await loginAs('p2-p4@hrms.local', 'Password@123')).token;
  });

  beforeEach(() => {
    groqCallCount = 0;
  });

  after(async () => {
    globalThis.fetch = originalFetch;
    if (server) await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
  });

  it('generates MoM from valid JSON, links owners case-insensitively, and sets unknown ownerUserId to null', async () => {
    groqHandler = async () =>
      groqJsonResponse({
        summary: 'Reviewed Q4 onboarding checklist.',
        keyDiscussionPoints: ['IT setup timeline'],
        decisions: ['Ship checklist Friday'],
        actionItems: [
          { task: 'Send welcome packet', owner: 'parker participant', dueDate: 'Friday' },
          { task: 'Book room', owner: 'Someone Unknown', dueDate: null },
        ],
      });

    const meeting = await createMeetingWithParticipants('Valid MoM Run');
    const finalStatus = await runLiveMeetingToEnd(meeting._id, [
      { speakerLabel: 'A', text: 'Let us finish onboarding.', wordIntervalMs: 10 },
    ]);

    assert.equal(finalStatus.status, 'Completed');
    assert.equal(groqCallCount, 1);

    const momRes = await apiRequest(`/api/meetings/${meeting._id}/mom`, {
      token: organizerToken,
    });
    assert.equal(momRes.status, 200);
    assert.equal(momRes.data.mom.actionItems[0].ownerUserId, participant1User._id);
    assert.equal(momRes.data.mom.actionItems[0].owner, participant1User.name);
    assert.equal(momRes.data.mom.actionItems[1].ownerUserId, null);
  });

  it('retries once when Groq first returns invalid JSON and succeeds on valid second reply', async () => {
    let attempt = 0;
    groqHandler = async () => {
      attempt += 1;
      if (attempt === 1) {
        return groqJsonResponse('not-valid-json{{{');
      }
      return groqJsonResponse({
        summary: 'Recovered after retry.',
        keyDiscussionPoints: ['Retry point'],
        decisions: [],
        actionItems: [],
      });
    };

    const meeting = await createMeetingWithParticipants('Retry Once Success');
    const finalStatus = await runLiveMeetingToEnd(meeting._id, [
      { speakerLabel: 'A', text: 'Testing retry logic.', wordIntervalMs: 10 },
    ]);

    assert.equal(finalStatus.status, 'Completed');
    assert.equal(groqCallCount, 2);
  });

  it('marks Failed with safe failureReason when both replies are invalid (no key or transcript leak)', async () => {
    groqHandler = async () => groqJsonResponse('still-not-json');

    const meeting = await createMeetingWithParticipants('Double Invalid JSON');
    const finalStatus = await runLiveMeetingToEnd(meeting._id, [
      { speakerLabel: 'A', text: SECRET_TRANSCRIPT_PHRASE, wordIntervalMs: 10 },
    ]);

    assert.equal(finalStatus.status, 'Failed');
    assert.equal(groqCallCount, 2);
    assert.ok(finalStatus.failureReason);
    assert.equal(finalStatus.failureReason.includes(FAKE_GROQ_KEY), false);
    assert.equal(finalStatus.failureReason.includes(SECRET_TRANSCRIPT_PHRASE), false);

    const meetingRes = await apiRequest(`/api/meetings/${meeting._id}`, {
      token: organizerToken,
    });
    assert.equal(meetingRes.data.meeting.status, 'Failed');
    assert.equal(meetingRes.data.meeting.failureReason.includes(FAKE_GROQ_KEY), false);
    assert.equal(
      meetingRes.data.meeting.failureReason.includes(SECRET_TRANSCRIPT_PHRASE),
      false
    );
  });

  it('marks Failed when Groq returns 429', async () => {
    groqHandler = async () => new Response('Rate limited', { status: 429 });

    const meeting = await createMeetingWithParticipants('Groq 429');
    const finalStatus = await runLiveMeetingToEnd(meeting._id, [
      { speakerLabel: 'A', text: 'Triggering 429 response.', wordIntervalMs: 10 },
    ]);

    assert.equal(finalStatus.status, 'Failed');
    assert.match(finalStatus.failureReason, /429/);
  });

  it('uses chunk summarization path when transcript exceeds MAX_TRANSCRIPT_CHARS', async () => {
    let callIdx = 0;
    groqHandler = async (_url, options) => {
      callIdx += 1;
      const body = JSON.parse(options.body);
      if (!body.response_format) {
        return groqJsonResponse('Chunk summary note.');
      }
      return groqJsonResponse({
        summary: 'Merged long meeting summary.',
        keyDiscussionPoints: ['Chunked point'],
        decisions: ['Proceed with rollout'],
        actionItems: [],
      });
    };

    const longLine = 'This is a long sentence meant to exceed the 250 char test limit cleanly. ';
    const meeting = await createMeetingWithParticipants('Long Transcript');
    const finalStatus = await runLiveMeetingToEnd(meeting._id, [
      { speakerLabel: 'A', text: longLine.repeat(3), wordIntervalMs: 1 },
      { speakerLabel: 'B', text: longLine.repeat(3), wordIntervalMs: 1 },
    ]);

    assert.equal(finalStatus.status, 'Completed');
    assert.ok(callIdx >= 3, `Expected >= 3 Groq calls (chunks + final), got ${callIdx}`);
  });

  it('skips Groq completely for a silent meeting', async () => {
    groqHandler = async () => {
      throw new Error('Groq must not be called for silent meetings');
    };

    const meeting = await createMeetingWithParticipants('Silent MoM Check');
    const finalStatus = await runLiveMeetingToEnd(meeting._id, []);

    assert.equal(finalStatus.status, 'Completed');
    assert.equal(finalStatus.noSpeechDetected, true);
    assert.equal(groqCallCount, 0);

    // /mom/generate must refuse no-speech meetings.
    const regen = await apiRequest(`/api/meetings/${meeting._id}/mom/generate`, {
      method: 'POST',
      token: organizerToken,
    });
    assert.equal(regen.status, 400);
  });

  it('enforces GET /mom, PUT /mom, POST /finalize, mom:finalized event, and action item Done RBAC', async () => {
    groqHandler = async () =>
      groqJsonResponse({
        summary: 'Initial draft summary',
        keyDiscussionPoints: ['Point A'],
        decisions: ['Decision A'],
        actionItems: [
          { task: 'Participant task', owner: participant1User.name, dueDate: 'Monday' },
          { task: 'Organizer task', owner: organizerUser.name, dueDate: null },
        ],
      });

    // Only participant1 is invited; participant2 is uninvited.
    const meeting = await createMeetingWithParticipants('Full MoM Lifecycle', [
      participant1User._id,
    ]);
    await runLiveMeetingToEnd(meeting._id, [
      { speakerLabel: 'A', text: 'Assign tasks now.', wordIntervalMs: 10 },
    ]);

    // GET /mom before finalize: organizer 200, admin 200, invited participant 403, uninvited 403.
    const orgGet = await apiRequest(`/api/meetings/${meeting._id}/mom`, { token: organizerToken });
    assert.equal(orgGet.status, 200);
    const adminGet = await apiRequest(`/api/meetings/${meeting._id}/mom`, { token: adminToken });
    assert.equal(adminGet.status, 200);
    const p1Before = await apiRequest(`/api/meetings/${meeting._id}/mom`, {
      token: participant1Token,
    });
    assert.equal(p1Before.status, 403);
    const p2Before = await apiRequest(`/api/meetings/${meeting._id}/mom`, {
      token: participant2Token,
    });
    assert.equal(p2Before.status, 403);

    const item1Id = orgGet.data.mom.actionItems[0]._id;
    const item2Id = orgGet.data.mom.actionItems[1]._id;

    // Action item toggle before finalize -> 403.
    const toggleBefore = await apiRequest(
      `/api/meetings/${meeting._id}/mom/action-items/${item1Id}`,
      {
        method: 'PATCH',
        token: participant1Token,
        body: { completed: true },
      }
    );
    assert.equal(toggleBefore.status, 403);

    // PUT /mom: participant 403; organizer 200; ignores completed/isFinalized tampering.
    const partPut = await apiRequest(`/api/meetings/${meeting._id}/mom`, {
      method: 'PUT',
      token: participant1Token,
      body: { summary: 'Hack', keyDiscussionPoints: [], decisions: [], actionItems: [] },
    });
    assert.equal(partPut.status, 403);

    const orgPut = await apiRequest(`/api/meetings/${meeting._id}/mom`, {
      method: 'PUT',
      token: organizerToken,
      body: {
        summary: 'Edited summary',
        keyDiscussionPoints: ['Point A', 'Point B'],
        decisions: ['Decision A'],
        isFinalized: true, // must be ignored by schema
        actionItems: [
          {
            _id: item1Id,
            task: 'Updated participant task',
            ownerUserId: participant1User._id,
            dueDate: 'Tuesday',
            completed: true, // must be ignored by schema
          },
          {
            _id: item2Id,
            task: 'Organizer task',
            ownerUserId: organizerUser._id,
            dueDate: null,
          },
        ],
      },
    });
    assert.equal(orgPut.status, 200);
    assert.equal(orgPut.data.mom.isFinalized, false);
    assert.equal(orgPut.data.mom.actionItems[0].completed, false);

    // Finalize -> participant in room receives mom:finalized; second finalize fails with 409.
    const p1Socket = await connectSocket(participant1Token);
    try {
      p1Socket.emit('meeting:join', { meetingId: meeting._id });
      await waitForEvent(p1Socket, 'meeting:state');

      const finalizedEvtPromise = waitForEvent(p1Socket, 'mom:finalized');
      const finRes = await apiRequest(`/api/meetings/${meeting._id}/mom/finalize`, {
        method: 'POST',
        token: organizerToken,
      });
      assert.equal(finRes.status, 200);
      assert.equal(finRes.data.mom.isFinalized, true);

      const finalizedEvt = await finalizedEvtPromise;
      assert.equal(finalizedEvt.meetingId, meeting._id);
    } finally {
      p1Socket.close();
    }

    const dupFin = await apiRequest(`/api/meetings/${meeting._id}/mom/finalize`, {
      method: 'POST',
      token: organizerToken,
    });
    assert.equal(dupFin.status, 409);

    // Invited participant can now GET /mom; uninvited still 403.
    const p1After = await apiRequest(`/api/meetings/${meeting._id}/mom`, {
      token: participant1Token,
    });
    assert.equal(p1After.status, 200);
    const p2After = await apiRequest(`/api/meetings/${meeting._id}/mom`, {
      token: participant2Token,
    });
    assert.equal(p2After.status, 403);

    // PUT /mom after finalize -> 409.
    const putAfterFin = await apiRequest(`/api/meetings/${meeting._id}/mom`, {
      method: 'PUT',
      token: organizerToken,
      body: { summary: 'Late edit', keyDiscussionPoints: [], decisions: [], actionItems: [] },
    });
    assert.equal(putAfterFin.status, 409);

    // Regenerate after finalize -> 409.
    const regenAfterFin = await apiRequest(`/api/meetings/${meeting._id}/mom/generate`, {
      method: 'POST',
      token: organizerToken,
    });
    assert.equal(regenAfterFin.status, 409);

    // Action item Done checks: owner 200, uninvited 403, non-owner organizer 403, unknown item 404.
    const ownerDone = await apiRequest(
      `/api/meetings/${meeting._id}/mom/action-items/${item1Id}`,
      {
        method: 'PATCH',
        token: participant1Token,
        body: { completed: true },
      }
    );
    assert.equal(ownerDone.status, 200);
    assert.equal(ownerDone.data.mom.actionItems[0].completed, true);
    assert.ok(ownerDone.data.mom.actionItems[0].completedAt);

    const uninvitedDone = await apiRequest(
      `/api/meetings/${meeting._id}/mom/action-items/${item1Id}`,
      {
        method: 'PATCH',
        token: participant2Token,
        body: { completed: false },
      }
    );
    assert.equal(uninvitedDone.status, 403);

    const orgOnParticipantItem = await apiRequest(
      `/api/meetings/${meeting._id}/mom/action-items/${item1Id}`,
      {
        method: 'PATCH',
        token: organizerToken,
        body: { completed: false },
      }
    );
    assert.equal(orgOnParticipantItem.status, 403);

    const unknownItem = await apiRequest(
      `/api/meetings/${meeting._id}/mom/action-items/${new mongoose.Types.ObjectId()}`,
      {
        method: 'PATCH',
        token: participant1Token,
        body: { completed: true },
      }
    );
    assert.equal(unknownItem.status, 404);
  });

  it('prevents concurrent /mom/generate double runs and removes MoM when admin deletes meeting', async () => {
    let resolveDelayedGroq;
    groqHandler = async () => {
      await new Promise((resolve) => {
        resolveDelayedGroq = resolve;
      });
      return groqJsonResponse({
        summary: 'Generated summary',
        keyDiscussionPoints: ['Point'],
        decisions: [],
        actionItems: [],
      });
    };

    const meeting = await createMeetingWithParticipants('Generate Concurrency & Delete');
    await Meeting.findByIdAndUpdate(meeting._id, { status: 'Failed', failureReason: 'Old error' });
    await TranscriptSegment.create({
      meetingId: meeting._id,
      turnOrder: 0,
      speakerLabel: 'A',
      text: 'Some spoken sentence.',
      startMs: 0,
      endMs: 1000,
    });

    const firstGen = await apiRequest(`/api/meetings/${meeting._id}/mom/generate`, {
      method: 'POST',
      token: organizerToken,
    });
    assert.equal(firstGen.status, 202);

    // Immediate second call while Generating MoM -> 409.
    const secondGen = await apiRequest(`/api/meetings/${meeting._id}/mom/generate`, {
      method: 'POST',
      token: organizerToken,
    });
    assert.equal(secondGen.status, 409);

    // Wait briefly so background generateMom reaches fetch, then resolve Groq stub.
    await new Promise((resolve) => setTimeout(resolve, 60));
    resolveDelayedGroq?.();
    await new Promise((resolve) => setTimeout(resolve, 120));

    assert.equal(groqCallCount, 1);
    const momCountBefore = await MoM.countDocuments({ meetingId: meeting._id });
    assert.equal(momCountBefore, 1);

    const delRes = await apiRequest(`/api/meetings/${meeting._id}`, {
      method: 'DELETE',
      token: adminToken,
    });
    assert.equal(delRes.status, 200);

    const momCountAfter = await MoM.countDocuments({ meetingId: meeting._id });
    assert.equal(momCountAfter, 0);
  });
});
