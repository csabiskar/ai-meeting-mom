import mongoose from 'mongoose';
import WebSocket from 'ws';
import { envSchema } from '../config/env.js';

const RETIRED_GROQ_MODELS = new Set([
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
]);

const EXPECTED_VITE_ORIGIN = 'http://localhost:5173';
const LIVE_MODE = process.argv.includes('--live');

function statusLabel(present, valid, detail = '', defaultUsed = false) {
  if (!present && !defaultUsed) return 'missing';
  const prefix = present ? 'set' : 'default';
  const base = valid ? `${prefix} (looks valid)` : `${prefix} (looks invalid)`;
  return detail ? `${base} - ${detail}` : base;
}

function printVariableSummary(parsedData, issueMap) {
  const raw = process.env;

  const lines = [
    [
      'PORT',
      statusLabel(
        Boolean(raw.PORT?.trim()),
        !issueMap.has('PORT') && parsedData?.PORT > 0,
        '',
        Boolean(parsedData?.PORT)
      ),
    ],
    [
      'MONGODB_URI',
      statusLabel(
        Boolean(raw.MONGODB_URI?.trim()),
        !issueMap.has('MONGODB_URI') && /^mongodb(\+srv)?:\/\//.test(raw.MONGODB_URI || '')
      ),
    ],
    [
      'JWT_SECRET',
      statusLabel(
        Boolean(raw.JWT_SECRET?.trim()),
        !issueMap.has('JWT_SECRET') && (raw.JWT_SECRET || '').length >= 32,
        (raw.JWT_SECRET || '').length < 32 ? 'must be at least 32 chars' : ''
      ),
    ],
    [
      'JWT_EXPIRES_IN',
      statusLabel(
        Boolean(raw.JWT_EXPIRES_IN?.trim()),
        !issueMap.has('JWT_EXPIRES_IN'),
        '',
        Boolean(parsedData?.JWT_EXPIRES_IN)
      ),
    ],
    [
      'CLIENT_ORIGIN',
      statusLabel(
        Boolean(raw.CLIENT_ORIGIN?.trim()),
        !issueMap.has('CLIENT_ORIGIN') &&
          (parsedData?.CLIENT_ORIGIN || raw.CLIENT_ORIGIN) === EXPECTED_VITE_ORIGIN,
        (parsedData?.CLIENT_ORIGIN || raw.CLIENT_ORIGIN) !== EXPECTED_VITE_ORIGIN
          ? `does not equal ${EXPECTED_VITE_ORIGIN}`
          : 'matches Vite dev origin',
        Boolean(parsedData?.CLIENT_ORIGIN)
      ),
    ],
    [
      'STT_PROVIDER',
      statusLabel(
        Boolean(raw.STT_PROVIDER?.trim()),
        !issueMap.has('STT_PROVIDER'),
        '',
        Boolean(parsedData?.STT_PROVIDER)
      ),
    ],
    [
      'ASSEMBLYAI_API_KEY',
      raw.STT_PROVIDER === 'assemblyai'
        ? statusLabel(Boolean(raw.ASSEMBLYAI_API_KEY?.trim()), !issueMap.has('ASSEMBLYAI_API_KEY'))
        : raw.ASSEMBLYAI_API_KEY?.trim()
        ? 'set (looks valid)'
        : 'not set (optional when STT_PROVIDER is mock)',
    ],
    [
      'ASSEMBLYAI_WS_URL',
      statusLabel(
        Boolean(raw.ASSEMBLYAI_WS_URL?.trim()),
        !issueMap.has('ASSEMBLYAI_WS_URL'),
        '',
        Boolean(parsedData?.ASSEMBLYAI_WS_URL)
      ),
    ],
    [
      'GROQ_API_KEY',
      statusLabel(Boolean(raw.GROQ_API_KEY?.trim()), !issueMap.has('GROQ_API_KEY')),
    ],
    [
      'GROQ_MODEL',
      statusLabel(
        Boolean(raw.GROQ_MODEL?.trim()),
        !issueMap.has('GROQ_MODEL') &&
          !RETIRED_GROQ_MODELS.has(parsedData?.GROQ_MODEL || raw.GROQ_MODEL || ''),
        RETIRED_GROQ_MODELS.has(parsedData?.GROQ_MODEL || raw.GROQ_MODEL || '')
          ? 'WARNING: retired Groq model (Aug 2026)'
          : '',
        Boolean(parsedData?.GROQ_MODEL)
      ),
    ],
    [
      'MAX_TRANSCRIPT_CHARS',
      statusLabel(
        Boolean(raw.MAX_TRANSCRIPT_CHARS?.trim()),
        !issueMap.has('MAX_TRANSCRIPT_CHARS'),
        '',
        Boolean(parsedData?.MAX_TRANSCRIPT_CHARS)
      ),
    ],
    [
      'ORGANIZER_GRACE_SECONDS',
      statusLabel(
        Boolean(raw.ORGANIZER_GRACE_SECONDS?.trim()),
        !issueMap.has('ORGANIZER_GRACE_SECONDS'),
        '',
        Boolean(parsedData?.ORGANIZER_GRACE_SECONDS)
      ),
    ],
    [
      'STT_END_TIMEOUT_MS',
      statusLabel(
        Boolean(raw.STT_END_TIMEOUT_MS?.trim()),
        !issueMap.has('STT_END_TIMEOUT_MS'),
        '',
        Boolean(parsedData?.STT_END_TIMEOUT_MS)
      ),
    ],
  ];

  for (const [name, status] of lines) {
    console.log(`${name}: ${status}`);
  }
}

async function checkMongo(uri) {
  if (!uri) {
    console.log('MongoDB connection: failed (missing MONGODB_URI)');
    return false;
  }
  try {
    mongoose.set('strictQuery', true);
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 3000 });
    await mongoose.disconnect();
    console.log('MongoDB connection: OK');
    return true;
  } catch {
    await mongoose.disconnect().catch(() => {});
    console.log('MongoDB connection: failed');
    return false;
  }
}

async function checkGroqLive(apiKey, model) {
  if (!apiKey) {
    console.log('Groq (--live): failed (GROQ_API_KEY missing)');
    return false;
  }
  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'Reply with OK' }],
        max_tokens: 5,
        temperature: 0,
      }),
    });

    if (res.status === 200) {
      console.log('Groq (--live): OK');
      return true;
    }
    if (res.status === 401) {
      console.log('Groq (--live): HTTP 401 (bad key)');
      return false;
    }
    if (res.status === 404) {
      console.log('Groq (--live): HTTP 404 (model not found)');
      return false;
    }
    console.log(`Groq (--live): HTTP ${res.status}`);
    return false;
  } catch {
    console.log('Groq (--live): failed (network error)');
    return false;
  }
}

async function checkAssemblyAiLive(wsUrl, apiKey) {
  if (!apiKey) {
    console.log('AssemblyAI (--live): failed (ASSEMBLYAI_API_KEY missing)');
    return false;
  }

  const url = new URL(wsUrl);
  url.searchParams.set('sample_rate', '16000');
  url.searchParams.set('encoding', 'pcm_s16le');
  url.searchParams.set('speech_model', 'assemblyai-stt-3-7-realtime');
  url.searchParams.set('speaker_labels', 'true');

  return new Promise((resolve) => {
    let settled = false;
    const ws = new WebSocket(url.toString(), {
      headers: { Authorization: apiKey },
    });

    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      ws.terminate();
      console.log('AssemblyAI (--live): failed (timed out waiting for Begin)');
      resolve(false);
    }, 6000);

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'Begin' && !settled) {
          settled = true;
          clearTimeout(timeout);
          ws.send(JSON.stringify({ type: 'Terminate' }));
          ws.close();
          console.log('AssemblyAI (--live): OK');
          resolve(true);
        } else if (msg.type === 'Error' && !settled) {
          settled = true;
          clearTimeout(timeout);
          ws.close();
          console.log('AssemblyAI (--live): failed (provider error)');
          resolve(false);
        }
      } catch {
        // Ignore non-JSON frames.
      }
    });

    ws.on('unexpected-response', (_req, res) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      console.log(`AssemblyAI (--live): failed (HTTP ${res.statusCode})`);
      resolve(false);
    });

    ws.on('error', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      console.log('AssemblyAI (--live): failed (WebSocket error)');
      resolve(false);
    });
  });
}

async function main() {
  const parsed = envSchema.safeParse(process.env);
  const issueMap = new Map();
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      issueMap.set(issue.path.join('.'), issue.message);
    }
  }

  const data = parsed.success ? parsed.data : null;
  printVariableSummary(data, issueMap);

  const mongoOk = await checkMongo(data?.MONGODB_URI || process.env.MONGODB_URI);

  let liveOk = true;
  if (LIVE_MODE) {
    const groqOk = await checkGroqLive(
      data?.GROQ_API_KEY || process.env.GROQ_API_KEY,
      data?.GROQ_MODEL || process.env.GROQ_MODEL || 'openai/gpt-oss-120b'
    );
    const aaiOk = await checkAssemblyAiLive(
      data?.ASSEMBLYAI_WS_URL || process.env.ASSEMBLYAI_WS_URL || 'wss://streaming.assemblyai.com/v3/ws',
      data?.ASSEMBLYAI_API_KEY || process.env.ASSEMBLYAI_API_KEY
    );
    liveOk = groqOk && aaiOk;
  }

  const jwtStrong = (process.env.JWT_SECRET || '').length >= 32;
  const retiredModel = RETIRED_GROQ_MODELS.has(
    data?.GROQ_MODEL || process.env.GROQ_MODEL || ''
  );

  if (!parsed.success || !mongoOk || !jwtStrong || retiredModel || !liveOk) {
    process.exitCode = 1;
  }
}

main();
