import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsInt, Max } from 'class-validator';

/** Largest value of the INT IDENTITY column. */
export const MAX_APPLICATION_ID = 2_147_483_647;

/** Canonical positive integer: no sign, no leading zeros, up to 10 digits. */
const CANONICAL_ID_PATTERN = /^[1-9]\d{0,9}$/;

/**
 * Route parameter `:id`. Only canonical strings are converted to a number;
 * anything else ('abc', '0', '-1', '007', '1.5', '1e3') stays a string and
 * fails IsInt. Max rejects values above the INT range. Min(1) is not needed:
 * the pattern already excludes 0 and negatives.
 */
export class ApplicationIdParamDto {
  @ApiProperty({ type: 'integer', minimum: 1, maximum: MAX_APPLICATION_ID })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && CANONICAL_ID_PATTERN.test(value)
      ? Number(value)
      : value,
  )
  @IsInt()
  @Max(MAX_APPLICATION_ID)
  id!: number;
}
