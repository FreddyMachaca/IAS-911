import path from "node:path";
import { env } from "../config/env";
import { logger } from "../config/logger";
import { createOperationalPool } from "../lib/mysql";

function escapeIdentifier(value: string) {
  if (!/^[a-zA-Z0-9_]+$/.test(value)) throw new Error(`Nombre de base de datos invalido: ${value}`);
  return `\`${value}\``;
}

export async function ensureDatabaseExists() {
  const pool = createOperationalPool(false);
  try {
    await pool.query(
      `CREATE DATABASE IF NOT EXISTS ${escapeIdentifier(env.db.name)} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
  } finally {
    await pool.end();
  }
}

export function getUpSqlBlock(sqlContent: string) {
  const upMarker = "-- migrate:up";
  const downMarker = "-- migrate:down";
  const upIndex = sqlContent.toLowerCase().indexOf(upMarker);
  if (upIndex === -1) return sqlContent.trim();
  const downIndex = sqlContent.toLowerCase().indexOf(downMarker);
  return sqlContent.slice(upIndex + upMarker.length, downIndex === -1 ? undefined : downIndex).trim();
}

export function joinPath(...parts: string[]) {
  return path.join(...parts);
}

export function logScriptStart(name: string, target: string) {
  logger.info({ script: name, target }, "Script iniciado");
}

export function logScriptEnd(name: string) {
  logger.info({ script: name }, "Script finalizado");
}