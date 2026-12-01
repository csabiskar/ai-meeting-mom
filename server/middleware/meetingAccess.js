import { Meeting } from '../models/Meeting.js';
import { canAccessMeeting, isMeetingOrganizer } from '../services/meetingRules.js';

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

export async function loadMeeting(req, res, next) {
  try {
    const { id } = req.params;
    if (typeof id !== 'string' || !OBJECT_ID_REGEX.test(id)) {
      return res.status(400).json({ message: 'Invalid meeting id' });
    }

    const meeting = await Meeting.findById(id)
      .populate('organizer', 'name')
      .populate('participants', 'name');

    if (!meeting) {
      return res.status(404).json({ message: 'Meeting not found' });
    }

    req.meeting = meeting;
    return next();
  } catch (err) {
    return next(err);
  }
}

export function requireMeetingAccess(req, res, next) {
  if (!canAccessMeeting(req.user, req.meeting)) {
    return res.status(403).json({ message: 'Forbidden: you do not have access to this meeting' });
  }
  return next();
}

export function requireMeetingOrganizer(req, res, next) {
  if (!isMeetingOrganizer(req.user, req.meeting)) {
    return res.status(403).json({
      message: 'Forbidden: only the meeting organizer can perform this action',
    });
  }
  return next();
}
