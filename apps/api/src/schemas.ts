import { z } from 'zod';
import { isValidDate, isValidDateTime } from './lib/dates.js';

export const dateStr = z
  .string()
  .refine(isValidDate, 'Expected a date as YYYY-MM-DD')
  .meta({ example: '2026-12-20' });

export const dateTimeStr = z
  .string()
  .refine(isValidDateTime, 'Expected a local date-time as YYYY-MM-DDTHH:mm')
  .meta({ example: '2026-12-20T14:00' });

/** Optional text: undefined = leave unchanged, '' or null = clear. */
export const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v === undefined ? undefined : v || null));

export const idParam = z.object({ id: z.uuid() });

export const tourStatusEnum = z.enum(['draft', 'planning', 'confirmed', 'completed', 'cancelled']);
export const planItemKindEnum = z.enum(['stay', 'activity', 'transfer', 'meal', 'other']);
export const resourceTypeEnum = z.enum(['guide', 'driver', 'vehicle', 'other']);

export const overrideSchema = z
  .object({ reason: z.string().trim().min(3, 'Give a short reason for the override').max(500) })
  .optional()
  .describe('Save even though the change overlaps the schedule. Required after a 409 SCHEDULE_CONFLICT.');

export const conflictSchema = z.object({
  code: z.enum(['TOUR_OVERLAP', 'STAY_OVERLAP', 'ITEM_OVERLAP', 'OUTSIDE_TOUR_DATES', 'RESOURCE_DOUBLE_BOOKED']),
  message: z.string(),
  tourId: z.string(),
  itemId: z.string().optional(),
  assignmentId: z.string().optional(),
  relatedTourId: z.string().optional(),
  relatedItemId: z.string().optional(),
  resourceId: z.string().optional(),
});

export const tourSchema = z.object({
  id: z.string(),
  reference: z.string(),
  clientName: z.string(),
  pax: z.number().int(),
  startDate: z.string(),
  endDate: z.string(),
  status: tourStatusEnum,
  contactPhone: z.string().nullable(),
  contactEmail: z.string().nullable(),
  notes: z.string().nullable(),
  createdBy: z.string().nullable(),
  updatedBy: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const itemSchema = z.object({
  id: z.string(),
  tourId: z.string(),
  kind: planItemKindEnum,
  title: z.string(),
  location: z.string().nullable(),
  startsAt: z.string(),
  endsAt: z.string(),
  confirmationRef: z.string().nullable(),
  notes: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const assignmentSchema = z.object({
  id: z.string(),
  tourId: z.string(),
  resourceId: z.string(),
  resourceName: z.string(),
  resourceType: resourceTypeEnum,
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  notes: z.string().nullable(),
});

export const errorSchema = z.object({
  error: z.string(),
  message: z.string(),
  conflicts: z.array(conflictSchema).optional(),
  details: z.unknown().optional(),
});
