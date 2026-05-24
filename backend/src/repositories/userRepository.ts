import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import path from "node:path";
import { paths } from "../config/env";
import { countImageFiles } from "../lib/fs";
import { getAppPool } from "../lib/mysql";
import type { User, UserStatus } from "../types";

type UserRow = RowDataPacket & {
  id: number;
  full_name: string;
  document_id: string | null;
  face_label: string;
  status: UserStatus;
  face_sample_count: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

type NewUser = {
  fullName: string;
  documentId?: string | null;
  faceLabel: string;
  notes?: string | null;
};

function mapUser(row: UserRow): User {
  return {
    id: row.id,
    fullName: row.full_name,
    documentId: row.document_id,
    faceLabel: row.face_label,
    status: row.status,
    faceSampleCount: row.face_sample_count,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export function createFaceLabel(fullName: string) {
  const slug = fullName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 80);

  return `${slug || "usuario"}_${Date.now()}`;
}

export async function listUsers() {
  const [rows] = await getAppPool().query<UserRow[]>(
    "SELECT id, full_name, document_id, face_label, status, face_sample_count, notes, created_at, updated_at FROM users WHERE deleted_at IS NULL ORDER BY created_at DESC"
  );

  return rows.map(mapUser);
}

export async function findUserById(id: number) {
  const [rows] = await getAppPool().query<UserRow[]>(
    "SELECT id, full_name, document_id, face_label, status, face_sample_count, notes, created_at, updated_at FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1",
    [id]
  );

  return rows[0] ? mapUser(rows[0]) : null;
}

export async function findUserByFaceLabel(faceLabel: string) {
  const [rows] = await getAppPool().query<UserRow[]>(
    "SELECT id, full_name, document_id, face_label, status, face_sample_count, notes, created_at, updated_at FROM users WHERE face_label = ? AND deleted_at IS NULL LIMIT 1",
    [faceLabel]
  );

  return rows[0] ? mapUser(rows[0]) : null;
}

export async function createUser(input: NewUser) {
  const [result] = await getAppPool().execute<ResultSetHeader>(
    "INSERT INTO users (full_name, document_id, face_label, notes) VALUES (?, ?, ?, ?)",
    [input.fullName, input.documentId ?? null, input.faceLabel, input.notes ?? null]
  );

  return findUserById(result.insertId);
}

export async function updateUserStatus(id: number, status: UserStatus) {
  await getAppPool().execute("UPDATE users SET status = ? WHERE id = ? AND deleted_at IS NULL", [status, id]);
  return findUserById(id);
}

export async function softDeleteUser(id: number) {
  await getAppPool().execute("UPDATE users SET status = 'inactive', deleted_at = CURRENT_TIMESTAMP(3) WHERE id = ?", [id]);
}

export async function updateUserSampleCount(id: number, faceLabel: string) {
  const samples = await countImageFiles(path.join(paths.faceDataDir, faceLabel));
  await getAppPool().execute("UPDATE users SET face_sample_count = ? WHERE id = ?", [samples, id]);
  return samples;
}