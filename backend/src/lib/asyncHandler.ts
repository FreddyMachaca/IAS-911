import type { NextFunction, Request, Response } from "express";

export function asyncHandler(callback: (request: Request, response: Response, next: NextFunction) => Promise<unknown>) {
  return (request: Request, response: Response, next: NextFunction) => {
    callback(request, response, next).catch(next);
  };
}