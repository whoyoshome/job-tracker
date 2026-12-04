import { Module } from '@nestjs/common';
import { ApplicationsModule } from './applications/applications.module';
import { AppConfigModule } from './config/app-config.module';
import { HealthModule } from './health/health.module';

@Module({
  imports: [AppConfigModule, HealthModule, ApplicationsModule],
})
export class AppModule {}
