import type { Express } from 'express';
import { createApp } from '../src/app';
import { InMemoryApplicationStore } from '../src/applications/in-memory-store';
import type { LogLine } from '../src/middleware/request-logger';

export interface RecordingLog {
  log: LogLine;
  lines: string[];
}

/** A logger for tests that keeps every line instead of printing it. */
export function recordingLog(): RecordingLog {
  const lines: string[] = [];
  return {
    lines,
    log: (line) => {
      lines.push(line);
    },
  };
}

export interface TestApp {
  app: Express;
  lines: string[];
  store: InMemoryApplicationStore;
}

/** A fresh app with its own empty store and a recording logger. */
export function createTestApp(): TestApp {
  const { lines, log } = recordingLog();
  const store = new InMemoryApplicationStore();
  return { app: createApp({ log, store }), lines, store };
}
