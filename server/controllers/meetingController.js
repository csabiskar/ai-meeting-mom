import { Meeting } from '../models/Meeting.js';
import { User } from '../models/User.js';
import { TranscriptSegment } from '../models/TranscriptSegment.js';
import { MoM } from '../models/MoM.js';
import { endSession } from '../services/sttService.js';
import { notifyMeetingDeleted } from '../sockets/meetingSocket.js';

export async function createMeeting(req, res, next) {
  try {
    const { title, scheduledAt, agenda, organizerId, participants } = req.body;
    const callerId = req.user._id.toString();

    let resolvedOrganizerId = callerId;
    if (req.user.role === 'organizer') {
      if (organizerId && organizerId !== callerId) {
        return res.status(400).json({ message: 'Organizers can only schedule their own meetings' });
      }
    } else if (req.user.role === 'admin') {
      if (!organizerId) {
        return res.status(400).json({ message: 'organizerId is required when an admin schedules a meeting' });
      }
      const organizerUser = await User.findOne({ _id: organizerId, role: 'organizer' }).select('_id');
      if (!organizerUser) {
        return res.status(400).json({ message: 'organizerId must belong to an existing organizer' });
      }
      resolvedOrganizerId = organizerUser._id.toString();
    }

    const uniqueParticipantIds = [...new Set(participants)];

    if (uniqueParticipantIds.includes(resolvedOrganizerId)) {
      return res.status(400).json({ message: 'Organizer cannot be listed as a participant' });
    }

    if (uniqueParticipantIds.length > 0) {
      const validParticipants = await User.find({
        _id: { $in: uniqueParticipantIds },
        role: 'participant',
      }).select('_id');

      if (validParticipants.length !== uniqueParticipantIds.length) {
        return res.status(400).json({
          message: 'All participants must be existing users with the participant role',
        });
      }
    }

    const meeting = await Meeting.create({
      title,
      scheduledAt,
      agenda,
      organizer: resolvedOrganizerId,
      participants: uniqueParticipantIds,
      status: 'Scheduled',
    });

    await meeting.populate([
      { path: 'organizer', select: 'name' },
      { path: 'participants', select: 'name' },
    ]);

    return res.status(201).json({ meeting });
  } catch (err) {
    return next(err);
  }
}

export async function listMeetings(req, res, next) {
  try {
    let filter = {};
    if (req.user.role === 'organizer') {
      filter = { organizer: req.user._id };
    } else if (req.user.role === 'participant') {
      filter = { participants: req.user._id };
    }

    const meetings = await Meeting.find(filter)
      .populate('organizer', 'name')
      .populate('participants', 'name')
      .sort({ createdAt: -1 });

    return res.status(200).json({ meetings });
  } catch (err) {
    return next(err);
  }
}

export function getMeeting(req, res) {
  return res.status(200).json({ meeting: req.meeting });
}

export async function getTranscript(req, res, next) {
  try {
    const segments = await TranscriptSegment.find({ meetingId: req.meeting._id }).sort({
      turnOrder: 1,
    });
    return res.status(200).json({ segments });
  } catch (err) {
    return next(err);
  }
}

export async function deleteMeeting(req, res, next) {
  try {
    const meetingId = req.meeting._id.toString();

    await endSession(meetingId);
    await TranscriptSegment.deleteMany({ meetingId: req.meeting._id });
    await MoM.deleteMany({ meetingId: req.meeting._id });
    await req.meeting.deleteOne();
    notifyMeetingDeleted(meetingId);

    return res.status(200).json({ message: 'Meeting deleted' });
  } catch (err) {
    return next(err);
  }
}

export async function updateSpeakers(req, res, next) {
  try {
    const { speakerKey, userId, displayName } = req.body;
    const allowedMembers = [req.meeting.organizer, ...(req.meeting.participants || [])];

    const matchedMember = allowedMembers.find(
      (member) => member && member._id.toString() === userId
    );

    if (!matchedMember) {
      return res.status(400).json({
        message: 'Speaker userId must belong to the organizer or an invited participant',
      });
    }

    req.meeting.speakerMap = {
      ...(req.meeting.speakerMap || {}),
      [speakerKey]: {
        userId: matchedMember._id,
        displayName: displayName || matchedMember.name,
      },
    };
    req.meeting.markModified('speakerMap');
    await req.meeting.save();

    return res.status(200).json({ meeting: req.meeting });
  } catch (err) {
    return next(err);
  }
}
