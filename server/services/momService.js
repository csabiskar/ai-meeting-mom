import { getEnv } from '../config/env.js';
import { Meeting } from '../models/Meeting.js';
import { TranscriptSegment } from '../models/TranscriptSegment.js';
import { MoM } from '../models/MoM.js';
import { llmMomSchema } from '../validators/momValidators.js';
import { changeStatus } from './meetingRules.js';

const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';

function formatTimestamp(ms) {
  const totalSeconds = Math.max(0, Math.floor((ms ?? 0) / 1000));
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return `[${minutes}:${seconds}]`;
}

// a. Format saved transcript turns using the speakerMap active at generation time.
export function buildTranscriptText(segments, speakerMap = {}) {
  return segments
    .map((seg) => {
      if (seg.speakerLabel === 'PENDING') {
        return `${formatTimestamp(seg.startMs)} Unknown speaker: ${seg.text}`;
      }
      const mapped = speakerMap?.[seg.speakerLabel];
      const speakerName = mapped?.displayName || `Speaker ${seg.speakerLabel}`;
      return `${formatTimestamp(seg.startMs)} ${speakerName}: ${seg.text}`;
    })
    .join('\n');
}

// b. Plain fetch call to Groq; errors deliberately omit keys and transcript text.
export async function callGroq(messages, { jsonMode = true } = {}) {
  const { GROQ_API_KEY, GROQ_MODEL } = getEnv();

  const body = {
    model: GROQ_MODEL,
    messages,
    temperature: 0.2,
  };
  if (jsonMode) {
    body.response_format = { type: 'json_object' };
  }

  const res = await fetch(GROQ_CHAT_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${GROQ_API_KEY}`,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    throw new Error(`Groq returned ${res.status}`);
  }

  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content || typeof content !== 'string') {
    throw new Error('Groq returned an empty response');
  }

  return content;
}

function parseAndValidateMom(rawText) {
  const parsed = JSON.parse(rawText);
  return llmMomSchema.parse(parsed);
}

// c. Ask Groq for structured MoM JSON and retry once if parsing/Zod validation fails.
export async function getMomFromLLM(transcriptText, peopleNames) {
  const peopleListText = peopleNames.length > 0 ? peopleNames.join(', ') : 'None';

  const systemPrompt = [
    'You generate Minutes of Meeting (MoM) strictly as a JSON object.',
    'Required JSON shape:',
    '{',
    '  "summary": string,',
    '  "keyDiscussionPoints": string[],',
    '  "decisions": string[],',
    '  "actionItems": [{ "task": string, "owner": string | null, "dueDate": string | null }]',
    '}',
    'Rules:',
    '- Use ONLY information explicitly present in the transcript. Never invent facts, decisions, or deadlines.',
    `- Each action item's "owner" MUST be an exact name from this people list (${peopleListText}) or null if unassigned/unclear.`,
    '- Set "dueDate" ONLY if a date or deadline was actually mentioned in the transcript; otherwise null.',
    '- Reply with valid JSON only.',
  ].join('\n');

  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: `Meeting transcript:\n${transcriptText}` },
  ];

  const firstRaw = await callGroq(messages, { jsonMode: true });
  try {
    return parseAndValidateMom(firstRaw);
  } catch (validationErr) {
    // Retry once with the parse/validation error so the model can correct its JSON shape.
    const retryMessages = [
      ...messages,
      { role: 'assistant', content: firstRaw },
      {
        role: 'user',
        content: `Your previous JSON failed validation: ${validationErr.message}. Fix it and reply with valid JSON only.`,
      },
    ];
    const retryRaw = await callGroq(retryMessages, { jsonMode: true });
    return parseAndValidateMom(retryRaw);
  }
}

// d. Summarize oversized transcripts in chunks before running the final JSON MoM pass.
export async function summarizeLongTranscript(transcriptText) {
  const { MAX_TRANSCRIPT_CHARS } = getEnv();
  const lines = transcriptText.split('\n');
  const chunks = [];
  let current = '';

  for (const line of lines) {
    if (current && current.length + line.length + 1 > MAX_TRANSCRIPT_CHARS) {
      chunks.push(current);
      current = line;
    } else if (!current && line.length > MAX_TRANSCRIPT_CHARS) {
      // Handle a single unusually long line by slicing it directly.
      for (let i = 0; i < line.length; i += MAX_TRANSCRIPT_CHARS) {
        chunks.push(line.slice(i, i + MAX_TRANSCRIPT_CHARS));
      }
      current = '';
    } else {
      current = current ? `${current}\n${line}` : line;
    }
  }
  if (current) chunks.push(current);

  const chunkNotes = [];
  for (const chunk of chunks) {
    const notes = await callGroq(
      [
        {
          role: 'system',
          content:
            'Summarize this meeting transcript chunk as concise plain-text notes. Preserve speaker names, discussion points, decisions, action items, and mentioned deadlines.',
        },
        { role: 'user', content: chunk },
      ],
      { jsonMode: false }
    );
    chunkNotes.push(notes.trim());
  }

  return chunkNotes.join('\n\n');
}

// e. Match LLM owner strings to actual meeting members so action-item permissions use user IDs.
export function linkOwners(actionItems, people) {
  return actionItems.map((item) => {
    let matched = null;
    if (item.owner) {
      const normalized = item.owner.trim().toLowerCase();
      matched = people.find((p) => p.name.trim().toLowerCase() === normalized) || null;
    }

    return {
      task: item.task,
      owner: matched ? matched.name : item.owner || 'Unassigned',
      ownerUserId: matched ? matched._id : null,
      dueDate: item.dueDate ?? null,
    };
  });
}

function toSafeFailureReason(err) {
  if (/^Groq returned \d+$/.test(err?.message || '')) {
    return err.message;
  }
  if (
    err?.name === 'ZodError' ||
    err instanceof SyntaxError ||
    (err?.message || '').toLowerCase().includes('json')
  ) {
    return 'AI returned invalid MoM JSON after retry';
  }
  return 'Failed to generate Minutes of Meeting';
}

// f. Full MoM pipeline; never throws so background/socket callers always transition cleanly.
export async function generateMom(meetingId) {
  try {
    const meeting = await Meeting.findById(meetingId)
      .populate('organizer', 'name')
      .populate('participants', 'name');
    if (!meeting) return null;

    const existingMom = await MoM.findOne({ meetingId: meeting._id });
    if (existingMom?.isFinalized) {
      return changeStatus(meeting._id, 'Generating MoM', 'Completed', { failureReason: null });
    }

    const segments = await TranscriptSegment.find({ meetingId: meeting._id }).sort({
      turnOrder: 1,
    });
    const people = [meeting.organizer, ...(meeting.participants || [])].filter(Boolean);
    const peopleNames = people.map((p) => p.name);

    const transcriptText = buildTranscriptText(segments, meeting.speakerMap || {});
    const { MAX_TRANSCRIPT_CHARS } = getEnv();

    const sourceForMom =
      transcriptText.length > MAX_TRANSCRIPT_CHARS
        ? await summarizeLongTranscript(transcriptText)
        : transcriptText;

    const llmMom = await getMomFromLLM(sourceForMom, peopleNames);
    const linkedItems = linkOwners(llmMom.actionItems, people);

    await MoM.findOneAndUpdate(
      { meetingId: meeting._id, isFinalized: { $ne: true } },
      {
        $set: {
          summary: llmMom.summary,
          keyDiscussionPoints: llmMom.keyDiscussionPoints,
          decisions: llmMom.decisions,
          actionItems: linkedItems,
        },
      },
      { upsert: true, new: true }
    );

    return await changeStatus(meeting._id, 'Generating MoM', 'Completed', {
      failureReason: null,
    });
  } catch (err) {
    return changeStatus(meetingId, 'Generating MoM', 'Failed', {
      failureReason: toSafeFailureReason(err),
    });
  }
}
