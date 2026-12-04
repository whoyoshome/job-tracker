import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  ValidateIf,
} from 'class-validator';
import { MaxUtf16Length } from '../../common/max-utf16-length.decorator';
import { trimString } from '../../common/trim.transform';
import {
  APPLICATION_SOURCES,
  APPLICATION_STATUSES,
  type ApplicationSource,
  type ApplicationStatus,
  COMPANY_MAX_LENGTH,
  CONTACT_NAME_MAX_LENGTH,
  CONTACT_URL_MAX_LENGTH,
  NOTES_MAX_LENGTH,
  ROLE_MAX_LENGTH,
  SALARY_CURRENCY_PATTERN,
  SALARY_EXPECTATION_PATTERN,
} from '../application.constants';

/**
 * Calendar dates travel as 'YYYY-MM-DD' strings and are never converted to
 * Date. The regex fixes the format; IsISO8601 strict rejects impossible days
 * such as 2026-02-30. The effective range is 0100-01-01 to 9999-12-31 (D8).
 */
const CALENDAR_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const CALENDAR_DATE_DESCRIPTION =
  'Calendar date YYYY-MM-DD, from 0100-01-01 to 9999-12-31';

const utf16Limit = (max: number): string => `At most ${max} UTF-16 code units`;

/**
 * Body of POST /applications. Required fields have no initializer and no
 * default: the database DEFAULT sets `status` when it is omitted.
 */
export class CreateApplicationDto {
  @ApiProperty({
    maxLength: COMPANY_MAX_LENGTH,
    description: `Trimmed. ${utf16Limit(COMPANY_MAX_LENGTH)}`,
    example: 'Acme',
  })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxUtf16Length(COMPANY_MAX_LENGTH)
  company!: string;

  @ApiProperty({
    maxLength: ROLE_MAX_LENGTH,
    description: `Trimmed. ${utf16Limit(ROLE_MAX_LENGTH)}`,
    example: 'Backend Engineer',
  })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxUtf16Length(ROLE_MAX_LENGTH)
  role!: string;

  @ApiProperty({ enum: APPLICATION_SOURCES, example: 'linkedin' })
  @IsIn(APPLICATION_SOURCES)
  source!: ApplicationSource;

  @ApiPropertyOptional({
    enum: APPLICATION_STATUSES,
    description: "Defaults to 'applied' when omitted on create",
  })
  // Omitted passes; null is validated and rejected (the column is NOT NULL).
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @IsIn(APPLICATION_STATUSES)
  status?: ApplicationStatus;

  @ApiProperty({
    type: String,
    format: 'date',
    description: CALENDAR_DATE_DESCRIPTION,
    example: '2026-12-03',
  })
  @Matches(CALENDAR_DATE_PATTERN)
  @IsISO8601({ strict: true })
  appliedAt!: string;

  @ApiPropertyOptional({
    type: String,
    format: 'date',
    nullable: true,
    description: CALENDAR_DATE_DESCRIPTION,
    example: '2026-12-10',
  })
  @IsOptional()
  @Matches(CALENDAR_DATE_PATTERN)
  @IsISO8601({ strict: true })
  followUpAt?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: CONTACT_NAME_MAX_LENGTH,
    description: `Trimmed. ${utf16Limit(CONTACT_NAME_MAX_LENGTH)}`,
    example: 'Jane Doe',
  })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxUtf16Length(CONTACT_NAME_MAX_LENGTH)
  contactName?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: CONTACT_URL_MAX_LENGTH,
    description: `http or https URL. ${utf16Limit(CONTACT_URL_MAX_LENGTH)}`,
    example: 'https://www.linkedin.com/in/jane-doe',
  })
  @IsOptional()
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @MaxUtf16Length(CONTACT_URL_MAX_LENGTH)
  contactUrl?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    pattern: SALARY_EXPECTATION_PATTERN.source,
    description:
      'Decimal string, 0 to 9999999999.99, up to 2 decimals. Requires salaryCurrency',
    example: '85000.00',
  })
  @IsOptional()
  @IsString()
  @Matches(SALARY_EXPECTATION_PATTERN)
  salaryExpectation?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    pattern: SALARY_CURRENCY_PATTERN.source,
    description: 'Three uppercase letters, e.g. USD',
    example: 'USD',
  })
  @IsOptional()
  @Matches(SALARY_CURRENCY_PATTERN)
  salaryCurrency?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: NOTES_MAX_LENGTH,
    description: `Not trimmed. ${utf16Limit(NOTES_MAX_LENGTH)}`,
  })
  @IsOptional()
  @IsString()
  @MaxUtf16Length(NOTES_MAX_LENGTH)
  notes?: string | null;
}
