import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { env, paths } from "../config/env";
import { logger } from "../config/logger";
import { insertAccessLog } from "../repositories/accessLogRepository";
import { findUserByFaceLabel } from "../repositories/userRepository";
import { turnstileService } from "./turnstileService";

type RecognitionEvent = {
  type: "recognition";
  status: "recognized" | "unknown";
  label: string | null;
  confidence: number | null;
  message?: string | null;
};

type RecognitionResult = {
  decision: "granted" | "denied" | "unknown" | "error";
  message: string;
  user: { id: number; fullName: string } | null;
  label: string | null;
  confidence: number | null;
};

type MonitorStatus = {
  running: boolean;
  startedAt: string | null;
  stoppedAt: string | null;
  lastEvent: RecognitionEvent | null;
  lastError: string | null;
};

class AccessMonitorService {
  private child: ChildProcessWithoutNullStreams | null = null;
  private status: MonitorStatus = {
    running: false,
    startedAt: null,
    stoppedAt: null,
    lastEvent: null,
    lastError: null
  };
  private lastDecisionAt = new Map<string, number>();

  getStatus() {
    return this.status;
  }

  async start() {
    if (this.child && this.status.running) return this.status;

    const args = [
      paths.faceServiceScript,
      "monitor",
      "--source",
      env.camera.source,
      "--threshold",
      String(env.face.threshold),
      "--cooldown-ms",
      String(env.face.cooldownMs),
      "--algorithm",
      env.face.algorithm
    ];

    this.child = spawn(env.pythonExecutable, args, { cwd: paths.projectRoot, windowsHide: true });
    this.status = {
      running: true,
      startedAt: new Date().toISOString(),
      stoppedAt: null,
      lastEvent: null,
      lastError: null
    };

    this.attachOutput(this.child);

    this.child.on("error", (error) => {
      this.status.lastError = error.message;
      this.status.running = false;
      logger.error({ err: error }, "Error iniciando monitor facial");
    });

    this.child.on("close", (code) => {
      this.status.running = false;
      this.status.stoppedAt = new Date().toISOString();
      if (code !== 0 && code !== null) this.status.lastError = `Monitor facial finalizo con codigo ${code}`;
      this.child = null;
    });

    return this.status;
  }

  stop() {
    if (this.child) this.child.kill();
    this.child = null;
    this.status.running = false;
    this.status.stoppedAt = new Date().toISOString();
    return this.status;
  }

  async processRecognition(event: RecognitionEvent, source = "camera"): Promise<RecognitionResult> {
    if (event.status !== "recognized" || !event.label) {
      await insertAccessLog({
        faceLabel: event.label,
        confidence: event.confidence,
        decision: "unknown",
        source,
        message: event.message ?? "Rostro sin registro"
      });
      return {
        decision: "unknown",
        message: event.message ?? "No tienes acceso",
        user: null,
        label: event.label,
        confidence: event.confidence
      };
    }

    const user = await findUserByFaceLabel(event.label);

    if (!user) {
      await insertAccessLog({
        faceLabel: event.label,
        confidence: event.confidence,
        decision: "unknown",
        source,
        message: "Etiqueta facial sin usuario"
      });
      return {
        decision: "unknown",
        message: "No tienes acceso",
        user: null,
        label: event.label,
        confidence: event.confidence
      };
    }

    if (user.status !== "active") {
      await insertAccessLog({
        userId: user.id,
        faceLabel: user.faceLabel,
        confidence: event.confidence,
        decision: "denied",
        source,
        message: "Acceso desactivado"
      });
      return {
        decision: "denied",
        message: "No tienes acceso",
        user: { id: user.id, fullName: user.fullName },
        label: user.faceLabel,
        confidence: event.confidence
      };
    }

    const result = await turnstileService.open();
    await insertAccessLog({
      userId: user.id,
      faceLabel: user.faceLabel,
      confidence: event.confidence,
      decision: result.success ? "granted" : "error",
      source,
      message: result.success ? "Molinete desbloqueado" : result.output.slice(0, 240)
    });

    return {
      decision: result.success ? "granted" : "error",
      message: result.success ? "Acceso liberado" : "Problema de reconocimiento",
      user: { id: user.id, fullName: user.fullName },
      label: user.faceLabel,
      confidence: event.confidence
    };
  }

  private attachOutput(child: ChildProcessWithoutNullStreams) {
    let stdoutBuffer = "";
    let stderrBuffer = "";

    child.stdout.on("data", (chunk) => {
      stdoutBuffer += chunk.toString();
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() ?? "";
      lines.forEach((line) => this.handleLine(line));
    });

    child.stderr.on("data", (chunk) => {
      stderrBuffer += chunk.toString();
      const lines = stderrBuffer.split(/\r?\n/);
      stderrBuffer = lines.pop() ?? "";
      lines.forEach((line) => this.handleDiagnostic(line));
    });
  }

  private handleLine(line: string) {
    const trimmed = line.trim();
    if (!trimmed) return;

    try {
      const event = JSON.parse(trimmed) as RecognitionEvent;
      if (event.type === "recognition") {
        this.status.lastEvent = event;
        this.handleRecognition(event).catch((error) => {
          logger.error({ err: error }, "Error procesando reconocimiento");
        });
      }
    } catch {
      logger.debug({ line: trimmed }, "Salida del monitor facial");
    }
  }

  private handleDiagnostic(line: string) {
    const trimmed = line.trim();
    if (!trimmed) return;
    this.status.lastError = trimmed;
    logger.warn({ line: trimmed }, "Diagnostico del monitor facial");
  }

  private async handleRecognition(event: RecognitionEvent) {
    const key = event.label ?? "unknown";
    const now = Date.now();
    const lastDecision = this.lastDecisionAt.get(key) ?? 0;
    if (now - lastDecision < env.face.cooldownMs) return;
    this.lastDecisionAt.set(key, now);

    await this.processRecognition(event);
  }
}

export const accessMonitorService = new AccessMonitorService();