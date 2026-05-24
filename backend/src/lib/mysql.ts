import mysql, { type Pool, type PoolConnection } from "mysql2/promise";
import { env } from "../config/env";

let appPool: Pool | null = null;

export function createOperationalPool(includeDatabase = true) {
  return mysql.createPool({
    host: env.db.host,
    port: env.db.port,
    user: env.db.user,
    password: env.db.password,
    database: includeDatabase ? env.db.name : undefined,
    waitForConnections: true,
    connectionLimit: 10,
    multipleStatements: true,
    dateStrings: true,
    timezone: "Z"
  });
}

export function getAppPool() {
  if (!appPool) appPool = createOperationalPool(true);
  return appPool;
}

export async function closeAppPool() {
  if (!appPool) return;
  await appPool.end();
  appPool = null;
}

export async function withTransaction<T>(pool: Pool, callback: (connection: PoolConnection) => Promise<T>) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await callback(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}