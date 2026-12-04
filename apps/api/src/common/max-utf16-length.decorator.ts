import { ValidateBy, type ValidationOptions } from 'class-validator';

export const MAX_UTF16_LENGTH = 'maxUtf16Length';

/**
 * Checks that the value is a string of at most `max` UTF-16 code units, the
 * unit SQL Server counts in NVARCHAR(n). String.prototype.length counts the
 * same unit, so an emoji (a surrogate pair) counts as 2.
 *
 * class-validator's @MaxLength is not used: it counts Unicode code points
 * (an emoji counts as 1), so a value it accepts could still be rejected by
 * SQL Server with error 2628 (string truncated).
 */
export function MaxUtf16Length(
  max: number,
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  return ValidateBy(
    {
      name: MAX_UTF16_LENGTH,
      constraints: [max],
      validator: {
        validate: (value: unknown): boolean =>
          typeof value === 'string' && value.length <= max,
        defaultMessage: () =>
          `$property must be at most ${max} UTF-16 code units`,
      },
    },
    validationOptions,
  );
}
