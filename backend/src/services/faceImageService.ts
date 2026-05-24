import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { env, paths } from "../config/env";
import { logger } from "../config/logger";
import { AppError } from "../lib/errors";
import { createFaceLabel, createUser, updateUserSampleCount } from "../repositories/userRepository";
import { faceProcessManager } from "./faceProcessManager";

type RegisterFaceInput = {
  fullName: string;
  documentId?: string | null;
  notes?: string | null;
  images: string[];
};

type RecognitionEvent = {
  type: "recognition";
  status: "recognized" | "unknown";
  label: string | null;
  confidence: number | null;
  message?: string | null;
};

type FaceCommandEvent = Record<string, unknown>;

function decodeImage(dataUrl: string) {
  const match = dataUrl.match(/^data:image\/(jpeg|jpg|png);base64,(.+)$/);
  if (!match) throw new AppError(400, "Imagen invalida");
  return Buffer.from(match[2], "base64");
}

async function writeImages(images: string[], directory: string) {
  await Promise.all(
    images.map((image, index) => fs.writeFile(path.join(directory, `frame_${String(index).padStart(4, "0")}.jpg`), decodeImage(image)))
  );
}

function runFaceCommand(args: string[]) {
  return new Promise<FaceCommandEvent[]>((resolve, reject) => {
    const child = spawn(env.pythonExecutable, [paths.faceServiceScript, ...args], { cwd: paths.projectRoot, windowsHide: true });
    const events: FaceCommandEvent[] = [];
    const rawOutput: string[] = [];

    const handleLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      rawOutput.push(trimmed);
      try {
        events.push(JSON.parse(trimmed) as FaceCommandEvent);
      } catch {
        events.push({ type: "log", message: trimmed });
      }
    };

    let stdoutBuffer = "";
    let stderrBuffer = "";

    child.stdout.on("data", (chunk) => {
      stdoutBuffer += chunk.toString();
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() ?? "";
      lines.forEach(handleLine);
    });

    child.stderr.on("data", (chunk) => {
      stderrBuffer += chunk.toString();
      const lines = stderrBuffer.split(/\r?\n/);
      stderrBuffer = lines.pop() ?? "";
      lines.forEach(handleLine);
    });

    child.on("error", reject);
    child.on("close", (code) => {
      if (stdoutBuffer) handleLine(stdoutBuffer);
      if (stderrBuffer) handleLine(stderrBuffer);
      if (code === 0) resolve(events);
      else reject(new Error(rawOutput.at(-1) ?? `Proceso facial finalizo con codigo ${code}`));
    });
  });
}

async function refreshFaceProcessAfterTraining() {
  try {
    await faceProcessManager.reload();
  } catch (error) {
    logger.warn({ err: error }, "No se pudo recargar el modelo facial en caliente; reiniciando proceso facial");
    faceProcessManager.restart().catch((restartError) => {
      logger.warn({ err: restartError }, "No se pudo reiniciar el proceso facial despues de entrenar");
    });
  }
}

export async function registerFaceFromImages(input: RegisterFaceInput) {
  if (input.images.length < 20) throw new AppError(400, "Captura al menos 20 imagenes del rostro");
  if (input.images.length > 220) throw new AppError(400, "Demasiadas imagenes para un registro");

  const faceLabel = createFaceLabel(input.fullName);
  const tempDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "projectia-register-"));
  const faceDirectory = path.join(paths.faceDataDir, faceLabel);

  try {
    await writeImages(input.images, tempDirectory);
    const importEvents = await runFaceCommand([
      "import-images",
      "--label",
      faceLabel,
      "--input-dir",
      tempDirectory,
      "--samples",
      String(input.images.length)
    ]);
    const imported = importEvents.find((event) => event.type === "import_complete") as { saved?: number } | undefined;
    const saved = Number(imported?.saved ?? 0);
    if (saved < 20) throw new AppError(422, "No se detectaron suficientes muestras validas del rostro");

    await runFaceCommand(["train", "--algorithm", env.face.algorithm]);
    const user = await createUser({
      fullName: input.fullName,
      documentId: input.documentId,
      faceLabel,
      notes: input.notes
    });
    if (!user) throw new AppError(500, "No se pudo crear el usuario");
    const samples = await updateUserSampleCount(user.id, faceLabel);
    void refreshFaceProcessAfterTraining();
    return { user: { ...user, faceSampleCount: samples }, samples };
  } catch (error) {
    await fs.rm(faceDirectory, { recursive: true, force: true });
    throw error;
  } finally {
    await fs.rm(tempDirectory, { recursive: true, force: true });
  }
}

export async function predictFaceFromImage(image: string): Promise<RecognitionEvent> {
  const recognition = await faceProcessManager.predict(image);
  if (!recognition) throw new AppError(422, "No se pudo procesar el reconocimiento");
  return recognition;
}