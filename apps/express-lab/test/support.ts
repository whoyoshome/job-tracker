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
