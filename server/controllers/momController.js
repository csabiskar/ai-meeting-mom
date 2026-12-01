import { Meeting } from '../models/Meeting.js';
import { TranscriptSegment } from '../models/TranscriptSegment.js';
import { MoM } from '../models/MoM.js';
import { isMeetingOrganizer } from '../services/meetingRules.js';
import { generateMom } from '../services/momService.js';
import { emitMeetingStatus, emitMomFinalized } from '../sockets/meetingSocket.js';

export async function getMom(req, res, next) {
  try {
    const mom = await MoM.findOne({ meetingId: req.meeting._id });
    if (!mom) {
      return res.status(404).json({ message: 'Minutes of Meeting not found' });
    }

    const canSeeDraft =
      req.user.role === 'admin' || isMeetingOrganizer(req.user, req.meeting);
    if (!canSeeDraft && !mom.isFinalized) {
      return res.status(403).json({
        message: 'Minutes of Meeting will be available once finalized by the organizer',
      });
    }

    return res.status(200).json({ mom });
  } catch (err) {
    return next(err);
  }
}

export async function regenerateMom(req, res, next) {
  try {
    const existingMom = await MoM.findOne({ meetingId: req.meeting._id });
    if (existingMom?.isFinalized) {
      return res.status(409).json({ message: 'Cannot regenerate a finalized MoM' });
    }

    if (req.meeting.noSpeechDetected) {
      return res.status(400).json({
        message: 'Cannot generate MoM for a meeting with no detected speech',
      });
    }

    const segmentCount = await TranscriptSegment.countDocuments({ meetingId: req.meeting._id });
    if (segmentCount === 0) {
      return res.status(400).json({
        message: 'No transcript segments available to generate MoM',
      });
    }

    if (!['Completed', 'Failed'].includes(req.meeting.status)) {
      return res.status(409).json({
        message: 'MoM generation can only run when meeting is Completed or Failed',
      });
    }

    // Atomic transition from Completed/Failed -> Generating MoM stops concurrent double-clicks.
    const started = await Meeting.findOneAndUpdate(
      { _id: req.meeting._id, status: { $in: ['Completed', 'Failed'] } },
      { $set: { status: 'Generating MoM', failureReason: null } },
      { new: true }
    );
    if (!started) {
      return res.status(409).json({ message: 'MoM generation is already in progress' });
    }

    const meetingId = req.meeting._id.toString();
    emitMeetingStatus(meetingId, { status: 'Generating MoM', failureReason: null });

    generateMom(meetingId).then((updated) => {
      if (updated) {
        emitMeetingStatus(meetingId, {
          status: updated.status,
          failureReason: updated.failureReason || null,
        });
      }
    });

    return res.status(202).json({ message: 'MoM generation started' });
  } catch (err) {
    return next(err);
  }
}

export async function updateMom(req, res, next) {
  try {
    const mom = await MoM.findOne({ meetingId: req.meeting._id });
    if (!mom) {
      return res.status(404).json({ message: 'Minutes of Meeting not found' });
    }
    if (mom.isFinalized) {
      return res.status(409).json({ message: 'Finalized MoM cannot be edited' });
    }

    const allowedMembers = [req.meeting.organizer, ...(req.meeting.participants || [])].filter(
      Boolean
    );
    const existingById = new Map(
      mom.actionItems.map((item) => [item._id.toString(), item])
    );

    const nextActionItems = [];
    for (const incoming of req.body.actionItems) {
      let matchedMember = null;
      if (incoming.ownerUserId) {
        matchedMember = allowedMembers.find(
          (m) => m._id.toString() === incoming.ownerUserId
        );
        if (!matchedMember) {
          return res.status(400).json({
            message: 'Action item owner must be the organizer or an invited participant',
          });
        }
      }

      const existing = incoming._id ? existingById.get(incoming._id) : null;
      nextActionItems.push({
        ...(existing ? { _id: existing._id } : {}),
        task: incoming.task,
        owner: matchedMember ? matchedMember.name : 'Unassigned',
        ownerUserId: matchedMember ? matchedMember._id : null,
        dueDate: incoming.dueDate ?? null,
        // Preserve completion state even if a client tries to alter it.
        completed: existing ? existing.completed : false,
        completedAt: existing ? existing.completedAt : null,
      });
    }

    mom.summary = req.body.summary;
    mom.keyDiscussionPoints = req.body.keyDiscussionPoints;
    mom.decisions = req.body.decisions;
    mom.actionItems = nextActionItems;
    await mom.save();

    return res.status(200).json({ mom });
  } catch (err) {
    return next(err);
  }
}

export async function finalizeMom(req, res, next) {
  try {
    const finalized = await MoM.findOneAndUpdate(
      { meetingId: req.meeting._id, isFinalized: false },
      { $set: { isFinalized: true, finalizedAt: new Date() } },
      { new: true }
    );

    if (!finalized) {
      const exists = await MoM.exists({ meetingId: req.meeting._id });
      if (exists) {
        return res.status(409).json({ message: 'MoM is already finalized' });
      }
      return res.status(404).json({ message: 'Minutes of Meeting not found' });
    }

    emitMomFinalized(req.meeting._id, finalized.finalizedAt);
    return res.status(200).json({ mom: finalized });
  } catch (err) {
    return next(err);
  }
}

export async function toggleActionItem(req, res, next) {
  try {
    const mom = await MoM.findOne({ meetingId: req.meeting._id });
    if (!mom) {
      return res.status(404).json({ message: 'Minutes of Meeting not found' });
    }
    if (!mom.isFinalized) {
      return res.status(403).json({
        message: 'Action items can only be updated after MoM is finalized',
      });
    }

    const item = mom.actionItems.id(req.params.itemId);
    if (!item) {
      return res.status(404).json({ message: 'Action item not found' });
    }

    if (!item.ownerUserId || item.ownerUserId.toString() !== req.user._id.toString()) {
      return res.status(403).json({
        message: 'Forbidden: only the assigned action item owner can update its status',
      });
    }

    item.completed = req.body.completed;
    item.completedAt = req.body.completed ? new Date() : null;
    await mom.save();

    return res.status(200).json({ mom });
  } catch (err) {
    return next(err);
  }
}
