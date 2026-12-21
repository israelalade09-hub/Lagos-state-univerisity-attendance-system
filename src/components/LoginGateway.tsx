import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  ChevronRight,
  HelpCircle,
  Lock,
  Mail,
  MapPin,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  MFAChallengeResponse,
  StudentLocationFix,
  StudentRegistrationOTPResponse,
} from '../lib/api';
import { useVeriRoll } from '../context/VeriRollContext';
import { TopBar } from './TopBar';
import { PasswordInput } from './PasswordInput';
import { VerificationDotBoard } from './StatusStamp';
import { CampusLocationMap } from './CampusLocationMap';
import { UserRole } from '../types/attendance';

type HelpRoleModal = 'student' | 'teacher' | 'it' | null;

const DEPARTMENTS = [
  'Computer Science',
  'Electrical Engineering',
  'Mechanical Engineering',
  'Information Systems',
  'Mathematics',
  'Physics',
  'Cybersecurity',
];

const STUDENT_LEVELS = [
  '100 Level',
  '200 Level',
  '300 Level',
  '400 Level',
  '500 Level',
  '600 Level',
  'Postgraduate',
];

interface LoginGatewayProps {
  onBackToWelcome?: () => void;
}

export const LoginGateway: React.FC<LoginGatewayProps> = ({ onBackToWelcome }) => {
  const {
    state,
    itSetupRequired,
    itUsingEnvOverride,
    itRegisterCodeConfigured,
    setupITAdmin,
    registerITStaff,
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
  } = useVeriRoll();

  const [role, setRole] = useState<UserRole>('student');
  const [staffBarExpanded, setStaffBarExpanded] = useState(false);
  const [mobileStaffOpen, setMobileStaffOpen] = useState(false);
  const [helpModal, setHelpModal] = useState<HelpRoleModal>(null);
  const [nowMs, setNowMs] = useState<number>(Date.now());

  // Optional internal QA flag (?qa=1) — strictly hidden from regular campus builds
  const qaMode = useMemo(() => {
    try {
      return new URLSearchParams(window.location.search).get('qa') === '1';
    } catch {
      return false;
    }
  }, []);

  // Student auth mode: Sign in vs. Create student account
  const [studentMode, setStudentMode] = useState<'login' | 'register'>('login');

  // Student Login state
  const [stuIdentifier, setStuIdentifier] = useState('');
  const [stuPassword, setStuPassword] = useState('');
  const [simulateNewDevice, setSimulateNewDevice] = useState(false);
  const [stuError, setStuError] = useState('');
  const [stuSubmitting, setStuSubmitting] = useState(false);

  // Student Location (mandatory before student login / registration)
  const [stuLocation, setStuLocation] = useState<StudentLocationFix | null>(null);
  const [stuLocStatus, setStuLocStatus] = useState<'idle' | 'requesting' | 'ready' | 'denied' | 'unsupported'>('idle');
  const [stuLocError, setStuLocError] = useState('');

  // Student Registration + OTP state
  const [regName, setRegName] = useState('');
  const [regMatric, setRegMatric] = useState('');
  const [regDepartment, setRegDepartment] = useState('Computer Science');
  const [regCustomDepartment, setRegCustomDepartment] = useState('');
  const [regLevel, setRegLevel] = useState('200 Level');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [regOtpChannel, setRegOtpChannel] = useState<'email' | 'phone'>('email');
  const [regOtpChallenge, setRegOtpChallenge] = useState<StudentRegistrationOTPResponse | null>(null);
  const [regOtpCode, setRegOtpCode] = useState('');
  const [regResendCooldown, setRegResendCooldown] = useState(0);
  const [regError, setRegError] = useState('');
  const [regSubmitting, setRegSubmitting] = useState(false);

  // Teacher state
  const [teaEmail, setTeaEmail] = useState('');
  const [teaPassword, setTeaPassword] = useState('');
  const [teaMfaChallenge, setTeaMfaChallenge] = useState<MFAChallengeResponse | null>(null);
  const [teaMfaCode, setTeaMfaCode] = useState('');
  const [teaError, setTeaError] = useState('');
  const [teaSubmitting, setTeaSubmitting] = useState(false);

  // IT state
  const [itMode, setItMode] = useState<'login' | 'register'>('login');
  const [itSetupName, setItSetupName] = useState('');
  const [itSetupEmail, setItSetupEmail] = useState('');
  const [itSetupPass, setItSetupPass] = useState('');
  const [itSetupConfirm, setItSetupConfirm] = useState('');
  const [itEmail, setItEmail] = useState('');
  const [itPassword, setItPassword] = useState('');
  const [itMfaChallenge, setItMfaChallenge] = useState<MFAChallengeResponse | null>(null);
  const [itMfaCode, setItMfaCode] = useState('');
  const [itRegName, setItRegName] = useState('');
  const [itRegEmail, setItRegEmail] = useState('');
  const [itRegDepartment, setItRegDepartment] = useState('Identity & Campus Security');
  const [itRegPass, setItRegPass] = useState('');
  const [itRegConfirm, setItRegConfirm] = useState('');
  const [itRegCode, setItRegCode] = useState('');
  const [itError, setItError] = useState('');
  const [itSubmitting, setItSubmitting] = useState(false);

  const lockoutRemainingSec = useMemo(() => {
    if (!state.itLockout.lockedUntil) return 0;
    return Math.max(0, Math.ceil((state.itLockout.lockedUntil - nowMs) / 1000));
  }, [state.itLockout.lockedUntil, nowMs]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (state.itLockout.lockedUntil && lockoutRemainingSec === 0) {
      resetITLockout();
    }
  }, [state.itLockout.lockedUntil, lockoutRemainingSec, resetITLockout]);

  useEffect(() => {
    if (regResendCooldown <= 0) return;
    const t = window.setTimeout(() => setRegResendCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [regResendCooldown]);

  const clearErrors = () => {
    setStuError('');
    setStuLocError('');
    setRegError('');
    setTeaError('');
    setItError('');
  };

  const selectRole = (nextRole: UserRole) => {
    setRole(nextRole);
    setMobileStaffOpen(false);
    clearErrors();
  };

  const requestFreshStudentLocation = (): Promise<StudentLocationFix | null> => {
    return new Promise((resolve) => {
      if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
        setStuLocStatus('unsupported');
        setStuLocError('Location services are unavailable in this browser.');
        resolve(null);
        return;
      }
      setStuLocStatus('requesting');
      setStuLocError('');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const fix: StudentLocationFix = {
            lat: Number(pos.coords.latitude.toFixed(6)),
            lng: Number(pos.coords.longitude.toFixed(6)),
            accuracyMeters: Number.isFinite(pos.coords.accuracy)
              ? Math.round(pos.coords.accuracy)
              : null,
            capturedAt: Date.now(),
          };
          setStuLocation(fix);
          setStuLocStatus('ready');
          setStuLocError('');
          resolve(fix);
        },
        (err) => {
          setStuLocation(null);
          setStuLocStatus('denied');
          if (err.code === err.PERMISSION_DENIED) {
            setStuLocError('Location permission was denied. Enable browser location access for VeriRoll.');
          } else if (err.code === err.POSITION_UNAVAILABLE) {
            setStuLocError('Location signal unavailable. Check device GPS or Wi-Fi and retry.');
          } else {
            setStuLocError('Location request timed out. Move near a window or retry.');
          }
          resolve(null);
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
      );
    });
  };

  useEffect(() => {
    if (
      role === 'student' &&
      stuLocStatus === 'idle' &&
      typeof navigator !== 'undefined' &&
      navigator.permissions?.query
    ) {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((perm) => {
          if (perm.state === 'granted') {
            void requestFreshStudentLocation();
          }
        })
        .catch(() => undefined);
    }
  }, [role, stuLocStatus]);

  const handleStudentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStuError('');
    setStuSubmitting(true);

    let loc = stuLocation;
    if (!loc || Date.now() - loc.capturedAt > 90_000) {
      loc = await requestFreshStudentLocation();
    }
    if (!loc) {
      setStuSubmitting(false);
      setStuError('Turn on location access before signing in as a student.');
      return;
    }

    const res = await loginStudent(stuIdentifier, stuPassword, simulateNewDevice, loc);
    setStuSubmitting(false);
    if (!res.ok && res.error) setStuError(res.error);
  };

  const handleStartRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError('');
    const dept = regDepartment === 'Other' ? regCustomDepartment.trim() : regDepartment;
    if (!dept) {
      setRegError('Please enter your department.');
      return;
    }
    if (regPassword.length < 8) {
      setRegError('Password must be at least 8 characters.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setRegError('Passwords do not match.');
      return;
    }
    setRegSubmitting(true);
    const res = await startStudentRegistration({
      name: regName,
      matricNumber: regMatric,
      department: dept,
      level: regLevel,
      email: regEmail,
      phone: regPhone,
      password: regPassword,
      confirmPassword: regConfirmPassword,
      otpChannel: regOtpChannel,
    });
    setRegSubmitting(false);
    if (!res.ok) {
      setRegError(res.error || 'Could not start registration.');
      return;
    }
    if (res.otp) {
      setRegOtpChallenge(res.otp);
      setRegOtpCode('');
      setRegResendCooldown(20);
    }
  };

  const handleResendRegistrationOTP = async (switchChannel?: 'email' | 'phone') => {
    if (!regOtpChallenge) return;
    setRegError('');
    setRegSubmitting(true);
    const res = await resendStudentRegistrationOTP(regOtpChallenge.challengeId, switchChannel);
    setRegSubmitting(false);
    if (!res.ok) {
      setRegError(res.error || 'Could not resend code.');
      return;
    }
    if (res.otp) {
      setRegOtpChallenge(res.otp);
      setRegOtpChannel(res.otp.channel);
      setRegOtpCode('');
      setRegResendCooldown(switchChannel ? 2 : 20);
    }
  };

  const handleVerifyRegistrationOTP = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regOtpChallenge) return;
    setRegError('');
    setRegSubmitting(true);

    let loc = stuLocation;
    if (!loc || Date.now() - loc.capturedAt > 90_000) {
      loc = await requestFreshStudentLocation();
    }
    if (!loc) {
      setRegSubmitting(false);
      setRegError('Turn on location access to verify your account and sign in.');
      return;
    }

    const res = await verifyStudentRegistration(regOtpChallenge.challengeId, regOtpCode, loc);
    setRegSubmitting(false);
    if (!res.ok && res.error) {
      setRegError(res.error);
    }
  };

  const handleTeacherCreds = async (e: React.FormEvent) => {
    e.preventDefault();
    setTeaError('');
    setTeaSubmitting(true);
    const res = await startTeacherMFA(teaEmail, teaPassword);
    setTeaSubmitting(false);
    if (!res.ok) {
      setTeaError(res.error || 'Sign-in failed.');
      return;
    }
    if (res.challenge) {
      setTeaMfaChallenge(res.challenge);
      setTeaMfaCode('');
    }
  };

  const handleTeacherVerifyMFA = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teaMfaChallenge) return;
    setTeaError('');
    setTeaSubmitting(true);
    const res = await verifyTeacherMFA(teaMfaChallenge.challengeId, teaMfaCode);
    setTeaSubmitting(false);
    if (!res.ok && res.error) setTeaError(res.error);
  };

  const handleTeacherSSO = async () => {
    setTeaError('');
    setTeaSubmitting(true);
    const res = await loginTeacherSSO(teaEmail.trim() || 'elena.vance@university.edu');
    setTeaSubmitting(false);
    if (!res.ok && res.error) setTeaError(res.error);
  };

  const handleSetupIT = async (e: React.FormEvent) => {
    e.preventDefault();
    setItError('');
    setItSubmitting(true);
    const res = await setupITAdmin(itSetupPass, itSetupConfirm, itSetupName, itSetupEmail);
    setItSubmitting(false);
    if (!res.ok && res.error) {
      setItError(res.error);
    } else if (res.email) {
      setItEmail(res.email);
    }
  };

  const handleRegisterIT = async (e: React.FormEvent) => {
    e.preventDefault();
    setItError('');
    if (itRegPass.length < 8) {
      setItError('Password must be at least 8 characters.');
      return;
    }
    if (itRegPass !== itRegConfirm) {
      setItError('Passwords do not match.');
      return;
    }
    setItSubmitting(true);
    const res = await registerITStaff({
      name: itRegName,
      email: itRegEmail,
      department: itRegDepartment,
      password: itRegPass,
      confirmPassword: itRegConfirm,
      inviteCode: itRegCode,
    });
    setItSubmitting(false);
    if (!res.ok) {
      setItError(res.error || 'IT registration failed.');
      return;
    }
    setItEmail(itRegEmail.trim().toLowerCase());
    setItPassword('');
    setItMode('login');
  };

  const handleITCreds = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lockoutRemainingSec > 0) return;
    setItError('');
    setItSubmitting(true);
    const res = await startITMFA(itEmail, itPassword);
    setItSubmitting(false);
    if (!res.ok) {
      setItError(res.error || 'IT authentication failed.');
      return;
    }
    if (res.challenge) {
      setItMfaChallenge(res.challenge);
      setItMfaCode('');
    }
  };

  const handleITVerifyMFA = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itMfaChallenge) return;
    setItError('');
    setItSubmitting(true);
    const res = await verifyITMFA(itMfaChallenge.challengeId, itMfaCode);
    setItSubmitting(false);
    if (!res.ok && res.error) setItError(res.error);
  };

  const inputStyle: React.CSSProperties = {
    backgroundColor: 'var(--bg-surface-alt)',
    borderColor: 'var(--border-subtle)',
    color: 'var(--text-primary)',
  };

  const liveBoardChecks = useMemo(
    () => [
      { key: 'face' as const, label: 'face', state: 'idle' as const },
      { key: 'qr' as const, label: 'QR', state: 'idle' as const },
      {
        key: 'location' as const,
        label: 'location',
        state:
          stuLocStatus === 'ready'
            ? ('done' as const)
            : stuLocStatus === 'requesting'
            ? ('active' as const)
            : stuLocStatus === 'denied' || stuLocStatus === 'unsupported'
            ? ('flagged' as const)
            : ('idle' as const),
      },
      {
        key: 'device' as const,
        label: 'device',
        state: simulateNewDevice ? ('flagged' as const) : ('idle' as const),
      },
    ],
    [stuLocStatus, simulateNewDevice]
  );

  const staffLinks: Array<{
    id: UserRole;
    label: string;
    detail: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'student',
      label: 'Student',
      detail: 'Verified pass sign-in',
      icon: <UserCheck className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'teacher',
      label: 'Teacher',
      detail: 'Session QR & roster',
      icon: <Building2 className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'it',
      label: 'IT Admin',
      detail: 'Policies & accounts',
      icon: <ShieldCheck className="w-4 h-4 shrink-0" />,
    },
  ];

  const heroTitle =
    role === 'student'
      ? studentMode === 'register'
        ? 'Register your Lagos State University pass'
        : 'Student attendance sign in'
      : role === 'teacher'
      ? 'Sign in to manage your lecture manifest'
      : 'Sign in to administer campus policies';

  return (
    <div
      className="min-h-dvh flex flex-col"
      style={{ backgroundColor: 'var(--bg-canvas)' }}
    >
      <TopBar
        contextLabel="Lagos State University"
        onMenuClick={() => setMobileStaffOpen(true)}
        menuLabel="Open staff sign-in bar"
        onBrandClick={onBackToWelcome}
      />

      <div className="flex-1 flex min-w-0">
        {/* Left-Hand Collapsible Staff & Portal Switch Rail (Desktop lg+) */}
        <aside
          aria-label="Staff and portal switch"
          className={`hidden lg:flex flex-col justify-between border-r shrink-0 ${
            staffBarExpanded ? 'w-64' : 'w-14'
          }`}
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="p-2 flex flex-col gap-1.5">
            <button
              type="button"
              onClick={() => setStaffBarExpanded((v) => !v)}
              aria-expanded={staffBarExpanded}
              aria-label={
                staffBarExpanded ? 'Collapse staff login bar' : 'Expand staff login bar'
              }
              title={staffBarExpanded ? 'Collapse staff bar' : 'Staff & IT portals'}
              className={`h-10 vr-control border flex items-center cursor-pointer ${
                staffBarExpanded ? 'px-3 justify-between' : 'justify-center'
              }`}
              style={{
                backgroundColor: 'var(--bg-surface-alt)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              {staffBarExpanded ? (
                <>
                  <span className="text-xs font-semibold">Staff & IT</span>
                  <PanelLeftClose className="w-4 h-4" />
                </>
              ) : (
                <PanelLeftOpen className="w-4 h-4" />
              )}
            </button>

            <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />

            {staffBarExpanded && (
              <p
                className="px-2 pt-1 pb-0.5 text-xs font-semibold"
                style={{ color: 'var(--text-muted)' }}
              >
                Portal switch
              </p>
            )}

            {staffLinks.map((item) => {
              const active = role === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectRole(item.id)}
                  aria-current={active ? 'page' : undefined}
                  title={item.label}
                  className={`vr-control flex items-center border cursor-pointer text-left ${
                    staffBarExpanded
                      ? 'px-3 py-2.5 gap-3 justify-start'
                      : 'h-10 justify-center'
                  }`}
                  style={{
                    backgroundColor: active
                      ? 'var(--btn-primary-bg)'
                      : 'transparent',
                    color: active
                      ? 'var(--btn-primary-ink)'
                      : 'var(--text-secondary)',
                    borderColor: active
                      ? 'var(--btn-primary-bg)'
                      : 'transparent',
                  }}
                >
                  {item.icon}
                  {staffBarExpanded && (
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold leading-tight">
                        {item.label}
                      </span>
                      <span
                        className="block text-[11px] leading-tight truncate mt-0.5"
                        style={{ opacity: active ? 0.85 : 0.72 }}
                      >
                        {item.detail}
                      </span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div
            className="p-2 border-t text-[11px]"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            {staffBarExpanded ? (
              <button
                type="button"
                onClick={() => selectRole('student')}
                className="w-full px-2 py-1.5 text-left text-xs font-medium vr-control cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                Default: Student pass
              </button>
            ) : (
              <div className="flex justify-center py-1" title="Student sign-in primary">
                <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  Stu
                </span>
              </div>
            )}
          </div>
        </aside>

        {/* Mobile Slide-Out Staff & Portal Drawer (<lg) */}
        {mobileStaffOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <button
              type="button"
              aria-label="Close staff menu"
              onClick={() => setMobileStaffOpen(false)}
              className="absolute inset-0 bg-black/60 cursor-pointer"
            />
            <aside
              role="dialog"
              aria-modal="true"
              aria-label="Staff & IT portals"
              className="relative h-full w-[min(86vw,290px)] flex flex-col border-r p-4 pt-safe pb-safe"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                borderRadius: 0,
              }}
            >
              <div
                className="flex items-center justify-between pb-3 border-b"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div>
                  <p className="font-display text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                    Staff & IT portals
                  </p>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    Switch portal view
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileStaffOpen(false)}
                  aria-label="Close"
                  className="h-9 w-9 vr-control border inline-flex items-center justify-center cursor-pointer"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="mt-3 space-y-2">
                {staffLinks.map((item) => {
                  const active = role === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectRole(item.id)}
                      className="w-full px-3 py-3 vr-control border flex items-center gap-3 text-left cursor-pointer"
                      style={{
                        backgroundColor: active
                          ? 'var(--btn-primary-bg)'
                          : 'var(--bg-surface-alt)',
                        color: active
                          ? 'var(--btn-primary-ink)'
                          : 'var(--text-primary)',
                        borderColor: active
                          ? 'var(--btn-primary-bg)'
                          : 'var(--border-subtle)',
                      }}
                    >
                      {item.icon}
                      <div className="min-w-0">
                        <p className="text-xs font-semibold">{item.label}</p>
                        <p className="text-[11px] opacity-80">{item.detail}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </aside>
          </div>
        )}

        {/* Main Stamped Manifest Grid (Left-Aligned Throughout) */}
        <main className="flex-1 px-4 sm:px-6 lg:px-10 py-6 sm:py-8 min-w-0">
          <div className="max-w-6xl mx-auto">
            {/* Compact mobile trigger row for Teacher/IT */}
            <div className="flex lg:hidden items-center justify-between mb-4 pb-3 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
              <button
                type="button"
                onClick={() => setMobileStaffOpen(true)}
                className="inline-flex items-center gap-2 text-xs font-semibold px-3 py-2 vr-control border cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                <Menu className="w-3.5 h-3.5" />
                Staff & IT logins
              </button>
              {role !== 'student' && (
                <button
                  type="button"
                  onClick={() => selectRole('student')}
                  className="text-xs font-semibold underline cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Back to student login
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
              {/* Left Column: Verification Pass Readiness + LASU Campus Map */}
              <section className="lg:col-span-7 space-y-5 text-left">
                <div className="vr-surface p-5 sm:p-6 space-y-4">
                  <div className="space-y-1.5">
                    <h1
                      className="font-display text-2xl sm:text-3xl font-bold tracking-tight"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {heroTitle}
                    </h1>
                    <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                      {role === 'student'
                        ? 'Your enrolled courses and active lecture check-ins appear immediately after verification.'
                        : role === 'teacher'
                        ? 'Access your assigned LASU courses, launch rotating classroom QR codes, and review live attendance rosters.'
                        : 'Manage student, lecturer, and IT accounts, review security flags, and inspect audit trails.'}
                    </p>
                  </div>

                  {/* Live 4-Step Verification Readiness */}
                  <VerificationDotBoard checks={liveBoardChecks} />

                  <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                    Every lecture attendance pass is stamped only when biometric embedding match, rotating classroom QR token, campus GPS boundary, and bound student device align.
                  </p>
                </div>

                {/* Live Lagos State University Google Map */}
                <CampusLocationMap
                  venues={[]}
                  studentLocation={stuLocation}
                  heightClass="h-[240px] sm:h-[280px]"
                  title="Lagos State University, Ojo"
                />
              </section>

              {/* Right Column: Flat Hairline Authentication Form */}
              <section className="lg:col-span-5 text-left">
                <div className="vr-surface p-5 sm:p-6">
                  {role === 'student' && (
                    <div>
                      <div
                        className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <div>
                          <h2
                            className="font-display text-lg font-bold"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {studentMode === 'login'
                              ? 'Student sign in'
                              : 'Create student account'}
                          </h2>
                          {studentMode === 'register' && (
                            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                              Verified with a 6-digit one-time code
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setHelpModal('student')}
                          className="text-xs font-medium inline-flex items-center gap-1 cursor-pointer hover:underline"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          <HelpCircle className="w-3.5 h-3.5" />
                          Access help
                        </button>
                      </div>

                      {/* Switcher: Sign In vs Create Student Account */}
                      <div
                        className="grid grid-cols-2 border-b mt-3 mb-4"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setStudentMode('login');
                            clearErrors();
                          }}
                          className="py-2 text-xs font-semibold border-b-2 cursor-pointer"
                          style={{
                            borderColor:
                              studentMode === 'login' ? 'var(--text-primary)' : 'transparent',
                            color:
                              studentMode === 'login'
                                ? 'var(--text-primary)'
                                : 'var(--text-muted)',
                          }}
                        >
                          Sign in
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setStudentMode('register');
                            clearErrors();
                          }}
                          className="py-2 text-xs font-semibold border-b-2 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          style={{
                            borderColor:
                              studentMode === 'register' ? 'var(--text-primary)' : 'transparent',
                            color:
                              studentMode === 'register'
                                ? 'var(--text-primary)'
                                : 'var(--text-muted)',
                          }}
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          Create account
                        </button>
                      </div>

                      {/* Location Gate */}
                      <div
                        className="mb-4 p-3 border text-xs"
                        style={{
                          backgroundColor: 'var(--bg-surface-alt)',
                          borderColor:
                            stuLocStatus === 'ready'
                              ? 'var(--status-ok-border)'
                              : stuLocStatus === 'denied' || stuLocStatus === 'unsupported'
                              ? 'var(--status-err-border)'
                              : 'var(--border-subtle)',
                        }}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0">
                            <MapPin
                              className="w-4 h-4 shrink-0 mt-0.5"
                              style={{
                                color:
                                  stuLocStatus === 'ready'
                                    ? 'var(--status-ok)'
                                    : 'var(--text-secondary)',
                              }}
                            />
                            <div className="min-w-0">
                              <p
                                className="font-semibold"
                                style={{ color: 'var(--text-primary)' }}
                              >
                                {stuLocStatus === 'ready'
                                  ? 'Campus GPS location active'
                                  : stuLocStatus === 'requesting'
                                  ? 'Requesting device location'
                                  : 'Location required for student check-in'}
                              </p>
                              <p
                                className="mt-0.5 text-[11px]"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                {stuLocStatus === 'ready' && stuLocation ? (
                                  <span className="font-mono-tabular">
                                    {stuLocation.lat.toFixed(4)}, {stuLocation.lng.toFixed(4)}
                                    {stuLocation.accuracyMeters !== null
                                      ? ` (±${stuLocation.accuracyMeters} m)`
                                      : ''}
                                  </span>
                                ) : stuLocError ? (
                                  <span style={{ color: 'var(--status-err)' }}>{stuLocError}</span>
                                ) : (
                                  'Allow location access to verify attendance inside Lagos State University halls.'
                                )}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void requestFreshStudentLocation()}
                            disabled={stuLocStatus === 'requesting'}
                            className="px-2.5 py-1.5 vr-control border text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              borderColor: 'var(--border-strong)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            <RefreshCw
                              className={`w-3 h-3 ${
                                stuLocStatus === 'requesting' ? 'animate-spin' : ''
                              }`}
                            />
                            {stuLocStatus === 'ready' ? 'Refresh' : 'Enable'}
                          </button>
                        </div>
                      </div>

                      {studentMode === 'login' ? (
                        <form onSubmit={handleStudentSubmit} className="space-y-4">
                          <div>
                            <label
                              htmlFor="stu-id"
                              className="block text-xs font-medium mb-1.5"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              University email, matriculation number, or phone
                            </label>
                            <input
                              id="stu-id"
                              type="text"
                              value={stuIdentifier}
                              onChange={(e) => setStuIdentifier(e.target.value)}
                              placeholder="student@lasu.edu.ng, 210591042, or 08012345678"
                              className="w-full px-3 py-2.5 text-sm border vr-control"
                              style={inputStyle}
                              required
                            />
                          </div>

                          <div>
                            <label
                              htmlFor="stu-pw"
                              className="block text-xs font-medium mb-1.5"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              Password
                            </label>
                            <PasswordInput
                              id="stu-pw"
                              value={stuPassword}
                              onChange={(e) => setStuPassword(e.target.value)}
                              placeholder="Enter your password"
                              autoComplete="current-password"
                              className="w-full px-3 py-2.5 text-sm border"
                              style={inputStyle}
                              required
                            />
                          </div>

                          <label
                            className="flex items-start gap-2.5 p-2.5 border cursor-pointer"
                            style={{
                              backgroundColor: 'var(--bg-surface-alt)',
                              borderColor: 'var(--border-subtle)',
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={simulateNewDevice}
                              onChange={(e) => setSimulateNewDevice(e.target.checked)}
                              className="mt-0.5 accent-[#15181D]"
                            />
                            <span className="text-xs leading-snug" style={{ color: 'var(--text-secondary)' }}>
                              <strong style={{ color: 'var(--text-primary)' }}>
                                Checking in from a new phone
                              </strong>
                              <span className="block mt-0.5">
                                Routes you directly to device re-binding verification after login.
                              </span>
                            </span>
                          </label>

                          {stuError && (
                            <div
                              className="p-2.5 border text-xs flex items-start gap-2"
                              style={{
                                backgroundColor: 'var(--status-err-soft)',
                                borderColor: 'var(--status-err-border)',
                                color: 'var(--status-err)',
                              }}
                            >
                              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                              <span>{stuError}</span>
                            </div>
                          )}

                          <button
                            type="submit"
                            disabled={stuSubmitting}
                            className="w-full py-2.5 px-4 text-sm vr-btn-primary flex items-center justify-center gap-2 cursor-pointer"
                          >
                            {stuSubmitting
                              ? stuLocStatus === 'requesting'
                                ? 'Checking location'
                                : 'Signing in'
                              : 'Sign in'}
                            <ChevronRight className="w-4 h-4" />
                          </button>

                          {qaMode && (
                            <button
                              type="button"
                              onClick={() => {
                                setStuIdentifier('maya.lin@university.edu');
                                setStuPassword('campus-demo');
                              }}
                              className="w-full py-1.5 px-3 text-xs border vr-control cursor-pointer"
                              style={{
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-muted)',
                              }}
                            >
                              QA preset account
                            </button>
                          )}
                        </form>
                      ) : regOtpChallenge ? (
                        <form onSubmit={handleVerifyRegistrationOTP} className="space-y-4">
                          <div
                            className="p-3.5 border space-y-2 text-xs"
                            style={{
                              backgroundColor: 'var(--bg-surface-alt)',
                              borderColor: 'var(--border-subtle)',
                            }}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
                                {regOtpChallenge.channel === 'email' ? (
                                  <Mail className="w-3.5 h-3.5" />
                                ) : (
                                  <MessageSquare className="w-3.5 h-3.5" />
                                )}
                                Enter 6-digit verification code
                              </span>
                              <span className="font-mono-tabular text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                {regOtpChallenge.maskedDestination}
                              </span>
                            </div>
                            <p style={{ color: 'var(--text-secondary)' }}>
                              {regOtpChallenge.providerNote}
                            </p>
                            {regOtpChallenge.channel === 'email' && (
                              <p
                                className="px-2.5 py-2 border text-[11px]"
                                style={{
                                  borderColor: 'var(--status-warn-border)',
                                  color: 'var(--status-warn)',
                                }}
                              >
                                {regOtpChallenge.spamNotice}
                              </p>
                            )}
                            {regOtpChallenge.channel === 'phone' && regOtpChallenge.deliveryMode === 'preview' && (
                              <p
                                className="px-2.5 py-2 border text-[11px]"
                                style={{
                                  borderColor: 'var(--status-warn-border)',
                                  color: 'var(--status-warn)',
                                }}
                              >
                                No live SMS was sent to your handset yet. Enter the one-time preview code below to finish verification, or add Twilio credentials in Settings to send real SMS.
                              </p>
                            )}
                            {regOtpChallenge.previewCode && (
                              <div className="flex items-center justify-between pt-1">
                                <span style={{ color: 'var(--text-secondary)' }}>
                                  One-time code:
                                </span>
                                <span
                                  className="font-mono-tabular font-bold text-sm px-2 py-0.5 border"
                                  style={{
                                    borderColor: 'var(--border-strong)',
                                    color: 'var(--text-primary)',
                                  }}
                                >
                                  {regOtpChallenge.previewCode}
                                </span>
                              </div>
                            )}
                          </div>

                          <div>
                            <label
                              htmlFor="reg-otp-code"
                              className="block text-xs font-medium mb-1.5"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              6-digit verification code
                            </label>
                            <input
                              id="reg-otp-code"
                              type="text"
                              inputMode="numeric"
                              maxLength={6}
                              value={regOtpCode}
                              onChange={(e) => setRegOtpCode(e.target.value.replace(/\D/g, ''))}
                              placeholder="6-digit code"
                              className="w-full px-3 py-2.5 font-mono-tabular text-center text-base tracking-[0.25em] border vr-control"
                              style={inputStyle}
                              required
                            />
                          </div>

                          {regError && (
                            <p className="text-xs" style={{ color: 'var(--status-err)' }}>
                              {regError}
                            </p>
                          )}

                          <button
                            type="submit"
                            disabled={regSubmitting || regOtpCode.length < 6}
                            className="w-full py-2.5 px-4 text-sm vr-btn-primary cursor-pointer"
                          >
                            {regSubmitting ? 'Creating account' : 'Verify code and create account'}
                          </button>

                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <button
                              type="button"
                              disabled={regSubmitting || regResendCooldown > 0}
                              onClick={() => void handleResendRegistrationOTP()}
                              className="py-2 px-3 border vr-control cursor-pointer disabled:opacity-50"
                              style={{
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              {regResendCooldown > 0
                                ? `Resend in ${regResendCooldown}s`
                                : 'Resend code'}
                            </button>
                            <button
                              type="button"
                              disabled={regSubmitting}
                              onClick={() =>
                                void handleResendRegistrationOTP(
                                  regOtpChallenge.channel === 'email' ? 'phone' : 'email'
                                )
                              }
                              className="py-2 px-3 border vr-control cursor-pointer disabled:opacity-50"
                              style={{
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              {regOtpChallenge.channel === 'email'
                                ? 'Send via phone SMS'
                                : 'Send via email'}
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              setRegOtpChallenge(null);
                              setRegOtpCode('');
                              setRegError('');
                            }}
                            className="w-full py-1.5 text-xs underline cursor-pointer"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            Edit registration details
                          </button>
                        </form>
                      ) : (
                        <form onSubmit={handleStartRegistration} className="space-y-3">
                          <div>
                            <label
                              htmlFor="reg-name"
                              className="block text-xs font-medium mb-1"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              Full name
                            </label>
                            <input
                              id="reg-name"
                              type="text"
                              value={regName}
                              onChange={(e) => setRegName(e.target.value)}
                              placeholder="Adewale Johnson"
                              className="w-full px-3 py-2 text-sm border vr-control"
                              style={inputStyle}
                              required
                            />
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label
                                htmlFor="reg-matric"
                                className="block text-xs font-medium mb-1"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                Matriculation number
                              </label>
                              <input
                                id="reg-matric"
                                type="text"
                                value={regMatric}
                                onChange={(e) => setRegMatric(e.target.value)}
                                placeholder="210591042"
                                className="w-full px-3 py-2 font-mono-tabular text-sm border vr-control"
                                style={inputStyle}
                                required
                              />
                            </div>

                            <div>
                              <label
                                htmlFor="reg-level"
                                className="block text-xs font-medium mb-1"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                Level
                              </label>
                              <select
                                id="reg-level"
                                value={regLevel}
                                onChange={(e) => setRegLevel(e.target.value)}
                                className="w-full px-3 py-2 text-sm border vr-control"
                                style={inputStyle}
                                required
                              >
                                {STUDENT_LEVELS.map((lvl) => (
                                  <option key={lvl} value={lvl}>
                                    {lvl}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>

                          <div>
                            <label
                              htmlFor="reg-dept"
                              className="block text-xs font-medium mb-1"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              Department
                            </label>
                            <select
                              id="reg-dept"
                              value={regDepartment}
                              onChange={(e) => setRegDepartment(e.target.value)}
                              className="w-full px-3 py-2 text-sm border vr-control"
                              style={inputStyle}
                            >
                              {DEPARTMENTS.map((dept) => (
                                <option key={dept} value={dept}>
                                  {dept}
                                </option>
                              ))}
                              <option value="Other">Other department</option>
                            </select>
                            {regDepartment === 'Other' && (
                              <input
                                type="text"
                                value={regCustomDepartment}
                                onChange={(e) => setRegCustomDepartment(e.target.value)}
                                placeholder="Enter department name"
                                className="mt-2 w-full px-3 py-2 text-sm border vr-control"
                                style={inputStyle}
                                required
                              />
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label
                                htmlFor="reg-email"
                                className="block text-xs font-medium mb-1"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                Email address
                              </label>
                              <input
                                id="reg-email"
                                type="email"
                                value={regEmail}
                                onChange={(e) => setRegEmail(e.target.value)}
                                placeholder="adewale@lasu.edu.ng"
                                className="w-full px-3 py-2 text-sm border vr-control"
                                style={inputStyle}
                                required
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="reg-phone"
                                className="block text-xs font-medium mb-1"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                Phone number
                              </label>
                              <input
                                id="reg-phone"
                                type="tel"
                                value={regPhone}
                                onChange={(e) => setRegPhone(e.target.value)}
                                placeholder="0801 234 5678 or +234 801 234 5678"
                                className="w-full px-3 py-2 font-mono-tabular text-sm border vr-control"
                                style={inputStyle}
                                required
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label
                                htmlFor="reg-pass"
                                className="block text-xs font-medium mb-1"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                Password
                              </label>
                              <PasswordInput
                                id="reg-pass"
                                value={regPassword}
                                onChange={(e) => setRegPassword(e.target.value)}
                                placeholder="Minimum 8 chars"
                                autoComplete="new-password"
                                minLength={8}
                                className="w-full px-3 py-2 text-sm border"
                                style={inputStyle}
                                required
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="reg-pass-confirm"
                                className="block text-xs font-medium mb-1"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                Confirm password
                              </label>
                              <PasswordInput
                                id="reg-pass-confirm"
                                value={regConfirmPassword}
                                onChange={(e) => setRegConfirmPassword(e.target.value)}
                                placeholder="Repeat password"
                                autoComplete="new-password"
                                minLength={8}
                                className="w-full px-3 py-2 text-sm border"
                                style={inputStyle}
                                required
                              />
                            </div>
                          </div>

                          <div>
                            <p
                              className="text-xs font-medium mb-1.5"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              Verify account with one-time code via
                            </p>
                            <div className="grid grid-cols-2 gap-2 text-xs">
                              <button
                                type="button"
                                onClick={() => setRegOtpChannel('email')}
                                className="py-2 px-3 border vr-control flex items-center justify-center gap-1.5 cursor-pointer font-medium"
                                style={{
                                  backgroundColor:
                                    regOtpChannel === 'email'
                                      ? 'var(--btn-primary-bg)'
                                      : 'var(--bg-surface-alt)',
                                  color:
                                    regOtpChannel === 'email'
                                      ? 'var(--btn-primary-ink)'
                                      : 'var(--text-secondary)',
                                  borderColor:
                                    regOtpChannel === 'email'
                                      ? 'var(--btn-primary-bg)'
                                      : 'var(--border-subtle)',
                                }}
                              >
                                <Mail className="w-3.5 h-3.5" />
                                Email
                              </button>
                              <button
                                type="button"
                                onClick={() => setRegOtpChannel('phone')}
                                className="py-2 px-3 border vr-control flex items-center justify-center gap-1.5 cursor-pointer font-medium"
                                style={{
                                  backgroundColor:
                                    regOtpChannel === 'phone'
                                      ? 'var(--btn-primary-bg)'
                                      : 'var(--bg-surface-alt)',
                                  color:
                                    regOtpChannel === 'phone'
                                      ? 'var(--btn-primary-ink)'
                                      : 'var(--text-secondary)',
                                  borderColor:
                                    regOtpChannel === 'phone'
                                      ? 'var(--btn-primary-bg)'
                                      : 'var(--border-subtle)',
                                }}
                              >
                                <MessageSquare className="w-3.5 h-3.5" />
                                Phone SMS
                              </button>
                            </div>
                            {regOtpChannel === 'phone' && (
                              <p className="text-[11px] mt-1.5" style={{ color: 'var(--text-muted)' }}>
                                Local 080/081/070/090 numbers are converted to +234 automatically. Without Twilio secrets, the verification code appears on screen.
                              </p>
                            )}
                          </div>

                          {regError && (
                            <p className="text-xs" style={{ color: 'var(--status-err)' }}>
                              {regError}
                            </p>
                          )}

                          <button
                            type="submit"
                            disabled={regSubmitting}
                            className="w-full py-2.5 px-4 text-sm vr-btn-primary cursor-pointer"
                          >
                            {regSubmitting ? 'Sending verification code' : 'Send verification code'}
                          </button>
                        </form>
                      )}
                    </div>
                  )}

                  {role === 'teacher' && (
                    <div className="space-y-4">
                      <div
                        className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <div>
                          <h2
                            className="font-display text-lg font-bold"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            Teacher sign in
                          </h2>
                          <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                            University SSO or password with MFA
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setHelpModal('teacher')}
                          className="text-xs font-medium inline-flex items-center gap-1 cursor-pointer hover:underline"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          <HelpCircle className="w-3.5 h-3.5" />
                          Access help
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={handleTeacherSSO}
                        disabled={teaSubmitting}
                        className="w-full py-2.5 px-4 border vr-control text-sm font-medium flex items-center justify-center gap-2.5 cursor-pointer"
                        style={{
                          backgroundColor: 'var(--bg-surface-alt)',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <Building2 className="w-4 h-4" />
                        Continue with university SSO
                      </button>

                      <div className="flex items-center gap-3 text-xs">
                        <span className="flex-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
                        <span style={{ color: 'var(--text-muted)' }}>or faculty password</span>
                        <span className="flex-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
                      </div>

                      {!teaMfaChallenge ? (
                        <form onSubmit={handleTeacherCreds} className="space-y-4">
                          <div>
                            <label
                              htmlFor="tea-email"
                              className="block text-xs font-medium mb-1.5"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              Faculty email
                            </label>
                            <input
                              id="tea-email"
                              type="email"
                              value={teaEmail}
                              onChange={(e) => setTeaEmail(e.target.value)}
                              placeholder="lecturer@lasu.edu.ng"
                              className="w-full px-3 py-2.5 text-sm border vr-control"
                              style={inputStyle}
                              required
                            />
                          </div>

                          <div>
                            <label
                              htmlFor="tea-pw"
                              className="block text-xs font-medium mb-1.5"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              Password
                            </label>
                            <PasswordInput
                              id="tea-pw"
                              value={teaPassword}
                              onChange={(e) => setTeaPassword(e.target.value)}
                              placeholder="Enter faculty password"
                              autoComplete="current-password"
                              className="w-full px-3 py-2.5 text-sm border"
                              style={inputStyle}
                              required
                            />
                          </div>

                          {teaError && (
                            <p className="text-xs" style={{ color: 'var(--status-err)' }}>
                              {teaError}
                            </p>
                          )}

                          <button
                            type="submit"
                            disabled={teaSubmitting}
                            className="w-full py-2.5 px-4 text-sm vr-btn-primary cursor-pointer"
                          >
                            {teaSubmitting ? 'Checking credentials' : 'Continue to MFA'}
                          </button>

                          {qaMode && (
                            <button
                              type="button"
                              onClick={() => {
                                setTeaEmail('elena.vance@university.edu');
                                setTeaPassword('faculty-demo');
                              }}
                              className="w-full py-1.5 px-3 text-xs border vr-control cursor-pointer"
                              style={{
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-muted)',
                              }}
                            >
                              QA faculty account
                            </button>
                          )}
                        </form>
                      ) : (
                        <form onSubmit={handleTeacherVerifyMFA} className="space-y-4">
                          <div
                            className="p-3 border text-xs space-y-1.5"
                            style={{
                              backgroundColor: 'var(--bg-surface-alt)',
                              borderColor: 'var(--border-subtle)',
                            }}
                          >
                            <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                              Authenticator MFA challenge
                            </p>
                            <p style={{ color: 'var(--text-secondary)' }}>
                              6-digit code for {teaMfaChallenge.email}:{' '}
                              <span
                                className="font-mono-tabular font-bold"
                                style={{ color: 'var(--text-primary)' }}
                              >
                                {teaMfaChallenge.previewCode}
                              </span>
                            </p>
                          </div>

                          <div>
                            <label
                              htmlFor="tea-mfa"
                              className="block text-xs font-medium mb-1.5"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              6-digit authenticator code
                            </label>
                            <input
                              id="tea-mfa"
                              type="text"
                              inputMode="numeric"
                              maxLength={6}
                              value={teaMfaCode}
                              onChange={(e) => setTeaMfaCode(e.target.value.replace(/\D/g, ''))}
                              placeholder="Enter 6 digits"
                              className="w-full px-3 py-2.5 font-mono-tabular text-center text-base tracking-[0.25em] border vr-control"
                              style={inputStyle}
                              required
                            />
                          </div>

                          {teaError && (
                            <p className="text-xs" style={{ color: 'var(--status-err)' }}>
                              {teaError}
                            </p>
                          )}

                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setTeaMfaChallenge(null);
                                setTeaMfaCode('');
                              }}
                              className="px-4 py-2.5 text-sm border vr-control cursor-pointer"
                              style={{
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              Back
                            </button>
                            <button
                              type="submit"
                              disabled={teaSubmitting || teaMfaCode.length < 6}
                              className="flex-1 py-2.5 px-4 text-sm vr-btn-primary cursor-pointer"
                            >
                              Verify and open portal
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  )}

                  {role === 'it' && (
                    <div className="space-y-4">
                      <div
                        className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <div>
                          <h2
                            className="font-display text-lg font-bold"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {itSetupRequired
                              ? 'Initialize IT admin'
                              : itMode === 'register'
                              ? 'Register IT staff'
                              : 'IT Admin sign in'}
                          </h2>
                          <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                            {itSetupRequired
                              ? 'First-time administrator claim'
                              : 'Protected by 6-digit MFA challenge'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setHelpModal('it')}
                          className="text-xs font-medium inline-flex items-center gap-1 cursor-pointer hover:underline"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          <HelpCircle className="w-3.5 h-3.5" />
                          Access help
                        </button>
                      </div>

                      {!itSetupRequired && (
                        <div
                          className="grid grid-cols-2 border-b"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setItMode('login');
                              setItError('');
                            }}
                            className="py-2 text-xs font-semibold border-b-2 cursor-pointer"
                            style={{
                              borderColor:
                                itMode === 'login' ? 'var(--text-primary)' : 'transparent',
                              color:
                                itMode === 'login' ? 'var(--text-primary)' : 'var(--text-muted)',
                            }}
                          >
                            IT sign in
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setItMode('register');
                              setItError('');
                            }}
                            className="py-2 text-xs font-semibold border-b-2 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                            style={{
                              borderColor:
                                itMode === 'register' ? 'var(--text-primary)' : 'transparent',
                              color:
                                itMode === 'register' ? 'var(--text-primary)' : 'var(--text-muted)',
                            }}
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            Register IT staff
                          </button>
                        </div>
                      )}

                      {itSetupRequired ? (
                        <form onSubmit={handleSetupIT} className="space-y-3.5">
                          <div
                            className="p-3 border text-xs"
                            style={{
                              backgroundColor: 'var(--status-warn-soft)',
                              borderColor: 'var(--status-warn-border)',
                              color: 'var(--status-warn)',
                            }}
                          >
                            Set up the initial IT administrator credentials. This locks automatically after claim.
                          </div>

                          <div>
                            <label
                              htmlFor="it-setup-name"
                              className="block text-xs font-medium mb-1"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              Your full name
                            </label>
                            <input
                              id="it-setup-name"
                              type="text"
                              value={itSetupName}
                              onChange={(e) => setItSetupName(e.target.value)}
                              placeholder="Adebayo Ogunleye"
                              className="w-full px-3 py-2 text-sm border vr-control"
                              style={inputStyle}
                            />
                          </div>

                          <div>
                            <label
                              htmlFor="it-setup-email"
                              className="block text-xs font-medium mb-1"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              IT staff email
                            </label>
                            <input
                              id="it-setup-email"
                              type="email"
                              value={itSetupEmail}
                              onChange={(e) => setItSetupEmail(e.target.value)}
                              placeholder="it.admin@lasu.edu.ng"
                              className="w-full px-3 py-2 text-sm border vr-control"
                              style={inputStyle}
                              required
                            />
                          </div>

                          <div>
                            <label
                              htmlFor="it-setup-pw"
                              className="block text-xs font-medium mb-1"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              IT administrator password (minimum 8 chars)
                            </label>
                            <PasswordInput
                              id="it-setup-pw"
                              value={itSetupPass}
                              onChange={(e) => setItSetupPass(e.target.value)}
                              placeholder="Create strong IT password"
                              autoComplete="new-password"
                              minLength={8}
                              className="w-full px-3 py-2 text-sm border"
                              style={inputStyle}
                              required
                            />
                          </div>

                          <div>
                            <label
                              htmlFor="it-setup-confirm"
                              className="block text-xs font-medium mb-1"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              Confirm password
                            </label>
                            <PasswordInput
                              id="it-setup-confirm"
                              value={itSetupConfirm}
                              onChange={(e) => setItSetupConfirm(e.target.value)}
                              placeholder="Repeat IT password"
                              autoComplete="new-password"
                              minLength={8}
                              className="w-full px-3 py-2 text-sm border"
                              style={inputStyle}
                              required
                            />
                          </div>

                          {itError && (
                            <p className="text-xs" style={{ color: 'var(--status-err)' }}>
                              {itError}
                            </p>
                          )}

                          <button
                            type="submit"
                            disabled={itSubmitting}
                            className="w-full py-2.5 px-4 text-sm vr-btn-primary cursor-pointer"
                          >
                            {itSubmitting ? 'Saving IT account' : 'Save IT admin account'}
                          </button>
                        </form>
                      ) : itMode === 'register' ? (
                        <form onSubmit={handleRegisterIT} className="space-y-3">
                          {!itRegisterCodeConfigured && (
                            <div
                              className="p-3 border text-xs"
                              style={{
                                backgroundColor: 'var(--status-warn-soft)',
                                borderColor: 'var(--status-warn-border)',
                                color: 'var(--status-warn)',
                              }}
                            >
                              Server invite code is not configured on this server. Existing IT administrators can add IT staff inside the IT Console under Accounts.
                            </div>
                          )}

                          <div>
                            <label
                              htmlFor="it-reg-name"
                              className="block text-xs font-medium mb-1"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              Full name
                            </label>
                            <input
                              id="it-reg-name"
                              type="text"
                              value={itRegName}
                              onChange={(e) => setItRegName(e.target.value)}
                              placeholder="Tunde Bakare"
                              className="w-full px-3 py-2 text-sm border vr-control"
                              style={inputStyle}
                              required
                            />
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label
                                htmlFor="it-reg-email"
                                className="block text-xs font-medium mb-1"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                IT email address
                              </label>
                              <input
                                id="it-reg-email"
                                type="email"
                                value={itRegEmail}
                                onChange={(e) => setItRegEmail(e.target.value)}
                                placeholder="it.staff@lasu.edu.ng"
                                className="w-full px-3 py-2 text-sm border vr-control"
                                style={inputStyle}
                                required
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="it-reg-dept"
                                className="block text-xs font-medium mb-1"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                IT unit
                              </label>
                              <input
                                id="it-reg-dept"
                                type="text"
                                value={itRegDepartment}
                                onChange={(e) => setItRegDepartment(e.target.value)}
                                className="w-full px-3 py-2 text-sm border vr-control"
                                style={inputStyle}
                              />
                            </div>
                          </div>

                          <div>
                            <label
                              htmlFor="it-reg-code"
                              className="block text-xs font-medium mb-1"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              Server invite code
                            </label>
                            <PasswordInput
                              id="it-reg-code"
                              value={itRegCode}
                              onChange={(e) => setItRegCode(e.target.value)}
                              placeholder="Enter IT invite code"
                              className="w-full px-3 py-2 text-sm border"
                              style={inputStyle}
                              required
                            />
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label
                                htmlFor="it-reg-pw"
                                className="block text-xs font-medium mb-1"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                Password
                              </label>
                              <PasswordInput
                                id="it-reg-pw"
                                value={itRegPass}
                                onChange={(e) => setItRegPass(e.target.value)}
                                placeholder="Min 8 chars"
                                autoComplete="new-password"
                                minLength={8}
                                className="w-full px-3 py-2 text-sm border"
                                style={inputStyle}
                                required
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="it-reg-confirm"
                                className="block text-xs font-medium mb-1"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                Confirm password
                              </label>
                              <PasswordInput
                                id="it-reg-confirm"
                                value={itRegConfirm}
                                onChange={(e) => setItRegConfirm(e.target.value)}
                                placeholder="Repeat password"
                                autoComplete="new-password"
                                minLength={8}
                                className="w-full px-3 py-2 text-sm border"
                                style={inputStyle}
                                required
                              />
                            </div>
                          </div>

                          {itError && (
                            <p className="text-xs" style={{ color: 'var(--status-err)' }}>
                              {itError}
                            </p>
                          )}

                          <button
                            type="submit"
                            disabled={itSubmitting || !itRegisterCodeConfigured}
                            className="w-full py-2.5 px-4 text-sm vr-btn-primary cursor-pointer"
                          >
                            {itSubmitting ? 'Creating IT account' : 'Create IT personnel account'}
                          </button>
                        </form>
                      ) : !itMfaChallenge ? (
                        <form onSubmit={handleITCreds} className="space-y-4">
                          <div>
                            <label
                              htmlFor="it-email"
                              className="block text-xs font-medium mb-1.5"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              IT staff email
                            </label>
                            <input
                              id="it-email"
                              type="email"
                              value={itEmail}
                              onChange={(e) => setItEmail(e.target.value)}
                              placeholder="it.admin@lasu.edu.ng"
                              className="w-full px-3 py-2.5 text-sm border vr-control"
                              style={inputStyle}
                              required
                            />
                          </div>

                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <label
                                htmlFor="it-pw"
                                className="text-xs font-medium"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                Admin password
                              </label>
                              <span
                                className="font-mono-tabular text-[11px]"
                                style={{
                                  color:
                                    state.itLockout.failedAttempts >= 2
                                      ? 'var(--status-warn)'
                                      : 'var(--text-muted)',
                                }}
                              >
                                {state.itLockout.failedAttempts}/4 failed attempts
                              </span>
                            </div>
                            <PasswordInput
                              id="it-pw"
                              value={itPassword}
                              onChange={(e) => setItPassword(e.target.value)}
                              placeholder="Enter IT admin password"
                              autoComplete="current-password"
                              className="w-full px-3 py-2.5 text-sm border"
                              style={inputStyle}
                              required
                              disabled={lockoutRemainingSec > 0}
                            />
                          </div>

                          {itUsingEnvOverride && (
                            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              Managed via IT_ADMIN_PASSWORD environment configuration.
                            </p>
                          )}

                          {lockoutRemainingSec > 0 && (
                            <div
                              className="p-3 border text-xs flex items-center gap-2"
                              style={{
                                backgroundColor: 'var(--status-err-soft)',
                                borderColor: 'var(--status-err-border)',
                                color: 'var(--status-err)',
                              }}
                            >
                              <Lock className="w-4 h-4 shrink-0" />
                              <span>
                                Account locked after 4 failures. Retry in{' '}
                                <strong className="font-mono-tabular">{lockoutRemainingSec}s</strong>.
                              </span>
                            </div>
                          )}

                          {itError && lockoutRemainingSec === 0 && (
                            <p className="text-xs" style={{ color: 'var(--status-err)' }}>
                              {itError}
                            </p>
                          )}

                          <button
                            type="submit"
                            disabled={itSubmitting || lockoutRemainingSec > 0}
                            className="w-full py-2.5 px-4 text-sm vr-btn-primary cursor-pointer"
                          >
                            {itSubmitting ? 'Checking credentials' : 'Verify and continue to MFA'}
                          </button>
                        </form>
                      ) : (
                        <form onSubmit={handleITVerifyMFA} className="space-y-4">
                          <div
                            className="p-3 border text-xs space-y-1.5"
                            style={{
                              backgroundColor: 'var(--bg-surface-alt)',
                              borderColor: 'var(--border-subtle)',
                            }}
                          >
                            <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                              Elevated IT 6-digit MFA challenge
                            </p>
                            <p style={{ color: 'var(--text-secondary)' }}>
                              6-digit code for {itMfaChallenge.email}:{' '}
                              <span
                                className="font-mono-tabular font-bold"
                                style={{ color: 'var(--text-primary)' }}
                              >
                                {itMfaChallenge.previewCode}
                              </span>
                            </p>
                          </div>

                          <div>
                            <label
                              htmlFor="it-mfa"
                              className="block text-xs font-medium mb-1.5"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              6-digit authenticator code
                            </label>
                            <input
                              id="it-mfa"
                              type="text"
                              inputMode="numeric"
                              maxLength={6}
                              value={itMfaCode}
                              onChange={(e) => setItMfaCode(e.target.value.replace(/\D/g, ''))}
                              placeholder="Enter 6 digits"
                              className="w-full px-3 py-2.5 font-mono-tabular text-center text-base tracking-[0.25em] border vr-control"
                              style={inputStyle}
                              required
                            />
                          </div>

                          {itError && (
                            <p className="text-xs" style={{ color: 'var(--status-err)' }}>
                              {itError}
                            </p>
                          )}

                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setItMfaChallenge(null);
                                setItMfaCode('');
                              }}
                              className="px-4 py-2.5 text-sm border vr-control cursor-pointer"
                              style={{
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              Back
                            </button>
                            <button
                              type="submit"
                              disabled={itSubmitting || itMfaCode.length < 6}
                              className="flex-1 py-2.5 px-4 text-sm vr-btn-primary cursor-pointer"
                            >
                              Unlock IT console
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  )}
                </div>
              </section>
            </div>
          </div>
        </main>
      </div>

      {/* Role-Specific Access Help Modal */}
      {helpModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="vr-surface max-w-md w-full p-5 space-y-4"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            <div className="flex items-start justify-between gap-3 pb-3 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
              <div>
                <h3 className="font-display text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                  {helpModal === 'student'
                    ? 'Student sign-in & device binding'
                    : helpModal === 'teacher'
                    ? 'Faculty sign-in requirements'
                    : 'IT administrator access policy'}
                </h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Lagos State University campus verification rules
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHelpModal(null)}
                aria-label="Close"
                className="h-8 w-8 vr-control border inline-flex items-center justify-center cursor-pointer"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs space-y-2.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {helpModal === 'student' && (
                <>
                  <p className="flex items-start gap-2">
                    <Check className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--status-ok)' }} />
                    <span>
                      Browser location access must be enabled before signing in or creating a student pass so attendance coordinates verify inside your lecture venue.
                    </span>
                  </p>
                  <p className="flex items-start gap-2">
                    <Check className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--status-ok)' }} />
                    <span>
                      If you replaced your phone, check &ldquo;Checking in from a new phone&rdquo; to submit a verified device re-binding request.
                    </span>
                  </p>
                </>
              )}
              {helpModal === 'teacher' && (
                <p>
                  Lecturers sign in through Lagos State University single sign-on or faculty email paired with a 6-digit authenticator challenge before starting live classroom QR rotation.
                </p>
              )}
              {helpModal === 'it' && (
                <p>
                  IT access requires MFA and locks for 30 seconds after 4 failed password attempts. Additional IT staff can be added from inside the IT Console or with a configured invite code.
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => setHelpModal(null)}
              className="w-full py-2 px-4 text-sm vr-btn-primary cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
