import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { DEFAULT_STATE, DEMO_ACCOUNTS } from '../data/seedData';
import {
  AttendanceRecord,
  AuditCategory,
  AuditEntry,
  AuthSession,
  CourseSession,
  DeviceRebindRequest,
  DirectoryUser,
  FraudFlag,
  FraudFlagType,
  PolicySettings,
  QRToken,
  ToastMessage,
  UserRole,
  VeriRollState,
} from '../types/attendance';

const STORAGE_KEY = 'veriroll_state_v1';

function randomHex(len: number): string {
  const chars = 'abcdef0123456789';
  let out = '';
  for (let i = 0; i < len; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function makeQRToken(sessionId: string, ttlSeconds: number): QRToken {
  const issuedAt = Date.now();
  const expiresAt = issuedAt + ttlSeconds * 1000;
  const id = `QRT-${Math.floor(1000 + Math.random() * 9000)}`;
  const signature = `hmac_${randomHex(10)}`;
  const payload = JSON.stringify({
    sid: sessionId,
    tid: id,
    exp: Math.floor(expiresAt / 1000),
    sig: signature,
  });
  return { id, sessionId, payload, signature, issuedAt, expiresAt };
}

function loadInitialState(): VeriRollState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw) as Partial<VeriRollState>;
    return {
      ...DEFAULT_STATE,
      ...parsed,
      policySettings: {
        ...DEFAULT_STATE.policySettings,
        ...(parsed.policySettings ?? {}),
      },
      itLockout: {
        ...DEFAULT_STATE.itLockout,
        ...(parsed.itLockout ?? {}),
      },
    };
  } catch {
    return DEFAULT_STATE;
  }
}

interface LoginResult {
  ok: boolean;
  error?: string;
  redirectToRebind?: boolean;
}

interface CheckInInput {
  sessionId: string;
  faceMatchScore: number | null;
  qrTokenId: string | null;
  locationVerified: boolean;
  deviceVerified: boolean;
  degradedMode: boolean;
}

interface VeriRollContextValue {
  state: VeriRollState;
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  qrToken: QRToken | null;
  qrSecondsLeft: number;
  toggleTheme: () => void;
  loginStudent: (
    identifier: string,
    password: string,
    simulateUnrecognizedDevice: boolean
  ) => LoginResult;
  loginTeacher: (
    email: string,
    password: string,
    method: 'teacher_sso' | 'teacher_password_mfa',
    mfaVerified: boolean
  ) => LoginResult;
  loginIT: (email: string, password: string, mfaCode: string) => LoginResult;
  resetITLockout: () => void;
  logout: () => void;
  clearPendingRebindRedirect: () => void;
  completeCheckIn: (input: CheckInInput) => void;
  flagCheckInFailure: (
    sessionId: string,
    flagType: FraudFlagType,
    details: string,
    score?: number | null
  ) => void;
  requestManualVerification: (sessionId: string, note: string) => void;
  respondToReverify: (confirmed: boolean) => void;
  submitEnrollment: (deviceLabel: string) => void;
  requestDataDeletion: (userId: string) => void;
  submitDeviceRebind: (
    newDeviceLabel: string,
    method: 'face_plus_otp' | 'admin_manual',
    failedFaceAttempts: number
  ) => void;
  startSession: (sessionId: string) => void;
  endSession: (sessionId: string) => void;
  cancelSession: (
    sessionId: string,
    reason: string,
    singleOccurrenceOnly: boolean
  ) => void;
  triggerRandomReverify: (sessionId: string) => void;
  overrideAttendance: (
    sessionId: string,
    studentId: string,
    status: 'present' | 'absent' | 'manual_override' | 'flagged',
    reason: string,
    escalateToIT?: boolean
  ) => void;
  resolveFraudFlag: (
    flagId: string,
    resolution: 'resolved' | 'escalated' | 'dismissed',
    note: string
  ) => void;
  decideRebindRequest: (
    requestId: string,
    decision: 'approved' | 'rejected'
  ) => void;
  resetEnrollment: (userId: string) => void;
  bulkImportStudents: (
    rows: Array<{ name: string; universityId: string; email: string; department: string }>
  ) => void;
  updatePolicySettings: (partial: Partial<PolicySettings>) => void;
  toggleGracefulDegradation: () => void;
  toggleDeviceBinding: () => void;
}

const VeriRollContext = createContext<VeriRollContextValue | null>(null);

function makeAudit(
  actorRole: UserRole | 'system',
  actorName: string,
  category: AuditCategory,
  action: string,
  details: string
): AuditEntry {
  return {
    id: `aud-${Date.now()}-${randomHex(4)}`,
    timestamp: new Date().toISOString(),
    actorRole,
    actorName,
    category,
    action,
    details,
  };
}

export const VeriRollProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [state, setState] = useState<VeriRollState>(loadInitialState);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [nowTick, setNowTick] = useState<number>(Date.now());

  const pushToast = useCallback(
    (title: string, detail?: string, tone: ToastMessage['tone'] = 'ok') => {
      const id = `tst-${Date.now()}-${randomHex(3)}`;
      setToasts((prev) => [...prev.slice(-3), { id, title, detail, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Persist state in localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota issues
    }
  }, [state]);

  // Sync Tailwind dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (state.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [state.theme]);

  // Global rotating QR token for currently live session
  const liveSession = useMemo(
    () => state.sessions.find((s) => s.status === 'live') ?? null,
    [state.sessions]
  );

  const [qrToken, setQrToken] = useState<QRToken | null>(() =>
    liveSession
      ? makeQRToken(liveSession.id, state.policySettings.qrRotationSeconds)
      : null
  );

  useEffect(() => {
    if (!liveSession) {
      setQrToken(null);
      return;
    }
    setQrToken((prev) => {
      if (prev && prev.sessionId === liveSession.id) return prev;
      return makeQRToken(liveSession.id, state.policySettings.qrRotationSeconds);
    });
  }, [liveSession, state.policySettings.qrRotationSeconds]);

  // 1s ticker driving QR rotation + re-verification countdown
  useEffect(() => {
    const timer = window.setInterval(() => {
      const t = Date.now();
      setNowTick(t);
      if (liveSession) {
        setQrToken((prev) => {
          if (!prev || prev.sessionId !== liveSession.id || t >= prev.expiresAt) {
            return makeQRToken(
              liveSession.id,
              state.policySettings.qrRotationSeconds
            );
          }
          return prev;
        });
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [liveSession, state.policySettings.qrRotationSeconds]);

  // Auto-flag expired random re-verification prompt
  useEffect(() => {
    const prompt = state.reverifyPrompt;
    if (prompt && prompt.status === 'active' && nowTick >= prompt.expiresAt) {
      setState((prev) => {
        if (!prev.reverifyPrompt || prev.reverifyPrompt.id !== prompt.id) {
          return prev;
        }
        const target = prev.users.find((u) => u.id === prompt.targetUserId);
        const newFlag: FraudFlag = {
          id: `flg-${Date.now()}-${randomHex(3)}`,
          attendanceRecordId:
            prev.attendance.find(
              (a) =>
                a.sessionId === prompt.sessionId &&
                a.userId === prompt.targetUserId
            )?.id ?? null,
          sessionId: prompt.sessionId,
          userId: prompt.targetUserId,
          studentName: target?.name ?? 'Student',
          courseCode: prompt.courseCode,
          flagType: 'reverify_failed',
          severity: 'medium',
          details:
            'No response within 60s random re-verification window. Held for teacher review (not auto-marked absent).',
          createdAt: new Date().toISOString(),
          reviewedBy: null,
          resolution: 'pending',
        };
        return {
          ...prev,
          reverifyPrompt: { ...prev.reverifyPrompt, status: 'expired' },
          fraudFlags: [newFlag, ...prev.fraudFlags],
          attendance: prev.attendance.map((a) =>
            a.sessionId === prompt.sessionId && a.userId === prompt.targetUserId
              ? { ...a, status: 'flagged' }
              : a
          ),
          auditLog: [
            makeAudit(
              'system',
              'Policy Engine',
              'fraud',
              'Re-verification expired',
              `${target?.name ?? 'Student'} flagged in ${prompt.courseCode} for missed mid-session check.`
            ),
            ...prev.auditLog,
          ],
        };
      });
    }
  }, [nowTick, state.reverifyPrompt]);

  const qrSecondsLeft = useMemo(() => {
    if (!qrToken) return state.policySettings.qrRotationSeconds;
    return Math.max(0, Math.ceil((qrToken.expiresAt - nowTick) / 1000));
  }, [qrToken, nowTick, state.policySettings.qrRotationSeconds]);

  const toggleTheme = useCallback(() => {
    setState((prev) => ({
      ...prev,
      theme: prev.theme === 'dark' ? 'light' : 'dark',
    }));
  }, []);

  const loginStudent = useCallback(
    (
      identifier: string,
      password: string,
      simulateUnrecognizedDevice: boolean
    ): LoginResult => {
      const normalized = identifier.trim().toLowerCase();
      const student = state.users.find(
        (u) =>
          u.role === 'student' &&
          (u.email.toLowerCase() === normalized ||
            u.universityId.toLowerCase() === normalized)
      );
      if (!student) {
        return {
          ok: false,
          error: 'No student account found for that university email or ID.',
        };
      }
      if (!password.trim()) {
        return { ok: false, error: 'Please enter your password.' };
      }

      const session: AuthSession = {
        role: 'student',
        userId: student.id,
        name: student.name,
        email: student.email,
        universityId: student.universityId,
        authMethod: 'student_device',
        mfaVerified: false,
        deviceMatchStatus: simulateUnrecognizedDevice
          ? 'unrecognized'
          : 'verified',
        signedInAt: new Date().toISOString(),
      };

      setState((prev) => ({
        ...prev,
        authSession: session,
        pendingRebindRedirect: simulateUnrecognizedDevice,
        auditLog: [
          makeAudit(
            'student',
            student.name,
            'auth',
            simulateUnrecognizedDevice
              ? 'Student sign-in on new device'
              : 'Student signed in',
            simulateUnrecognizedDevice
              ? `Unrecognized device detected for ${student.universityId}; routed to Device Re-Bind.`
              : `Bound device verified for ${student.universityId}.`
          ),
          ...prev.auditLog,
        ],
      }));

      pushToast(
        simulateUnrecognizedDevice ? 'New device detected' : `Welcome, ${student.name.split(' ')[0]}`,
        simulateUnrecognizedDevice
          ? 'Complete device re-binding to continue checking in.'
          : 'Bound device verified.',
        simulateUnrecognizedDevice ? 'warn' : 'ok'
      );
      return { ok: true, redirectToRebind: simulateUnrecognizedDevice };
    },
    [state.users, pushToast]
  );

  const loginTeacher = useCallback(
    (
      email: string,
      password: string,
      method: 'teacher_sso' | 'teacher_password_mfa',
      mfaVerified: boolean
    ): LoginResult => {
      const normalized = email.trim().toLowerCase();
      const teacher =
        state.users.find(
          (u) =>
            u.role === 'teacher' &&
            (u.email.toLowerCase() === normalized ||
              u.universityId.toLowerCase() === normalized)
        ) ??
        (method === 'teacher_sso'
          ? state.users.find((u) => u.role === 'teacher')
          : undefined);

      if (!teacher) {
        return { ok: false, error: 'Faculty account not found.' };
      }
      if (method === 'teacher_password_mfa' && !password.trim()) {
        return { ok: false, error: 'Enter your faculty password.' };
      }

      const session: AuthSession = {
        role: 'teacher',
        userId: teacher.id,
        name: teacher.name,
        email: teacher.email,
        universityId: teacher.universityId,
        authMethod: method,
        mfaVerified,
        deviceMatchStatus: 'not_required',
        signedInAt: new Date().toISOString(),
      };

      setState((prev) => ({
        ...prev,
        authSession: session,
        pendingRebindRedirect: false,
        auditLog: [
          makeAudit(
            'teacher',
            teacher.name,
            'auth',
            method === 'teacher_sso'
              ? 'Teacher SSO sign-in'
              : 'Teacher credential sign-in',
            `${teacher.universityId} authenticated (${mfaVerified ? 'MFA verified' : 'SSO session'}). Assigned courses scoped.`
          ),
          ...prev.auditLog,
        ],
      }));

      pushToast(
        `Signed in as ${teacher.name}`,
        'Teacher portal unlocked for assigned classes.',
        'ok'
      );
      return { ok: true };
    },
    [state.users, pushToast]
  );

  const loginIT = useCallback(
    (email: string, password: string, mfaCode: string): LoginResult => {
      if (state.itLockout.lockedUntil && Date.now() < state.itLockout.lockedUntil) {
        return {
          ok: false,
          error: 'Account temporarily locked after repeated failed attempts.',
        };
      }
      const normalized = email.trim().toLowerCase();
      const itUser = state.users.find(
        (u) =>
          u.role === 'it' &&
          (u.email.toLowerCase() === normalized ||
            u.universityId.toLowerCase() === normalized)
      );

      if (!itUser || !password.trim() || mfaCode.trim() !== DEMO_ACCOUNTS.it.mfaCode) {
        const nextAttempts = state.itLockout.failedAttempts + 1;
        const locked = nextAttempts >= 4;
        setState((prev) => ({
          ...prev,
          itLockout: {
            failedAttempts: nextAttempts,
            lockedUntil: locked ? Date.now() + 30_000 : null,
          },
          auditLog: [
            makeAudit(
              'system',
              'Auth Guard',
              'auth',
              locked ? 'IT account temporarily locked' : 'Failed IT login attempt',
              `Attempt ${nextAttempts}/4 for ${email || 'unknown user'}.`
            ),
            ...prev.auditLog,
          ],
        }));
        return {
          ok: false,
          error: locked
            ? 'Too many failed attempts. Locked for 30 seconds.'
            : `Invalid credentials or MFA code (use demo code ${DEMO_ACCOUNTS.it.mfaCode}). Attempt ${nextAttempts}/4.`,
        };
      }

      const session: AuthSession = {
        role: 'it',
        userId: itUser.id,
        name: itUser.name,
        email: itUser.email,
        universityId: itUser.universityId,
        authMethod: 'it_password_mfa',
        mfaVerified: true,
        deviceMatchStatus: 'not_required',
        signedInAt: new Date().toISOString(),
      };

      setState((prev) => ({
        ...prev,
        authSession: session,
        pendingRebindRedirect: false,
        itLockout: { failedAttempts: 0, lockedUntil: null },
        auditLog: [
          makeAudit(
            'it',
            itUser.name,
            'auth',
            'IT operations sign-in',
            `${itUser.universityId} passed elevated MFA check.`
          ),
          ...prev.auditLog,
        ],
      }));

      pushToast('IT Console unlocked', 'Elevated MFA session active.', 'ok');
      return { ok: true };
    },
    [state.users, state.itLockout, pushToast]
  );

  const resetITLockout = useCallback(() => {
    setState((prev) => ({
      ...prev,
      itLockout: { failedAttempts: 0, lockedUntil: null },
    }));
  }, []);

  const logout = useCallback(() => {
    setState((prev) => {
      if (!prev.authSession) return prev;
      return {
        ...prev,
        authSession: null,
        pendingRebindRedirect: false,
        auditLog: [
          makeAudit(
            prev.authSession.role,
            prev.authSession.name,
            'auth',
            'Signed out',
            `${prev.authSession.role.toUpperCase()} portal session ended.`
          ),
          ...prev.auditLog,
        ],
      };
    });
  }, []);

  const clearPendingRebindRedirect = useCallback(() => {
    setState((prev) => ({ ...prev, pendingRebindRedirect: false }));
  }, []);

  const completeCheckIn = useCallback(
    (input: CheckInInput) => {
      const student = state.authSession;
      if (!student) return;
      const ses = state.sessions.find((s) => s.id === input.sessionId);
      const record: AttendanceRecord = {
        id: `att-${Date.now()}-${randomHex(3)}`,
        sessionId: input.sessionId,
        userId: student.userId,
        faceMatchScore: input.faceMatchScore,
        qrTokenId: input.qrTokenId,
        locationVerified: input.locationVerified,
        deviceVerified: input.deviceVerified,
        degradedMode: input.degradedMode,
        status: 'present',
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        attendance: [
          record,
          ...prev.attendance.filter(
            (a) =>
              !(a.sessionId === input.sessionId && a.userId === student.userId)
          ),
        ],
        auditLog: [
          makeAudit(
            'student',
            student.name,
            'checkin',
            input.degradedMode
              ? 'Check-in verified (degraded fallback)'
              : 'Attendance verified',
            `${ses?.courseCode ?? 'Session'} · ${
              input.faceMatchScore !== null
                ? `cosine ${input.faceMatchScore.toFixed(2)}`
                : 'face skipped (fallback mode)'
            } · QR ${input.qrTokenId ?? '—'} · location ${
              input.locationVerified ? 'ok' : 'fail'
            } · device ${input.deviceVerified ? 'bound' : 'waived'}`
          ),
          ...prev.auditLog,
        ],
      }));
      pushToast(
        'Marked present',
        `${ses?.courseCode ?? 'Class'} attendance recorded.`,
        'ok'
      );
    },
    [state.authSession, state.sessions, pushToast]
  );

  const flagCheckInFailure = useCallback(
    (
      sessionId: string,
      flagType: FraudFlagType,
      details: string,
      score: number | null = null
    ) => {
      const student = state.authSession;
      if (!student) return;
      const ses = state.sessions.find((s) => s.id === sessionId);
      const recId = `att-${Date.now()}-${randomHex(3)}`;
      const record: AttendanceRecord = {
        id: recId,
        sessionId,
        userId: student.userId,
        faceMatchScore: score,
        qrTokenId: qrToken?.id ?? null,
        locationVerified: flagType !== 'face_fail',
        deviceVerified: flagType !== 'device_mismatch',
        degradedMode: false,
        status: 'flagged',
        createdAt: new Date().toISOString(),
      };
      const flag: FraudFlag = {
        id: `flg-${Date.now()}-${randomHex(3)}`,
        attendanceRecordId: recId,
        sessionId,
        userId: student.userId,
        studentName: student.name,
        courseCode: ses?.courseCode ?? 'Course',
        flagType,
        severity: flagType === 'device_mismatch' ? 'high' : 'medium',
        details,
        createdAt: new Date().toISOString(),
        reviewedBy: null,
        resolution: 'pending',
      };
      setState((prev) => ({
        ...prev,
        attendance: [
          record,
          ...prev.attendance.filter(
            (a) => !(a.sessionId === sessionId && a.userId === student.userId)
          ),
        ],
        fraudFlags: [flag, ...prev.fraudFlags],
        auditLog: [
          makeAudit(
            'system',
            'Policy Engine',
            'fraud',
            `Check-in flagged (${flagType.replace('_', ' ')})`,
            `${student.name} in ${ses?.courseCode ?? 'Session'} — ${details}`
          ),
          ...prev.auditLog,
        ],
      }));
      pushToast(
        'Check-in paused for review',
        'Flagged event logged for teacher and IT review.',
        'warn'
      );
    },
    [state.authSession, state.sessions, qrToken, pushToast]
  );

  const requestManualVerification = useCallback(
    (sessionId: string, note: string) => {
      const student = state.authSession;
      if (!student) return;
      const ses = state.sessions.find((s) => s.id === sessionId);
      const record: AttendanceRecord = {
        id: `att-${Date.now()}-${randomHex(3)}`,
        sessionId,
        userId: student.userId,
        faceMatchScore: null,
        qrTokenId: qrToken?.id ?? null,
        locationVerified: true,
        deviceVerified: true,
        degradedMode: false,
        status: 'manual_verification',
        overrideReason: note || 'Student requested manual/accessibility verification',
        overrideBy: 'Pending Teacher Confirmation',
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        attendance: [
          record,
          ...prev.attendance.filter(
            (a) => !(a.sessionId === sessionId && a.userId === student.userId)
          ),
        ],
        auditLog: [
          makeAudit(
            'student',
            student.name,
            'override',
            'Manual verification requested',
            `${ses?.courseCode ?? 'Class'} — logged distinctly as manual verification (${note || 'accessibility fallback'}).`
          ),
          ...prev.auditLog,
        ],
      }));
      pushToast(
        'Manual verification sent',
        'Your teacher will confirm your presence in the roster.',
        'neutral'
      );
    },
    [state.authSession, state.sessions, qrToken, pushToast]
  );

  const respondToReverify = useCallback(
    (confirmed: boolean) => {
      const prompt = state.reverifyPrompt;
      if (!prompt) return;
      const studentName = state.authSession?.name ?? 'Student';
      if (confirmed) {
        setState((prev) => ({
          ...prev,
          reverifyPrompt: prev.reverifyPrompt
            ? { ...prev.reverifyPrompt, status: 'confirmed' }
            : null,
          auditLog: [
            makeAudit(
              'student',
              studentName,
              'checkin',
              'Mid-session re-verification passed',
              `Confirmed presence in ${prompt.courseCode} before timer expired.`
            ),
            ...prev.auditLog,
          ],
        }));
        pushToast('Presence re-confirmed', 'Thanks — you are all set.', 'ok');
      } else {
        setState((prev) => {
          const newFlag: FraudFlag = {
            id: `flg-${Date.now()}-${randomHex(3)}`,
            attendanceRecordId:
              prev.attendance.find(
                (a) =>
                  a.sessionId === prompt.sessionId &&
                  a.userId === prompt.targetUserId
              )?.id ?? null,
            sessionId: prompt.sessionId,
            userId: prompt.targetUserId,
            studentName,
            courseCode: prompt.courseCode,
            flagType: 'reverify_failed',
            severity: 'medium',
            details:
              'Mid-session re-verification dismissed or could not be completed. Held for teacher review.',
            createdAt: new Date().toISOString(),
            reviewedBy: null,
            resolution: 'pending',
          };
          return {
            ...prev,
            reverifyPrompt: prev.reverifyPrompt
              ? { ...prev.reverifyPrompt, status: 'expired' }
              : null,
            fraudFlags: [newFlag, ...prev.fraudFlags],
            attendance: prev.attendance.map((a) =>
              a.sessionId === prompt.sessionId &&
              a.userId === prompt.targetUserId
                ? { ...a, status: 'flagged' }
                : a
            ),
            auditLog: [
              makeAudit(
                'system',
                'Policy Engine',
                'fraud',
                'Re-verification flagged',
                `${studentName} in ${prompt.courseCode} did not complete quick re-check.`
              ),
              ...prev.auditLog,
            ],
          };
        });
        pushToast(
          'Flagged for teacher review',
          'You were not auto-marked absent.',
          'warn'
        );
      }
    },
    [state.reverifyPrompt, state.authSession, pushToast]
  );

  const submitEnrollment = useCallback(
    (deviceLabel: string) => {
      const actor = state.authSession;
      if (!actor) return;
      const newHash = `sha256:${randomHex(4)}...${randomHex(4)}`;
      const consentId = `CNS-${Math.floor(10000 + Math.random() * 89999)}`;
      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === actor.userId
            ? {
                ...u,
                enrolledAt: new Date().toISOString(),
                consentRecordId: consentId,
                embeddingStatus: 'active',
                boundDeviceFingerprint: newHash,
                deviceLabel,
              }
            : u
        ),
        auditLog: [
          makeAudit(
            'student',
            actor.name,
            'enrollment',
            'Biometric enrollment completed',
            `Encrypted vector saved (no raw photo stored) · Consent ${consentId} · Bound ${newHash}.`
          ),
          ...prev.auditLog,
        ],
      }));
      pushToast(
        'Enrollment active',
        `Consent ${consentId} recorded and device bound.`,
        'ok'
      );
    },
    [state.authSession, pushToast]
  );

  const requestDataDeletion = useCallback(
    (userId: string) => {
      const user = state.users.find((u) => u.id === userId);
      const actor = state.authSession;
      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === userId
            ? {
                ...u,
                embeddingStatus: 'deleted',
                boundDeviceFingerprint: null,
                deviceLabel: null,
                enrolledAt: null,
                consentRecordId: null,
              }
            : u
        ),
        auditLog: [
          makeAudit(
            actor?.role ?? 'student',
            actor?.name ?? user?.name ?? 'User',
            'enrollment',
            'Biometric data deleted',
            `Encrypted face embedding purged for ${user?.name ?? userId} upon request.`
          ),
          ...prev.auditLog,
        ],
      }));
      pushToast(
        'Biometric data removed',
        'Vector embedding deleted. Re-enrollment required before next check-in.',
        'neutral'
      );
    },
    [state.users, state.authSession, pushToast]
  );

  const submitDeviceRebind = useCallback(
    (
      newDeviceLabel: string,
      method: 'face_plus_otp' | 'admin_manual',
      failedFaceAttempts: number
    ) => {
      const actor = state.authSession;
      if (!actor) return;
      const user = state.users.find((u) => u.id === actor.userId);
      if (!user) return;
      const newHash = `sha256:${randomHex(4)}...${randomHex(4)}`;
      const approved = method === 'face_plus_otp';

      const req: DeviceRebindRequest = {
        id: `rbd-${Date.now()}-${randomHex(3)}`,
        userId: user.id,
        studentName: user.name,
        universityId: user.universityId,
        oldDeviceFingerprint: user.boundDeviceFingerprint ?? 'none',
        oldDeviceLabel: user.deviceLabel ?? 'Previous device',
        newDeviceFingerprint: newHash,
        newDeviceLabel,
        verificationMethod: method,
        failedFaceAttempts,
        status: approved ? 'approved' : 'pending',
        requestedAt: new Date().toISOString(),
        reviewedBy: approved ? 'Automated (Face + Email OTP)' : null,
      };

      setState((prev) => ({
        ...prev,
        pendingRebindRedirect: false,
        authSession: prev.authSession
          ? {
              ...prev.authSession,
              deviceMatchStatus: approved ? 'verified' : 'unrecognized',
            }
          : null,
        users: approved
          ? prev.users.map((u) =>
              u.id === user.id
                ? {
                    ...u,
                    previousDeviceId: u.boundDeviceFingerprint,
                    boundDeviceFingerprint: newHash,
                    deviceLabel: newDeviceLabel,
                  }
                : u
            )
          : prev.users,
        rebindRequests: [req, ...prev.rebindRequests],
        auditLog: [
          makeAudit(
            'student',
            user.name,
            'rebind',
            approved
              ? 'Device re-bound via Face + OTP'
              : 'Device re-bind escalated to IT',
            approved
              ? `Old device invalidated; new hash ${newHash} bound.`
              : `${failedFaceAttempts} failed face matches; queued for IT manual ID verification.`
          ),
          ...prev.auditLog,
        ],
      }));

      pushToast(
        approved ? 'New device bound' : 'Sent to IT for approval',
        approved
          ? 'Your old device has been invalidated.'
          : 'IT will review your identity and approve the transfer.',
        approved ? 'ok' : 'warn'
      );
    },
    [state.authSession, state.users, pushToast]
  );

  const startSession = useCallback(
    (sessionId: string) => {
      const ses = state.sessions.find((s) => s.id === sessionId);
      if (!ses) return;
      const actor = state.authSession?.name ?? 'Teacher';
      setState((prev) => ({
        ...prev,
        sessions: prev.sessions.map((s) => {
          if (s.id === sessionId) return { ...s, status: 'live' };
          if (s.status === 'live') return { ...s, status: 'completed' };
          return s;
        }),
        auditLog: [
          makeAudit(
            'teacher',
            actor,
            'system',
            'Session started',
            `${ses.courseCode} ${ses.section} live in ${ses.room}. Rotating QR active (${prev.policySettings.qrRotationSeconds}s).`
          ),
          ...prev.auditLog,
        ],
      }));
      setQrToken(makeQRToken(sessionId, state.policySettings.qrRotationSeconds));
      pushToast(
        `${ses.courseCode} is live`,
        'Rotating QR code projection started.',
        'ok'
      );
    },
    [state.sessions, state.authSession, state.policySettings.qrRotationSeconds, pushToast]
  );

  const endSession = useCallback(
    (sessionId: string) => {
      const ses = state.sessions.find((s) => s.id === sessionId);
      if (!ses) return;
      const actor = state.authSession?.name ?? 'Teacher';
      setState((prev) => ({
        ...prev,
        sessions: prev.sessions.map((s) =>
          s.id === sessionId ? { ...s, status: 'completed' } : s
        ),
        auditLog: [
          makeAudit(
            'teacher',
            actor,
            'system',
            'Session finalized',
            `${ses.courseCode} roster locked. Further check-ins disabled.`
          ),
          ...prev.auditLog,
        ],
      }));
      pushToast('Session ended', `${ses.courseCode} roster locked.`, 'neutral');
    },
    [state.sessions, state.authSession, pushToast]
  );

  const cancelSession = useCallback(
    (sessionId: string, reason: string, singleOccurrenceOnly: boolean) => {
      const ses = state.sessions.find((s) => s.id === sessionId);
      if (!ses) return;
      const actor = state.authSession?.name ?? 'Teacher';
      const hasCheckins = state.attendance.some((a) => a.sessionId === sessionId);
      const nextStatus: CourseSession['status'] =
        ses.status === 'live' && hasCheckins ? 'cancelled_midway' : 'cancelled';

      setState((prev) => ({
        ...prev,
        sessions: prev.sessions.map((s) =>
          s.id === sessionId
            ? {
                ...s,
                status: nextStatus,
                cancelledBy: actor,
                cancellationReason: reason.trim() || 'Cancelled by instructor',
                cancelledAt: new Date().toISOString(),
              }
            : s
        ),
        auditLog: [
          makeAudit(
            'teacher',
            actor,
            'cancel',
            nextStatus === 'cancelled_midway'
              ? 'Session cancelled midway'
              : 'Session cancelled',
            `${ses.courseCode} (${
              singleOccurrenceOnly ? 'single occurrence' : 'series notice'
            }) — ${reason.trim() || 'Cancelled by instructor'}.${
              nextStatus === 'cancelled_midway'
                ? ' Existing records preserved.'
                : ' Excluded from attendance %.'
            }`
          ),
          ...prev.auditLog,
        ],
      }));
      pushToast(
        nextStatus === 'cancelled_midway'
          ? 'Session halted midway'
          : 'Class cancelled',
        'Students will see the cancellation notice instead of Check In.',
        'warn'
      );
    },
    [state.sessions, state.attendance, state.authSession, pushToast]
  );

  const triggerRandomReverify = useCallback(
    (sessionId: string) => {
      const ses = state.sessions.find((s) => s.id === sessionId);
      if (!ses) return;
      const presentMaya = state.attendance.find(
        (a) =>
          a.sessionId === sessionId &&
          a.userId === 'u-stu-1' &&
          a.status === 'present'
      );
      const targetUserId = presentMaya
        ? 'u-stu-1'
        : state.attendance.find(
            (a) => a.sessionId === sessionId && a.status === 'present'
          )?.userId ?? 'u-stu-1';

      const t = Date.now();
      const targetUser = state.users.find((u) => u.id === targetUserId);
      setState((prev) => ({
        ...prev,
        reverifyPrompt: {
          id: `rev-${t}`,
          sessionId,
          courseCode: ses.courseCode,
          room: ses.room,
          targetUserId,
          triggeredAt: t,
          expiresAt: t + 60_000,
          triggeredBy: prev.authSession?.name ?? 'Teacher',
          status: 'active',
        },
        auditLog: [
          makeAudit(
            'teacher',
            prev.authSession?.name ?? 'Teacher',
            'system',
            'Random re-verification triggered',
            `Sent 60s quick re-check to ${targetUser?.name ?? 'student'} in ${ses.courseCode}.`
          ),
          ...prev.auditLog,
        ],
      }));
      pushToast(
        'Re-verification prompt sent',
        `60s check sent to ${targetUser?.name ?? 'selected student'}.`,
        'neutral'
      );
    },
    [state.sessions, state.attendance, state.users, pushToast]
  );

  const overrideAttendance = useCallback(
    (
      sessionId: string,
      studentId: string,
      status: 'present' | 'absent' | 'manual_override' | 'flagged',
      reason: string,
      escalateToIT = false
    ) => {
      const actor = state.authSession?.name ?? 'Teacher';
      const student = state.users.find((u) => u.id === studentId);
      const ses = state.sessions.find((s) => s.id === sessionId);
      const existing = state.attendance.find(
        (a) => a.sessionId === sessionId && a.userId === studentId
      );

      const updatedRecord: AttendanceRecord = existing
        ? {
            ...existing,
            status,
            overrideReason: reason,
            overrideBy: actor,
          }
        : {
            id: `att-${Date.now()}-${randomHex(3)}`,
            sessionId,
            userId: studentId,
            faceMatchScore: null,
            qrTokenId: null,
            locationVerified: false,
            deviceVerified: false,
            degradedMode: false,
            status,
            overrideReason: reason,
            overrideBy: actor,
            createdAt: new Date().toISOString(),
          };

      setState((prev) => {
        const extraFlag: FraudFlag[] = escalateToIT
          ? [
              {
                id: `flg-${Date.now()}-${randomHex(3)}`,
                attendanceRecordId: updatedRecord.id,
                sessionId,
                userId: studentId,
                studentName: student?.name ?? 'Student',
                courseCode: ses?.courseCode ?? 'Course',
                flagType: 'device_mismatch',
                severity: 'high',
                details: `Escalated by ${actor}: ${reason}`,
                createdAt: new Date().toISOString(),
                reviewedBy: null,
                resolution: 'escalated',
              },
            ]
          : [];

        return {
          ...prev,
          attendance: [
            updatedRecord,
            ...prev.attendance.filter(
              (a) => !(a.sessionId === sessionId && a.userId === studentId)
            ),
          ],
          fraudFlags: [
            ...extraFlag,
            ...prev.fraudFlags.map((f) =>
              f.sessionId === sessionId &&
              f.userId === studentId &&
              f.resolution === 'pending' &&
              !escalateToIT
                ? {
                    ...f,
                    resolution: 'resolved' as const,
                    reviewedBy: actor,
                    resolutionNote: reason,
                  }
                : f
            ),
          ],
          auditLog: [
            makeAudit(
              'teacher',
              actor,
              'override',
              escalateToIT
                ? 'Escalated student record to IT'
                : `Manual override → ${status.replace('_', ' ')}`,
              `${student?.name ?? studentId} in ${ses?.courseCode ?? 'Class'} — Reason: ${reason}`
            ),
            ...prev.auditLog,
          ],
        };
      });

      pushToast(
        escalateToIT ? 'Escalated to IT queue' : 'Roster record updated',
        `Override logged with reason for ${student?.name ?? 'student'}.`,
        escalateToIT ? 'warn' : 'ok'
      );
    },
    [state.authSession, state.users, state.sessions, state.attendance, pushToast]
  );

  const resolveFraudFlag = useCallback(
    (
      flagId: string,
      resolution: 'resolved' | 'escalated' | 'dismissed',
      note: string
    ) => {
      const actor = state.authSession?.name ?? 'IT Admin';
      const flag = state.fraudFlags.find((f) => f.id === flagId);
      setState((prev) => ({
        ...prev,
        fraudFlags: prev.fraudFlags.map((f) =>
          f.id === flagId
            ? { ...f, resolution, reviewedBy: actor, resolutionNote: note }
            : f
        ),
        attendance:
          resolution === 'resolved' && flag?.attendanceRecordId
            ? prev.attendance.map((a) =>
                a.id === flag.attendanceRecordId
                  ? {
                      ...a,
                      status: 'manual_override',
                      overrideReason: note || 'Resolved by IT security review',
                      overrideBy: actor,
                    }
                  : a
              )
            : prev.attendance,
        auditLog: [
          makeAudit(
            'it',
            actor,
            'fraud',
            `Fraud flag ${resolution}`,
            `${flag?.studentName ?? 'Student'} (${flag?.courseCode ?? ''}) — ${note || 'Reviewed in IT console'}.`
          ),
          ...prev.auditLog,
        ],
      }));
      pushToast(`Flag marked ${resolution}`, 'Audit log updated.', 'ok');
    },
    [state.authSession, state.fraudFlags, pushToast]
  );

  const decideRebindRequest = useCallback(
    (requestId: string, decision: 'approved' | 'rejected') => {
      const actor = state.authSession?.name ?? 'IT Admin';
      const req = state.rebindRequests.find((r) => r.id === requestId);
      if (!req) return;
      setState((prev) => ({
        ...prev,
        rebindRequests: prev.rebindRequests.map((r) =>
          r.id === requestId ? { ...r, status: decision, reviewedBy: actor } : r
        ),
        users:
          decision === 'approved'
            ? prev.users.map((u) =>
                u.id === req.userId
                  ? {
                      ...u,
                      previousDeviceId: u.boundDeviceFingerprint,
                      boundDeviceFingerprint: req.newDeviceFingerprint,
                      deviceLabel: req.newDeviceLabel,
                    }
                  : u
              )
            : prev.users,
        auditLog: [
          makeAudit(
            'it',
            actor,
            'rebind',
            `Device re-bind ${decision}`,
            `${req.studentName} (${req.universityId}) · ${req.oldDeviceFingerprint} → ${req.newDeviceFingerprint}`
          ),
          ...prev.auditLog,
        ],
      }));
      pushToast(
        decision === 'approved' ? 'Device transfer approved' : 'Request rejected',
        `${req.studentName}'s device record updated.`,
        decision === 'approved' ? 'ok' : 'warn'
      );
    },
    [state.authSession, state.rebindRequests, pushToast]
  );

  const resetEnrollment = useCallback(
    (userId: string) => {
      const actor = state.authSession?.name ?? 'IT Admin';
      const user = state.users.find((u) => u.id === userId);
      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === userId
            ? {
                ...u,
                embeddingStatus: 'pending',
                enrolledAt: null,
                consentRecordId: null,
                boundDeviceFingerprint: null,
                deviceLabel: null,
              }
            : u
        ),
        auditLog: [
          makeAudit(
            'it',
            actor,
            'enrollment',
            'Enrollment reset',
            `${user?.name ?? userId} must complete live biometric enrollment and consent again.`
          ),
          ...prev.auditLog,
        ],
      }));
      pushToast(
        'Enrollment reset',
        `${user?.name ?? 'Student'} flagged for re-enrollment.`,
        'neutral'
      );
    },
    [state.authSession, state.users, pushToast]
  );

  const bulkImportStudents = useCallback(
    (
      rows: Array<{
        name: string;
        universityId: string;
        email: string;
        department: string;
      }>
    ) => {
      const actor = state.authSession?.name ?? 'IT Admin';
      const newUsers: DirectoryUser[] = rows.map((row) => ({
        id: `u-stu-${Date.now()}-${randomHex(3)}`,
        name: row.name,
        universityId: row.universityId,
        email: row.email,
        role: 'student',
        department: row.department || 'General Studies',
        enrolledAt: null,
        consentRecordId: null,
        embeddingStatus: 'pending',
        boundDeviceFingerprint: null,
        deviceLabel: null,
        previousDeviceId: null,
        accessibilityFallback: false,
        passwordDemo: 'campus-demo',
      }));
      setState((prev) => ({
        ...prev,
        users: [...newUsers, ...prev.users],
        auditLog: [
          makeAudit(
            'it',
            actor,
            'enrollment',
            'Bulk roster imported',
            `Imported ${newUsers.length} student record${newUsers.length === 1 ? '' : 's'} via CSV.`
          ),
          ...prev.auditLog,
        ],
      }));
      pushToast(
        `Imported ${newUsers.length} student${newUsers.length === 1 ? '' : 's'}`,
        'Added to directory as pending enrollment.',
        'ok'
      );
    },
    [state.authSession, pushToast]
  );

  const updatePolicySettings = useCallback(
    (partial: Partial<PolicySettings>) => {
      const actor = state.authSession?.name ?? 'IT Admin';
      setState((prev) => ({
        ...prev,
        policySettings: { ...prev.policySettings, ...partial },
        auditLog: [
          makeAudit(
            'it',
            actor,
            'system',
            'Policy thresholds updated',
            Object.entries(partial)
              .map(([k, v]) => `${k}=${String(v)}`)
              .join(' · ')
          ),
          ...prev.auditLog,
        ],
      }));
      pushToast('Policy thresholds saved', 'Active checks updated immediately.', 'ok');
    },
    [state.authSession, pushToast]
  );

  const toggleGracefulDegradation = useCallback(() => {
    const actor = state.authSession?.name ?? 'IT Admin';
    setState((prev) => {
      const next = !prev.policySettings.gracefulDegradationQrLocationOnly;
      return {
        ...prev,
        policySettings: {
          ...prev.policySettings,
          gracefulDegradationQrLocationOnly: next,
        },
        auditLog: [
          makeAudit(
            'it',
            actor,
            'system',
            next
              ? 'Graceful degradation enabled'
              : 'Full biometric verification restored',
            next
              ? 'Temporary QR + Location Only fallback activated university-wide.'
              : 'Returned to strict 4-factor face + QR + location + device flow.'
          ),
          ...prev.auditLog,
        ],
      };
    });
    pushToast(
      'Verification mode updated',
      'Student check-in rules updated live.',
      'warn'
    );
  }, [state.authSession, pushToast]);

  const toggleDeviceBinding = useCallback(() => {
    const actor = state.authSession?.name ?? 'IT Admin';
    setState((prev) => {
      const next = !prev.policySettings.deviceBindingEnforced;
      return {
        ...prev,
        policySettings: {
          ...prev.policySettings,
          deviceBindingEnforced: next,
        },
        auditLog: [
          makeAudit(
            'it',
            actor,
            'system',
            next
              ? 'Device-binding enforcement enabled'
              : 'Device-binding enforcement paused',
            next
              ? 'Strict single-device lock active across all sessions.'
              : 'Temporary feature flag pause active; events still logged.'
          ),
          ...prev.auditLog,
        ],
      };
    });
    pushToast(
      'Device-binding flag changed',
      'Logged in the immutable audit trail.',
      'warn'
    );
  }, [state.authSession, pushToast]);

  const value: VeriRollContextValue = {
    state,
    toasts,
    dismissToast,
    qrToken,
    qrSecondsLeft,
    toggleTheme,
    loginStudent,
    loginTeacher,
    loginIT,
    resetITLockout,
    logout,
    clearPendingRebindRedirect,
    completeCheckIn,
    flagCheckInFailure,
    requestManualVerification,
    respondToReverify,
    submitEnrollment,
    requestDataDeletion,
    submitDeviceRebind,
    startSession,
    endSession,
    cancelSession,
    triggerRandomReverify,
    overrideAttendance,
    resolveFraudFlag,
    decideRebindRequest,
    resetEnrollment,
    bulkImportStudents,
    updatePolicySettings,
    toggleGracefulDegradation,
    toggleDeviceBinding,
  };

  return (
    <VeriRollContext.Provider value={value}>
      {children}
    </VeriRollContext.Provider>
  );
};

export function useVeriRoll(): VeriRollContextValue {
  const ctx = useContext(VeriRollContext);
  if (!ctx) throw new Error('useVeriRoll must be used within VeriRollProvider');
  return ctx;
}
