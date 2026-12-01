/**
 * Living RBAC documentation for every REST endpoint.
 * Each row declares the exact HTTP status code expected for:
 * admin, meeting organizer, invited participant, uninvited participant, and anonymous caller.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

import { loadEnv } from '../config/env.js';
import { connectDB } from '../config/db.js';
import { createApp } from '../app.js';
import { seedUsers } from '../seed.js';
import { Meeting } from '../models/Meeting.js';
import { TranscriptSegment } from '../models/TranscriptSegment.js';
import { MoM } from '../models/MoM.js';

let mongod;
let server;
let baseUrl;
const originalFetch = globalThis.fetch;

const ACTORS = ['organizer', 'participant', 'uninvitedParticipant', 'anonymous', 'admin'];

async function request(path, { method = 'GET', token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await originalFetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function loginAs(email, password) {
  const res = await request('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  return res.data;
}

describe('RBAC Matrix: All REST Endpoints', () => {
  const tokens = {};
  let organizerUser;
  let participantUser;
  let meetingId;
  let regenMeetingId;
  let actionItemId;

  before(async () => {
    process.env.NODE_ENV = 'test';
    mongod = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongod.getUri();
    process.env.JWT_SECRET = 'rbac-matrix-jwt-secret-at-least-32-chars';
    process.env.JWT_EXPIRES_IN = '4h';
    process.env.CLIENT_ORIGIN = 'http://localhost:5173';
    process.env.STT_PROVIDER = 'mock';

    globalThis.fetch = async (url, options) => {
      if (url.toString().startsWith('https://api.groq.com')) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    summary: 'Regenerated summary',
                    keyDiscussionPoints: ['Point'],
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
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;

    tokens.admin = (await loginAs('admin@hrms.local', 'Admin@123')).token;

    const orgAuth = await loginAs('organizer@hrms.local', 'Organizer@123');
    tokens.organizer = orgAuth.token;
    organizerUser = orgAuth.user;

    const p1Auth = await loginAs('participant@hrms.local', 'Participant@123');
    tokens.participant = p1Auth.token;
    participantUser = p1Auth.user;

    await request('/api/users', {
      method: 'POST',
      token: tokens.admin,
      body: {
        name: 'Uninvited Matrix User',
        email: 'uninvited-matrix@hrms.local',
        password: 'Password@123',
        role: 'participant',
      },
    });
    tokens.uninvitedParticipant = (
      await loginAs('uninvited-matrix@hrms.local', 'Password@123')
    ).token;
    tokens.anonymous = '';

    // Create primary meeting (with participantUser invited, Completed with draft MoM).
    const meeting = await Meeting.create({
      title: 'RBAC Matrix Meeting',
      scheduledAt: new Date('2026-12-25T10:00:00.000Z'),
      agenda: 'Verify every route',
      organizer: organizerUser._id,
      participants: [participantUser._id],
      status: 'Completed',
    });
    meetingId = meeting._id.toString();

    await TranscriptSegment.create({
      meetingId: meeting._id,
      turnOrder: 0,
      speakerLabel: 'A',
      text: 'Sample spoken line.',
      startMs: 0,
      endMs: 1000,
    });

    const mom = await MoM.create({
      meetingId: meeting._id,
      summary: 'Initial matrix summary',
      keyDiscussionPoints: ['RBAC'],
      decisions: ['Enforce strictly'],
      actionItems: [
        {
          task: 'Verify permissions',
          owner: participantUser.name,
          ownerUserId: participantUser._id,
          dueDate: null,
        },
      ],
      isFinalized: false,
    });
    actionItemId = mom.actionItems[0]._id.toString();

    // Separate Completed meeting for testing POST /mom/generate without touching primary MoM.
    const regenMeeting = await Meeting.create({
      title: 'Regen Matrix Meeting',
      scheduledAt: new Date('2026-12-26T10:00:00.000Z'),
      organizer: organizerUser._id,
      participants: [participantUser._id],
      status: 'Completed',
    });
    regenMeetingId = regenMeeting._id.toString();
    await TranscriptSegment.create({
      meetingId: regenMeeting._id,
      turnOrder: 0,
      speakerLabel: 'A',
      text: 'Regen line.',
      startMs: 0,
      endMs: 500,
    });
  });

  after(async () => {
    globalThis.fetch = originalFetch;
    if (server) await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
  });

  it('enforces the exact RBAC status code for every REST route', async () => {
    let userSeq = 0;

    const matrix = [
      {
        method: 'GET',
        path: () => '/api/health',
        expected: {
          admin: 200,
          organizer: 200,
          participant: 200,
          uninvitedParticipant: 200,
          anonymous: 200,
        },
      },
      {
        method: 'GET',
        path: () => '/api/auth/me',
        expected: {
          admin: 200,
          organizer: 200,
          participant: 200,
          uninvitedParticipant: 200,
          anonymous: 401,
        },
      },
      {
        method: 'POST',
        path: () => '/api/users',
        body: () => ({
          name: `Matrix User ${++userSeq}`,
          email: `matrix-user-${userSeq}@hrms.local`,
          password: 'Password@123',
          role: 'participant',
        }),
        expected: {
          admin: 201,
          organizer: 403,
          participant: 403,
          uninvitedParticipant: 403,
          anonymous: 401,
        },
      },
      {
        method: 'GET',
        path: () => '/api/users',
        expected: {
          admin: 200,
          organizer: 200,
          participant: 403,
          uninvitedParticipant: 403,
          anonymous: 401,
        },
      },
      {
        method: 'POST',
        path: () => '/api/meetings',
        body: (actor) => ({
          title: 'Matrix Created Meeting',
          scheduledAt: '2026-12-27T10:00:00.000Z',
          ...(actor === 'admin' ? { organizerId: organizerUser._id } : {}),
          participants: [participantUser._id],
        }),
        expected: {
          admin: 201,
          organizer: 201,
          participant: 403,
          uninvitedParticipant: 403,
          anonymous: 401,
        },
      },
      {
        method: 'GET',
        path: () => '/api/meetings',
        expected: {
          admin: 200,
          organizer: 200,
          participant: 200,
          uninvitedParticipant: 200,
          anonymous: 401,
        },
      },
      {
        method: 'GET',
        path: () => `/api/meetings/${meetingId}`,
        expected: {
          admin: 200,
          organizer: 200,
          participant: 200,
          uninvitedParticipant: 403,
          anonymous: 401,
        },
      },
      {
        method: 'GET',
        path: () => `/api/meetings/${meetingId}/transcript`,
        expected: {
          admin: 200,
          organizer: 200,
          participant: 200,
          uninvitedParticipant: 403,
          anonymous: 401,
        },
      },
      {
        method: 'PATCH',
        path: () => `/api/meetings/${meetingId}/speakers`,
        body: () => ({ speakerKey: 'A', userId: participantUser._id }),
        expected: {
          admin: 403,
          organizer: 200,
          participant: 403,
          uninvitedParticipant: 403,
          anonymous: 401,
        },
      },
      {
        method: 'GET',
        path: () => `/api/meetings/${meetingId}/mom`,
        label: 'GET /mom before finalize',
        expected: {
          admin: 200,
          organizer: 200,
          participant: 403,
          uninvitedParticipant: 403,
          anonymous: 401,
        },
      },
      {
        method: 'PUT',
        path: () => `/api/meetings/${meetingId}/mom`,
        body: () => ({
          summary: 'Updated matrix summary',
          keyDiscussionPoints: ['RBAC'],
          decisions: ['Enforce strictly'],
          actionItems: [
            {
              _id: actionItemId,
              task: 'Verify permissions',
              ownerUserId: participantUser._id,
              dueDate: null,
            },
          ],
        }),
        expected: {
          admin: 403,
          organizer: 200,
          participant: 403,
          uninvitedParticipant: 403,
          anonymous: 401,
        },
      },
      {
        method: 'POST',
        path: () => `/api/meetings/${regenMeetingId}/mom/generate`,
        expected: {
          admin: 403,
          organizer: 202,
          participant: 403,
          uninvitedParticipant: 403,
          anonymous: 401,
        },
      },
      {
        method: 'POST',
        path: () => `/api/meetings/${meetingId}/mom/finalize`,
        expected: {
          admin: 403,
          organizer: 200,
          participant: 403,
          uninvitedParticipant: 403,
          anonymous: 401,
        },
      },
      {
        method: 'GET',
        path: () => `/api/meetings/${meetingId}/mom`,
        label: 'GET /mom after finalize',
        expected: {
          admin: 200,
          organizer: 200,
          participant: 200,
          uninvitedParticipant: 403,
          anonymous: 401,
        },
      },
      {
        method: 'PATCH',
        path: () => `/api/meetings/${meetingId}/mom/action-items/${actionItemId}`,
        body: () => ({ completed: true }),
        expected: {
          admin: 403,
          organizer: 403,
          participant: 200,
          uninvitedParticipant: 403,
          anonymous: 401,
        },
      },
      {
        method: 'DELETE',
        path: () => `/api/meetings/${meetingId}`,
        expected: {
          admin: 200,
          organizer: 403,
          participant: 403,
          uninvitedParticipant: 403,
          anonymous: 401,
        },
      },
    ];

    for (const row of matrix) {
      for (const actor of ACTORS) {
        const res = await request(row.path(), {
          method: row.method,
          token: tokens[actor],
          body: row.body ? row.body(actor) : undefined,
        });
        assert.equal(
          res.status,
          row.expected[actor],
          `${row.label || `${row.method} ${row.path()}`} for ${actor}: expected ${row.expected[actor]}, got ${res.status}`
        );
      }
    }

    // Allow background generate on regenMeetingId to settle cleanly before closing DB.
    await new Promise((resolve) => setTimeout(resolve, 100));
  });
});
