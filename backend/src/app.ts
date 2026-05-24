import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { ZodError } from "zod";
import { env } from "./config/env";
import { logger } from "./config/logger";
import { AppError, toErrorMessage } from "./lib/errors";
import { accessRouter } from "./routes/access";
import { healthRouter } from "./routes/health";
import { turnstileRouter } from "./routes/turnstile";
import { usersRouter } from "./routes/users";

export const app = express();

app.use(cors({ origin: env.corsOrigin }));
app.use(express.json({ limit: "80mb" }));

app.use("/api/health", healthRouter);
app.use("/api/users", usersRouter);
app.use("/api/access", accessRouter);
app.use("/api/turnstile", turnstileRouter);

app.use((_request, response) => {
  response.status(404).json({ error: "Ruta no encontrada" });
});

app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
  if (error instanceof ZodError) {
    response.status(400).json({ error: "Datos invalidos", details: error.issues });
    return;
  }

  if (error instanceof AppError) {
    response.status(error.statusCode).json({ error: error.message });
    return;
  }

  logger.error({ err: error }, "Error no controlado");
  response.status(500).json({ error: toErrorMessage(error) });
});