import type {
  AttendanceRecord,
  AuditEntry,
  AuthSession,
  CourseSession,
  DeviceRebindRequest,
  DirectoryUser,
  FraudFlag,
  ITLockoutState,
  PolicySettings,
  QRToken,
  ReverifyPrompt,
  ServiceHealthItem,
} from '../types/attendance';

// Auth Bearer token lives strictly in JS memory (never localStorage/sessionStorage)
let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;
  constructor(message: string, status: number, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  const res = await fetch(`/api${path}`, {
    ...options,
    headers,
  });

  const isJson = res.headers.get('content-type')?.includes('application/json');
  if (!res.ok) {
    const errBody = isJson ? ((await res.json()) as Record<string, unknown>) : {};
    throw new ApiError(
      typeof errBody.error === 'string' ? errBody.error : `Request failed (${res.status})`,
      res.status,
      errBody
    );
  }
  return (isJson ? await res.json() : await res.text()) as T;
}

export interface AuthStatusResponse {
  itSetupRequired: boolean;
  itUsingEnvOverride: boolean;
  itRegisterCodeConfigured: boolean;
  itLockout: ITLockoutState;
}

export interface MFAChallengeResponse {
  mfaRequired: true;
  challengeId: string;
  expiresAt: number;
  previewCode: string;
  email: string;
}

export interface AuthSuccessResponse {
  token: string;
  authSession: AuthSession;
  user: DirectoryUser;
  redirectToRebind?: boolean;
  itLockout?: ITLockoutState;
}

export interface AuditChainStatus {
  valid: boolean;
  verifiedCount: number;
  brokenAtId: string | null;
  headHash: string;
}

export interface BootstrapResponse {
  authSession: AuthSession;
  users: DirectoryUser[];
  sessions: CourseSession[];
  attendance: AttendanceRecord[];
  fraudFlags: FraudFlag[];
  rebindRequests: DeviceRebindRequest[];
  auditLog: AuditEntry[];
  policySettings: PolicySettings;
  reverifyPrompt: ReverifyPrompt | null;
  qrToken: QRToken | null;
  chainStatus: AuditChainStatus | null;
}

export interface StudentLocationFix {
  lat: number;
  lng: number;
  accuracyMeters: number | null;
  capturedAt: number;
}

export interface StudentRegistrationStartPayload {
  name: string;
  matricNumber: string;
  department: string;
  level: string;
  email: string;
  phone: string;
  password: string;
  confirmPassword: string;
  otpChannel: 'email' | 'phone';
}

export interface StudentRegistrationOTPResponse {
  ok: true;
  challengeId: string;
  expiresAt: number;
  channel: 'email' | 'phone';
  maskedDestination: string;
  deliveryMode: 'live' | 'preview';
  providerNote: string;
  spamNotice: string;
  previewCode?: string;
}

export interface AdminHealthResponse {
  services: ServiceHealthItem[];
  metrics: {
    queueDepth: number;
    processedWrites: number;
    totalRequests: number;
    errorRatePct: number;
    itUsingEnvOverride: boolean;
    auditChainValid: boolean;
    auditVerifiedCount: number;
    mongo?: {
      status: 'connected' | 'fallback' | 'connecting';
      configured: boolean;
      dbName: string;
      latencyMs: number | null;
      detail: string;
      collections: Record<string, number> | null;
    };
  };
  safeguards: Array<{ id: string; label: string; active: boolean }>;
}

export interface StudentReviewResponse {
  student: DirectoryUser;
  hasPasswordCredential: boolean;
  hasEncryptedEmbedding: boolean;
  stats: {
    enrolledCoursesCount: number;
    attendanceCount: number;
    fraudFlagCount: number;
    rebindCount: number;
  };
  enrolledCourses: Array<{
    id: string;
    courseCode: string;
    title: string;
    section: string;
    status: string;
  }>;
}

export interface ITAccountSummary {
  id: string;
  name: string;
  email: string;
  universityId: string;
  department: string;
  hasPasswordCredential: boolean;
  authMethod: 'env_override' | 'scrypt_hash' | 'unconfigured';
  isPrimary: boolean;
}

export interface ITAccountDirectoryResponse {
  source: 'mongodb' | 'local_fallback';
  mongo: {
    status: 'connected' | 'fallback' | 'connecting';
    configured: boolean;
    dbName: string;
    latencyMs: number | null;
    detail: string;
  };
  total: number;
  accounts: ITAccountSummary[];
}

export interface AllAccountSummary {
  id: string;
  name: string;
  email: string;
  universityId: string;
  matricNumber: string | null;
  department: string;
  level: string | null;
  phone: string | null;
  role: 'student' | 'teacher' | 'it';
  accountStatus: 'active' | 'suspended';
  suspendedAt: string | null;
  suspendedReason: string | null;
  hasPasswordCredential: boolean;
  authMethod: 'env_override' | 'scrypt_hash' | 'unconfigured';
  isPrimary: boolean;
  embeddingStatus: 'active' | 'pending' | 'deleted';
  enrolledCoursesCount: number;
  attendanceCount: number;
}

export interface AllAccountsDirectoryResponse {
  source: 'mongodb' | 'local_fallback';
  mongo: {
    status: 'connected' | 'fallback' | 'connecting';
    configured: boolean;
    dbName: string;
    latencyMs: number | null;
    detail: string;
  };
  total: number;
  counts: {
    student: number;
    teacher: number;
    it: number;
    suspended: number;
  };
  accounts: AllAccountSummary[];
}

// Deterministic client-side normalized numeric embedding (no raw photos transmitted)
export function makeEmbeddingVector(seed: number): number[] {
  const vec: number[] = [];
  for (let i = 0; i < 16; i++) {
    vec.push(Math.sin(seed * (i + 1) * 1.13));
  }
  const norm = Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0)) || 1;
  return vec.map((v) => Number((v / norm).toFixed(5)));
}

export const STUDENT_SEED_BY_ID: Record<string, number> = {
  'u-stu-1': 11,
  'u-stu-2': 23,
  'u-stu-3': 37,
  'u-stu-4': 41,
  'u-stu-5': 53,
  'u-stu-7': 67,
};

export interface CampusSessionSummary {
  id: string;
  courseCode: string;
  title: string;
  section: string;
  room: string;
  status: 'scheduled' | 'live' | 'completed' | 'cancelled' | 'cancelled_midway';
  scheduledStart: string;
  scheduledEnd: string;
  beaconLat: number;
  beaconLng: number;
}

export interface CampusSummaryResponse {
  campusName: string;
  shortLocation: string;
  sessions: CampusSessionSummary[];
}

export const api = {
  getCampusSummary: () => request<CampusSummaryResponse>('/campus/summary'),

  getAuthStatus: () => request<AuthStatusResponse>('/auth/status'),

  setupITAdmin: (password: string, confirmPassword: string, name?: string, email?: string) =>
    request<{ ok: boolean; email?: string; message: string }>('/auth/it/setup', {
      method: 'POST',
      body: JSON.stringify({ password, confirmPassword, name, email }),
    }),

  registerITStaff: (payload: {
    name: string;
    email: string;
    department: string;
    password: string;
    confirmPassword: string;
    inviteCode: string;
  }) =>
    request<{ ok: boolean; user: DirectoryUser; message: string }>('/auth/it/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  loginStudent: (
    identifier: string,
    password: string,
    deviceFingerprint: string,
    simulateUnrecognizedDevice: boolean,
    location: StudentLocationFix
  ) =>
    request<AuthSuccessResponse>('/auth/student/login', {
      method: 'POST',
      body: JSON.stringify({
        identifier,
        password,
        deviceFingerprint,
        simulateUnrecognizedDevice,
        location,
      }),
    }),

  startStudentRegistration: (payload: StudentRegistrationStartPayload) =>
    request<StudentRegistrationOTPResponse>('/auth/student/register/start', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  resendStudentRegistrationOTP: (challengeId: string, otpChannel?: 'email' | 'phone') =>
    request<StudentRegistrationOTPResponse>('/auth/student/register/resend', {
      method: 'POST',
      body: JSON.stringify({ challengeId, otpChannel }),
    }),

  verifyStudentRegistration: (
    challengeId: string,
    code: string,
    location: StudentLocationFix
  ) =>
    request<AuthSuccessResponse>('/auth/student/register/verify', {
      method: 'POST',
      body: JSON.stringify({ challengeId, code, location }),
    }),

  loginTeacherSSO: (email: string) =>
    request<AuthSuccessResponse>('/auth/teacher/sso', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),

  loginTeacherCreds: (email: string, password: string) =>
    request<MFAChallengeResponse>('/auth/teacher/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  verifyTeacherMFA: (challengeId: string, code: string) =>
    request<AuthSuccessResponse>('/auth/teacher/mfa', {
      method: 'POST',
      body: JSON.stringify({ challengeId, code }),
    }),

  loginITCreds: (email: string, password: string) =>
    request<MFAChallengeResponse>('/auth/it/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  verifyITMFA: (challengeId: string, code: string) =>
    request<AuthSuccessResponse>('/auth/it/mfa', {
      method: 'POST',
      body: JSON.stringify({ challengeId, code }),
    }),

  logout: () =>
    request<{ ok: boolean }>('/auth/logout', { method: 'POST' }),

  bootstrap: () => request<BootstrapResponse>('/bootstrap'),

  // Student Enrollment & Data Deletion
  enroll: (embedding: number[], deviceLabel: string, deviceFingerprint: string) =>
    request<{ ok: boolean; user: DirectoryUser; consentRecordId: string }>('/enroll', {
      method: 'POST',
      body: JSON.stringify({
        consentAccepted: true,
        embedding,
        deviceLabel,
        deviceFingerprint,
      }),
    }),

  deleteMyEnrollment: () =>
    request<{ ok: boolean; user: DirectoryUser }>('/enroll/me', { method: 'DELETE' }),

  // Sessions & QR (Teacher / IT)
  startSession: (sessionId: string) =>
    request<{ session: CourseSession; qrToken: QRToken | null }>('/sessions', {
      method: 'POST',
      body: JSON.stringify({ sessionId }),
    }),

  endSession: (sessionId: string) =>
    request<{ session: CourseSession }>(`/sessions/${encodeURIComponent(sessionId)}/end`, {
      method: 'POST',
    }),

  cancelSession: (sessionId: string, reason: string, singleOccurrenceOnly: boolean) =>
    request<{ session: CourseSession }>(`/sessions/${encodeURIComponent(sessionId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason, singleOccurrenceOnly }),
    }),

  getSessionQR: (sessionId: string) =>
    request<{ qrToken: QRToken | null }>(`/sessions/${encodeURIComponent(sessionId)}/qr`),

  // Server-enforced step-order check-in pipeline
  startCheckInChallenge: (sessionId: string) =>
    request<{ flowId: string; expiresAt: number; degradedMode: boolean; beaconUuid: string; room: string }>(
      '/checkin/challenge',
      { method: 'POST', body: JSON.stringify({ sessionId }) }
    ),

  verifyCheckInFace: (flowId: string, embedding?: number[], simulateFail = false) =>
    request<{ ok: boolean; faceScore: number | null; threshold?: number; degradedMode: boolean }>(
      '/checkin/face',
      { method: 'POST', body: JSON.stringify({ flowId, embedding, simulateFail }) }
    ),

  verifyCheckInQR: (flowId: string, opts: { qrPayload?: string; useActiveProjectorToken?: boolean; simulateReplay?: boolean }) =>
    request<{ ok: boolean; qrTokenId: string }>('/checkin/qr', {
      method: 'POST',
      body: JSON.stringify({ flowId, ...opts }),
    }),

  verifyCheckInLocation: (flowId: string, beaconUuid: string | null) =>
    request<{ ok: boolean; method: string; distanceMeters: number }>('/checkin/location', {
      method: 'POST',
      body: JSON.stringify({ flowId, beaconUuid }),
    }),

  finalizeCheckIn: (flowId: string, deviceFingerprint: string, simulateDeviceMismatch = false) =>
    request<{ ok: boolean; queued: boolean; record: AttendanceRecord }>('/checkin', {
      method: 'POST',
      body: JSON.stringify({ flowId, deviceFingerprint, simulateDeviceMismatch }),
    }),

  requestManualVerification: (sessionId: string, note: string) =>
    request<{ ok: boolean; record: AttendanceRecord }>('/checkin/manual-verification', {
      method: 'POST',
      body: JSON.stringify({ sessionId, note }),
    }),

  // Random Mid-Session Re-Verification
  triggerReverify: (sessionId: string) =>
    request<{ reverifyPrompt: ReverifyPrompt }>('/checkin/reverify/trigger', {
      method: 'POST',
      body: JSON.stringify({ sessionId }),
    }),

  respondReverify: (confirmed: boolean) =>
    request<{ ok: boolean; flagged?: boolean; reverifyPrompt: ReverifyPrompt }>('/checkin/reverify', {
      method: 'POST',
      body: JSON.stringify({ confirmed }),
    }),

  // Device Re-Bind
  requestRebindOTP: () =>
    request<{ challengeId: string; expiresAt: number; previewCode: string; email: string }>(
      '/device/rebind/otp',
      { method: 'POST' }
    ),

  submitRebindRequest: (payload: {
    newDeviceLabel: string;
    deviceFingerprint: string;
    method: 'face_plus_otp' | 'admin_manual';
    failedFaceAttempts: number;
    challengeId?: string;
    otpCode?: string;
  }) =>
    request<{ ok: boolean; approved: boolean; request: DeviceRebindRequest; user: DirectoryUser }>(
      '/device/rebind-request',
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  // Teacher Overrides & CSV Export
  overrideAttendance: (
    sessionId: string,
    studentId: string,
    status: 'present' | 'absent' | 'manual_override' | 'flagged',
    reason: string,
    escalateToIT: boolean
  ) =>
    request<{ ok: boolean; record: AttendanceRecord }>(
      `/attendance/${encodeURIComponent(sessionId)}/override`,
      {
        method: 'POST',
        body: JSON.stringify({ sessionId, studentId, status, reason, escalateToIT }),
      }
    ),

  exportCourseCsv: async (courseCode: string): Promise<string> => {
    const res = await fetch(`/api/reports/course/${encodeURIComponent(courseCode)}/export`, {
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
    });
    if (!res.ok) {
      throw new ApiError('Unable to export CSV report.', res.status);
    }
    return res.text();
  },

  // IT Admin Actions
  resolveFraudFlag: (flagId: string, resolution: 'resolved' | 'escalated' | 'dismissed', note: string) =>
    request<{ ok: boolean; flag: FraudFlag }>(
      `/admin/fraud-queue/${encodeURIComponent(flagId)}/resolve`,
      { method: 'POST', body: JSON.stringify({ resolution, note }) }
    ),

  decideRebindRequest: (requestId: string, decision: 'approved' | 'rejected') =>
    request<{ ok: boolean; request: DeviceRebindRequest }>(
      `/device/rebind-request/${encodeURIComponent(requestId)}/decide`,
      { method: 'POST', body: JSON.stringify({ decision }) }
    ),

  resetEnrollment: (userId: string) =>
    request<{ ok: boolean; user: DirectoryUser }>(
      `/admin/enrollments/${encodeURIComponent(userId)}/reset`,
      { method: 'POST' }
    ),

  purgeEnrollment: (userId: string) =>
    request<{ ok: boolean; user: DirectoryUser }>(
      `/admin/enrollments/${encodeURIComponent(userId)}`,
      { method: 'DELETE' }
    ),

  getStudentReview: (userId: string) =>
    request<StudentReviewResponse>(`/admin/students/${encodeURIComponent(userId)}`),

  deleteStudentAccount: (userId: string) =>
    request<{ ok: boolean; deletedUserId: string; deletedEmail: string }>(
      `/admin/students/${encodeURIComponent(userId)}`,
      { method: 'DELETE' }
    ),

  getITUsers: () => request<ITAccountDirectoryResponse>('/admin/it-users'),

  createITUser: (payload: {
    name: string;
    email: string;
    universityId?: string;
    department: string;
    password: string;
  }) =>
    request<{ ok: boolean; user: DirectoryUser }>('/admin/it-users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  impersonateStudent: (identifier: string) =>
    request<AuthSuccessResponse>('/admin/impersonate-student', {
      method: 'POST',
      body: JSON.stringify({ email: identifier }),
    }),

  getAllAccounts: () => request<AllAccountsDirectoryResponse>('/admin/accounts'),

  setAccountStatus: (userId: string, status: 'active' | 'suspended', reason?: string) =>
    request<{ ok: boolean; user: DirectoryUser }>(
      `/admin/accounts/${encodeURIComponent(userId)}/status`,
      { method: 'PATCH', body: JSON.stringify({ status, reason }) }
    ),

  deleteAccount: (userId: string) =>
    request<{ ok: boolean; deletedUserId: string; deletedEmail: string; deletedRole: string }>(
      `/admin/accounts/${encodeURIComponent(userId)}`,
      { method: 'DELETE' }
    ),

  impersonateAccount: (target: string) =>
    request<AuthSuccessResponse>('/admin/impersonate-account', {
      method: 'POST',
      body: JSON.stringify({ userId: target }),
    }),

  bulkImportStudents: (rows: Array<{ name: string; universityId: string; email: string; department: string }>) =>
    request<{ ok: boolean; imported: number; users: DirectoryUser[] }>(
      '/admin/enrollments/bulk-import',
      { method: 'POST', body: JSON.stringify({ rows }) }
    ),

  verifyAuditChain: () => request<AuditChainStatus>('/admin/audit-log/verify'),

  updateSettings: (partial: Partial<PolicySettings>) =>
    request<PolicySettings>('/admin/settings', {
      method: 'PATCH',
      body: JSON.stringify(partial),
    }),

  getAdminHealth: () => request<AdminHealthResponse>('/admin/health'),

  reconnectMongo: () =>
    request<{
      ok: boolean;
      mongo: {
        status: 'connected' | 'fallback' | 'connecting';
        configured: boolean;
        dbName: string;
        latencyMs: number | null;
        detail: string;
      };
    }>('/admin/mongo/reconnect', { method: 'POST' }),
};
