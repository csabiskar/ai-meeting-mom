import http from 'http';
import { loadEnv } from './config/env.js';
import { connectDB } from './config/db.js';
import { createApp } from './app.js';
import { recoverInterruptedMeetings } from './services/meetingRules.js';
import { setupMeetingSocket } from './sockets/meetingSocket.js';

async function startServer() {
  const env = loadEnv();
  await connectDB(env.MONGODB_URI);
  console.log('[DB] Connected to MongoDB');

  const recovered = await recoverInterruptedMeetings();
  if (recovered > 0) {
    console.log(`[Recovery] Marked ${recovered} interrupted meeting(s) as Failed`);
  }

  const app = createApp(env);
  const server = http.createServer(app);
  setupMeetingSocket(server, env);

  server.listen(env.PORT, () => {
    console.log(`[Server] Listening on http://localhost:${env.PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[Startup Error]', err.message);
  process.exit(1);
});
