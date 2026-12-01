import { z } from 'zod';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

export const llmMomSchema = z.object({
  summary: z.string().trim().min(1, 'Summary is required'),
  keyDiscussionPoints: z.array(z.string().trim().min(1)),
  decisions: z.array(z.string().trim().min(1)),
  actionItems: z.array(
    z.object({
      task: z.string().trim().min(1, 'Action item task is required'),
      owner: z
        .string()
        .trim()
        .nullable()
        .transform((v) => v || null),
      dueDate: z
        .string()
        .trim()
        .nullable()
        .optional()
        .transform((v) => v || null),
    })
  ),
});

// Intentionally omits completed, completedAt, and isFinalized so clients cannot tamper with them.
export const editMomSchema = z.object({
  summary: z.string().trim().min(1, 'Summary is required'),
  keyDiscussionPoints: z.array(z.string().trim().min(1)).default([]),
  decisions: z.array(z.string().trim().min(1)).default([]),
  actionItems: z
    .array(
      z.object({
        _id: z.string().regex(objectIdRegex, 'Invalid action item ID').optional(),
        task: z.string().trim().min(1, 'Action item task is required'),
        ownerUserId: z.string().regex(objectIdRegex, 'Invalid ownerUserId').nullable(),
        dueDate: z
          .string()
          .trim()
          .nullable()
          .optional()
          .transform((v) => v || null),
      })
    )
    .default([]),
});

export const completeItemSchema = z.object({
  completed: z.boolean(),
});
