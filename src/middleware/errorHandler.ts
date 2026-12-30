import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import { logger } from "../lib/logger";

export class HttpError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  public constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new HttpError(404, "NOT_FOUND", `Route ${req.method} ${req.originalUrl} not found`));
};

const describeUnexpectedError = (error: unknown): { name: string; code?: string; location?: string } => {
  if (!(error instanceof Error)) return { name: "Unknown error" };
  return {
    name: error.name,
    code: "code" in error && typeof error.code === "string" ? error.code : undefined,
    location: error.stack?.split("\n").find((line) => /^\s+at /.test(line) && !line.includes("node_modules"))?.trim()
  };
};

const isInvalidJson = (error: unknown): boolean =>
  error instanceof SyntaxError && "type" in error && error.type === "entity.parse.failed";

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (isInvalidJson(error)) {
    res.status(400).json({
      status: "error",
      error: {
        code: "INVALID_JSON",
        message: "The request could not be read. Check that it is valid JSON and try again."
      }
    });
    return;
  }

  if (error instanceof ZodError) {
    res.status(400).json({
      status: "error",
      error: {
        code: "VALIDATION_ERROR",
        message: error.issues.map((issue) => issue.message).join("; ")
      }
    });
    return;
  }

  if (error instanceof HttpError) {
    res.status(error.statusCode).json({
      status: "error",
      error: {
        code: error.code,
        message: error.message
      }
    });
    return;
  }

  // Parser and database messages can quote the request, so log only the kind of error and where it came from.
  logger.error("Unhandled request error", describeUnexpectedError(error));

  res.status(500).json({
    status: "error",
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred"
    }
  });
};
