/**
 * Values and limits of the `applications` table, shared by the model, the
 * DTOs and the service. They mirror the CHECK constraints and column sizes of
 * migration 20261203000000-create-applications: change both together.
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

/** Maximum lengths in UTF-16 code units, the unit NVARCHAR counts. */
export const COMPANY_MAX_LENGTH = 200;
export const ROLE_MAX_LENGTH = 200;
export const CONTACT_NAME_MAX_LENGTH = 200;
export const CONTACT_URL_MAX_LENGTH = 2048;
export const NOTES_MAX_LENGTH = 10_000;

/**
 * DECIMAL(12, 2), non-negative: up to 10 integer digits without leading
 * zeros and up to 2 decimals, so 0 to 9 999 999 999.99.
 */
export const SALARY_EXPECTATION_PATTERN = /^(0|[1-9]\d{0,9})(\.\d{1,2})?$/;

/** ISO 4217 alphabetic code: three uppercase letters. */
export const SALARY_CURRENCY_PATTERN = /^[A-Z]{3}$/;

export const EMPTY_UPDATE_MESSAGE =
  'At least one field must be provided to update an application';
export const SALARY_CURRENCY_REQUIRED_MESSAGE =
  'salaryCurrency is required when salaryExpectation is set';
export const applicationNotFoundMessage = (id: number): string =>
  `Application ${id} not found`;
