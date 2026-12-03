import { Request, Response, NextFunction } from 'express';
import { ZodSchema, ZodError } from 'zod';
import { ValidationError } from '@errors/AppError';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const xss = require('xss') as (input: string) => string;

type RequestTarget = 'body' | 'query' | 'params';

// JSON.parse keeps "__proto__" as an own key; copying it with a plain assignment would
// replace the new object's prototype. These keys are never valid field names here.
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const OPAQUE_KEYS = new Set(['password', 'confirmPassword', 'currentPassword', 'newPassword', 'confirmNewPassword']);

export function validate(schema: ZodSchema, target: RequestTarget = 'body') {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
      const parsed = schema.parse(req[target]);
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
      req[target] = parsed;
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        const details = error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
          code: issue.code,
        }));
        throw new ValidationError('Request validation failed', details);
      }
      throw error;
    }
  };
}

export function sanitizeBody(req: Request, _res: Response, next: NextFunction): void {
  function sanitizeValue(value: unknown): unknown {
    if (typeof value === 'string') {
      return xss(value.trim());
    }
    if (Array.isArray(value)) {
      return value.map(sanitizeValue);
    }
    if (value && typeof value === 'object') {
      // Object.fromEntries defines own properties, so no key can reach a setter or the prototype.
      return Object.fromEntries(
        Object.entries(value)
          .filter(([key]) => !FORBIDDEN_KEYS.has(key))
          // Senhas são opacas: normalizá-las torna credenciais diferentes equivalentes.
          .map(([key, val]) => [key, OPAQUE_KEYS.has(key) ? val : sanitizeValue(val)]),
      );
    }
    return value;
  }

  if (req.body) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    req.body = sanitizeValue(req.body);
  }

  next();
}
