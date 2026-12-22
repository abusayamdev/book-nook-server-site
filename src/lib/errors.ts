import type { NextFunction, Request, Response } from "express"
import { ZodError } from "zod"

export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, string>
  ) {
    super(message)
    this.name = "AppError"
  }
}

export function badRequest(message = "Validation failed", details?: Record<string, string>) {
  return new AppError(400, "VALIDATION_ERROR", message, details)
}

export function invalidId() {
  return new AppError(400, "INVALID_ID", "Invalid id format")
}

export function unauthorized(message = "Authentication required") {
  return new AppError(401, "UNAUTHENTICATED", message)
}

export function forbidden(message = "You can only modify your own books") {
  return new AppError(403, "FORBIDDEN", message)
}

export function notFound(message = "Not found") {
  return new AppError(404, "NOT_FOUND", message)
}

export function conflict(code: string, message: string) {
  return new AppError(409, code, message)
}

export function sendSuccess(
  res: Response,
  status: number,
  message: string,
  data: unknown
): void {
  res.status(status).json({ success: true, message, data })
}

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({
    success: false,
    message: "Route not found",
    error: { code: "NOT_FOUND" },
  })
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    res.status(err.status).json({
      success: false,
      message: err.message,
      error: {
        code: err.code,
        ...(err.details ? { details: err.details } : {}),
      },
    })
    return
  }

  if (err instanceof ZodError) {
    const details: Record<string, string> = {}
    for (const issue of err.issues) {
      const key = issue.path.join(".") || "body"
      if (!(key in details)) details[key] = issue.message
    }
    res.status(400).json({
      success: false,
      message: "Validation failed",
      error: { code: "VALIDATION_ERROR", details },
    })
    return
  }

  // Log server-side only; never leak internals (stacks, driver text) to clients.
  console.error("[api] unhandled error:", err instanceof Error ? `${err.name}: ${err.message}` : err)
  res.status(500).json({
    success: false,
    message: "Internal server error",
    error: { code: "INTERNAL_ERROR" },
  })
}
