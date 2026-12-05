/**
 * The subset of an application that the lab handles. The allowed values are
 * copied from the NestJS API on purpose: the lab shares no code with it.
 */
export const APPLICATION_SOURCES = ['linkedin', 'getonboard', 'other'] as const;
export type ApplicationSource = (typeof APPLICATION_SOURCES)[number];

export const APPLICATION_STATUSES = [
  'applied',
  'screening',
  'interview',
  'offer',
  'rejected',
  'withdrawn',
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

/** A validated POST body, with `status` already defaulted. */
export interface NewApplication {
  company: string;
  role: string;
  source: ApplicationSource;
  status: ApplicationStatus;
  /** Calendar date, 'YYYY-MM-DD'. */
  appliedAt: string;
}

export interface Application extends NewApplication {
  id: number;
  /** ISO 8601 timestamps from the Node.js clock. */
  createdAt: string;
  updatedAt: string;
}

export const applicationNotFoundMessage = (id: number): string =>
  `Application ${id} not found`;
