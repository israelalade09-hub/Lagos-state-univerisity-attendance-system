export type UserRole = 'student' | 'teacher' | 'it';

export type AuthMethod =
  | 'student_device'
  | 'teacher_sso'
  | 'teacher_password_mfa'
  | 'it_password_mfa';

export interface AuthSession {
  role: UserRole;
  userId: string;
  name: string;
  email: string;
  universityId: string;
  authMethod: AuthMethod;
  mfaVerified: boolean;
  deviceMatchStatus: 'verified' | 'unrecognized' | 'not_required';
  signedInAt: string;
  impersonatedBy?: {
    userId: string;
    name: string;
    email: string;
  };
}

export interface DirectoryUser {
  id: string;
  name: string;
  universityId: string;
  matricNumber?: string | null;
  email: string;
  phone?: string | null;
  role: UserRole;
  department: string;
  level?: string | null;
  emailVerifiedAt?: string | null;
  phoneVerifiedAt?: string | null;
  verifiedVia?: 'email' | 'phone' | null;
  enrolledAt: string | null;
  consentRecordId: string | null;
  embeddingStatus: 'active' | 'pending' | 'deleted';
  boundDeviceFingerprint: string | null;
  deviceLabel: string | null;
  previousDeviceId: string | null;
  accessibilityFallback: boolean;
  assignedCourseCodes?: string[];
  accountStatus?: 'active' | 'suspended';
  suspendedAt?: string | null;
  suspendedReason?: string | null;
  passwordDemo?: string;
}

export type SessionStatus =
  | 'scheduled'
  | 'live'
  | 'completed'
  | 'cancelled'
  | 'cancelled_midway';

export interface CourseSession {
  id: string;
  courseCode: string;
  title: string;
  section: string;
  teacherId: string;
  teacherName: string;
  room: string;
  beaconUuid: string;
  beaconLat?: number;
  beaconLng?: number;
  scheduledStart: string;
  scheduledEnd: string;
  durationMinutes: number;
  isRecurring: boolean;
  status: SessionStatus;
  enrolledStudentIds: string[];
  cancelledBy?: string | null;
  cancellationReason?: string | null;
  cancelledAt?: string | null;
}

export interface QRToken {
  id: string;
  sessionId: string;
  payload: string;
  signature: string;
  issuedAt: number;
  expiresAt: number;
}

export type AttendanceStatus =
  | 'present'
  | 'flagged'
  | 'manual_override'
  | 'manual_verification'
  | 'absent';

export interface AttendanceRecord {
  id: string;
  sessionId: string;
  userId: string;
  faceMatchScore: number | null;
  qrTokenId: string | null;
  locationVerified: boolean;
  deviceVerified: boolean;
  degradedMode: boolean;
  status: AttendanceStatus;
  overrideReason?: string | null;
  overrideBy?: string | null;
  createdAt: string;
}

export type FraudFlagType =
  | 'device_mismatch'
  | 'reverify_failed'
  | 'face_fail'
  | 'qr_replay';

export type FraudSeverity = 'high' | 'medium' | 'low';

export interface FraudFlag {
  id: string;
  attendanceRecordId: string | null;
  sessionId: string;
  userId: string;
  studentName: string;
  courseCode: string;
  flagType: FraudFlagType;
  severity: FraudSeverity;
  details: string;
  createdAt: string;
  reviewedBy: string | null;
  resolution: 'pending' | 'resolved' | 'escalated' | 'dismissed';
  resolutionNote?: string | null;
}

export interface DeviceRebindRequest {
  id: string;
  userId: string;
  studentName: string;
  universityId: string;
  oldDeviceFingerprint: string;
  oldDeviceLabel: string;
  newDeviceFingerprint: string;
  newDeviceLabel: string;
  verificationMethod: 'face_plus_otp' | 'admin_manual';
  failedFaceAttempts: number;
  status: 'pending' | 'approved' | 'rejected';
  requestedAt: string;
  reviewedBy: string | null;
}

export type AuditCategory =
  | 'auth'
  | 'checkin'
  | 'override'
  | 'cancel'
  | 'fraud'
  | 'rebind'
  | 'enrollment'
  | 'system';

export interface AuditEntry {
  id: string;
  timestamp: string;
  actorRole: UserRole | 'system';
  actorName: string;
  category: AuditCategory;
  action: string;
  details: string;
}

export interface PolicySettings {
  faceSimilarityThreshold: number;
  qrRotationSeconds: number;
  beaconRadiusMeters: number;
  reverifyIntervalMinutes: number;
  gracefulDegradationQrLocationOnly: boolean;
  deviceBindingEnforced: boolean;
}

export interface ServiceHealthItem {
  id: string;
  name: string;
  status: 'nominal' | 'degraded' | 'offline';
  latencyMs: number;
  errorRatePct: number;
  detail: string;
}

export interface ReverifyPrompt {
  id: string;
  sessionId: string;
  courseCode: string;
  room: string;
  targetUserId: string;
  triggeredAt: number;
  expiresAt: number;
  triggeredBy: string;
  status: 'active' | 'confirmed' | 'expired';
}

export interface ToastMessage {
  id: string;
  title: string;
  detail?: string;
  tone: 'ok' | 'warn' | 'err' | 'neutral';
}

export interface ITLockoutState {
  failedAttempts: number;
  lockedUntil: number | null;
}

export interface VeriRollState {
  theme: 'dark' | 'light';
  authSession: AuthSession | null;
  pendingRebindRedirect: boolean;
  itLockout: ITLockoutState;
  users: DirectoryUser[];
  sessions: CourseSession[];
  attendance: AttendanceRecord[];
  fraudFlags: FraudFlag[];
  rebindRequests: DeviceRebindRequest[];
  auditLog: AuditEntry[];
  policySettings: PolicySettings;
  reverifyPrompt: ReverifyPrompt | null;
}
