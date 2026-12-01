import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

import { loadEnv } from '../config/env.js';
import { connectDB } from '../config/db.js';
import { createApp } from '../app.js';
import { seedUsers } from '../seed.js';
import { changeStatus } from '../services/meetingRules.js';

let mongod;
let server;
let baseUrl;

let adminToken;
let organizerToken;
let organizer2Token;
let participant1Token;
let participant2Token;

let organizerUser;
let organizer2User;
let participant1User;
let participant2User;

async function request(path, { method = 'GET', token, body } = {}) {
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
  const res = await request('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  return res.data;
}

describe('Phase 2: Meetings REST API & Membership RBAC', () => {
  before(async () => {
    mongod = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongod.getUri();
    process.env.JWT_SECRET = 'phase2-test-jwt-secret-at-least-32-chars';
    process.env.JWT_EXPIRES_IN = '4h';
    process.env.CLIENT_ORIGIN = 'http://localhost:5173';

    const env = loadEnv();
    await connectDB(env.MONGODB_URI);
    await seedUsers();

    const app = createApp(env);
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;

    const adminAuth = await loginAs('admin@hrms.local', 'Admin@123');
    adminToken = adminAuth.token;

    const orgAuth = await loginAs('organizer@hrms.local', 'Organizer@123');
    organizerToken = orgAuth.token;
    organizerUser = orgAuth.user;

    const p1Auth = await loginAs('participant@hrms.local', 'Participant@123');
    participant1Token = p1Auth.token;
    participant1User = p1Auth.user;

    // Create a second organizer and a second participant via Admin API.
    await request('/api/users', {
      method: 'POST',
      token: adminToken,
      body: {
        name: 'Second Organizer',
        email: 'organizer2@hrms.local',
        password: 'Password@123',
        role: 'organizer',
      },
    });
    const org2Auth = await loginAs('organizer2@hrms.local', 'Password@123');
    organizer2Token = org2Auth.token;
    organizer2User = org2Auth.user;

    const p2Create = await request('/api/users', {
      method: 'POST',
      token: adminToken,
      body: {
        name: 'Uninvited Participant',
        email: 'participant2@hrms.local',
        password: 'Password@123',
        role: 'participant',
      },
    });
    participant2User = p2Create.data.user;
    const p2Auth = await loginAs('participant2@hrms.local', 'Password@123');
    participant2Token = p2Auth.token;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
  });

  it('allows organizer to create meetings (201), rejects mismatched organizerId (400), and returns 403/401 for participant/anonymous', async () => {
    const payload = {
      title: 'Q4 HR Sync',
      scheduledAt: '2026-12-10T10:00:00.000Z',
      agenda: 'Review onboarding plan',
      participants: [participant1User._id, participant1User._id], // includes duplicate to verify dedupe
    };

    const unauthRes = await request('/api/meetings', {
      method: 'POST',
      body: payload,
    });
    assert.equal(unauthRes.status, 401);

    const partRes = await request('/api/meetings', {
      method: 'POST',
      token: participant1Token,
      body: payload,
    });
    assert.equal(partRes.status, 403);

    const orgMismatchRes = await request('/api/meetings', {
      method: 'POST',
      token: organizerToken,
      body: { ...payload, organizerId: organizer2User._id },
    });
    assert.equal(orgMismatchRes.status, 400);
    assert.equal(orgMismatchRes.data.message, 'Organizers can only schedule their own meetings');

    const orgRes = await request('/api/meetings', {
      method: 'POST',
      token: organizerToken,
      body: payload,
    });
    assert.equal(orgRes.status, 201);
    assert.equal(orgRes.data.meeting.status, 'Scheduled');
    assert.equal(orgRes.data.meeting.participants.length, 1);
    assert.equal(orgRes.data.meeting.organizer._id, organizerUser._id);
    assert.equal(orgRes.data.meeting.organizer.name, 'Olivia Organizer');
    assert.equal(orgRes.data.meeting.organizer.email, undefined);
  });

  it('rejects invalid participant ID, non-existent user, non-participant role, or self-invite with 400', async () => {
    const base = {
      title: 'Invalid Participants Check',
      scheduledAt: '2026-12-11T10:00:00.000Z',
    };

    const malformed = await request('/api/meetings', {
      method: 'POST',
      token: organizerToken,
      body: { ...base, participants: ['not-an-objectid'] },
    });
    assert.equal(malformed.status, 400);

    const nonExistent = await request('/api/meetings', {
      method: 'POST',
      token: organizerToken,
      body: { ...base, participants: [new mongoose.Types.ObjectId().toString()] },
    });
    assert.equal(nonExistent.status, 400);

    const selfInvite = await request('/api/meetings', {
      method: 'POST',
      token: organizerToken,
      body: { ...base, participants: [organizerUser._id] },
    });
    assert.equal(selfInvite.status, 400);

    const nonParticipantRole = await request('/api/meetings', {
      method: 'POST',
      token: organizerToken,
      body: { ...base, participants: [participant1User._id] },
    });
    assert.equal(nonParticipantRole.status, 201);

    // Passing admin or second organizer as participant must fail with 400.
    const adminUser = (await request('/api/users', { token: adminToken })).data.users.find(
      (u) => u.role === 'admin'
    );
    const roleMismatch = await request('/api/meetings', {
      method: 'POST',
      token: organizerToken,
      body: { ...base, participants: [adminUser._id] },
    });
    assert.equal(roleMismatch.status, 400);
  });

  it('scopes GET /api/meetings by role and invitation', async () => {
    // Organizer 2 creates a separate meeting with no participants.
    await request('/api/meetings', {
      method: 'POST',
      token: organizer2Token,
      body: {
        title: 'Organizer 2 Private Meeting',
        scheduledAt: '2026-12-12T10:00:00.000Z',
        participants: [],
      },
    });

    const adminList = await request('/api/meetings', { token: adminToken });
    assert.equal(adminList.status, 200);
    assert.equal(adminList.data.meetings.length, 3);

    const org1List = await request('/api/meetings', { token: organizerToken });
    assert.equal(org1List.status, 200);
    assert.equal(org1List.data.meetings.length, 2);

    const p1List = await request('/api/meetings', { token: participant1Token });
    assert.equal(p1List.status, 200);
    assert.equal(p1List.data.meetings.length, 2);

    const p2List = await request('/api/meetings', { token: participant2Token });
    assert.equal(p2List.status, 200);
    assert.equal(p2List.data.meetings.length, 0);
  });

  it('enforces membership on GET /api/meetings/:id and handles malformed/unknown IDs', async () => {
    const org1List = await request('/api/meetings', { token: organizerToken });
    const meetingId = org1List.data.meetings[0]._id;

    const invitedRes = await request(`/api/meetings/${meetingId}`, { token: participant1Token });
    assert.equal(invitedRes.status, 200);

    const uninvitedRes = await request(`/api/meetings/${meetingId}`, { token: participant2Token });
    assert.equal(uninvitedRes.status, 403);
    assert.ok(uninvitedRes.data.message);

    const adminRes = await request(`/api/meetings/${meetingId}`, { token: adminToken });
    assert.equal(adminRes.status, 200);

    const badId = await request('/api/meetings/not-a-valid-id', { token: adminToken });
    assert.equal(badId.status, 400);

    const missingId = await request(`/api/meetings/${new mongoose.Types.ObjectId()}`, {
      token: adminToken,
    });
    assert.equal(missingId.status, 404);
  });

  it('allows only the meeting organizer to PATCH /speakers and validates speaker userId', async () => {
    const org1List = await request('/api/meetings', { token: organizerToken });
    const meetingId = org1List.data.meetings[0]._id;

    // Different organizer gets 403.
    const otherOrgRes = await request(`/api/meetings/${meetingId}/speakers`, {
      method: 'PATCH',
      token: organizer2Token,
      body: { speakerKey: 'A', userId: participant1User._id },
    });
    assert.equal(otherOrgRes.status, 403);

    // Uninvited participant cannot be mapped onto this meeting.
    const uninvitedMap = await request(`/api/meetings/${meetingId}/speakers`, {
      method: 'PATCH',
      token: organizerToken,
      body: { speakerKey: 'A', userId: participant2User._id },
    });
    assert.equal(uninvitedMap.status, 400);

    // Invited participant succeeds.
    const validMap = await request(`/api/meetings/${meetingId}/speakers`, {
      method: 'PATCH',
      token: organizerToken,
      body: { speakerKey: 'A', userId: participant1User._id },
    });
    assert.equal(validMap.status, 200);
    assert.equal(validMap.data.meeting.speakerMap.A.displayName, participant1User.name);
  });

  it('allows only admin to DELETE /api/meetings/:id', async () => {
    const org1List = await request('/api/meetings', { token: organizerToken });
    const meetingId = org1List.data.meetings[0]._id;

    const partDel = await request(`/api/meetings/${meetingId}`, {
      method: 'DELETE',
      token: participant1Token,
    });
    assert.equal(partDel.status, 403);

    const orgDel = await request(`/api/meetings/${meetingId}`, {
      method: 'DELETE',
      token: organizerToken,
    });
    assert.equal(orgDel.status, 403);

    const adminDel = await request(`/api/meetings/${meetingId}`, {
      method: 'DELETE',
      token: adminToken,
    });
    assert.equal(adminDel.status, 200);

    const afterDel = await request(`/api/meetings/${meetingId}`, { token: adminToken });
    assert.equal(afterDel.status, 404);
  });

  it('transitions meeting status atomically via changeStatus', async () => {
    const created = await request('/api/meetings', {
      method: 'POST',
      token: organizerToken,
      body: {
        title: 'Atomic Transition Check',
        scheduledAt: '2026-12-15T10:00:00.000Z',
        participants: [participant1User._id],
      },
    });
    const meetingId = created.data.meeting._id;

    const firstStart = await changeStatus(meetingId, 'Scheduled', 'Live', {
      startedAt: new Date(),
    });
    assert.ok(firstStart);
    assert.equal(firstStart.status, 'Live');

    // A second concurrent start attempt must return null.
    const duplicateStart = await changeStatus(meetingId, 'Scheduled', 'Live');
    assert.equal(duplicateStart, null);
  });

  it('allows admin to schedule on behalf of an organizer, validates organizerId, and blocks organizer-only controls', async () => {
    const base = {
      title: 'Admin Scheduled Sync',
      scheduledAt: '2026-12-16T10:00:00.000Z',
      participants: [participant1User._id],
    };

    const missingOrg = await request('/api/meetings', {
      method: 'POST',
      token: adminToken,
      body: base,
    });
    assert.equal(missingOrg.status, 400);

    const participantAsOrg = await request('/api/meetings', {
      method: 'POST',
      token: adminToken,
      body: { ...base, organizerId: participant1User._id },
    });
    assert.equal(participantAsOrg.status, 400);

    const adminUser = (await request('/api/users', { token: adminToken })).data.users.find(
      (u) => u.role === 'admin'
    );
    const adminAsOrg = await request('/api/meetings', {
      method: 'POST',
      token: adminToken,
      body: { ...base, organizerId: adminUser._id },
    });
    assert.equal(adminAsOrg.status, 400);

    const unknownAsOrg = await request('/api/meetings', {
      method: 'POST',
      token: adminToken,
      body: { ...base, organizerId: new mongoose.Types.ObjectId().toString() },
    });
    assert.equal(unknownAsOrg.status, 400);

    const created = await request('/api/meetings', {
      method: 'POST',
      token: adminToken,
      body: { ...base, organizerId: organizer2User._id },
    });
    assert.equal(created.status, 201);
    assert.equal(created.data.meeting.organizer._id, organizer2User._id);
    assert.equal(created.data.meeting.organizer.name, 'Second Organizer');
    const createdId = created.data.meeting._id;

    // Appears in chosen organizer's list and admin's list, not another organizer's list.
    const org2List = await request('/api/meetings', { token: organizer2Token });
    assert.ok(org2List.data.meetings.some((m) => m._id === createdId));
    const adminList = await request('/api/meetings', { token: adminToken });
    assert.ok(adminList.data.meetings.some((m) => m._id === createdId));
    const org1List = await request('/api/meetings', { token: organizerToken });
    assert.ok(!org1List.data.meetings.some((m) => m._id === createdId));

    // Admin who scheduled the meeting still gets 403 on all organizer-only REST routes.
    const speakerRes = await request(`/api/meetings/${createdId}/speakers`, {
      method: 'PATCH',
      token: adminToken,
      body: { speakerKey: 'A', userId: participant1User._id },
    });
    assert.equal(speakerRes.status, 403);

    const putMomRes = await request(`/api/meetings/${createdId}/mom`, {
      method: 'PUT',
      token: adminToken,
      body: { summary: 'No access', keyDiscussionPoints: [], decisions: [], actionItems: [] },
    });
    assert.equal(putMomRes.status, 403);

    const genMomRes = await request(`/api/meetings/${createdId}/mom/generate`, {
      method: 'POST',
      token: adminToken,
    });
    assert.equal(genMomRes.status, 403);

    const finMomRes = await request(`/api/meetings/${createdId}/mom/finalize`, {
      method: 'POST',
      token: adminToken,
    });
    assert.equal(finMomRes.status, 403);
  });
});
