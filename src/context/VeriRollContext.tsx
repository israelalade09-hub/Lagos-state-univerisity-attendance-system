import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  api,
  ApiError,
  getAuthToken,
  makeEmbeddingVector,
  setAuthToken,
  STUDENT_SEED_BY_ID,
} from '../lib/api';
import type {
  AdminHealthResponse,
  AuditChainStatus,
  MFAChallengeResponse,
  StudentLocationFix,
  StudentRegistrationOTPResponse,
  StudentRegistrationStartPayload,
} from '../lib/api';
import { INITIAL_POLICY_SETTINGS } from '../data/seedData';
import type {
  ITLockoutState,
  PolicySettings,
  QRToken,
  ToastMessage,
  VeriRollState,
} from '../types/attendance';

const THEME_STORAGE_KEY = 'veriroll_theme';

function loadTheme(): 'dark' | 'light' {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore storage issues
  }
  return 'dark';
}

function emptyState(theme: 'dark' | 'light'): VeriRollState {
  return {
    theme,
    authSession: null,
    pendingRebindRedirect: false,
    itLockout: { failedAttempts: 0, lockedUntil: null },
    users: [],
    sessions: [],
    attendance: [],
    fraudFlags: [],
    rebindRequests: [],
    auditLog: [],
    policySettings: INITIAL_POLICY_SETTINGS,
    reverifyPrompt: null,
  };
}

interface ActionResult {
  ok: boolean;
  error?: string;
  redirectToRebind?: boolean;
}

interface VeriRollContextValue {
  state: VeriRollState;
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  pushToast: (title: string, detail?: string, tone?: ToastMessage['tone']) => void;
  qrToken: QRToken | null;
  qrSecondsLeft: number;
  itSetupRequired: boolean;
  itUsingEnvOverride: boolean;
  itRegisterCodeConfigured: boolean;
  canReturnToIT: boolean;
  chainStatus: AuditChainStatus | null;
  adminHealth: AdminHealthResponse | null;
  toggleTheme: () => void;
  refreshAuthStatus: () => Promise<void>;
  refreshBootstrap: () => Promise<void>;
  setupITAdmin: (
    password: string,
    confirmPassword: string,
    name?: string,
    email?: string
  ) => Promise<ActionResult & { email?: string }>;
  registerITStaff: (payload: {
    name: string;
    email: string;
    department: string;
    password: string;
    confirmPassword: string;
    inviteCode: string;
  }) => Promise<ActionResult>;
  createITUser: (payload: {
    name: string;
    email: string;
    universityId?: string;
    department: string;
    password: string;
  }) => Promise<ActionResult>;
  deleteStudentAccount: (userId: string) => Promise<ActionResult>;
  deleteAnyAccount: (userId: string) => Promise<ActionResult>;
  setAccountStatus: (
    userId: string,
    status: 'active' | 'suspended',
    reason?: string
  ) => Promise<ActionResult>;
  openStudentDashboardAsIT: (identifier: string) => Promise<ActionResult>;
  openAccountDashboardAsIT: (target: string) => Promise<ActionResult>;
  exitITSupportView: () => Promise<void>;
  loginStudent: (
    identifier: string,
    password: string,
    simulateUnrecognizedDevice: boolean,
    location: StudentLocationFix
  ) => Promise<ActionResult>;
  startStudentRegistration: (
    payload: StudentRegistrationStartPayload
  ) => Promise<{ ok: boolean; error?: string; otp?: StudentRegistrationOTPResponse }>;
  resendStudentRegistrationOTP: (
    challengeId: string,
    otpChannel?: 'email' | 'phone'
  ) => Promise<{ ok: boolean; error?: string; otp?: StudentRegistrationOTPResponse }>;
  verifyStudentRegistration: (
    challengeId: string,
    code: string,
    location: StudentLocationFix
  ) => Promise<ActionResult>;
  loginTeacherSSO: (email: string) => Promise<ActionResult>;
  startTeacherMFA: (
    email: string,
    password: string
  ) => Promise<{ ok: boolean; error?: string; challenge?: MFAChallengeResponse }>;
  verifyTeacherMFA: (challengeId: string, code: string) => Promise<ActionResult>;
  startITMFA: (
    email: string,
    password: string
  ) => Promise<{ ok: boolean; error?: string; challenge?: MFAChallengeResponse }>;
  verifyITMFA: (challengeId: string, code: string) => Promise<ActionResult>;
  resetITLockout: () => void;
  logout: () => Promise<void>;
  clearPendingRebindRedirect: () => void;
  requestManualVerification: (sessionId: string, note: string) => Promise<void>;
  respondToReverify: (confirmed: boolean) => Promise<void>;
  submitEnrollment: (deviceLabel: string) => Promise<ActionResult>;
  requestDataDeletion: (userId: string) => Promise<void>;
  startSession: (sessionId: string) => Promise<void>;
  endSession: (sessionId: string) => Promise<void>;
  cancelSession: (
    sessionId: string,
    reason: string,
    singleOccurrenceOnly: boolean
  ) => Promise<void>;
  triggerRandomReverify: (sessionId: string) => Promise<void>;
  overrideAttendance: (
    sessionId: string,
    studentId: string,
    status: 'present' | 'absent' | 'manual_override' | 'flagged',
    reason: string,
    escalateToIT?: boolean
  ) => Promise<void>;
  resolveFraudFlag: (
    flagId: string,
    resolution: 'resolved' | 'escalated' | 'dismissed',
    note: string
  ) => Promise<void>;
  decideRebindRequest: (
    requestId: string,
    decision: 'approved' | 'rejected'
  ) => Promise<void>;
  resetEnrollment: (userId: string) => Promise<void>;
  bulkImportStudents: (
    rows: Array<{ name: string; universityId: string; email: string; department: string }>
  ) => Promise<void>;
  updatePolicySettings: (partial: Partial<PolicySettings>) => Promise<void>;
  toggleGracefulDegradation: () => Promise<void>;
  toggleDeviceBinding: () => Promise<void>;
  verifyAuditChain: () => Promise<void>;
  refreshAdminHealth: () => Promise<void>;
}

const VeriRollContext = createContext<VeriRollContextValue | null>(null);

export const VeriRollProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [state, setState] = useState<VeriRollState>(() => emptyState(loadTheme()));
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [qrToken, setQrToken] = useState<QRToken | null>(null);
  const [nowTick, setNowTick] = useState<number>(Date.now());
  const [itSetupRequired, setItSetupRequired] = useState(false);
  const [itUsingEnvOverride, setItUsingEnvOverride] = useState(false);
  const [itRegisterCodeConfigured, setItRegisterCodeConfigured] = useState(false);
  const savedITTokenRef = useRef<string | null>(null);
  const [canReturnToIT, setCanReturnToIT] = useState(false);
  const [chainStatus, setChainStatus] = useState<AuditChainStatus | null>(null);
  const [adminHealth, setAdminHealth] = useState<AdminHealthResponse | null>(null);

  const pushToast = useCallback(
    (title: string, detail?: string, tone: ToastMessage['tone'] = 'ok') => {
      const id = `tst-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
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

  // Sync Tailwind dark class and persist only theme preference
  useEffect(() => {
    const root = document.documentElement;
    if (state.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, state.theme);
    } catch {
      // Ignore storage quota issues
    }
  }, [state.theme]);

  const toggleTheme = useCallback(() => {
    setState((prev) => ({
      ...prev,
      theme: prev.theme === 'dark' ? 'light' : 'dark',
    }));
  }, []);

  const refreshAuthStatus = useCallback(async () => {
    try {
      const status = await api.getAuthStatus();
      setItSetupRequired(status.itSetupRequired);
      setItUsingEnvOverride(status.itUsingEnvOverride);
      setItRegisterCodeConfigured(status.itRegisterCodeConfigured);
      setState((prev) => ({ ...prev, itLockout: status.itLockout }));
    } catch {
      // Leave current UI state if momentarily unreachable
    }
  }, []);

  useEffect(() => {
    void refreshAuthStatus();
  }, [refreshAuthStatus]);

  const refreshBootstrap = useCallback(async () => {
    if (!getAuthToken()) return;
    try {
      const data = await api.bootstrap();
      setState((prev) => ({
        ...prev,
        authSession: data.authSession,
        users: data.users,
        sessions: data.sessions,
        attendance: data.attendance,
        fraudFlags: data.fraudFlags,
        rebindRequests: data.rebindRequests,
        auditLog: data.auditLog,
        policySettings: data.policySettings,
        reverifyPrompt: data.reverifyPrompt,
      }));
      if (data.qrToken !== undefined) {
        setQrToken(data.qrToken);
      }
      if (data.chainStatus) {
        setChainStatus(data.chainStatus);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthToken(null);
        setQrToken(null);
        setState((prev) => emptyState(prev.theme));
      }
    }
  }, []);

  const refreshAdminHealth = useCallback(async () => {
    if (!getAuthToken()) return;
    try {
      const data = await api.getAdminHealth();
      setAdminHealth(data);
    } catch {
      // Non-IT roles or transient errors ignored
    }
  }, []);

  const verifyAuditChain = useCallback(async () => {
    try {
      const res = await api.verifyAuditChain();
      setChainStatus(res);
      pushToast(
        res.valid ? 'Hash chain verified' : 'Chain integrity warning',
        res.valid
          ? `${res.verifiedCount} audit records matched SHA-256 chain from GENESIS.`
          : `Mismatch detected at ${res.brokenAtId ?? 'unknown entry'}.`,
        res.valid ? 'ok' : 'err'
      );
    } catch (err) {
      pushToast('Verification failed', err instanceof Error ? err.message : undefined, 'err');
    }
  }, [pushToast]);

  // 1s clock ticker + live QR polling for Teacher/IT + lightweight workspace sync
  const liveSessionId = useMemo(
    () => state.sessions.find((s) => s.status === 'live')?.id ?? null,
    [state.sessions]
  );

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!state.authSession) return;
    const poll = window.setInterval(() => {
      void refreshBootstrap();
      if (state.authSession?.role === 'it') {
        void refreshAdminHealth();
      }
    }, 3000);
    return () => window.clearInterval(poll);
  }, [state.authSession, refreshBootstrap, refreshAdminHealth]);

  useEffect(() => {
    if (!state.authSession || state.authSession.role === 'student' || !liveSessionId) return;
    if (!qrToken || nowTick >= qrToken.expiresAt - 500) {
      api
        .getSessionQR(liveSessionId)
        .then((res) => {
          if (res.qrToken) setQrToken(res.qrToken);
        })
        .catch(() => {
          // Ignore transient error
        });
    }
  }, [state.authSession, liveSessionId, qrToken, nowTick]);

  const qrSecondsLeft = useMemo(() => {
    if (!qrToken) return state.policySettings.qrRotationSeconds;
    return Math.max(0, Math.ceil((qrToken.expiresAt - nowTick) / 1000));
  }, [qrToken, nowTick, state.policySettings.qrRotationSeconds]);

  // --- Auth Flows ---
  const setupITAdmin = useCallback(
    async (
      password: string,
      confirmPassword: string,
      name?: string,
      email?: string
    ): Promise<ActionResult & { email?: string }> => {
      try {
        const res = await api.setupITAdmin(password, confirmPassword, name, email);
        setItSetupRequired(false);
        pushToast('IT admin account ready', 'Sign in with your email, password, and MFA.', 'ok');
        return { ok: true, email: res.email };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Setup failed.' };
      }
    },
    [pushToast]
  );

  const registerITStaff = useCallback(
    async (payload: {
      name: string;
      email: string;
      department: string;
      password: string;
      confirmPassword: string;
      inviteCode: string;
    }): Promise<ActionResult> => {
      try {
        await api.registerITStaff(payload);
        pushToast('IT staff account created', 'Sign in with your email, password, and MFA.', 'ok');
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Registration failed.' };
      }
    },
    [pushToast]
  );

  const createITUser = useCallback(
    async (payload: {
      name: string;
      email: string;
      universityId?: string;
      department: string;
      password: string;
    }): Promise<ActionResult> => {
      try {
        await api.createITUser(payload);
        await refreshBootstrap();
        pushToast('IT personnel added', `${payload.email} can now sign in with MFA.`, 'ok');
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to add IT staff.';
        pushToast('Could not add IT staff', msg, 'err');
        return { ok: false, error: msg };
      }
    },
    [refreshBootstrap, pushToast]
  );

  const deleteStudentAccount = useCallback(
    async (userId: string): Promise<ActionResult> => {
      try {
        const res = await api.deleteStudentAccount(userId);
        await refreshBootstrap();
        await refreshAdminHealth();
        pushToast('Student deleted', `${res.deletedEmail} and all credentials removed from database.`, 'neutral');
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Deletion failed.';
        pushToast('Could not delete student', msg, 'err');
        return { ok: false, error: msg };
      }
    },
    [refreshBootstrap, refreshAdminHealth, pushToast]
  );

  const deleteAnyAccount = useCallback(
    async (userId: string): Promise<ActionResult> => {
      try {
        const res = await api.deleteAccount(userId);
        await refreshBootstrap();
        await refreshAdminHealth();
        const roleLabel =
          res.deletedRole.charAt(0).toUpperCase() + res.deletedRole.slice(1);
        pushToast(
          `${roleLabel} account deleted`,
          `${res.deletedEmail} and login credentials removed from database.`,
          'neutral'
        );
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Deletion failed.';
        pushToast('Could not delete account', msg, 'err');
        return { ok: false, error: msg };
      }
    },
    [refreshBootstrap, refreshAdminHealth, pushToast]
  );

  const setAccountStatus = useCallback(
    async (
      userId: string,
      status: 'active' | 'suspended',
      reason?: string
    ): Promise<ActionResult> => {
      try {
        const res = await api.setAccountStatus(userId, status, reason);
        await refreshBootstrap();
        pushToast(
          status === 'suspended' ? 'Account suspended' : 'Account reactivated',
          `${res.user.name} (${res.user.email}) ${status === 'suspended' ? 'cannot sign in now' : 'can sign in again'}.`,
          status === 'suspended' ? 'warn' : 'ok'
        );
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Status update failed.';
        pushToast('Could not update status', msg, 'err');
        return { ok: false, error: msg };
      }
    },
    [refreshBootstrap, pushToast]
  );

  const openAccountDashboardAsIT = useCallback(
    async (target: string): Promise<ActionResult> => {
      const currentToken = getAuthToken();
      if (!currentToken) return { ok: false, error: 'IT session required.' };
      try {
        const res = await api.impersonateAccount(target);
        savedITTokenRef.current = currentToken;
        setCanReturnToIT(true);
        setAuthToken(res.token);
        setState((prev) => ({ ...prev, pendingRebindRedirect: false }));
        await refreshBootstrap();
        pushToast(
          'IT support view active',
          `Viewing ${res.user.name} (${res.user.role}, ${res.user.email}).`,
          'neutral'
        );
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to open dashboard.';
        pushToast('Cannot open dashboard', msg, 'err');
        return { ok: false, error: msg };
      }
    },
    [refreshBootstrap, pushToast]
  );

  const openStudentDashboardAsIT = useCallback(
    async (identifier: string): Promise<ActionResult> => {
      const currentToken = getAuthToken();
      if (!currentToken) return { ok: false, error: 'IT session required.' };
      try {
        const res = await api.impersonateStudent(identifier);
        savedITTokenRef.current = currentToken;
        setCanReturnToIT(true);
        setAuthToken(res.token);
        setState((prev) => ({ ...prev, pendingRebindRedirect: false }));
        await refreshBootstrap();
        pushToast('IT support view active', `Viewing ${res.user.name} (${res.user.email}).`, 'neutral');
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Unable to open student dashboard.' };
      }
    },
    [refreshBootstrap, pushToast]
  );

  const exitITSupportView = useCallback(async () => {
    const itToken = savedITTokenRef.current;
    try {
      if (getAuthToken()) {
        await api.logout();
      }
    } catch {
      // Proceed restoring IT session
    }
    savedITTokenRef.current = null;
    setCanReturnToIT(false);
    if (itToken) {
      setAuthToken(itToken);
      await refreshBootstrap();
      await refreshAdminHealth();
      pushToast('Returned to IT Console', 'Temporary student view token revoked.', 'ok');
    } else {
      setAuthToken(null);
      setState((prev) => emptyState(prev.theme));
    }
  }, [refreshBootstrap, refreshAdminHealth, pushToast]);

  const finalizeAuth = useCallback(
    async (token: string, redirectToRebind = false, roleHint?: string) => {
      setAuthToken(token);
      setState((prev) => ({ ...prev, pendingRebindRedirect: redirectToRebind }));
      await refreshBootstrap();
      if (roleHint === 'it') {
        await refreshAdminHealth();
      }
    },
    [refreshBootstrap, refreshAdminHealth]
  );

  const loginStudent = useCallback(
    async (
      identifier: string,
      password: string,
      simulateUnrecognizedDevice: boolean,
      location: StudentLocationFix
    ): Promise<ActionResult> => {
      try {
        const res = await api.loginStudent(
          identifier,
          password,
          simulateUnrecognizedDevice ? `unrecognized-${Date.now()}` : '',
          simulateUnrecognizedDevice,
          location
        );
        await finalizeAuth(res.token, Boolean(res.redirectToRebind), 'student');
        pushToast(
          res.redirectToRebind ? 'New device detected' : `Welcome, ${res.user.name.split(' ')[0]}`,
          res.redirectToRebind
            ? 'Complete device re-binding to continue checking in.'
            : 'Location active & bound device verified.',
          res.redirectToRebind ? 'warn' : 'ok'
        );
        return { ok: true, redirectToRebind: res.redirectToRebind };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Sign-in failed.' };
      }
    },
    [finalizeAuth, pushToast]
  );

  const startStudentRegistration = useCallback(
    async (payload: StudentRegistrationStartPayload) => {
      try {
        const otp = await api.startStudentRegistration(payload);
        const isLive = otp.deliveryMode === 'live';
        pushToast(
          isLive
            ? otp.channel === 'email'
              ? 'Check your email & spam folder'
              : 'SMS verification code sent'
            : 'Verification code ready (preview mode)',
          isLive
            ? `6-digit OTP sent to ${otp.maskedDestination}.`
            : otp.channel === 'phone'
            ? `Carrier SMS requires Twilio secrets — use the preview code shown for ${otp.maskedDestination}.`
            : `Email delivery not configured — use the preview code shown for ${otp.maskedDestination}.`,
          isLive ? 'ok' : 'warn'
        );
        return { ok: true, otp };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Registration failed.' };
      }
    },
    [pushToast]
  );

  const resendStudentRegistrationOTP = useCallback(
    async (challengeId: string, otpChannel?: 'email' | 'phone') => {
      try {
        const otp = await api.resendStudentRegistrationOTP(challengeId, otpChannel);
        const isLive = otp.deliveryMode === 'live';
        pushToast(
          isLive
            ? otp.channel === 'email'
              ? 'New email OTP sent'
              : 'New SMS OTP sent'
            : 'New preview code ready',
          isLive
            ? otp.channel === 'email'
              ? `Sent to ${otp.maskedDestination}. Check spam/junk too.`
              : `Sent to ${otp.maskedDestination}.`
            : otp.channel === 'phone'
            ? `Carrier SMS requires Twilio secrets — enter the new preview code shown.`
            : `Enter the new preview code shown on screen.`,
          isLive ? 'ok' : 'warn'
        );
        return { ok: true, otp };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Could not resend code.' };
      }
    },
    [pushToast]
  );

  const verifyStudentRegistration = useCallback(
    async (
      challengeId: string,
      code: string,
      location: StudentLocationFix
    ): Promise<ActionResult> => {
      try {
        const res = await api.verifyStudentRegistration(challengeId, code, location);
        await finalizeAuth(res.token, false, 'student');
        pushToast(
          `Welcome, ${res.user.name.split(' ')[0]}`,
          'Account verified and created. Enroll your face to start checking in.',
          'ok'
        );
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'OTP verification failed.' };
      }
    },
    [finalizeAuth, pushToast]
  );

  const loginTeacherSSO = useCallback(
    async (email: string): Promise<ActionResult> => {
      try {
        const res = await api.loginTeacherSSO(email);
        await finalizeAuth(res.token, false, 'teacher');
        pushToast(`Signed in as ${res.user.name}`, 'Teacher portal unlocked for assigned classes.', 'ok');
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'SSO sign-in failed.' };
      }
    },
    [finalizeAuth, pushToast]
  );

  const startTeacherMFA = useCallback(async (email: string, password: string) => {
    try {
      const challenge = await api.loginTeacherCreds(email, password);
      return { ok: true, challenge };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Sign-in failed.' };
    }
  }, []);

  const verifyTeacherMFA = useCallback(
    async (challengeId: string, code: string): Promise<ActionResult> => {
      try {
        const res = await api.verifyTeacherMFA(challengeId, code);
        await finalizeAuth(res.token, false, 'teacher');
        pushToast(`Signed in as ${res.user.name}`, 'Teacher MFA session active.', 'ok');
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'MFA failed.' };
      }
    },
    [finalizeAuth, pushToast]
  );

  const startITMFA = useCallback(async (email: string, password: string) => {
    try {
      const challenge = await api.loginITCreds(email, password);
      return { ok: true, challenge };
    } catch (err) {
      if (err instanceof ApiError && err.data.itLockout) {
        setState((prev) => ({ ...prev, itLockout: err.data.itLockout as ITLockoutState }));
      }
      if (err instanceof ApiError && err.data.itSetupRequired) {
        setItSetupRequired(true);
      }
      return { ok: false, error: err instanceof Error ? err.message : 'IT sign-in failed.' };
    }
  }, []);

  const verifyITMFA = useCallback(
    async (challengeId: string, code: string): Promise<ActionResult> => {
      try {
        const res = await api.verifyITMFA(challengeId, code);
        if (res.itLockout) {
          setState((prev) => ({ ...prev, itLockout: res.itLockout! }));
        }
        await finalizeAuth(res.token, false, 'it');
        pushToast('IT Console unlocked', 'Elevated MFA session active.', 'ok');
        return { ok: true };
      } catch (err) {
        if (err instanceof ApiError && err.data.itLockout) {
          setState((prev) => ({ ...prev, itLockout: err.data.itLockout as ITLockoutState }));
        }
        return { ok: false, error: err instanceof Error ? err.message : 'MFA failed.' };
      }
    },
    [finalizeAuth, pushToast]
  );

  const resetITLockout = useCallback(() => {
    void refreshAuthStatus();
  }, [refreshAuthStatus]);

  const logout = useCallback(async () => {
    try {
      if (getAuthToken()) {
        await api.logout();
      }
    } catch {
      // Clear local session regardless
    }
    savedITTokenRef.current = null;
    setCanReturnToIT(false);
    setAuthToken(null);
    setQrToken(null);
    setChainStatus(null);
    setAdminHealth(null);
    setState((prev) => emptyState(prev.theme));
    void refreshAuthStatus();
  }, [refreshAuthStatus]);

  const clearPendingRebindRedirect = useCallback(() => {
    setState((prev) => ({ ...prev, pendingRebindRedirect: false }));
  }, []);

  // --- Student Actions ---
  const requestManualVerification = useCallback(
    async (sessionId: string, note: string) => {
      try {
        await api.requestManualVerification(sessionId, note);
        await refreshBootstrap();
        pushToast('Manual verification sent', 'Your teacher will confirm your presence in the roster.', 'neutral');
      } catch (err) {
        pushToast('Request failed', err instanceof Error ? err.message : undefined, 'err');
      }
    },
    [refreshBootstrap, pushToast]
  );

  const respondToReverify = useCallback(
    async (confirmed: boolean) => {
      try {
        await api.respondReverify(confirmed);
        await refreshBootstrap();
        pushToast(
          confirmed ? 'Presence re-confirmed' : 'Flagged for teacher review',
          confirmed ? 'Thanks — you are all set.' : 'You were not auto-marked absent.',
          confirmed ? 'ok' : 'warn'
        );
      } catch (err) {
        pushToast('Could not submit response', err instanceof Error ? err.message : undefined, 'err');
      }
    },
    [refreshBootstrap, pushToast]
  );

  const submitEnrollment = useCallback(
    async (deviceLabel: string): Promise<ActionResult> => {
      const uid = state.authSession?.userId ?? 'u-stu-1';
      const seed = STUDENT_SEED_BY_ID[uid] ?? 19;
      try {
        const res = await api.enroll(
          makeEmbeddingVector(seed),
          deviceLabel,
          `veriroll-bound-${uid}`
        );
        await refreshBootstrap();
        pushToast('Enrollment active', `Consent ${res.consentRecordId} recorded & AES-256-GCM vector saved.`, 'ok');
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Enrollment failed.';
        pushToast('Enrollment failed', msg, 'err');
        return { ok: false, error: msg };
      }
    },
    [state.authSession?.userId, refreshBootstrap, pushToast]
  );

  const requestDataDeletion = useCallback(
    async (userId: string) => {
      try {
        if (state.authSession?.role === 'it') {
          await api.purgeEnrollment(userId);
        } else {
          await api.deleteMyEnrollment();
        }
        await refreshBootstrap();
        pushToast('Biometric data removed', 'Encrypted embedding purged from server.', 'neutral');
      } catch (err) {
        pushToast('Deletion failed', err instanceof Error ? err.message : undefined, 'err');
      }
    },
    [state.authSession?.role, refreshBootstrap, pushToast]
  );

  // --- Teacher Actions ---
  const startSession = useCallback(
    async (sessionId: string) => {
      try {
        const res = await api.startSession(sessionId);
        if (res.qrToken) setQrToken(res.qrToken);
        await refreshBootstrap();
        pushToast(`${res.session.courseCode} is live`, 'Rotating HMAC QR projection started.', 'ok');
      } catch (err) {
        pushToast('Could not start session', err instanceof Error ? err.message : undefined, 'err');
      }
    },
    [refreshBootstrap, pushToast]
  );

  const endSession = useCallback(
    async (sessionId: string) => {
      try {
        const res = await api.endSession(sessionId);
        setQrToken(null);
        await refreshBootstrap();
        pushToast('Session ended', `${res.session.courseCode} roster locked.`, 'neutral');
      } catch (err) {
        pushToast('Could not end session', err instanceof Error ? err.message : undefined, 'err');
      }
    },
    [refreshBootstrap, pushToast]
  );

  const cancelSession = useCallback(
    async (sessionId: string, reason: string, singleOccurrenceOnly: boolean) => {
      try {
        const res = await api.cancelSession(sessionId, reason, singleOccurrenceOnly);
        await refreshBootstrap();
        pushToast(
          res.session.status === 'cancelled_midway' ? 'Session halted midway' : 'Class cancelled',
          'Students will see the cancellation notice instead of Check In.',
          'warn'
        );
      } catch (err) {
        pushToast('Cancellation failed', err instanceof Error ? err.message : undefined, 'err');
      }
    },
    [refreshBootstrap, pushToast]
  );

  const triggerRandomReverify = useCallback(
    async (sessionId: string) => {
      try {
        await api.triggerReverify(sessionId);
        await refreshBootstrap();
        pushToast('Re-verification prompt sent', '60s quick check dispatched to student.', 'neutral');
      } catch (err) {
        pushToast('Could not trigger re-check', err instanceof Error ? err.message : undefined, 'err');
      }
    },
    [refreshBootstrap, pushToast]
  );

  const overrideAttendance = useCallback(
    async (
      sessionId: string,
      studentId: string,
      status: 'present' | 'absent' | 'manual_override' | 'flagged',
      reason: string,
      escalateToIT = false
    ) => {
      try {
        await api.overrideAttendance(sessionId, studentId, status, reason, escalateToIT);
        await refreshBootstrap();
        pushToast(
          escalateToIT ? 'Escalated to IT queue' : 'Roster record updated',
          'Override recorded in the hash-chained audit log.',
          escalateToIT ? 'warn' : 'ok'
        );
      } catch (err) {
        pushToast('Override failed', err instanceof Error ? err.message : undefined, 'err');
      }
    },
    [refreshBootstrap, pushToast]
  );

  // --- IT Admin Actions ---
  const resolveFraudFlag = useCallback(
    async (flagId: string, resolution: 'resolved' | 'escalated' | 'dismissed', note: string) => {
      try {
        await api.resolveFraudFlag(flagId, resolution, note);
        await refreshBootstrap();
        pushToast(`Flag marked ${resolution}`, 'Audit chain updated.', 'ok');
      } catch (err) {
        pushToast('Update failed', err instanceof Error ? err.message : undefined, 'err');
      }
    },
    [refreshBootstrap, pushToast]
  );

  const decideRebindRequest = useCallback(
    async (requestId: string, decision: 'approved' | 'rejected') => {
      try {
        await api.decideRebindRequest(requestId, decision);
        await refreshBootstrap();
        pushToast(
          decision === 'approved' ? 'Device transfer approved' : 'Request rejected',
          'Device binding state updated server-side.',
          decision === 'approved' ? 'ok' : 'warn'
        );
      } catch (err) {
        pushToast('Decision failed', err instanceof Error ? err.message : undefined, 'err');
      }
    },
    [refreshBootstrap, pushToast]
  );

  const resetEnrollment = useCallback(
    async (userId: string) => {
      try {
        await api.resetEnrollment(userId);
        await refreshBootstrap();
        pushToast('Enrollment reset', 'Student flagged for fresh biometric enrollment.', 'neutral');
      } catch (err) {
        pushToast('Reset failed', err instanceof Error ? err.message : undefined, 'err');
      }
    },
    [refreshBootstrap, pushToast]
  );

  const bulkImportStudents = useCallback(
    async (rows: Array<{ name: string; universityId: string; email: string; department: string }>) => {
      try {
        const res = await api.bulkImportStudents(rows);
        await refreshBootstrap();
        pushToast(`Imported ${res.imported} student${res.imported === 1 ? '' : 's'}`, 'Added as pending enrollment.', 'ok');
      } catch (err) {
        pushToast('Import failed', err instanceof Error ? err.message : undefined, 'err');
      }
    },
    [refreshBootstrap, pushToast]
  );

  const updatePolicySettings = useCallback(
    async (partial: Partial<PolicySettings>) => {
      try {
        await api.updateSettings(partial);
        await refreshBootstrap();
        await refreshAdminHealth();
        pushToast('Policy thresholds saved', 'Active server checks updated immediately.', 'ok');
      } catch (err) {
        pushToast('Save failed', err instanceof Error ? err.message : undefined, 'err');
      }
    },
    [refreshBootstrap, refreshAdminHealth, pushToast]
  );

  const toggleGracefulDegradation = useCallback(async () => {
    await updatePolicySettings({
      gracefulDegradationQrLocationOnly: !state.policySettings.gracefulDegradationQrLocationOnly,
    });
  }, [updatePolicySettings, state.policySettings.gracefulDegradationQrLocationOnly]);

  const toggleDeviceBinding = useCallback(async () => {
    await updatePolicySettings({
      deviceBindingEnforced: !state.policySettings.deviceBindingEnforced,
    });
  }, [updatePolicySettings, state.policySettings.deviceBindingEnforced]);

  const value: VeriRollContextValue = {
    state,
    toasts,
    dismissToast,
    pushToast,
    qrToken,
    qrSecondsLeft,
    itSetupRequired,
    itUsingEnvOverride,
    itRegisterCodeConfigured,
    canReturnToIT,
    chainStatus,
    adminHealth,
    toggleTheme,
    refreshAuthStatus,
    refreshBootstrap,
    setupITAdmin,
    registerITStaff,
    createITUser,
    deleteStudentAccount,
    deleteAnyAccount,
    setAccountStatus,
    openStudentDashboardAsIT,
    openAccountDashboardAsIT,
    exitITSupportView,
    loginStudent,
    startStudentRegistration,
    resendStudentRegistrationOTP,
    verifyStudentRegistration,
    loginTeacherSSO,
    startTeacherMFA,
    verifyTeacherMFA,
    startITMFA,
    verifyITMFA,
    resetITLockout,
    logout,
    clearPendingRebindRedirect,
    requestManualVerification,
    respondToReverify,
    submitEnrollment,
    requestDataDeletion,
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
    verifyAuditChain,
    refreshAdminHealth,
  };

  return (
    <VeriRollContext.Provider value={value}>{children}</VeriRollContext.Provider>
  );
};

export function useVeriRoll(): VeriRollContextValue {
  const ctx = useContext(VeriRollContext);
  if (!ctx) throw new Error('useVeriRoll must be used inside VeriRollProvider');
  return ctx;
}
