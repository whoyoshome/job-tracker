import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import {
  APPLICATION_STATUSES,
  type ApplicationStatus,
} from '../application.constants';

/**
 * Query of GET /applications. An empty `?status=` (empty string) or a
 * repeated `status` (an array) fails IsIn; unknown parameters are rejected
 * by forbidNonWhitelisted.
 */
export class ListApplicationsQueryDto {
  @ApiPropertyOptional({ enum: APPLICATION_STATUSES })
  @IsOptional()
  @IsIn(APPLICATION_STATUSES)
  status?: ApplicationStatus;
}
