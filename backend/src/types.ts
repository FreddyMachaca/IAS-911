export type UserStatus = "active" | "inactive";
export type AccessDecision = "granted" | "denied" | "unknown" | "error";

export type User = {
  id: number;
  fullName: string;
  documentId: string | null;
  faceLabel: string;
  status: UserStatus;
  faceSampleCount: number;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AccessLog = {
  id: number;
  userId: number | null;
  fullName: string | null;
  faceLabel: string | null;
  confidence: number | null;
  decision: AccessDecision;
  source: string;
  message: string | null;
  createdAt: string;
};