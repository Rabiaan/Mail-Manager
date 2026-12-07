import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../../features/orders/domain/order.errors';

export interface ErrorResponseBody {
  error: {
    code: string;
    message: string;
    details: unknown[];
  };
}

export function sendErrorResponse(
  res: Response,
  statusCode: number,
  code: string,
  message: string,
  details: unknown[] = [],
): void {
  const body: ErrorResponseBody = {
    error: {
      code,
      message,
      details,
    },
  };
  res.status(statusCode).json(body);
}

export function errorMiddleware(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof AppError) {
    sendErrorResponse(res, err.statusCode, err.code, err.message, err.details);
    return;
  }

  if (err instanceof ZodError) {
    const details = err.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));
    sendErrorResponse(
      res,
      400,
      'VALIDATION_ERROR',
      details[0]?.message ?? 'Request validation failed.',
      details,
    );
    return;
  }

  const correlationId = crypto.randomUUID();
  console.error(`[API Error ${correlationId}]`, err);
  sendErrorResponse(
    res,
    500,
    'INTERNAL_ERROR',
    `An unexpected internal error occurred (ref: ${correlationId}).`,
    [],
  );
}
