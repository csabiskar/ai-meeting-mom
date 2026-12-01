import { Server } from 'socket.io';
import { z } from 'zod';
import { getEnv } from '../config/env.js';
import { getUserFromToken } from '../middleware/auth.js';
import { Meeting } from '../models/Meeting.js';
import { TranscriptSegment } from '../models/TranscriptSegment.js';
import { MoM } from '../models/MoM.js';
import {
  canAccessMeeting,
  isMeetingOrganizer,
  changeStatus,
} from '../services/meetingRules.js';
import {
  startSession,
  endSession,
  sendAudio,
  hasActiveSession,
  isSessionOrganizer,
} from '../services/sttService.js';
import { generateMom } from '../services/momService.js';

let ioInstance = null;
// Grace timers for live meetings whose organizer disconnected, keyed by meetingId string.
const organizerGraceTimers = new Map();

const MAX_AUDIO_CHUNK_BYTES = 64 * 1024;
const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

const socketMeetingIdSchema = z.string().regex(OBJECT_ID_REGEX, 'Invalid meeting id');
const socketMapSpeakerSchema = z.object({
  meetingId: socketMeetingIdSchema,
  speakerLabel: z.string().trim().min(1, 'speakerLabel is required').max(20),
  userId: z.string().regex(OBJECT_ID_REGEX, 'Invalid userId'),
  displayName: z.string().trim().min(1).max(100).optional(),
});

function toAudioBuffer(audio) {
  if (Buffer.isBuffer(audio)) return audio;
  if (audio instanceof ArrayBuffer) return Buffer.from(audio);
  if (ArrayBuffer.isView(audio)) {
    return Buffer.from(audio.buffer, audio.byteOffset, audio.byteLength);
  }
  return null;
}

function roomName(meetingId) {
  return `meeting:${meetingId}`;
}

export function emitMeetingStatus(meetingId, payload) {
  if (!ioInstance) return;
  ioInstance.to(roomName(meetingId.toString())).emit('meeting:status', payload);
}

export function emitMomFinalized(meetingId, finalizedAt) {
  if (!ioInstance) return;
  ioInstance.to(roomName(meetingId.toString())).emit('mom:finalized', {
    meetingId: meetingId.toString(),
    finalizedAt,
  });
}

async function loadPopulatedMeeting(meetingId) {
  if (typeof meetingId !== 'string' || !OBJECT_ID_REGEX.test(meetingId)) {
    return { error: { code: 'INVALID_ID', message: 'Invalid meeting id' } };
  }
  const meeting = await Meeting.findById(meetingId)
    .populate('organizer', 'name')
    .populate('participants', 'name');

  if (!meeting) {
    return { error: { code: 'NOT_FOUND', message: 'Meeting not found' } };
  }
  return { meeting };
}

function clearOrganizerGraceTimer(meetingId) {
  const key = meetingId.toString();
  const timer = organizerGraceTimers.get(key);
  if (timer) {
    clearTimeout(timer);
    organizerGraceTimers.delete(key);
    return true;
  }
  return false;
}

async function finishLiveMeeting(meetingId) {
  const key = meetingId.toString();
  clearOrganizerGraceTimer(key);

  const endedAt = new Date();
  const generating = await changeStatus(key, 'Live', 'Generating MoM', { endedAt });
  if (!generating) {
    return null;
  }

  emitMeetingStatus(key, { status: 'Generating MoM', endedAt });

  await endSession(key);

  const segmentCount = await TranscriptSegment.countDocuments({ meetingId: key });
  if (segmentCount === 0) {
    const completed = await changeStatus(key, 'Generating MoM', 'Completed', {
      noSpeechDetected: true,
      failureReason: null,
    });
    if (completed) {
      emitMeetingStatus(key, {
        status: completed.status,
        endedAt: completed.endedAt,
        noSpeechDetected: true,
      });
    }
    return completed;
  }

  // Generate MoM and emit status only; MoM content stays gated behind GET /mom.
  const finalMeeting = await generateMom(key);
  if (finalMeeting) {
    emitMeetingStatus(key, {
      status: finalMeeting.status,
      endedAt: finalMeeting.endedAt,
      noSpeechDetected: false,
      failureReason: finalMeeting.failureReason || null,
    });
  }

  return finalMeeting;
}

/**
 * Called by Admin DELETE /api/meetings/:id to notify connected clients and leave the room.
 */
export function notifyMeetingDeleted(meetingId) {
  const key = meetingId.toString();
  clearOrganizerGraceTimer(key);
  if (!ioInstance) return;

  const room = roomName(key);
  ioInstance.to(room).emit('meeting:status', { status: 'Deleted' });
  ioInstance.in(room).socketsLeave(room);
}

export function setupMeetingSocket(httpServer, env) {
  const io = new Server(httpServer, {
    cors: {
      origin: env.CLIENT_ORIGIN,
      credentials: true,
    },
  });
  ioInstance = io;

  httpServer.on('close', () => {
    for (const timer of organizerGraceTimers.values()) {
      clearTimeout(timer);
    }
    organizerGraceTimers.clear();
  });

  // Handshake auth shares the exact same JWT + DB lookup used by HTTP routes.
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      const user = await getUserFromToken(token);
      if (!user) {
        return next(new Error('Unauthorized'));
      }
      socket.user = user;
      return next();
    } catch {
      return next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    socket.forbiddenAudioMeetings = new Set();

    socket.on('audio:chunk', ({ meetingId, audio } = {}) => {
      try {
        if (typeof meetingId !== 'string' || !OBJECT_ID_REGEX.test(meetingId)) return;
        if (!hasActiveSession(meetingId)) return;

        if (!isSessionOrganizer(meetingId, socket.user._id)) {
          if (!socket.forbiddenAudioMeetings.has(meetingId)) {
            socket.forbiddenAudioMeetings.add(meetingId);
            socket.emit('meeting:error', {
              code: 'FORBIDDEN',
              message: 'Only the meeting organizer can stream audio',
            });
          }
          return;
        }

        const chunk = toAudioBuffer(audio);
        if (!chunk || chunk.length === 0 || chunk.length > MAX_AUDIO_CHUNK_BYTES) return;

        sendAudio(meetingId, chunk, socket.user._id);
      } catch {
        // Never crash the socket server on malformed audio payloads.
      }
    });

    socket.on('meeting:join', async ({ meetingId } = {}) => {
      try {
        const { meeting, error } = await loadPopulatedMeeting(meetingId);
        if (error) {
          return socket.emit('meeting:error', error);
        }

        // Re-check membership in the DB on every join/reconnect.
        if (!canAccessMeeting(socket.user, meeting)) {
          return socket.emit('meeting:error', {
            code: 'FORBIDDEN',
            message: 'You do not have access to this meeting',
          });
        }

        const room = roomName(meeting._id);
        await socket.join(room);

        if (isMeetingOrganizer(socket.user, meeting)) {
          const cleared = clearOrganizerGraceTimer(meeting._id);
          if (cleared) {
            io.to(room).emit('meeting:notice', { message: '' });
          }
        }

        const segments = await TranscriptSegment.find({ meetingId: meeting._id }).sort({
          turnOrder: 1,
        });
        const momFinalized = Boolean(
          await MoM.exists({ meetingId: meeting._id, isFinalized: true })
        );

        return socket.emit('meeting:state', {
          status: meeting.status,
          speakerMap: meeting.speakerMap || {},
          segments,
          noSpeechDetected: meeting.noSpeechDetected,
          failureReason: meeting.failureReason,
          momFinalized,
        });
      } catch (err) {
        return socket.emit('meeting:error', {
          code: 'SERVER_ERROR',
          message: err.message || 'Failed to join meeting',
        });
      }
    });

    socket.on('meeting:leave', async ({ meetingId } = {}) => {
      try {
        if (typeof meetingId !== 'string' || !OBJECT_ID_REGEX.test(meetingId)) return;
        await socket.leave(roomName(meetingId));
      } catch (err) {
        socket.emit('meeting:error', {
          code: 'SERVER_ERROR',
          message: err.message || 'Failed to leave meeting',
        });
      }
    });

    socket.on('meeting:start', async ({ meetingId } = {}) => {
      try {
        const { meeting, error } = await loadPopulatedMeeting(meetingId);
        if (error) {
          return socket.emit('meeting:error', error);
        }
        if (!isMeetingOrganizer(socket.user, meeting)) {
          return socket.emit('meeting:error', {
            code: 'FORBIDDEN',
            message: 'Only the meeting organizer can start the meeting',
          });
        }

        const started = await changeStatus(meeting._id, 'Scheduled', 'Live', {
          startedAt: new Date(),
        });
        if (!started) {
          return socket.emit('meeting:error', {
            code: 'INVALID_STATE',
            message: 'Meeting cannot be started from its current status',
          });
        }

        const room = roomName(meeting._id);

        await startSession(
          meeting._id,
          meeting.organizer._id,
          (meeting.participants || []).length,
          {
            onPartial: (partial) => {
              io.to(room).emit('transcript:partial', partial);
            },
            onFinal: async (turn) => {
              const saved = await TranscriptSegment.findOneAndUpdate(
                { meetingId: meeting._id, turnOrder: turn.turnOrder },
                {
                  $set: {
                    speakerLabel: turn.speakerLabel,
                    text: turn.text,
                    startMs: turn.startMs ?? null,
                    endMs: turn.endMs ?? null,
                  },
                },
                { upsert: true, new: true }
              );
              io.to(room).emit('transcript:final', saved);
            },
            onError: (err) => {
              io.to(room).emit('stt:error', {
                message: err.message || 'Transcription stream error',
                recoverable: Boolean(err.recoverable),
              });
            },
          }
        );

        io.to(room).emit('meeting:status', {
          status: started.status,
          startedAt: started.startedAt,
        });
      } catch (err) {
        socket.emit('meeting:error', {
          code: 'SERVER_ERROR',
          message: err.message || 'Failed to start meeting',
        });
      }
    });

    socket.on('meeting:map-speaker', async (payload = {}) => {
      try {
        const parsed = socketMapSpeakerSchema.safeParse(payload);
        if (!parsed.success) {
          return socket.emit('meeting:error', {
            code: 'VALIDATION_ERROR',
            message: parsed.error.issues[0]?.message || 'Invalid speaker mapping payload',
          });
        }

        const { meetingId, speakerLabel, userId, displayName } = parsed.data;
        const { meeting, error } = await loadPopulatedMeeting(meetingId);
        if (error) {
          return socket.emit('meeting:error', error);
        }
        if (!isMeetingOrganizer(socket.user, meeting)) {
          return socket.emit('meeting:error', {
            code: 'FORBIDDEN',
            message: 'Only the meeting organizer can map speakers',
          });
        }

        const allowedMembers = [meeting.organizer, ...(meeting.participants || [])];
        const matchedMember = allowedMembers.find(
          (member) => member && member._id.toString() === userId
        );
        if (!matchedMember) {
          return socket.emit('meeting:error', {
            code: 'VALIDATION_ERROR',
            message: 'Speaker userId must belong to the organizer or an invited participant',
          });
        }

        meeting.speakerMap = {
          ...(meeting.speakerMap || {}),
          [speakerLabel]: {
            userId: matchedMember._id,
            displayName: displayName || matchedMember.name,
          },
        };
        meeting.markModified('speakerMap');
        await meeting.save();

        io.to(roomName(meeting._id)).emit('meeting:speakers-updated', {
          speakerMap: meeting.speakerMap,
        });
      } catch (err) {
        socket.emit('meeting:error', {
          code: 'SERVER_ERROR',
          message: err.message || 'Failed to map speaker',
        });
      }
    });

    socket.on('meeting:end', async ({ meetingId } = {}) => {
      try {
        const { meeting, error } = await loadPopulatedMeeting(meetingId);
        if (error) {
          return socket.emit('meeting:error', error);
        }
        if (!isMeetingOrganizer(socket.user, meeting)) {
          return socket.emit('meeting:error', {
            code: 'FORBIDDEN',
            message: 'Only the meeting organizer can end the meeting',
          });
        }

        const finished = await finishLiveMeeting(meeting._id);
        if (!finished) {
          return socket.emit('meeting:error', {
            code: 'INVALID_STATE',
            message: 'Meeting is not currently live',
          });
        }
      } catch (err) {
        socket.emit('meeting:error', {
          code: 'SERVER_ERROR',
          message: err.message || 'Failed to end meeting',
        });
      }
    });

    socket.on('disconnect', async () => {
      try {
        if (socket.user.role !== 'organizer') return;

        const liveMeetings = await Meeting.find({
          organizer: socket.user._id,
          status: 'Live',
        }).select('_id');

        const graceMs = getEnv().ORGANIZER_GRACE_SECONDS * 1000;

        for (const liveMeeting of liveMeetings) {
          const id = liveMeeting._id.toString();
          if (organizerGraceTimers.has(id)) continue;

          const room = roomName(id);
          const roomSockets = await io.in(room).fetchSockets();
          const organizerStillConnected = roomSockets.some(
            (s) => s.user?._id?.toString() === socket.user._id.toString()
          );
          if (organizerStillConnected) continue;

          io.to(room).emit('meeting:notice', {
            message: 'Organizer disconnected, waiting to reconnect',
          });

          const timer = setTimeout(async () => {
            organizerGraceTimers.delete(id);
            try {
              await finishLiveMeeting(id);
            } catch (err) {
              console.error('[Grace Timer Error]', err);
            }
          }, graceMs);

          organizerGraceTimers.set(id, timer);
        }
      } catch (err) {
        console.error('[Socket Disconnect Error]', err);
      }
    });
  });

  return io;
}
