import {
  Controller,
  Get,
  Header,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { HealthResponseDto } from './health-response.dto';
import { HealthService } from './health.service';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Report whether the API is running and can reach SQL Server',
  })
  @ApiOkResponse({ type: HealthResponseDto })
  @ApiServiceUnavailableResponse({
    type: HealthResponseDto,
    description: 'The database is unreachable or did not answer in time',
  })
  async check(): Promise<HealthResponseDto> {
    const databaseUp = await this.healthService.isDatabaseUp();

    if (!databaseUp) {
      throw new ServiceUnavailableException({
        status: 'error',
        checks: { database: 'down' },
      } satisfies HealthResponseDto);
    }

    return { status: 'ok', checks: { database: 'up' } };
  }
}
