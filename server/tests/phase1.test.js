import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

import { loadEnv } from '../config/env.js';
import { connectDB } from '../config/db.js';
import { createApp } from '../app.js';
import { seedUsers } from '../seed.js';
import { User } from '../models/User.js';

let mongod;
let server;
let baseUrl;

async function request(path, { method = 'GET', token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, headers: res.headers, data };
}

describe('Phase 1: Auth, Seed, and User RBAC', () => {
  before(async () => {
    mongod = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongod.getUri();
    process.env.JWT_SECRET = 'phase1-test-jwt-secret-at-least-32-chars';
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
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
  });

  it('seeds exactly one admin, one organizer, and one participant idempotently', async () => {
    await seedUsers();
    const count = await User.countDocuments();
    assert.equal(count, 3);
  });

  it('returns health status and helmet security headers', async () => {
    const res = await request('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.data.status, 'ok');
    assert.ok(res.headers.get('x-content-type-options'));
  });

  it('logs in seeded users and returns user without passwordHash', async () => {
    const adminLogin = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@hrms.local', password: 'Admin@123' },
    });
    assert.equal(adminLogin.status, 200);
    assert.ok(adminLogin.data.token);
    assert.equal(adminLogin.data.user.role, 'admin');
    assert.equal(adminLogin.data.user.passwordHash, undefined);

    const badLogin = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@hrms.local', password: 'wrong' },
    });
    assert.equal(badLogin.status, 401);
    assert.ok(badLogin.data.message);
  });

  it('rejects object payloads on login with 400 (NoSQL injection protection)', async () => {
    const nosqlLogin = await request('/api/auth/login', {
      method: 'POST',
      body: { email: { $gt: '' }, password: 'x' },
    });
    assert.equal(nosqlLogin.status, 400);
  });

  it('enforces /api/auth/me authentication', async () => {
    const unauth = await request('/api/auth/me');
    assert.equal(unauth.status, 401);
    assert.ok(unauth.data.message);

    const { data: loginData } = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'participant@hrms.local', password: 'Participant@123' },
    });
    const me = await request('/api/auth/me', { token: loginData.token });
    assert.equal(me.status, 200);
    assert.equal(me.data.user.email, 'participant@hrms.local');
    assert.equal(me.data.user.passwordHash, undefined);
  });

  it('enforces RBAC on POST /api/users (Admin 201, Organizer/Participant 403)', async () => {
    const adminToken = (
      await request('/api/auth/login', {
        method: 'POST',
        body: { email: 'admin@hrms.local', password: 'Admin@123' },
      })
    ).data.token;

    const organizerToken = (
      await request('/api/auth/login', {
        method: 'POST',
        body: { email: 'organizer@hrms.local', password: 'Organizer@123' },
      })
    ).data.token;

    const participantToken = (
      await request('/api/auth/login', {
        method: 'POST',
        body: { email: 'participant@hrms.local', password: 'Participant@123' },
      })
    ).data.token;

    const newUser = {
      name: 'Second Participant',
      email: 'participant2@hrms.local',
      password: 'Password@123',
      role: 'participant',
    };

    const orgRes = await request('/api/users', {
      method: 'POST',
      token: organizerToken,
      body: newUser,
    });
    assert.equal(orgRes.status, 403);
    assert.ok(orgRes.data.message);

    const partRes = await request('/api/users', {
      method: 'POST',
      token: participantToken,
      body: newUser,
    });
    assert.equal(partRes.status, 403);

    const adminRes = await request('/api/users', {
      method: 'POST',
      token: adminToken,
      body: newUser,
    });
    assert.equal(adminRes.status, 201);
    assert.equal(adminRes.data.user.email, 'participant2@hrms.local');
    assert.equal(adminRes.data.user.passwordHash, undefined);
  });

  it('scopes GET /api/users output by role (Organizer gets only participant _id and name)', async () => {
    const adminToken = (
      await request('/api/auth/login', {
        method: 'POST',
        body: { email: 'admin@hrms.local', password: 'Admin@123' },
      })
    ).data.token;

    const organizerToken = (
      await request('/api/auth/login', {
        method: 'POST',
        body: { email: 'organizer@hrms.local', password: 'Organizer@123' },
      })
    ).data.token;

    const participantToken = (
      await request('/api/auth/login', {
        method: 'POST',
        body: { email: 'participant@hrms.local', password: 'Participant@123' },
      })
    ).data.token;

    const partList = await request('/api/users', { token: participantToken });
    assert.equal(partList.status, 403);

    const orgList = await request('/api/users', { token: organizerToken });
    assert.equal(orgList.status, 200);
    assert.equal(orgList.data.users.length, 2);
    for (const u of orgList.data.users) {
      assert.ok(u._id);
      assert.ok(u.name);
      assert.equal(u.email, undefined);
      assert.equal(u.role, undefined);
    }

    const adminList = await request('/api/users', { token: adminToken });
    assert.equal(adminList.status, 200);
    assert.equal(adminList.data.users.length, 4);
    assert.ok(adminList.data.users[0].email);
    assert.ok(adminList.data.users[0].role);
  });
});
