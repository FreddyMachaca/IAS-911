import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { getAppPool } from "../lib/mysql";
import type { AccessDecision, AccessLog } from "../types";

type AccessLogRow = RowDataPacket & {
  id: number;
  user_id: number | null;
  full_name: string | null;
  face_label: string | null;
  confidence: string | number | null;
  decision: AccessDecision;
  source: string;
  message: string | null;
  created_at: string;
};

type NewAccessLog = {
  userId?: number | null;
  faceLabel?: string | null;
  confidence?: number | null;
  decision: AccessDecision;
  source?: string;
  message?: string | null;
};

function mapAccessLog(row: AccessLogRow): AccessLog {
  return {
    id: row.id,
    userId: row.user_id,
    fullName: row.full_name,
    faceLabel: row.face_label,
    confidence: row.confidence === null ? null : Number(row.confidence),
    decision: row.decision,
    source: row.source,
    message: row.message,
    createdAt: row.created_at
  };
}

export async function listAccessLogs(limit = 80) {
  const [rows] = await getAppPool().query<AccessLogRow[]>(
    `SELECT access_logs.id, access_logs.user_id, users.full_name, access_logs.face_label, access_logs.confidence, access_logs.decision, access_logs.source, access_logs.message, access_logs.created_at
     FROM access_logs
     LEFT JOIN users ON users.id = access_logs.user_id
     ORDER BY access_logs.created_at DESC
     LIMIT ?`,
    [limit]
  );

  return rows.map(mapAccessLog);
}

export async function insertAccessLog(input: NewAccessLog) {
  const [result] = await getAppPool().execute<ResultSetHeader>(
    "INSERT INTO access_logs (user_id, face_label, confidence, decision, source, message) VALUES (?, ?, ?, ?, ?, ?)",
    [input.userId ?? null, input.faceLabel ?? null, input.confidence ?? null, input.decision, input.source ?? "camera", input.message ?? null]
  );

  return result.insertId;
}