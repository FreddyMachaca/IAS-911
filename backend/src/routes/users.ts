import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../lib/asyncHandler";
import { AppError } from "../lib/errors";
import { createFaceLabel, createUser, findUserById, listUsers, softDeleteUser, updateUserStatus } from "../repositories/userRepository";
import { registerFaceFromImages } from "../services/faceImageService";
import { faceJobService } from "../services/faceJobService";

const createUserSchema = z.object({
  fullName: z.string().trim().min(2).max(160),
  documentId: z.string().trim().max(80).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable()
});

const statusSchema = z.object({
  active: z.boolean()
});

const captureSchema = z.object({
  samples: z.number().int().min(20).max(500).default(160),
  source: z.string().trim().optional(),
  autoTrain: z.boolean().default(true)
});

const registerFaceSchema = z.object({
  fullName: z.string().trim().min(2).max(160),
  documentId: z.string().trim().max(80).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
  images: z.array(z.string()).min(20).max(220)
});

export const usersRouter = Router();

usersRouter.get(
  "/",
  asyncHandler(async (_request, response) => {
    response.json({ users: await listUsers() });
  })
);

usersRouter.post(
  "/register-face",
  asyncHandler(async (request, response) => {
    const body = registerFaceSchema.parse(request.body);
    const result = await registerFaceFromImages(body);
    response.status(201).json(result);
  })
);

usersRouter.post(
  "/",
  asyncHandler(async (request, response) => {
    const body = createUserSchema.parse(request.body);
    const user = await createUser({
      fullName: body.fullName,
      documentId: body.documentId,
      faceLabel: createFaceLabel(body.fullName),
      notes: body.notes
    });
    response.status(201).json({ user });
  })
);

usersRouter.patch(
  "/:id/access",
  asyncHandler(async (request, response) => {
    const id = Number(request.params.id);
    const body = statusSchema.parse(request.body);
    const user = await updateUserStatus(id, body.active ? "active" : "inactive");
    if (!user) throw new AppError(404, "Usuario no encontrado");
    response.json({ user });
  })
);

usersRouter.delete(
  "/:id",
  asyncHandler(async (request, response) => {
    const id = Number(request.params.id);
    await softDeleteUser(id);
    response.status(204).send();
  })
);

usersRouter.post(
  "/:id/capture",
  asyncHandler(async (request, response) => {
    const id = Number(request.params.id);
    const user = await findUserById(id);
    if (!user) throw new AppError(404, "Usuario no encontrado");
    const body = captureSchema.parse(request.body);
    const job = faceJobService.captureUser(user, body);
    response.status(202).json({ job });
  })
);