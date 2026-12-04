import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  APPLICATION_STATUSES,
  type ApplicationStatus,
} from '../application.constants';
import { CreateApplicationDto } from './create-application.dto';

/**
 * Body of PATCH /applications/:id: every field of CreateApplicationDto,
 * optional, with the same validators.
 *
 * skipNullProperties: false makes PartialType skip only `undefined`, so an
 * omitted field is left unchanged while `null` is still validated: it clears
 * a nullable field and is rejected (400) for a required one. The rule "at
 * least one field" lives in the service.
 */
export class UpdateApplicationDto extends PartialType(CreateApplicationDto, {
  skipNullProperties: false,
}) {
  // Redeclared only to replace the Swagger description inherited from POST
  // (where an omitted status defaults to 'applied'). The validators are
  // still the inherited ones.
  @ApiPropertyOptional({
    enum: APPLICATION_STATUSES,
    description: 'Omit to keep the current status',
  })
  override status?: ApplicationStatus;
}
