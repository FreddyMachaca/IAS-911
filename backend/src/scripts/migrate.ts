import type { RowDataPacket } from "mysql2/promise";
import { paths } from "../config/env";
import { logger } from "../config/logger";
import { readSqlFiles, readTextFile } from "../lib/fs";
import { createOperationalPool, withTransaction } from "../lib/mysql";
import { ensureDatabaseExists, getUpSqlBlock, joinPath, logScriptEnd, logScriptStart } from "./common";

type NextBatchRow = RowDataPacket & {
  next_batch: number | null;
};

type ExecutedMigrationRow = RowDataPacket & {
  name: string;
};

async function ensureMigrationsTable() {
  const pool = createOperationalPool();

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS migrations (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        name VARCHAR(255) NOT NULL,
        batch INT NOT NULL,
        executed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (id),
        UNIQUE KEY uq_migrations_name (name)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  } finally {
    await pool.end();
  }
}

async function getNextBatch(pool: ReturnType<typeof createOperationalPool>) {
  const [rows] = await pool.query<NextBatchRow[]>("SELECT COALESCE(MAX(batch), 0) + 1 AS next_batch FROM migrations");
  return rows[0]?.next_batch ?? 1;
}

async function getExecutedMigrations(pool: ReturnType<typeof createOperationalPool>) {
  const [rows] = await pool.query<ExecutedMigrationRow[]>("SELECT name FROM migrations ORDER BY name ASC");
  return new Set(rows.map((row) => row.name));
}

export async function runMigrations() {
  logScriptStart("migrate", paths.migrationsDir);

  await ensureDatabaseExists();
  await ensureMigrationsTable();

  const pool = createOperationalPool();

  try {
    const files = await readSqlFiles(paths.migrationsDir);
    const executed = await getExecutedMigrations(pool);
    const batch = await getNextBatch(pool);

    for (const fileName of files) {
      if (executed.has(fileName)) {
        logger.info({ fileName }, "Migracion omitida");
        continue;
      }

      const filePath = joinPath(paths.migrationsDir, fileName);
      const sqlContent = await readTextFile(filePath);
      const upSql = getUpSqlBlock(sqlContent);

      await withTransaction(pool, async (connection) => {
        await connection.query("SET time_zone = '+00:00'");
        await connection.query(upSql);
        await connection.query("INSERT INTO migrations (name, batch) VALUES (?, ?)", [fileName, batch]);
      });

      logger.info({ fileName, batch }, "Migracion aplicada");
    }
  } finally {
    await pool.end();
    logScriptEnd("migrate");
  }
}

if (require.main === module) {
  runMigrations().catch((error) => {
    logger.error({ err: error }, "Error ejecutando migraciones");
    process.exitCode = 1;
  });
}