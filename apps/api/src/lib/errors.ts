import type { Conflict } from './conflicts.js';

export class HttpError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new HttpError(404, 'NOT_FOUND', `${what} not found`);
export const badRequest = (message: string) => new HttpError(400, 'BAD_REQUEST', message);
export const forbidden = (message = 'You do not have permission to do this') =>
  new HttpError(403, 'FORBIDDEN', message);

/** Raised when a change would create schedule conflicts and no override was given. */
export class ScheduleConflictError extends HttpError {
  constructor(public conflicts: Conflict[]) {
    super(409, 'SCHEDULE_CONFLICT', 'This change overlaps the existing schedule. Send it again with an override reason to save anyway.');
  }
}
