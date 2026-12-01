import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import authRoutes from './routes/authRoutes.js';
import userRoutes from './routes/userRoutes.js';
import meetingRoutes from './routes/meetingRoutes.js';

export function createApp(env) {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: env.CLIENT_ORIGIN,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/meetings', meetingRoutes);

  app.use((_req, res) => {
    res.status(404).json({ message: 'Route not found' });
  });

  // Centralized error handler keeps unexpected stack traces out of HTTP responses.
  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ message: 'Malformed JSON request body' });
    }
    if (err.code === 11000) {
      return res.status(409).json({ message: 'Duplicate resource conflict' });
    }
    console.error('[Server Error]', err);
    const status = err.status || 500;
    const message = status >= 400 && status < 500 ? err.message : 'Internal server error';
    return res.status(status).json({ message });
  });

  return app;
}
