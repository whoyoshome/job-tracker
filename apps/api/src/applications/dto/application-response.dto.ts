import { ApiProperty } from '@nestjs/swagger';
import {
  APPLICATION_SOURCES,
  APPLICATION_STATUSES,
  type ApplicationSource,
  type ApplicationStatus,
  SALARY_EXPECTATION_PATTERN,
} from '../application.constants';
import type { Application } from '../application.model';

/** An application as the API returns it: every key is always present. */
export class ApplicationResponseDto {
  @ApiProperty({ type: 'integer', example: 1 })
  id!: number;

  @ApiProperty({ example: 'Acme' })
  company!: string;

  @ApiProperty({ example: 'Backend Engineer' })
  role!: string;

  @ApiProperty({ enum: APPLICATION_SOURCES, example: 'linkedin' })
  source!: ApplicationSource;

  @ApiProperty({ enum: APPLICATION_STATUSES, example: 'applied' })
  status!: ApplicationStatus;

  @ApiProperty({ type: String, format: 'date', example: '2026-12-03' })
  appliedAt!: string;

  @ApiProperty({ type: String, format: 'date', nullable: true, example: null })
  followUpAt!: string | null;

  @ApiProperty({ type: String, nullable: true, example: null })
  contactName!: string | null;

  @ApiProperty({ type: String, nullable: true, example: null })
  contactUrl!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    pattern: SALARY_EXPECTATION_PATTERN.source,
    description: 'Decimal string with exactly 2 decimals',
    example: '85000.00',
  })
  salaryExpectation!: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'USD' })
  salaryCurrency!: string | null;

  @ApiProperty({ type: String, nullable: true, example: null })
  notes!: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    example: '2026-12-04T05:58:24.377Z',
  })
  createdAt!: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    example: '2026-12-04T05:58:24.377Z',
  })
  updatedAt!: string;
}

/** Body of GET /applications. */
export class ApplicationListResponseDto {
  @ApiProperty({ type: ApplicationResponseDto, isArray: true })
  items!: ApplicationResponseDto[];
}

/**
 * Maps a model instance to the response. The only place that formats the
 * amount: the driver returns DECIMAL(12, 2) as a number, sent back as a
 * string with exactly 2 decimals; null stays null.
 */
export function toApplicationResponse(
  application: Application,
): ApplicationResponseDto {
  const { salaryExpectation } = application;
  return {
    id: application.id,
    company: application.company,
    role: application.role,
    source: application.source,
    status: application.status,
    appliedAt: application.appliedAt,
    followUpAt: application.followUpAt ?? null,
    contactName: application.contactName ?? null,
    contactUrl: application.contactUrl ?? null,
    salaryExpectation:
      salaryExpectation === null || salaryExpectation === undefined
        ? null
        : salaryExpectation.toFixed(2),
    salaryCurrency: application.salaryCurrency ?? null,
    notes: application.notes ?? null,
    createdAt: application.createdAt.toISOString(),
    updatedAt: application.updatedAt.toISOString(),
  };
}
