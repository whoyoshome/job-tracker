// class-transformer's @Type reads design metadata; load the polyfill here so
// this module also works outside a Nest application (for example in tests).
import 'reflect-metadata';
import { Expose, plainToInstance, Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  validateSync,
} from 'class-validator';

export enum NodeEnvironment {
  Development = 'development',
  Test = 'test',
  Production = 'production',
}

/**
 * Environment variables are always strings. Accept only the literal values
 * "true" and "false"; anything else stays a string and fails @IsBoolean, so a
 * typo such as "ture" is rejected instead of silently becoming false.
 */
const toBoolean = ({ value }: { value: unknown }): unknown => {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
};

/**
 * Typed, validated view of the environment. Only the variables declared here
 * are read by the application; defaults apply when a variable is not set.
 */
export class EnvironmentVariables {
  @Expose()
  @IsEnum(NodeEnvironment)
  NODE_ENV: NodeEnvironment = NodeEnvironment.Development;

  @Expose()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  API_PORT = 3000;

  @Expose()
  @IsString()
  @IsNotEmpty()
  DB_HOST!: string;

  @Expose()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  DB_PORT = 1433;

  /** Same rule as docker/mssql/create-database.sql, which creates it. */
  @Expose()
  @IsString()
  @MaxLength(128)
  @Matches(/^[A-Za-z0-9_]+$/, {
    message: 'DB_NAME must contain only letters, digits and underscores',
  })
  DB_NAME!: string;

  @Expose()
  @IsString()
  @IsNotEmpty()
  DB_USER!: string;

  @Expose()
  @IsString()
  @IsNotEmpty()
  DB_PASSWORD!: string;

  /** TLS for the TDS connection. Tedious encrypts by default; keep it on. */
  @Expose()
  @Transform(toBoolean)
  @IsBoolean()
  DB_ENCRYPT = true;

  /**
   * Skips certificate validation. Only acceptable against the local SQL
   * Server container, which uses a self-signed certificate.
   */
  @Expose()
  @Transform(toBoolean)
  @IsBoolean()
  DB_TRUST_SERVER_CERTIFICATE = false;
}

/** Environments that only ever talk to a local SQL Server container. */
const LOCAL_ENVIRONMENTS: ReadonlySet<NodeEnvironment> = new Set([
  NodeEnvironment.Development,
  NodeEnvironment.Test,
]);

/** Rules that involve more than one variable. */
function crossFieldErrors(env: EnvironmentVariables): string[] {
  const errors: string[] = [];

  if (
    env.DB_TRUST_SERVER_CERTIFICATE &&
    !LOCAL_ENVIRONMENTS.has(env.NODE_ENV)
  ) {
    errors.push(
      `DB_TRUST_SERVER_CERTIFICATE=true is only allowed when NODE_ENV is development or test (got "${env.NODE_ENV}")`,
    );
  }

  return errors;
}

/**
 * Used as ConfigModule's `validate` hook: the application refuses to start
 * when the environment is invalid, listing every problem at once.
 */
export function validateEnv(
  config: Record<string, unknown>,
): EnvironmentVariables {
  const env = plainToInstance(EnvironmentVariables, config, {
    excludeExtraneousValues: true,
    exposeDefaultValues: true,
  });

  const errors = validateSync(env).flatMap((error) =>
    Object.values(error.constraints ?? {}),
  );
  if (errors.length === 0) {
    errors.push(...crossFieldErrors(env));
  }

  if (errors.length > 0) {
    throw new Error(
      `Invalid environment configuration:\n- ${errors.join('\n- ')}`,
    );
  }

  return env;
}
