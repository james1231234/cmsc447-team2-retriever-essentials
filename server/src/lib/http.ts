import type { NextFunction, Request, RequestHandler, Response } from "express";

/** An error with an HTTP status that is safe to show to the client. */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown
  ) {
    super(message);
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new HttpError(400, message, details);

/** Wrap an async handler so thrown errors reach the error middleware. */
export function asyncHandler(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
): RequestHandler {
  return (req, res, next) => {
    handler(req, res, next).catch(next);
  };
}

export function errorHandler(
  error: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
) {
  if (error instanceof HttpError) {
    return res.status(error.status).json({
      message: error.message,
      ...(error.details !== undefined ? { details: error.details } : {}),
    });
  }

  const err = error as { type?: string; code?: string; status?: number };
  if (err?.type === "entity.parse.failed") {
    return res.status(400).json({ message: "Request body is not valid JSON." });
  }
  if (err?.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ message: "File is too large." });
  }
  if (err?.code === "ER_DUP_ENTRY") {
    return res.status(409).json({ message: "A record with that value already exists." });
  }

  console.error("Unhandled error:", error);
  res.status(500).json({ message: "Something went wrong on the server." });
}
