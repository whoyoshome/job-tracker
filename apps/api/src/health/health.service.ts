import { Injectable, Logger } from '@nestjs/common';
import { Sequelize } from 'sequelize';

/** Upper bound for the database check, so /health never hangs. */
export const DATABASE_CHECK_TIMEOUT_MS = 2_000;

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(private readonly sequelize: Sequelize) {}

  /**
   * Runs a trivial query through the connection pool. Succeeds only if
   * SQL Server accepts the login and executes the statement within the
   * timeout; any error or a timeout counts as "down".
   */
  async isDatabaseUp(): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () =>
          reject(new Error(`timed out after ${DATABASE_CHECK_TIMEOUT_MS} ms`)),
        DATABASE_CHECK_TIMEOUT_MS,
      );
    });

    try {
      await Promise.race([this.sequelize.query('SELECT 1'), timeout]);
      return true;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Database check failed: ${reason}`);
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
}
