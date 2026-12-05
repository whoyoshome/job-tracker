import { HttpError } from '../http-error';
import {
  APPLICATION_SOURCES,
  APPLICATION_STATUSES,
  type ApplicationStatus,
  type NewApplication,
} from './application';

/**
 * Hand-written validation: Express has no ValidationPipe. Each function either
 * returns typed values or throws HttpError(400) with one message per problem,
 * the same shape class-validator produces in the NestJS API (the texts
 * differ).
 */

/** Largest value of the API's INT IDENTITY column. */
const MAX_ID = 2_147_483_647;
/** Canonical positive integer: no sign, no leading zeros, up to 10 digits. */
const CANONICAL_ID = /^[1-9]\d{0,9}$/;
const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const CREATE_FIELDS = new Set([
  'company',
  'role',
  'source',
  'status',
  'appliedAt',
]);
const LIST_QUERY_FIELDS = new Set(['status']);

export function parseId(raw: string): number {
  const id = CANONICAL_ID.test(raw) ? Number(raw) : Number.NaN;
  if (!(id <= MAX_ID)) {
    throw new HttpError(400, [`id must be an integer from 1 to ${MAX_ID}`]);
  }
  return id;
}

export function validateCreate(body: unknown): NewApplication {
  if (!isJsonObject(body)) {
    throw new HttpError(400, ['request body must be a JSON object']);
  }

  const messages = unknownProperties(body, CREATE_FIELDS);
  const company = nonEmptyText(body.company, 'company', messages);
  const role = nonEmptyText(body.role, 'role', messages);
  const source = oneOf(body.source, APPLICATION_SOURCES, 'source', messages);
  const status =
    body.status === undefined
      ? 'applied'
      : oneOf(body.status, APPLICATION_STATUSES, 'status', messages);
  const appliedAt = calendarDate(body.appliedAt, 'appliedAt', messages);

  if (
    messages.length > 0 ||
    company === undefined ||
    role === undefined ||
    source === undefined ||
    status === undefined ||
    appliedAt === undefined
  ) {
    throw new HttpError(400, messages);
  }
  return { company, role, source, status, appliedAt };
}

/**
 * `req.query` with Express 5's default 'simple' query parser: each value is a
 * string, or an array of strings when the parameter is repeated.
 */
export function parseListQuery(
  query: Record<string, unknown>,
): ApplicationStatus | undefined {
  const messages = unknownProperties(query, LIST_QUERY_FIELDS);
  const status =
    query.status === undefined
      ? undefined
      : oneOf(query.status, APPLICATION_STATUSES, 'status', messages);
  if (messages.length > 0) {
    throw new HttpError(400, messages);
  }
  return status;
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function unknownProperties(
  object: Record<string, unknown>,
  allowed: ReadonlySet<string>,
): string[] {
  return Object.keys(object)
    .filter((key) => !allowed.has(key))
    .map((key) => `property ${key} should not exist`);
}

/** Trims the value, like the API's trimString transform. */
function nonEmptyText(
  value: unknown,
  field: string,
  messages: string[],
): string | undefined {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text === '') {
    messages.push(`${field} must be a non-empty string`);
    return undefined;
  }
  return text;
}

function oneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
  field: string,
  messages: string[],
): T | undefined {
  const match = allowed.find((option) => option === value);
  if (match === undefined) {
    messages.push(`${field} must be one of: ${allowed.join(', ')}`);
  }
  return match;
}

/** 'YYYY-MM-DD' naming a real day; no range limit, unlike the API. */
function calendarDate(
  value: unknown,
  field: string,
  messages: string[],
): string | undefined {
  const parts = typeof value === 'string' ? CALENDAR_DATE.exec(value) : null;
  if (parts !== null && typeof value === 'string') {
    const year = Number(parts[1]);
    const month = Number(parts[2]);
    const day = Number(parts[3]);
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    const daysInMonth = month === 2 && leap ? 29 : DAYS_IN_MONTH[month - 1];
    if (daysInMonth !== undefined && day >= 1 && day <= daysInMonth) {
      return value;
    }
  }
  messages.push(`${field} must be a real calendar date in YYYY-MM-DD format`);
  return undefined;
}
