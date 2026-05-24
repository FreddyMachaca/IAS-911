import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../lib/asyncHandler";
import { listAccessLogs } from "../repositories/accessLogRepository";
import { accessMonitorService } from "../services/accessMonitorService";
import { predictFaceFromImage } from "../services/faceImageService";
import { faceJobService } from "../services/faceJobService";

const logsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(300).default(80)
});

const recognizeFrameSchema = z.object({
  image: z.string().min(100)
});

export const accessRouter = Router();

accessRouter.get(
  "/logs",
  asyncHandler(async (request, response) => {
    const query = logsQuerySchema.parse(request.query);
    response.json({ logs: await listAccessLogs(query.limit) });
  })
);

accessRouter.post(
  "/recognize-frame",
  asyncHandler(async (request, response) => {
    const body = recognizeFrameSchema.parse(request.body);
    const recognition = await predictFaceFromImage(body.image);
    const result = await accessMonitorService.processRecognition(recognition, "browser-camera");
    response.json({ recognition, result });
  })
);

accessRouter.get("/monitor/status", (_request, response) => {
  response.json({ monitor: accessMonitorService.getStatus() });
});

accessRouter.post(
  "/monitor/start",
  asyncHandler(async (_request, response) => {
    response.json({ monitor: await accessMonitorService.start() });
  })
);

accessRouter.post("/monitor/stop", (_request, response) => {
  response.json({ monitor: accessMonitorService.stop() });
});

accessRouter.get("/jobs/current", (_request, response) => {
  response.json({ job: faceJobService.getCurrentJob() });
});

accessRouter.post("/train", (_request, response) => {
  response.status(202).json({ job: faceJobService.trainAll() });
});