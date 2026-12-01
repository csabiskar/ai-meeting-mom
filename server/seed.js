import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { loadEnv } from './config/env.js';
import { connectDB } from './config/db.js';
import { User } from './models/User.js';

export const SEED_USERS = [
  {
    name: 'Admin User',
    email: 'admin@hrms.local',
    password: 'Admin@123',
    role: 'admin',
  },
  {
    name: 'Olivia Organizer',
    email: 'organizer@hrms.local',
    password: 'Organizer@123',
    role: 'organizer',
  },
  {
    name: 'Parker Participant',
    email: 'participant@hrms.local',
    password: 'Participant@123',
    role: 'participant',
  },
];

export async function seedUsers() {
  const results = [];

  for (const entry of SEED_USERS) {
    const passwordHash = await bcrypt.hash(entry.password, 12);
    const user = await User.findOneAndUpdate(
      { email: entry.email },
      {
        $setOnInsert: {
          name: entry.name,
          email: entry.email,
          passwordHash,
          role: entry.role,
        },
      },
      { upsert: true, new: true }
    );
    results.push({ email: user.email, role: user.role });
  }

  return results;
}

async function main() {
  const env = loadEnv();
  await connectDB(env.MONGODB_URI);
  const seeded = await seedUsers();
  console.log('[Seed] Ready:', seeded);
  await mongoose.disconnect();
}

const isDirectRun = process.argv[1] === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((err) => {
    console.error('[Seed Error]', err.message);
    process.exit(1);
  });
}
