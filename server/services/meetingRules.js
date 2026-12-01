import { Meeting } from '../models/Meeting.js';

function toIdString(value) {
  if (!value) return null;
  return (value._id || value).toString();
}

/**
 * Shared membership rule used by both REST middleware and Socket.IO room joins.
 */
export function canAccessMeeting(user, meeting) {
  if (!user || !meeting) return false;
  if (user.role === 'admin') return true;

  const userId = toIdString(user);
  if (toIdString(meeting.organizer) === userId) return true;

  return (meeting.participants || []).some((participant) => toIdString(participant) === userId);
}

export function isMeetingOrganizer(user, meeting) {
  if (!user || !meeting) return false;
  return toIdString(meeting.organizer) === toIdString(user);
}

/**
 * Atomically transitions a meeting from one expected status to another.
 * Returns null if the meeting was not in `from`, preventing double start/end races.
 */
export async function changeStatus(meetingId, from, to, extra = {}) {
  return Meeting.findOneAndUpdate(
    { _id: meetingId, status: from },
    { $set: { status: to, ...extra } },
    { new: true }
  );
}

/**
 * Marks any meeting left in Live or Generating MoM after a server restart/crash as Failed.
 * Existing transcript segments are preserved so MoM can still be generated later.
 */
export async function recoverInterruptedMeetings() {
  const result = await Meeting.updateMany(
    { status: { $in: ['Live', 'Generating MoM'] } },
    {
      $set: {
        status: 'Failed',
        failureReason: 'Server restarted during meeting',
      },
    }
  );
  return result.modifiedCount || 0;
}
