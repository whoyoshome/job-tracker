import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/**
 * Error body produced by Nest's exception handling. Validation errors carry
 * an array of messages; other errors (404, 503, 500, malformed JSON) carry a
 * single string. A 500 has no `error` property.
 */
export class ErrorResponseDto {
  @ApiProperty({ example: 400 })
  statusCode!: number;

  @ApiProperty({
    oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
    example: ['company should not be empty'],
  })
  message!: string | string[];

  @ApiPropertyOptional({ example: 'Bad Request' })
  error?: string;
}
