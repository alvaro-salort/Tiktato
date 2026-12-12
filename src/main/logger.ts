import fs from 'node:fs';
import path from 'node:path';

export const MAX_LOG_BYTES = 2 * 1024 * 1024;
const FLUSH_DELAY_MS = 500;
const IMMEDIATE_FLUSH_BYTES = 64 * 1024;

export interface AppLogger {
  info(message?: unknown, ...args: unknown[]): void;
  warn(message?: unknown, ...args: unknown[]): void;
  error(message?: unknown, ...args: unknown[]): void;
  debug(message?: unknown, ...args: unknown[]): void;
  flush(): Promise<void>;
  flushSync(): void;
  readonly logFile: string;
}

export function safeString(value: unknown): string {
  if (value instanceof Error) return value.stack || value.message;
  if (typeof value === 'string') return value;
  if (value === undefined) return '';
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function formatLine(level: string, message: unknown, args: unknown[]): string {
  const head = safeString(message);
  const extra = args.length > 0 ? ` ${args.map((item) => safeString(item)).join(' ')}` : '';
  return `${new Date().toISOString()} [${level}] ${head}${extra}\n`;
}

export function createLogger(userDataDir = ''): AppLogger {
  let logFile = '';
  let oldLogFile = '';
  let approxBytes = 0;

  if (userDataDir) {
    const logDir = path.join(userDataDir, 'logs');
    logFile = path.join(logDir, 'tiktato.log');
    oldLogFile = path.join(logDir, 'tiktato.old.log');
    try {
      fs.mkdirSync(logDir, { recursive: true });
      if (fs.existsSync(logFile)) {
        const size = fs.statSync(logFile).size;
        if (size > MAX_LOG_BYTES) {
          fs.renameSync(logFile, oldLogFile);
          approxBytes = 0;
        } else {
          approxBytes = size;
        }
      }
    } catch {
      // El logger nunca debe interrumpir el inicio de la app.
    }
  }

  let buffer = '';
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let writeChain: Promise<void> = Promise.resolve();

  const clearTimer = (): void => {
    if (flushTimer !== null) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
  };

  const rotateAsyncIfNeeded = async (): Promise<void> => {
    if (!logFile || !oldLogFile || approxBytes < MAX_LOG_BYTES) return;
    try {
      const stat = await fs.promises.stat(logFile).catch(() => null);
      if (stat && stat.size > MAX_LOG_BYTES) {
        await fs.promises.rename(logFile, oldLogFile);
        approxBytes = 0;
      } else if (stat) {
        approxBytes = stat.size;
      }
    } catch {
      // Ignorado.
    }
  };

  const rotateSyncIfNeeded = (): void => {
    if (!logFile || !oldLogFile || approxBytes < MAX_LOG_BYTES) return;
    try {
      if (fs.existsSync(logFile)) {
        const size = fs.statSync(logFile).size;
        if (size > MAX_LOG_BYTES) {
          fs.renameSync(logFile, oldLogFile);
          approxBytes = 0;
        } else {
          approxBytes = size;
        }
      }
    } catch {
      // Ignorado.
    }
  };

  const flush = (): Promise<void> => {
    clearTimer();
    if (!buffer || !logFile) return writeChain;
    const chunk = buffer;
    buffer = '';
    const chunkBytes = Buffer.byteLength(chunk, 'utf8');
    writeChain = writeChain
      .catch(() => {})
      .then(async () => {
        try {
          await rotateAsyncIfNeeded();
          await fs.promises.appendFile(logFile, chunk, 'utf8');
          approxBytes += chunkBytes;
        } catch {
          // El log no debe interrumpir la app.
        }
      });
    return writeChain;
  };

  const flushSync = (): void => {
    clearTimer();
    if (!buffer || !logFile) return;
    const chunk = buffer;
    buffer = '';
    const chunkBytes = Buffer.byteLength(chunk, 'utf8');
    try {
      rotateSyncIfNeeded();
      fs.appendFileSync(logFile, chunk, 'utf8');
      approxBytes += chunkBytes;
    } catch {
      // El log no debe interrumpir la app.
    }
  };

  const enqueue = (level: string, message: unknown, args: unknown[]): void => {
    if (!logFile) return;
    buffer += formatLine(level, message, args);
    if (Buffer.byteLength(buffer, 'utf8') >= IMMEDIATE_FLUSH_BYTES) {
      void flush();
      return;
    }
    if (flushTimer === null) {
      flushTimer = setTimeout(() => {
        flushTimer = null;
        void flush();
      }, FLUSH_DELAY_MS);
      flushTimer.unref?.();
    }
  };

  return {
    get logFile() {
      return logFile;
    },
    info(message?: unknown, ...args: unknown[]): void {
      console.log(message, ...args);
      enqueue('INFO', message, args);
    },
    warn(message?: unknown, ...args: unknown[]): void {
      console.warn(message, ...args);
      enqueue('WARN', message, args);
    },
    error(message?: unknown, ...args: unknown[]): void {
      console.error(message, ...args);
      enqueue('ERROR', message, args);
    },
    debug(message?: unknown, ...args: unknown[]): void {
      enqueue('DEBUG', message, args);
    },
    flush,
    flushSync
  };
}
