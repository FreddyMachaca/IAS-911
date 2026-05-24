import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { env, paths } from "../config/env";
import { logger } from "../config/logger";
import { AppError } from "../lib/errors";

type PendingRequest = {
  resolve: (value: Record<string, unknown>) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
};

type RecognitionEvent = {
  type: "recognition";
  status: "recognized" | "unknown";
  label: string | null;
  confidence: number | null;
  message?: string | null;
  req_id?: string;
};

const REQUEST_TIMEOUT_MS = 8_000;
const RELOAD_TIMEOUT_MS = 30_000;

class FaceProcessManager {
  private proc: ChildProcess | null = null;
  private stdoutBuffer = "";
  private pending = new Map<string, PendingRequest>();
  private starting = false;

  start(): Promise<void> {
    if (this.proc && !this.proc.killed) return Promise.resolve();
    if (this.starting) return Promise.resolve();

    this.starting = true;
    return new Promise((resolve, reject) => {
      logger.info("Iniciando proceso facial persistente…");

      const proc = spawn(
        env.pythonExecutable,
        [paths.faceServiceScript, "serve", "--algorithm", env.face.algorithm],
        { cwd: paths.projectRoot, windowsHide: true }
      );

      const readyTimer = setTimeout(() => {
        logger.warn("El proceso facial tardó demasiado en responder — continuando de todos modos");
        resolve();
      }, 10_000);

      proc.stdout?.on("data", (chunk: Buffer) => {
        this.stdoutBuffer += chunk.toString();
        const lines = this.stdoutBuffer.split(/\r?\n/);
        this.stdoutBuffer = lines.pop() ?? "";

        for (const raw of lines) {
          const line = raw.trim();
          if (!line) continue;

          let event: Record<string, unknown>;
          try {
            event = JSON.parse(line) as Record<string, unknown>;
          } catch {
            continue;
          }

          if (event.type === "ready") {
            clearTimeout(readyTimer);
            this.starting = false;
            resolve();
            continue;
          }

          const reqId = event.req_id as string | undefined;
          if (reqId && this.pending.has(reqId)) {
            const pending = this.pending.get(reqId)!;
            this.pending.delete(reqId);
            clearTimeout(pending.timer);
            if (event.type === "error") {
              pending.reject(new Error((event.message as string) ?? "Error en proceso facial"));
            } else {
              pending.resolve(event);
            }
          }
        }
      });

      proc.stderr?.on("data", (chunk: Buffer) => {
        const text = chunk.toString().trim();
        if (text) logger.warn({ msg: text }, "face_service stderr");
      });

      proc.on("error", (err) => {
        logger.error({ err }, "Error al iniciar proceso facial");
        this.starting = false;
        clearTimeout(readyTimer);
        reject(err);
      });

      proc.on("close", (code) => {
        logger.warn({ code }, "Proceso facial terminó inesperadamente");
        this.proc = null;
        this.starting = false;
        for (const [, pending] of this.pending) {
          clearTimeout(pending.timer);
          pending.reject(new Error("Proceso facial terminado inesperadamente"));
        }
        this.pending.clear();
      });

      this.proc = proc;
    });
  }

  stop() {
    this.proc?.kill();
    this.proc = null;
  }

  async restart(): Promise<void> {
    this.stop();
    await this.start();
  }


  private async send(payload: Record<string, unknown>, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Record<string, unknown>> {
    if (!this.proc || this.proc.killed) {
      await this.start();
    }

    return new Promise((resolve, reject) => {
      const reqId = randomUUID();
      const timer = setTimeout(() => {
        this.pending.delete(reqId);
        reject(new AppError(504, "Timeout en reconocimiento facial — reintentar"));
      }, timeoutMs);

      this.pending.set(reqId, { resolve, reject, timer });
      this.proc!.stdin?.write(JSON.stringify({ ...payload, req_id: reqId }) + "\n");
    });
  }

  async predict(image: string): Promise<RecognitionEvent> {
    const result = await this.send({
      cmd: "predict",
      image,
      threshold: env.face.threshold,
    });
    return result as RecognitionEvent;
  }

  async reload(): Promise<void> {
    await this.send({ cmd: "reload" }, RELOAD_TIMEOUT_MS);
    logger.info("Modelo facial recargado en proceso persistente");
  }
}

export const faceProcessManager = new FaceProcessManager();
