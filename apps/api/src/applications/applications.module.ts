import { Module } from '@nestjs/common';
import { Sequelize } from 'sequelize';
import { DatabaseModule } from '../database/database.module';
import { Application, initApplicationModel } from './application.model';
import { ApplicationsController } from './applications.controller';
import { ApplicationsService } from './applications.service';

@Module({
  imports: [DatabaseModule],
  controllers: [ApplicationsController],
  providers: [
    // Runs Model.init once Sequelize exists, and lets unit tests replace the
    // model. It isolates nothing at runtime: the class is a singleton and
    // init changes its static state.
    {
      provide: Application,
      inject: [Sequelize],
      useFactory: initApplicationModel,
    },
    ApplicationsService,
  ],
})
export class ApplicationsModule {}
