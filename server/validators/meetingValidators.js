import { z } from 'zod';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

export const createMeetingSchema = z.object({
  title: z.string().trim().min(2, 'Title must be at least 2 characters').max(150),
  scheduledAt: z.coerce
    .date()
    .refine((date) => !Number.isNaN(date.getTime()), 'Valid scheduledAt date is required'),
  agenda: z.string().trim().max(2000).optional().default(''),
  organizerId: z.string().regex(objectIdRegex, 'Invalid organizerId').optional(),
  participants: z
    .array(z.string().regex(objectIdRegex, 'Invalid participant ID'))
    .default([]),
});

export const updateSpeakerSchema = z.object({
  speakerKey: z.string().trim().min(1, 'speakerKey is required').max(20),
  userId: z.string().regex(objectIdRegex, 'Invalid userId'),
  displayName: z.string().trim().min(1).max(100).optional(),
});
