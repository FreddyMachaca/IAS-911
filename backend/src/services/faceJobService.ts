import { spawn } from "node:child_process";
import { env, paths } from "../config/env";
import { logger } from "../config/logger";
import { AppError, toErrorMessage } from "../lib/errors";
import { updateUserSampleCount } from "../repositories/userRepository";
import type { User } from "../types";

type FaceJobStatus = "running" | "completed" | "failed";
type FaceJobType = "capture" | "train";

type FaceJob = {
  id: string;
  type: FaceJobType;
  status: FaceJobStatus;
  userId: number | null;
  progress: number;
  message: string;
  startedAt: string;
  endedAt: string | null;
  output: string[];
};

type CaptureOptions = {
  samples: number;
  source?: string;
  autoTrain: boolean;
};

class FaceJobService {
  private currentJob: FaceJob | null = null;

  getCurrentJob() {
    return this.currentJob;
  }

  captureUser(user: User, options: CaptureOptions) {
    this.ensureAvailable();
    const job = this.createJob("capture", user.id, "Capturando rostro");
    this.runCaptureFlow(job, user, options).catch((error) => this.failJob(job, error));
    return job;
  }

  trainAll() {
    this.ensureAvailable();
    const job = this.createJob("train", null, "Entrenando modelo facial");
    this.runTrainFlow(job).catch((error) => this.failJob(job, error));
    return job;
  }

  private ensureAvailable() {
    if (this.currentJob?.status === "running") throw new AppError(409, "Ya existe un proceso facial en ejecucion");
  }

  private createJob(type: FaceJobType, userId: number | null, message: string) {
    const job: FaceJob = {
      id: `${type}_${Date.now()}`,
      type,
      status: "running",
      userId,
      progress: 0,
      message,
      startedAt: new Date().toISOString(),
      endedAt: null,
      output: []
    };

    this.currentJob = job;
    return job;
  }

  private async runCaptureFlow(job: FaceJob, user: User, options: CaptureOptions) {
    await this.runPython(
      [
        paths.faceServiceScript,
        "capture",
        "--label",
        user.faceLabel,
        "--samples",
        String(options.samples),
        "--source",
        options.source ?? env.camera.source
      ],
      job
    );

    const samples = await updateUserSampleCount(user.id, user.faceLabel);
    job.progress = options.autoTrain ? 80 : 100;
    job.message = `${samples} muestras guardadas`;

    if (options.autoTrain) {
      job.message = "Entrenando modelo facial";
      await this.runPython([paths.faceServiceScript, "train", "--algorithm", env.face.algorithm], job);
    }

    this.completeJob(job, options.autoTrain ? "Registro facial completado" : "Captura completada");
  }

  private async runTrainFlow(job: FaceJob) {
    await this.runPython([paths.faceServiceScript, "train", "--algorithm", env.face.algorithm], job);
    this.completeJob(job, "Modelo facial entrenado");
  }

  private runPython(args: string[], job: FaceJob) {
    return new Promise<void>((resolve, reject) => {
      const child = spawn(env.pythonExecutable, args, { cwd: paths.projectRoot, windowsHide: true });
      let stdoutBuffer = "";
      let stderrBuffer = "";

      const handleLine = (line: string) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        job.output = [...job.output.slice(-80), trimmed];
        try {
          const event = JSON.parse(trimmed) as { type?: string; progress?: number; message?: string; saved?: number; target?: number };
          if (typeof event.progress === "number") job.progress = Math.max(job.progress, event.progress);
          if (event.message) job.message = event.message;
          if (event.saved !== undefined && event.target !== undefined) job.message = `${event.saved}/${event.target} muestras`;
        } catch {
          job.message = trimmed.slice(0, 160);
        }
      };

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
        if (code === 0) resolve();
        else reject(new Error(`Proceso facial finalizo con codigo ${code}`));
      });
    });
  }

  private completeJob(job: FaceJob, message: string) {
    job.status = "completed";
    job.progress = 100;
    job.message = message;
    job.endedAt = new Date().toISOString();
  }

  private failJob(job: FaceJob, error: unknown) {
    logger.error({ err: error, jobId: job.id }, "Error en proceso facial");
    job.status = "failed";
    job.message = toErrorMessage(error);
    job.endedAt = new Date().toISOString();
  }
}

export const faceJobService = new FaceJobService();