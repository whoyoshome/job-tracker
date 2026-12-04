import { join } from 'node:path';
import { ConfigModule } from '@nestjs/config';
import { validateEnv } from './env.validation';

/**
 * Global, validated configuration shared by the HTTP application and the
 * migration CLI, so both read the environment the same way.
 *
 * The repository-root `.env` is only used when running on the host: this file
 * lives at `apps/api/{src,dist}/config`, four levels below the root in both
 * cases. Inside the container the file does not exist and is ignored; real
 * environment variables always take precedence over values from the file.
 */
export const AppConfigModule = ConfigModule.forRoot({
  isGlobal: true,
  cache: true,
  envFilePath: join(__dirname, '..', '..', '..', '..', '.env'),
  expandVariables: true,
  validate: validateEnv,
});
