/** Error type carried through Fastify so API responses always share one shape. */
export class ApiError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly fields?: Record<string, string>,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  static notFound(message = 'Not found.'): ApiError {
    return new ApiError(404, 'not_found', message);
  }
}

export interface ErrorPayload {
  error: {
    code: string;
    message: string;
    fields?: Record<string, string>;
  };
}

export function errorPayload(code: string, message: string, fields?: Record<string, string>): ErrorPayload {
  return { error: { code, message, ...(fields ? { fields } : {}) } };
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export function isPgError(error: unknown): error is { code?: string; message?: string } {
  return typeof error === 'object' && error !== null && 'code' in error;
}
