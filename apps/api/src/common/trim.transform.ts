import type { TransformFnParams } from 'class-transformer';

/**
 * For @Transform: trims strings and passes any other value (null, numbers,
 * objects) through unchanged, so the validators reject it with a 400 instead
 * of a TypeError that would end in a 500.
 */
export const trimString = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string' ? value.trim() : value;
