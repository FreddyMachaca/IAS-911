import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";

const projectRoot = path.resolve(__dirname, "../../..");
const backendRoot = path.join(projectRoot, "backend");

dotenv.config({ path: path.join(projectRoot, ".env") });
dotenv.config({ path: path.join(backendRoot, ".env") });

function readString(name: string, fallback: string) {
  const value = process.env[name];
  return value && value.trim().length > 0 ? value.trim() : fallback;
}

function readNumber(name: string, fallback: number) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) ? value : fallback;
}

function readBoolean(name: string, fallback: boolean) {
  const value = process.env[name];
  if (!value) return fallback;
  return ["1", "true", "yes", "on"].includes(value.toLowerCase());
}

function resolvePythonExecutable() {
  const configured = process.env.PYTHON_PATH;
  if (configured && configured.trim().length > 0) return configured.trim();

  const localAppData = process.env.LOCALAPPDATA ?? "";
  const localCandidate = path.join(localAppData, "Python", "pythoncore-3.14-64", "python.exe");
  if (fs.existsSync(localCandidate)) return localCandidate;

  return "python";
}

export const paths = {
  projectRoot,
  backendRoot,
  migrationsDir: path.join(projectRoot, "database", "migrations"),
  faceServiceScript: path.join(projectRoot, "IA", "reconocimientofacial", "face_service.py"),
  faceDataDir: path.join(projectRoot, "IA", "reconocimientofacial", "Data"),
  turnstileCliScript: path.join(projectRoot, "hardware", "molinete_cli.py")
};

const faceAlgorithm = readString("FACE_ALGORITHM", "lbph").toLowerCase();

export const env = {
  nodeEnv: readString("NODE_ENV", "development"),
  port: readNumber("API_PORT", 4000),
  corsOrigin: readString("FRONTEND_ORIGIN", "http://localhost:5173"),
  autoMigrate: readBoolean("AUTO_MIGRATE", true),
  pythonExecutable: resolvePythonExecutable(),
  db: {
    host: readString("DB_HOST"),
    port: readNumber("DB_PORT"),
    name: readString("DB_NAME"),
    user: readString("DB_USER"),
    password: readString("DB_PASSWORD")
  },
  camera: {
    source: readString("CAMERA_SOURCE", "0"),
    autostart: readBoolean("ACCESS_MONITOR_AUTOSTART", true)
  },
  face: {
    algorithm: faceAlgorithm,
    threshold: readNumber("FACE_THRESHOLD", faceAlgorithm === "eigen" ? 8000 : 110),
    cooldownMs: readNumber("FACE_COOLDOWN_MS", 5000)
  },
  turnstile: {
    enabled: readBoolean("TURNSTILE_ENABLED", true),
    simulation: readBoolean("TURNSTILE_SIMULATION", false),
    ip: readString("TURNSTILE_IP", "192.168.0.201"),
    port: readNumber("TURNSTILE_PORT", 14370),
    timeout: readNumber("TURNSTILE_TIMEOUT", 4000),
    password: readString("TURNSTILE_PASSWORD", ""),
    openSeconds: readNumber("TURNSTILE_OPEN_SECONDS", 5)
  }
};