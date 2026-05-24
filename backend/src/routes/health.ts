import { Router } from "express";
import { env } from "../config/env";
import { asyncHandler } from "../lib/asyncHandler";
import { getAppPool } from "../lib/mysql";

export const healthRouter = Router();

healthRouter.get(
  "/",
  asyncHandler(async (_request, response) => {
    await getAppPool().query("SELECT 1");
    response.json({
      ok: true,
      service: "projectia-backend",
      cameraAutostart: env.camera.autostart,
      turnstileEnabled: env.turnstile.enabled,
      turnstileSimulation: env.turnstile.simulation
    });
  })
);