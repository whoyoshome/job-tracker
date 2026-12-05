export interface Config {
  port: number;
}

const DEFAULT_PORT = 3001;
const MAX_PORT = 65535;

/**
 * Reads and validates the configuration once, at startup. An invalid value
 * stops the process before it listens, instead of failing on a request.
 *
 * Express has no configuration layer: this plays the role that
 * `@nestjs/config` plus `validateEnv` play in the NestJS API.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const raw = env.PORT;
  if (raw === undefined) {
    return { port: DEFAULT_PORT };
  }

  const port = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isInteger(port) || port < 1 || port > MAX_PORT) {
    throw new Error(
      `PORT must be an integer between 1 and ${MAX_PORT}, got "${raw}"`,
    );
  }

  return { port };
}
