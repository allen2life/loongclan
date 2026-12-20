export class LoongApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number, message?: string) {
    super(message || code);
    this.name = 'LoongApiError';
    this.code = code;
    this.status = status;
  }
}

export interface ServerEnvelope<T = Record<string, unknown>> {
  code?: number;
  err_code?: string;
  error?: string;
  message?: string;
  data?: T;
}
