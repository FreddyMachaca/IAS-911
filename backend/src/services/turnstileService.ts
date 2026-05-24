import { spawn } from "node:child_process";
import { env, paths } from "../config/env";
import { logger } from "../config/logger";
import { toErrorMessage } from "../lib/errors";

type TurnstileResult = {
  success: boolean;
  simulated: boolean;
  output: string;
};

class TurnstileService {
  async open(seconds = env.turnstile.openSeconds): Promise<TurnstileResult> {
    if (!env.turnstile.enabled || env.turnstile.simulation) {
      return { success: true, simulated: true, output: "molinete simulado" };
    }

    return this.runCli(["open", "--seconds", String(seconds)]);
  }

  async test(): Promise<TurnstileResult> {
    if (!env.turnstile.enabled || env.turnstile.simulation) {
      return { success: true, simulated: true, output: "comunicacion simulada" };
    }

    return this.runCli(["test"]);
  }

  async normalOpen(): Promise<TurnstileResult> {
    if (!env.turnstile.enabled || env.turnstile.simulation) {
      return { success: true, simulated: true, output: "normal abierto simulado" };
    }

    return this.runCli(["normal-open"]);
  }

  async normalClose(): Promise<TurnstileResult> {
    if (!env.turnstile.enabled || env.turnstile.simulation) {
      return { success: true, simulated: true, output: "normal cerrado simulado" };
    }

    return this.runCli(["normal-close"]);
  }

  private runCli(actionArgs: string[]) {
    const args = [
      paths.turnstileCliScript,
      ...actionArgs,
      "--ip",
      env.turnstile.ip,
      "--port",
      String(env.turnstile.port),
      "--timeout",
      String(env.turnstile.timeout),
      "--password",
      env.turnstile.password
    ];

    return new Promise<TurnstileResult>((resolve) => {
      const child = spawn(env.pythonExecutable, args, { cwd: paths.projectRoot, windowsHide: true });
      const output: string[] = [];
      const timeout = setTimeout(() => child.kill(), env.turnstile.timeout + 5000);

      child.stdout.on("data", (chunk) => output.push(chunk.toString()));
      child.stderr.on("data", (chunk) => output.push(chunk.toString()));
      child.on("error", (error) => {
        clearTimeout(timeout);
        logger.error({ err: error }, "Error ejecutando molinete");
        resolve({ success: false, simulated: false, output: toErrorMessage(error) });
      });
      child.on("close", (code) => {
        clearTimeout(timeout);
        resolve({ success: code === 0, simulated: false, output: output.join("").trim() });
      });
    });
  }
}

export const turnstileService = new TurnstileService();