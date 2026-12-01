import express from 'express';
import {
  createMeeting,
  listMeetings,
  getMeeting,
  getTranscript,
  deleteMeeting,
  updateSpeakers,
} from '../controllers/meetingController.js';
import {
  getMom,
  regenerateMom,
  updateMom,
  finalizeMom,
  toggleActionItem,
} from '../controllers/momController.js';
import { authenticate, authorizeRoles } from '../middleware/auth.js';
import {
  loadMeeting,
  requireMeetingAccess,
  requireMeetingOrganizer,
} from '../middleware/meetingAccess.js';
import { validateBody, validateObjectId } from '../middleware/validate.js';
import { createMeetingSchema, updateSpeakerSchema } from '../validators/meetingValidators.js';
import {
  editMomSchema,
  completeItemSchema,
} from '../validators/momValidators.js';

const router = express.Router();

router.use(authenticate);

router.post('/', authorizeRoles('admin', 'organizer'), validateBody(createMeetingSchema), createMeeting);
router.get('/', listMeetings);

router.get('/:id', loadMeeting, requireMeetingAccess, getMeeting);
router.get('/:id/transcript', loadMeeting, requireMeetingAccess, getTranscript);
router.delete('/:id', authorizeRoles('admin'), loadMeeting, deleteMeeting);
router.patch(
  '/:id/speakers',
  loadMeeting,
  requireMeetingOrganizer,
  validateBody(updateSpeakerSchema),
  updateSpeakers
);

router.get('/:id/mom', loadMeeting, requireMeetingAccess, getMom);
router.post('/:id/mom/generate', loadMeeting, requireMeetingOrganizer, regenerateMom);
router.put(
  '/:id/mom',
  loadMeeting,
  requireMeetingOrganizer,
  validateBody(editMomSchema),
  updateMom
);
router.post('/:id/mom/finalize', loadMeeting, requireMeetingOrganizer, finalizeMom);
router.patch(
  '/:id/mom/action-items/:itemId',
  validateObjectId('itemId'),
  loadMeeting,
  requireMeetingAccess,
  validateBody(completeItemSchema),
  toggleActionItem
);

export default router;
