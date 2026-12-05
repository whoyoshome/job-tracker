import { createApp } from './app';
import { InMemoryApplicationStore } from './applications/in-memory-store';
import { loadConfig } from './config';

const config = loadConfig();
const app = createApp({
  store: new InMemoryApplicationStore(),
  log: (line) => {
    process.stdout.write(`${line}\n`);
  },
});

const server = app.listen(config.port, (error?: Error) => {
  if (error) {
    process.stderr.write(`Failed to listen: ${error.message}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write(`Express lab listening on port ${config.port}\n`);
});

function shutdown(signal: NodeJS.Signals): void {
  process.stdout.write(`${signal} received, closing the server\n`);
  // Stops accepting connections and waits for in-flight requests to finish.
  server.close((error?: Error) => {
    if (error) {
      process.stderr.write(`Error while closing: ${error.message}\n`);
      process.exitCode = 1;
    }
  });
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
