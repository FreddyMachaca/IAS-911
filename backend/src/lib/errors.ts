export class AppError extends Error {
  statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function toErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}