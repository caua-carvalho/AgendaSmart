/**
 * Logger simples para o serviço WhatsApp.
 * Em produção, substituir por pino/winston com rotação de arquivos.
 */
type LogLevel = 'info' | 'warn' | 'error' | 'debug';

interface LogEntry {
  level: LogLevel;
  message: string;
  meta?: Record<string, any>;
  timestamp: string;
}

class Logger {
  private static instance: Logger;
  private childContext: Record<string, any> = {};

  private constructor() {}

  static getInstance(): Logger {
    if (!Logger.instance) {
      Logger.instance = new Logger();
    }
    return Logger.instance;
  }

  child(context: Record<string, any>): Logger {
    const child = new Logger();
    child.childContext = { ...this.childContext, ...context };
    return child;
  }

  private log(level: LogLevel, message: string, meta?: Record<string, any>) {
    const entry: LogEntry = {
      level,
      message,
      meta: { ...this.childContext, ...meta },
      timestamp: new Date().toISOString(),
    };

    // Em dev: console colorido
    const colors = {
      info: '\x1b[36m',   // cyan
      warn: '\x1b[33m',   // yellow
      error: '\x1b[31m',  // red
      debug: '\x1b[90m',  // gray
    };
    const reset = '\x1b[0m';

    const prefix = `${colors[level]}[${level.toUpperCase()}]${reset}`;
    const ctx = entry.meta && Object.keys(entry.meta).length > 0 ? ` ${JSON.stringify(entry.meta)}` : '';

    console.log(`${entry.timestamp} ${prefix} ${message}${ctx}`);
  }

  info(message: string, meta?: Record<string, any>) {
    this.log('info', message, meta);
  }

  warn(message: string, meta?: Record<string, any>) {
    this.log('warn', message, meta);
  }

  error(message: string, meta?: Record<string, any>) {
    this.log('error', message, meta);
  }

  debug(message: string, meta?: Record<string, any>) {
    this.log('debug', message, meta);
  }
}

export const logger = Logger.getInstance();