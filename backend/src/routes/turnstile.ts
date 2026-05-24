import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../lib/asyncHandler";
import { turnstileService } from "../services/turnstileService";

const openSchema = z.object({
  seconds: z.number().int().min(1).max(30).optional()
});

export const turnstileRouter = Router();

turnstileRouter.post(
  "/open",
  asyncHandler(async (request, response) => {
    const body = openSchema.parse(request.body);
    response.json({ turnstile: await turnstileService.open(body.seconds) });
  })
);

turnstileRouter.post(
  "/test",
  asyncHandler(async (_request, response) => {
    response.json({ turnstile: await turnstileService.test() });
  })
);

turnstileRouter.post(
  "/normal-open",
  asyncHandler(async (_request, response) => {
    response.json({ turnstile: await turnstileService.normalOpen() });
  })
);

turnstileRouter.post(
  "/normal-close",
  asyncHandler(async (_request, response) => {
    response.json({ turnstile: await turnstileService.normalClose() });
  })
);