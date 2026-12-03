// class-transformer's @Type reads design metadata; load the polyfill here so
// this module also works outside a Nest application (for example in tests).
import 'reflect-metadata';
import { Expose, plainToInstance, Type } from 'class-transformer';
import { IsEnum, IsInt, Max, Min, validateSync } from 'class-validator';

export enum NodeEnvironment {
  Development = 'development',
  Test = 'test',
  Production = 'production',
}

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

  if (errors.length > 0) {
    throw new Error(
      `Invalid environment configuration:\n- ${errors.join('\n- ')}`,
    );
  }

  return env;
}
