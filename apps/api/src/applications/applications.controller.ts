import {
  applyDecorators,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiCreatedResponse,
  ApiInternalServerErrorResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ErrorResponseDto } from '../common/error-response.dto';
import { ApplicationsService } from './applications.service';
import { ApplicationIdParamDto } from './dto/application-id-param.dto';
import {
  ApplicationListResponseDto,
  ApplicationResponseDto,
} from './dto/application-response.dto';
import { CreateApplicationDto } from './dto/create-application.dto';
import { ListApplicationsQueryDto } from './dto/list-applications-query.dto';
import { UpdateApplicationDto } from './dto/update-application.dto';

const READ_UNAVAILABLE_DESCRIPTION = 'The database was unavailable';
const WRITE_UNAVAILABLE_DESCRIPTION =
  'The database was unavailable. The write may have been applied; retrying a POST can create a duplicate';

/** 503 and 500, which every endpoint can return. */
const ApiDatabaseErrorResponses = (unavailableDescription: string) =>
  applyDecorators(
    ApiServiceUnavailableResponse({
      type: ErrorResponseDto,
      description: unavailableDescription,
    }),
    ApiInternalServerErrorResponse({
      type: ErrorResponseDto,
      description: 'Unexpected error',
    }),
  );

@ApiTags('applications')
@Controller('applications')
export class ApplicationsController {
  constructor(private readonly applicationsService: ApplicationsService) {}

  @Post()
  @ApiOperation({ summary: 'Create an application' })
  @ApiCreatedResponse({ type: ApplicationResponseDto })
  @ApiBadRequestResponse({ type: ErrorResponseDto })
  @ApiDatabaseErrorResponses(WRITE_UNAVAILABLE_DESCRIPTION)
  create(@Body() dto: CreateApplicationDto): Promise<ApplicationResponseDto> {
    return this.applicationsService.create(dto);
  }

  @Get()
  @ApiOperation({
    summary: 'List applications, newest applied date first',
  })
  @ApiOkResponse({ type: ApplicationListResponseDto })
  @ApiBadRequestResponse({ type: ErrorResponseDto })
  @ApiDatabaseErrorResponses(READ_UNAVAILABLE_DESCRIPTION)
  findAll(
    @Query() query: ListApplicationsQueryDto,
  ): Promise<ApplicationListResponseDto> {
    return this.applicationsService.findAll(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get an application' })
  @ApiOkResponse({ type: ApplicationResponseDto })
  @ApiBadRequestResponse({ type: ErrorResponseDto })
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  @ApiDatabaseErrorResponses(READ_UNAVAILABLE_DESCRIPTION)
  findOne(
    @Param() { id }: ApplicationIdParamDto,
  ): Promise<ApplicationResponseDto> {
    return this.applicationsService.findOne(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update some fields of an application' })
  @ApiBody({
    type: UpdateApplicationDto,
    description:
      'At least one field is required. Omitted fields keep their value; null clears a nullable field',
  })
  @ApiOkResponse({ type: ApplicationResponseDto })
  @ApiBadRequestResponse({ type: ErrorResponseDto })
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  @ApiDatabaseErrorResponses(WRITE_UNAVAILABLE_DESCRIPTION)
  update(
    @Param() { id }: ApplicationIdParamDto,
    @Body() dto: UpdateApplicationDto,
  ): Promise<ApplicationResponseDto> {
    return this.applicationsService.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete an application' })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiBadRequestResponse({ type: ErrorResponseDto })
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  @ApiDatabaseErrorResponses(WRITE_UNAVAILABLE_DESCRIPTION)
  remove(@Param() { id }: ApplicationIdParamDto): Promise<void> {
    return this.applicationsService.remove(id);
  }
}
