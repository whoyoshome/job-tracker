import { PartialType } from '@nestjs/swagger';
import { CreateApplicationDto } from './create-application.dto';

/**
 * Body of PATCH /applications/:id: every field of CreateApplicationDto,
 * optional. No field is redeclared.
 *
 * skipNullProperties: false makes PartialType skip only `undefined`, so an
 * omitted field is left unchanged while `null` is still validated: it clears
 * a nullable field and is rejected (400) for a required one. The rule "at
 * least one field" lives in the service.
 */
export class UpdateApplicationDto extends PartialType(CreateApplicationDto, {
  skipNullProperties: false,
}) {}
