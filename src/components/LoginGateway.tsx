import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  GraduationCap,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import type { StudentLocationFix, StudentRegistrationOTPResponse } from '../lib/api';
import { DEMO_ACCOUNTS } from '../data/seedData';
import { useVeriRoll } from '../context/VeriRollContext';
import { UserRole } from '../types/attendance';
import { PasswordInput } from './PasswordInput';
import { ResponsiveDrawer } from './ResponsiveDrawer';
import { TopBar } from './TopBar';

const DEPARTMENTS = [
  'Computer Science',
  'Software Engineering',
  'Electrical Engineering',
  'Information Technology',
  'Cybersecurity',
  'Mechanical Engineering',
  'Civil Engineering',
  'Mathematics',
  'Physics',
  'Economics',
  'Business Administration',
  'Medicine & Surgery',
  'Law',
  'Other',
];

const LEVELS = [
  '100 Level',
  '200 Level',
  '300 Level',
  '400 Level',
  '500 Level',
  '600 Level',
  'Postgraduate',
];

export const LoginGateway: React.FC = () => {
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

  const [selectedPortal, setSelectedPortal] = useState<UserRole | null>(null);
  const [infoModal, setInfoModal] = useState<'security' | 'help' | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Student form state
  const [studentMode, setStudentMode] = useState<'login' | 'register'>('login');
  const [stuId, setStuId] = useState('');
  const [stuPass, setStuPass] = useState('');
  const [stuError, setStuError] = useState('');
  const [stuBusy, setStuBusy] = useState(false);
  const [locStatus, setLocStatus] = useState<'idle' | 'checking' | 'granted' | 'denied' | 'unavailable'>('idle');
  const [locFix, setLocFix] = useState<StudentLocationFix | null>(null);
  const [locMessage, setLocMessage] = useState('');

  // Student registration + OTP state
  const [regStep, setRegStep] = useState<'details' | 'otp'>('details');
  const [regName, setRegName] = useState('');
  const [regMatric, setRegMatric] = useState('');
  const [regDept, setRegDept] = useState('Computer Science');
  const [regCustomDept, setRegCustomDept] = useState('');
  const [regLevel, setRegLevel] = useState('100 Level');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [regChannel, setRegChannel] = useState<'email' | 'phone'>('email');
  const [regOtpInfo, setRegOtpInfo] = useState<StudentRegistrationOTPResponse | null>(null);
  const [regOtpCode, setRegOtpCode] = useState('');
  const [regError, setRegError] = useState('');
  const [regBusy, setRegBusy] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  // Teacher form state
  const [teaEmail, setTeaEmail] = useState('');
  const [teaPass, setTeaPass] = useState('');
  const [teaStep, setTeaStep] = useState<'credentials' | 'mfa'>('credentials');
  const [teaChallengeId, setTeaChallengeId] = useState('');
  const [teaPreviewCode, setTeaPreviewCode] = useState('');
  const [teaMfa, setTeaMfa] = useState('');
  const [teaError, setTeaError] = useState('');
  const [teaBusy, setTeaBusy] = useState(false);

  // IT form, first-run claim & staff registration state
  const [itMode, setItMode] = useState<'login' | 'register'>('login');
  const [itSetupName, setItSetupName] = useState('');
  const [itSetupEmail, setItSetupEmail] = useState('');
  const [itSetupPass, setItSetupPass] = useState('');
  const [itSetupConfirm, setItSetupConfirm] = useState('');
  const [itSetupError, setItSetupError] = useState('');
  const [itRegName, setItRegName] = useState('');
  const [itRegEmail, setItRegEmail] = useState('');
  const [itRegDept, setItRegDept] = useState('Information Security');
  const [itRegPass, setItRegPass] = useState('');
  const [itRegConfirm, setItRegConfirm] = useState('');
  const [itRegCode, setItRegCode] = useState('');
  const [itRegError, setItRegError] = useState('');
  const [itRegSuccess, setItRegSuccess] = useState('');
  const [itEmail, setItEmail] = useState('');
  const [itPass, setItPass] = useState('');
  const [itStep, setItStep] = useState<'credentials' | 'mfa'>('credentials');
  const [itChallengeId, setItChallengeId] = useState('');
  const [itPreviewCode, setItPreviewCode] = useState('');
  const [itMfa, setItMfa] = useState('');
  const [itError, setItError] = useState('');
  const [itBusy, setItBusy] = useState(false);

  const isLocked = Boolean(
    state.itLockout.lockedUntil && Date.now() < state.itLockout.lockedUntil
  );

  const requestStudentLocation = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setLocStatus('unavailable');
      setLocFix(null);
      setLocMessage('Location services are unavailable in this browser.');
      return;
    }
    setLocStatus('checking');
    setLocMessage('Checking location permission…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocFix({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracyMeters: Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null,
          capturedAt: Date.now(),
        });
        setLocStatus('granted');
        setLocMessage(
          `Location active (${pos.coords.accuracy ? `±${Math.round(pos.coords.accuracy)}m` : 'GPS ready'})`
        );
        setStuError('');
      },
      (err) => {
        setLocFix(null);
        if (err.code === err.PERMISSION_DENIED) {
          setLocStatus('denied');
          setLocMessage('Location permission is blocked. Enable location in browser settings to sign in.');
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setLocStatus('unavailable');
          setLocMessage('Turn on your device GPS / location services and tap Retry.');
        } else {
          setLocStatus('denied');
          setLocMessage('Location request timed out. Make sure location is turned on and retry.');
        }
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 30_000 }
    );
  }, []);

  useEffect(() => {
    if (selectedPortal === 'student' && locStatus === 'idle') {
      requestStudentLocation();
    }
  }, [selectedPortal, locStatus, requestStudentLocation]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = window.setTimeout(() => setResendCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [resendCooldown]);

  const openPortal = (role: UserRole) => {
    setSelectedPortal(role);
    setStuError('');
    setRegError('');
    setTeaError('');
    setItError('');
    setItSetupError('');
    setTeaStep('credentials');
    setItStep('credentials');
    setTeaMfa('');
    setItMfa('');
    setTeaChallengeId('');
    setTeaPreviewCode('');
    setItChallengeId('');
    setItPreviewCode('');
    if (role === 'student') {
      setStudentMode('login');
      setRegStep('details');
      setRegOtpCode('');
      setRegOtpInfo(null);
      setLocStatus('idle');
    }
    if (role === 'it') {
      setItMode('login');
      setItRegError('');
      setItRegSuccess('');
    }
  };

  const handleStudentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (locStatus !== 'granted' || !locFix) {
      setStuError('Turn on location access before signing in as a student.');
      requestStudentLocation();
      return;
    }
    if (Date.now() - locFix.capturedAt > 90_000) {
      setStuError('Location check expired. Refreshing location—please tap sign in again once active.');
      requestStudentLocation();
      return;
    }
    setStuBusy(true);
    setStuError('');
    const res = await loginStudent(stuId, stuPass, false, locFix);
    setStuBusy(false);
    if (!res.ok) setStuError(res.error ?? 'Sign-in failed.');
  };

  const handleRegStart = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedDept = regDept === 'Other' ? regCustomDept.trim() : regDept;
    if (!regName.trim() || !regMatric.trim() || !resolvedDept || !regEmail.trim() || !regPhone.trim()) {
      setRegError('Please fill in your name, matriculation number, department, email, and phone number.');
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
    setRegBusy(true);
    setRegError('');
    const res = await startStudentRegistration({
      name: regName.trim(),
      matricNumber: regMatric.trim(),
      department: resolvedDept,
      level: regLevel,
      email: regEmail.trim(),
      phone: regPhone.trim(),
      password: regPassword,
      confirmPassword: regConfirmPassword,
      otpChannel: regChannel,
    });
    setRegBusy(false);
    if (!res.ok || !res.otp) {
      setRegError(res.error ?? 'Unable to send one-time code.');
      return;
    }
    setRegOtpInfo(res.otp);
    setRegOtpCode('');
    setRegStep('otp');
    setResendCooldown(20);
  };

  const handleRegResend = async (switchChannel?: 'email' | 'phone') => {
    if (!regOtpInfo) return;
    setRegBusy(true);
    setRegError('');
    const res = await resendStudentRegistrationOTP(regOtpInfo.challengeId, switchChannel);
    setRegBusy(false);
    if (!res.ok || !res.otp) {
      setRegError(res.error ?? 'Unable to resend code.');
      return;
    }
    setRegOtpInfo(res.otp);
    setRegChannel(res.otp.channel);
    setRegOtpCode('');
    setResendCooldown(20);
  };

  const handleRegVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regOtpInfo) return;
    if (regOtpCode.trim().length !== 6) {
      setRegError('Enter the 6-digit one-time code.');
      return;
    }
    if (locStatus !== 'granted' || !locFix) {
      setRegError('Turn on location access to finish student registration and sign in.');
      requestStudentLocation();
      return;
    }
    if (Date.now() - locFix.capturedAt > 90_000) {
      setRegError('Location check expired. Refreshing location—please submit again once active.');
      requestStudentLocation();
      return;
    }
    setRegBusy(true);
    setRegError('');
    const res = await verifyStudentRegistration(regOtpInfo.challengeId, regOtpCode.trim(), locFix);
    setRegBusy(false);
    if (!res.ok) setRegError(res.error ?? 'Verification failed.');
  };

  const handleTeacherCreds = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teaEmail.trim() || !teaPass.trim()) {
      setTeaError('Enter your faculty email and password.');
      return;
    }
    setTeaBusy(true);
    setTeaError('');
    const res = await startTeacherMFA(teaEmail, teaPass);
    setTeaBusy(false);
    if (!res.ok || !res.challenge) {
      setTeaError(res.error ?? 'Invalid faculty credentials.');
      return;
    }
    setTeaChallengeId(res.challenge.challengeId);
    setTeaPreviewCode(res.challenge.previewCode);
    setTeaMfa('');
    setTeaStep('mfa');
  };

  const handleTeacherMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setTeaBusy(true);
    setTeaError('');
    const res = await verifyTeacherMFA(teaChallengeId, teaMfa);
    setTeaBusy(false);
    if (!res.ok) setTeaError(res.error ?? 'MFA verification failed.');
  };

  const handleTeacherSSO = async () => {
    setTeaBusy(true);
    setTeaError('');
    const res = await loginTeacherSSO(DEMO_ACCOUNTS.teacher.email);
    setTeaBusy(false);
    if (!res.ok) setTeaError(res.error ?? 'SSO sign-in failed.');
  };

  const handleITSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setItBusy(true);
    setItSetupError('');
    const res = await setupITAdmin(
      itSetupPass,
      itSetupConfirm,
      itSetupName.trim() || undefined,
      itSetupEmail.trim() || undefined
    );
    setItBusy(false);
    if (!res.ok) {
      setItSetupError(res.error ?? 'Unable to set IT password.');
      return;
    }
    setItEmail(res.email || itSetupEmail.trim() || DEMO_ACCOUNTS.it.email);
    setItPass(itSetupPass);
    setItSetupPass('');
    setItSetupConfirm('');
    setItMode('login');
  };

  const handleITRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itRegName.trim() || !itRegEmail.trim() || !itRegPass || !itRegCode.trim()) {
      setItRegError('Complete your name, email, password, and IT invite code.');
      return;
    }
    if (itRegPass.length < 8) {
      setItRegError('Password must be at least 8 characters.');
      return;
    }
    if (itRegPass !== itRegConfirm) {
      setItRegError('Passwords do not match.');
      return;
    }
    setItBusy(true);
    setItRegError('');
    setItRegSuccess('');
    const res = await registerITStaff({
      name: itRegName.trim(),
      email: itRegEmail.trim(),
      department: itRegDept.trim() || 'Information Security',
      password: itRegPass,
      confirmPassword: itRegConfirm,
      inviteCode: itRegCode.trim(),
    });
    setItBusy(false);
    if (!res.ok) {
      setItRegError(res.error ?? 'Unable to register IT staff account.');
      return;
    }
    setItEmail(itRegEmail.trim().toLowerCase());
    setItPass(itRegPass);
    setItRegPass('');
    setItRegConfirm('');
    setItRegCode('');
    setItRegSuccess('IT account registered. Sign in with MFA below.');
    setItMode('login');
  };

  const handleITCreds = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLocked) {
      setItError('IT login temporarily locked after repeated failures.');
      return;
    }
    if (!itEmail.trim() || !itPass.trim()) {
      setItError('Enter your IT staff email and password.');
      return;
    }
    setItBusy(true);
    setItError('');
    const res = await startITMFA(itEmail, itPass);
    setItBusy(false);
    if (!res.ok || !res.challenge) {
      setItError(res.error ?? 'Invalid IT credentials.');
      return;
    }
    setItChallengeId(res.challenge.challengeId);
    setItPreviewCode(res.challenge.previewCode);
    setItMfa('');
    setItStep('mfa');
  };

  const handleITMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setItBusy(true);
    setItError('');
    const res = await verifyITMFA(itChallengeId, itMfa);
    setItBusy(false);
    if (!res.ok) setItError(res.error ?? 'Verification failed.');
  };

  const portals: Array<{
    role: UserRole;
    title: string;
    subtitle: string;
    authBadge: string;
    actionLabel: string;
    icon: React.FC<{ className?: string }>;
  }> = [
    {
      role: 'student',
      title: 'Student Login',
      subtitle:
        'Check into live classes with face liveness, rotating QR scan, classroom proximity, and your bound device.',
      authBadge: 'University ID + Device binding',
      actionLabel: 'Open Student Login',
      icon: Smartphone,
    },
    {
      role: 'teacher',
      title: 'Teacher Login',
      subtitle:
        'Separate faculty access to start or cancel assigned sessions, project rotating QR codes, and manage live rosters.',
      authBadge: 'University SSO + Optional MFA',
      actionLabel: 'Open Teacher Login',
      icon: GraduationCap,
    },
    {
      role: 'it',
      title: 'IT Login',
      subtitle:
        'Elevated security and registrar console for fraud review, device re-bind approvals, audit logs, and system health.',
      authBadge: 'Staff credentials + Mandatory MFA',
      actionLabel: 'Open IT Login',
      icon: ShieldCheck,
    },
  ];

  return (
    <div className="min-h-dvh flex flex-col overflow-x-clip">
      <TopBar
        onMenuClick={() => setMobileMenuOpen(true)}
        menuLabel="Open portal navigation"
        showMenuBelow="md"
        centerLinks={[
          { label: 'Portals', onClick: () => setSelectedPortal(null), active: !infoModal },
          {
            label: 'Security Architecture',
            onClick: () => setInfoModal('security'),
            active: infoModal === 'security',
          },
          {
            label: 'Access Help',
            onClick: () => setInfoModal('help'),
            active: infoModal === 'help',
          },
        ]}
      />

      <ResponsiveDrawer
        open={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        title="VeriRoll Portals"
        subtitle="Fall 2026"
      >
        {[
          {
            label: 'All Login Portals',
            action: () => {
              setSelectedPortal(null);
              setInfoModal(null);
            },
            active: !selectedPortal && !infoModal,
          },
          {
            label: 'Student Login',
            action: () => openPortal('student'),
            active: selectedPortal === 'student',
          },
          {
            label: 'Teacher Login',
            action: () => openPortal('teacher'),
            active: selectedPortal === 'teacher',
          },
          {
            label: 'IT Login',
            action: () => openPortal('it'),
            active: selectedPortal === 'it',
          },
          {
            label: 'Security Architecture',
            action: () => setInfoModal('security'),
            active: infoModal === 'security',
          },
          {
            label: 'Access Help & Demo Logins',
            action: () => setInfoModal('help'),
            active: infoModal === 'help',
          },
        ].map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => {
              item.action();
              setMobileMenuOpen(false);
            }}
            className="w-full min-h-[44px] px-3.5 rounded-lg flex items-center text-sm font-medium cursor-pointer transition-colors"
            style={{
              backgroundColor: item.active ? 'var(--accent-soft)' : 'transparent',
              color: item.active ? 'var(--accent-text)' : 'var(--text-secondary)',
            }}
          >
            {item.label}
          </button>
        ))}
      </ResponsiveDrawer>

      <main className="relative flex-1 flex flex-col justify-center px-4 sm:px-6 lg:px-10 py-8 sm:py-12 lg:py-16 pb-safe overflow-x-clip">
        {/* Subtle brushed architectural grid background */}
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.28]"
          style={{
            backgroundImage:
              'linear-gradient(to right, var(--border-subtle) 1px, transparent 1px), linear-gradient(to bottom, var(--border-subtle) 1px, transparent 1px)',
            backgroundSize: '64px 64px',
            maskImage:
              'radial-gradient(ellipse 80% 70% at 50% 40%, black 20%, transparent 100%)',
          }}
        />

        <div className="relative w-full max-w-[1160px] mx-auto">
          {!selectedPortal ? (
            <div className="space-y-12">
              {/* Hero Title Row */}
              <div className="max-w-2xl space-y-4">
                <p
                  className="text-xs font-medium tracking-wide"
                  style={{ color: 'var(--accent-text)' }}
                >
                  Three-factor campus attendance · Separate role portals
                </p>
                <h1
                  className="font-display font-bold tracking-tight leading-[1.08]"
                  style={{
                    fontSize: 'clamp(2.1rem, 4.2vw, 3.4rem)',
                    color: 'var(--text-primary)',
                  }}
                >
                  Choose your portal to sign in.
                </h1>
                <p
                  className="text-base leading-relaxed max-w-xl"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Every attendance mark binds a live person, physical room
                  presence, and a single registered device. Student, Teacher,
                  and IT accounts authenticate through isolated sign-in flows.
                </p>
              </div>

              {/* Three Separate Login Portal Cards — symmetric 2-col tablet + 3-col desktop */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5 items-stretch">
                {portals.map((portal) => {
                  const Icon = portal.icon;
                  return (
                    <article
                      key={portal.role}
                      className={`vr-surface vr-metallic-accent rounded-2xl p-5 sm:p-7 flex flex-col justify-between gap-6 sm:gap-8 transition-colors duration-200 hover:border-[var(--border-strong)] ${
                        portal.role === 'it' ? 'md:col-span-2 lg:col-span-1' : ''
                      }`}
                    >
                      <div className="space-y-5">
                        <div className="flex items-center justify-between">
                          <div
                            className="h-11 w-11 rounded-xl flex items-center justify-center border"
                            style={{
                              backgroundColor: 'var(--bg-surface-alt)',
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--accent-text)',
                            }}
                          >
                            <Icon className="w-5 h-5" />
                          </div>
                          <span
                            className="font-mono-tabular text-xs"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {portal.role === 'student'
                              ? '01'
                              : portal.role === 'teacher'
                              ? '02'
                              : '03'}
                          </span>
                        </div>

                        <div className="space-y-2">
                          <h2
                            className="font-display text-xl font-semibold tracking-tight"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {portal.title}
                          </h2>
                          <p
                            className="text-sm leading-relaxed"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {portal.subtitle}
                          </p>
                        </div>
                      </div>

                      <div className="space-y-4">
                        <div
                          className="pt-4 border-t text-xs flex items-center gap-2"
                          style={{
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-muted)',
                          }}
                        >
                          <Lock className="w-3.5 h-3.5 shrink-0" />
                          <span>{portal.authBadge}</span>
                        </div>

                        <button
                          type="button"
                          onClick={() => openPortal(portal.role)}
                          className="w-full h-11 px-4 rounded-xl inline-flex items-center justify-between text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                          style={
                            portal.role === 'student'
                              ? {
                                  backgroundColor: 'var(--accent)',
                                  color: 'var(--accent-ink)',
                                }
                              : {
                                  backgroundColor: 'var(--bg-surface-alt)',
                                  color: 'var(--text-primary)',
                                  border: '1px solid var(--border-strong)',
                                }
                          }
                        >
                          <span>{portal.actionLabel}</span>
                          <ArrowRight className="w-4 h-4 shrink-0" />
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>

              {/* Quiet institutional baseline strip */}
              <div
                className="pt-6 border-t flex flex-wrap items-center justify-between gap-4 text-xs"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-muted)',
                }}
              >
                <div className="flex flex-wrap items-center gap-2.5">
                  <span>Vector-only biometrics (no raw photos)</span>
                  <span aria-hidden="true">·</span>
                  <span>Short-lived rotating QR ({state.policySettings.qrRotationSeconds}s)</span>
                  <span aria-hidden="true">·</span>
                  <span>BLE beacon primary proximity</span>
                </div>
                <div className="flex items-center gap-2">
                  <span>Active term</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">Fall 2026</span>
                </div>
              </div>
            </div>
          ) : (
            /* Tailored Single-Portal Sign-In Surface */
            <div className="max-w-[940px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
              {/* Left contextual panel */}
              <div className="lg:col-span-5 vr-surface rounded-2xl p-7 flex flex-col justify-between gap-8">
                <div className="space-y-6">
                  <button
                    type="button"
                    onClick={() => setSelectedPortal(null)}
                    className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer whitespace-nowrap transition-colors"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    All three portals
                  </button>

                  <div className="space-y-3">
                    <div
                      className="h-12 w-12 rounded-xl flex items-center justify-center"
                      style={{
                        backgroundColor: 'var(--accent)',
                        color: 'var(--accent-ink)',
                      }}
                    >
                      {selectedPortal === 'student' && (
                        <Smartphone className="w-6 h-6" />
                      )}
                      {selectedPortal === 'teacher' && (
                        <GraduationCap className="w-6 h-6" />
                      )}
                      {selectedPortal === 'it' && (
                        <ShieldCheck className="w-6 h-6" />
                      )}
                    </div>
                    <h1
                      className="font-display text-2xl font-bold tracking-tight"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {selectedPortal === 'student'
                        ? 'Student Portal Sign-In'
                        : selectedPortal === 'teacher'
                        ? 'Teacher Portal Sign-In'
                        : 'IT Operations Sign-In'}
                    </h1>
                    <p
                      className="text-sm leading-relaxed"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {selectedPortal === 'student'
                        ? 'Your account stays bound to one phone at a time. Signing in from a new device initiates face + email OTP re-binding.'
                        : selectedPortal === 'teacher'
                        ? 'Faculty sign in separately from students. Teachers never complete face, QR, or device-binding checks.'
                        : 'Restricted administrative console. Mandatory 6-digit MFA and automatic lockout protect against credential abuse.'}
                    </p>
                  </div>
                </div>

                {/* Switch between portals directly */}
                <div
                  className="pt-5 border-t space-y-2.5"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <p
                    className="text-xs font-medium"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Wrong portal?
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {(['student', 'teacher', 'it'] as UserRole[])
                      .filter((r) => r !== selectedPortal)
                      .map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => openPortal(r)}
                          className="h-9 px-3 rounded-lg text-xs font-medium cursor-pointer border whitespace-nowrap transition-colors"
                          style={{
                            backgroundColor: 'var(--bg-surface-alt)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          {r === 'student'
                            ? 'Student Login'
                            : r === 'teacher'
                            ? 'Teacher Login'
                            : 'IT Login'}
                        </button>
                      ))}
                  </div>
                </div>
              </div>

              {/* Right tailored authentication form */}
              <div className="lg:col-span-7 vr-surface rounded-2xl p-7 sm:p-8 flex flex-col justify-center">
                {selectedPortal === 'student' && (
                  <div className="space-y-5">
                    {/* Segmented Sign In / Register New Student switcher */}
                    <div
                      className="grid grid-cols-2 p-1 rounded-xl border"
                      style={{
                        backgroundColor: 'var(--bg-surface-alt)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setStudentMode('login');
                          setStuError('');
                        }}
                        className="h-9 rounded-lg text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-1.5 transition-colors"
                        style={
                          studentMode === 'login'
                            ? {
                                backgroundColor: 'var(--bg-surface)',
                                color: 'var(--text-primary)',
                                boxShadow: '0 1px 2px rgba(0,0,0,0.08)',
                              }
                            : { color: 'var(--text-muted)' }
                        }
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        Sign in
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setStudentMode('register');
                          setRegError('');
                        }}
                        className="h-9 rounded-lg text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-1.5 transition-colors"
                        style={
                          studentMode === 'register'
                            ? {
                                backgroundColor: 'var(--bg-surface)',
                                color: 'var(--text-primary)',
                                boxShadow: '0 1px 2px rgba(0,0,0,0.08)',
                              }
                            : { color: 'var(--text-muted)' }
                        }
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        Register new student
                      </button>
                    </div>

                    {studentMode === 'login' ? (
                      <form onSubmit={handleStudentSubmit} className="space-y-5">
                        <div className="flex items-center justify-between gap-3">
                          <h2
                            className="font-display text-lg font-semibold"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            Verify student account
                          </h2>
                          <button
                            type="button"
                            onClick={() => {
                              setStuId(DEMO_ACCOUNTS.student.email);
                              setStuPass(DEMO_ACCOUNTS.student.password);
                              setStuError('');
                            }}
                            className="text-xs font-semibold cursor-pointer whitespace-nowrap"
                            style={{ color: 'var(--accent-text)' }}
                          >
                            Fill demo credentials
                          </button>
                        </div>

                        <div className="space-y-1.5">
                          <label
                            htmlFor="stu-id"
                            className="block text-xs font-medium"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            Email, matriculation number, or phone
                          </label>
                          <input
                            id="stu-id"
                            type="text"
                            value={stuId}
                            onChange={(e) => setStuId(e.target.value)}
                            placeholder="maya.lin@university.edu, CSC/2023/041, or +234..."
                            className="w-full h-11 px-3.5 rounded-xl text-sm border"
                            style={{
                              backgroundColor: 'var(--bg-surface-alt)',
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-primary)',
                            }}
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label
                            htmlFor="stu-pass"
                            className="block text-xs font-medium"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            Password
                          </label>
                          <PasswordInput
                            id="stu-pass"
                            value={stuPass}
                            onChange={(e) => setStuPass(e.target.value)}
                            placeholder="Enter password"
                            className="w-full h-11 px-3.5 rounded-xl text-sm border"
                            style={{
                              backgroundColor: 'var(--bg-surface-alt)',
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-primary)',
                            }}
                          />
                        </div>

                        {/* Required Pre-Login Location Gate */}
                        <div
                          className="p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          style={{
                            backgroundColor:
                              locStatus === 'granted'
                                ? 'var(--bg-surface-alt)'
                                : locStatus === 'denied' || locStatus === 'unavailable'
                                ? 'var(--status-err-soft)'
                                : 'var(--bg-surface-alt)',
                            borderColor:
                              locStatus === 'granted'
                                ? 'var(--status-ok)'
                                : locStatus === 'denied' || locStatus === 'unavailable'
                                ? 'var(--status-err)'
                                : 'var(--border-subtle)',
                          }}
                        >
                          <div className="flex items-start gap-2.5 text-xs min-w-0">
                            {locStatus === 'granted' ? (
                              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--status-ok)' }} />
                            ) : (
                              <MapPin
                                className="w-4 h-4 shrink-0 mt-0.5"
                                style={{
                                  color:
                                    locStatus === 'denied' || locStatus === 'unavailable'
                                      ? 'var(--status-err)'
                                      : 'var(--accent-text)',
                                }}
                              />
                            )}
                            <div className="space-y-0.5 min-w-0">
                              <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                                {locStatus === 'granted'
                                  ? 'Location verified for sign-in'
                                  : locStatus === 'checking'
                                  ? 'Checking device location…'
                                  : 'Location required to sign in'}
                              </p>
                              <p style={{ color: 'var(--text-secondary)' }}>
                                {locMessage || 'Enable location access so attendance checks can run cleanly.'}
                              </p>
                            </div>
                          </div>
                          {locStatus !== 'granted' && (
                            <button
                              type="button"
                              onClick={requestStudentLocation}
                              disabled={locStatus === 'checking'}
                              className="h-9 px-3 rounded-lg text-xs font-semibold border cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-60"
                              style={{
                                borderColor: 'var(--border-strong)',
                                backgroundColor: 'var(--bg-surface)',
                                color: 'var(--text-primary)',
                              }}
                            >
                              <RefreshCw className={`w-3.5 h-3.5 ${locStatus === 'checking' ? 'animate-spin' : ''}`} />
                              {locStatus === 'checking' ? 'Checking' : 'Enable location'}
                            </button>
                          )}
                        </div>

                        {stuError && (
                          <p
                            className="text-xs flex items-center gap-2 font-medium"
                            style={{ color: 'var(--status-err)' }}
                          >
                            <AlertCircle className="w-4 h-4 shrink-0" />
                            {stuError}
                          </p>
                        )}

                        <button
                          type="submit"
                          disabled={stuBusy || locStatus !== 'granted'}
                          className="vr-btn-primary w-full h-12 rounded-xl text-sm cursor-pointer inline-flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <UserCheck className="w-4 h-4" />
                          {stuBusy
                            ? 'Verifying...'
                            : locStatus === 'granted'
                            ? 'Sign in as Student'
                            : 'Turn on location to sign in'}
                        </button>

                        <p
                          className="text-xs font-mono-tabular"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          Demo: {DEMO_ACCOUNTS.student.email} · {DEMO_ACCOUNTS.student.universityId}
                        </p>
                      </form>
                    ) : regStep === 'details' ? (
                      <form onSubmit={handleRegStart} className="space-y-4">
                        <div className="space-y-1">
                          <h2
                            className="font-display text-lg font-semibold"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            Create student account
                          </h2>
                          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                            Enter your academic details. We’ll verify your account with a one-time 6-digit OTP before activating it.
                          </p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                          <div className="space-y-1 sm:col-span-2">
                            <label htmlFor="reg-name" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                              Full name
                            </label>
                            <input
                              id="reg-name"
                              type="text"
                              value={regName}
                              onChange={(e) => setRegName(e.target.value)}
                              placeholder="e.g., Adewale Ogunleye"
                              className="w-full h-10 px-3.5 rounded-xl text-sm border"
                              style={{
                                backgroundColor: 'var(--bg-surface-alt)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-primary)',
                              }}
                            />
                          </div>

                          <div className="space-y-1">
                            <label htmlFor="reg-matric" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                              Matriculation number
                            </label>
                            <input
                              id="reg-matric"
                              type="text"
                              value={regMatric}
                              onChange={(e) => setRegMatric(e.target.value.toUpperCase())}
                              placeholder="CSC/2023/041"
                              className="w-full h-10 px-3.5 rounded-xl text-sm font-mono-tabular border"
                              style={{
                                backgroundColor: 'var(--bg-surface-alt)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-primary)',
                              }}
                            />
                          </div>

                          <div className="space-y-1">
                            <label htmlFor="reg-level" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                              Level
                            </label>
                            <select
                              id="reg-level"
                              value={regLevel}
                              onChange={(e) => setRegLevel(e.target.value)}
                              className="w-full h-10 px-3 rounded-xl text-sm border"
                              style={{
                                backgroundColor: 'var(--bg-surface-alt)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-primary)',
                              }}
                            >
                              {LEVELS.map((lvl) => (
                                <option key={lvl} value={lvl}>
                                  {lvl}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className={`space-y-1 ${regDept === 'Other' ? '' : 'sm:col-span-2'}`}>
                            <label htmlFor="reg-dept" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                              Department
                            </label>
                            <select
                              id="reg-dept"
                              value={regDept}
                              onChange={(e) => setRegDept(e.target.value)}
                              className="w-full h-10 px-3 rounded-xl text-sm border"
                              style={{
                                backgroundColor: 'var(--bg-surface-alt)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-primary)',
                              }}
                            >
                              {DEPARTMENTS.map((d) => (
                                <option key={d} value={d}>
                                  {d}
                                </option>
                              ))}
                            </select>
                          </div>

                          {regDept === 'Other' && (
                            <div className="space-y-1">
                              <label htmlFor="reg-dept-custom" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                                Specify department
                              </label>
                              <input
                                id="reg-dept-custom"
                                type="text"
                                value={regCustomDept}
                                onChange={(e) => setRegCustomDept(e.target.value)}
                                placeholder="Enter department"
                                className="w-full h-10 px-3.5 rounded-xl text-sm border"
                                style={{
                                  backgroundColor: 'var(--bg-surface-alt)',
                                  borderColor: 'var(--border-subtle)',
                                  color: 'var(--text-primary)',
                                }}
                              />
                            </div>
                          )}

                          <div className="space-y-1">
                            <label htmlFor="reg-email" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                              Email address
                            </label>
                            <input
                              id="reg-email"
                              type="email"
                              value={regEmail}
                              onChange={(e) => setRegEmail(e.target.value)}
                              placeholder="you@university.edu"
                              className="w-full h-10 px-3.5 rounded-xl text-sm border"
                              style={{
                                backgroundColor: 'var(--bg-surface-alt)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-primary)',
                              }}
                            />
                          </div>

                          <div className="space-y-1">
                            <label htmlFor="reg-phone" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                              Phone number
                            </label>
                            <input
                              id="reg-phone"
                              type="tel"
                              value={regPhone}
                              onChange={(e) => setRegPhone(e.target.value)}
                              placeholder="+234 801 234 5678"
                              className="w-full h-10 px-3.5 rounded-xl text-sm font-mono-tabular border"
                              style={{
                                backgroundColor: 'var(--bg-surface-alt)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-primary)',
                              }}
                            />
                          </div>

                          <div className="space-y-1">
                            <label htmlFor="reg-pass" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                              Password (min 8 chars)
                            </label>
                            <PasswordInput
                              id="reg-pass"
                              value={regPassword}
                              onChange={(e) => setRegPassword(e.target.value)}
                              placeholder="Create password"
                              className="w-full h-10 px-3.5 rounded-xl text-sm border"
                              style={{
                                backgroundColor: 'var(--bg-surface-alt)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-primary)',
                              }}
                            />
                          </div>

                          <div className="space-y-1">
                            <label htmlFor="reg-pass2" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                              Confirm password
                            </label>
                            <PasswordInput
                              id="reg-pass2"
                              value={regConfirmPassword}
                              onChange={(e) => setRegConfirmPassword(e.target.value)}
                              placeholder="Repeat password"
                              className="w-full h-10 px-3.5 rounded-xl text-sm border"
                              style={{
                                backgroundColor: 'var(--bg-surface-alt)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-primary)',
                              }}
                            />
                          </div>
                        </div>

                        {/* Choose where to receive the one-time OTP */}
                        <div className="space-y-2">
                          <span className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                            Send one-time OTP code to
                          </span>
                          <div className="grid grid-cols-2 gap-2.5">
                            <button
                              type="button"
                              onClick={() => setRegChannel('email')}
                              className="h-10 px-3 rounded-xl text-xs font-semibold border cursor-pointer inline-flex items-center justify-center gap-1.5 transition-colors"
                              style={{
                                backgroundColor: regChannel === 'email' ? 'var(--accent-soft)' : 'var(--bg-surface-alt)',
                                borderColor: regChannel === 'email' ? 'var(--accent)' : 'var(--border-subtle)',
                                color: regChannel === 'email' ? 'var(--accent-text)' : 'var(--text-secondary)',
                              }}
                            >
                              <Mail className="w-3.5 h-3.5" />
                              Email OTP
                            </button>
                            <button
                              type="button"
                              onClick={() => setRegChannel('phone')}
                              className="h-10 px-3 rounded-xl text-xs font-semibold border cursor-pointer inline-flex items-center justify-center gap-1.5 transition-colors"
                              style={{
                                backgroundColor: regChannel === 'phone' ? 'var(--accent-soft)' : 'var(--bg-surface-alt)',
                                borderColor: regChannel === 'phone' ? 'var(--accent)' : 'var(--border-subtle)',
                                color: regChannel === 'phone' ? 'var(--accent-text)' : 'var(--text-secondary)',
                              }}
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                              Phone SMS OTP
                            </button>
                          </div>
                          {regChannel === 'email' && (
                            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              After sending, check both your inbox and your Spam / Junk folder.
                            </p>
                          )}
                        </div>

                        {regError && (
                          <p
                            className="text-xs flex items-center gap-2 font-medium"
                            style={{ color: 'var(--status-err)' }}
                          >
                            <AlertCircle className="w-4 h-4 shrink-0" />
                            {regError}
                          </p>
                        )}

                        <button
                          type="submit"
                          disabled={regBusy}
                          className="vr-btn-primary w-full h-11 rounded-xl text-sm cursor-pointer inline-flex items-center justify-center gap-2 disabled:opacity-50"
                        >
                          {regChannel === 'email' ? <Mail className="w-4 h-4" /> : <MessageSquare className="w-4 h-4" />}
                          {regBusy ? 'Sending OTP…' : `Send one-time OTP to ${regChannel === 'email' ? 'email' : 'phone'}`}
                        </button>
                      </form>
                    ) : (
                      <form onSubmit={handleRegVerify} className="space-y-4">
                        <div className="space-y-1.5">
                          <h2
                            className="font-display text-lg font-semibold"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            Verify one-time code
                          </h2>
                          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                            Enter the 6-digit OTP sent to{' '}
                            <span className="font-mono-tabular font-semibold" style={{ color: 'var(--text-primary)' }}>
                              {regOtpInfo?.maskedDestination}
                            </span>{' '}
                            ({regOtpInfo?.channel === 'phone' ? 'SMS' : 'Email'}).
                          </p>
                        </div>

                        {/* Spam / Junk folder reminder */}
                        <div
                          className="p-3 rounded-xl border text-xs leading-relaxed space-y-1"
                          style={{
                            backgroundColor: 'var(--accent-soft)',
                            borderColor: 'var(--accent)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          <p className="font-semibold" style={{ color: 'var(--accent-text)' }}>
                            {regOtpInfo?.channel === 'email'
                              ? 'Didn’t see the email? Check your Spam or Junk folder.'
                              : 'Didn’t get the SMS? You can resend or switch to Email OTP.'}
                          </p>
                          <p style={{ color: 'var(--text-secondary)' }}>
                            {regOtpInfo?.spamNotice}
                          </p>
                          {regOtpInfo?.deliveryMode === 'preview' && regOtpInfo.previewCode && (
                            <p className="pt-1 font-mono-tabular">
                              Preview code:{' '}
                              <span className="font-bold" style={{ color: 'var(--accent-text)' }}>
                                {regOtpInfo.previewCode}
                              </span>{' '}
                              <span className="font-sans text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                (configure email/SMS secrets in Settings → Secrets for live delivery)
                              </span>
                            </p>
                          )}
                        </div>

                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={regOtpCode}
                          onChange={(e) => setRegOtpCode(e.target.value.replace(/\D/g, ''))}
                          placeholder="000000"
                          className="w-full h-12 px-4 rounded-xl text-lg font-mono-tabular tracking-[0.4em] text-center border"
                          style={{
                            backgroundColor: 'var(--bg-surface-alt)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-primary)',
                          }}
                        />

                        {/* Location gate before finishing registration & signing in */}
                        <div
                          className="p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                          style={{
                            backgroundColor:
                              locStatus === 'denied' || locStatus === 'unavailable'
                                ? 'var(--status-err-soft)'
                                : 'var(--bg-surface-alt)',
                            borderColor:
                              locStatus === 'granted'
                                ? 'var(--status-ok)'
                                : locStatus === 'denied' || locStatus === 'unavailable'
                                ? 'var(--status-err)'
                                : 'var(--border-subtle)',
                          }}
                        >
                          <div className="flex items-center gap-2 text-xs">
                            {locStatus === 'granted' ? (
                              <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--status-ok)' }} />
                            ) : (
                              <MapPin className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-text)' }} />
                            )}
                            <span style={{ color: 'var(--text-secondary)' }}>
                              {locStatus === 'granted'
                                ? 'Location active for student sign-in'
                                : 'Turn on location access to finish signing in'}
                            </span>
                          </div>
                          {locStatus !== 'granted' && (
                            <button
                              type="button"
                              onClick={requestStudentLocation}
                              disabled={locStatus === 'checking'}
                              className="h-8 px-2.5 rounded-lg text-xs font-semibold border cursor-pointer whitespace-nowrap"
                              style={{
                                borderColor: 'var(--border-strong)',
                                backgroundColor: 'var(--bg-surface)',
                                color: 'var(--text-primary)',
                              }}
                            >
                              {locStatus === 'checking' ? 'Checking…' : 'Enable location'}
                            </button>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <button
                            type="button"
                            disabled={regBusy || resendCooldown > 0}
                            onClick={() => handleRegResend()}
                            className="font-semibold cursor-pointer disabled:opacity-50"
                            style={{ color: 'var(--accent-text)' }}
                          >
                            {resendCooldown > 0 ? `Resend code in ${resendCooldown}s` : 'Resend OTP code'}
                          </button>
                          <button
                            type="button"
                            disabled={regBusy || resendCooldown > 0}
                            onClick={() =>
                              handleRegResend(regOtpInfo?.channel === 'email' ? 'phone' : 'email')
                            }
                            className="cursor-pointer disabled:opacity-50"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            Send to {regOtpInfo?.channel === 'email' ? 'phone SMS' : 'email'} instead
                          </button>
                        </div>

                        {regError && (
                          <p
                            className="text-xs flex items-center gap-2 font-medium"
                            style={{ color: 'var(--status-err)' }}
                          >
                            <AlertCircle className="w-4 h-4 shrink-0" />
                            {regError}
                          </p>
                        )}

                        <div className="flex gap-3">
                          <button
                            type="button"
                            onClick={() => {
                              setRegStep('details');
                              setRegError('');
                            }}
                            className="h-11 px-4 rounded-xl text-sm font-medium border cursor-pointer"
                            style={{
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            Edit details
                          </button>
                          <button
                            type="submit"
                            disabled={regBusy || locStatus !== 'granted'}
                            className="vr-btn-primary flex-1 h-11 rounded-xl text-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            {regBusy
                              ? 'Verifying…'
                              : locStatus === 'granted'
                              ? 'Verify OTP & create account'
                              : 'Enable location to continue'}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                {selectedPortal === 'teacher' && (
                  <div className="space-y-6">
                    {teaStep === 'credentials' ? (
                      <>
                        <div className="space-y-3">
                          <h2
                            className="font-display text-lg font-semibold"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            Faculty Single Sign-On
                          </h2>
                          <button
                            type="button"
                            onClick={handleTeacherSSO}
                            className="vr-btn-primary w-full h-12 rounded-xl text-sm cursor-pointer inline-flex items-center justify-center gap-2"
                          >
                            <KeyRound className="w-4 h-4" />
                            Continue with University SSO
                          </button>
                        </div>

                        <div className="flex items-center gap-3">
                          <div
                            className="flex-1 h-px"
                            style={{ backgroundColor: 'var(--border-subtle)' }}
                          />
                          <span
                            className="text-xs"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            or faculty credentials
                          </span>
                          <div
                            className="flex-1 h-px"
                            style={{ backgroundColor: 'var(--border-subtle)' }}
                          />
                        </div>

                        <form onSubmit={handleTeacherCreds} className="space-y-4">
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => {
                                setTeaEmail(DEMO_ACCOUNTS.teacher.email);
                                setTeaPass(DEMO_ACCOUNTS.teacher.password);
                                setTeaError('');
                              }}
                              className="text-xs font-semibold cursor-pointer"
                              style={{ color: 'var(--accent-text)' }}
                            >
                              Fill demo credentials
                            </button>
                          </div>
                          <div className="space-y-1.5">
                            <label
                              htmlFor="tea-email"
                              className="block text-xs font-medium"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              Faculty email or ID
                            </label>
                            <input
                              id="tea-email"
                              type="text"
                              value={teaEmail}
                              onChange={(e) => setTeaEmail(e.target.value)}
                              placeholder="elena.vance@university.edu"
                              className="w-full h-11 px-3.5 rounded-xl text-sm border"
                              style={{
                                backgroundColor: 'var(--bg-surface-alt)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-primary)',
                              }}
                            />
                          </div>
                          <div className="space-y-1.5">
                            <label
                              htmlFor="tea-pass"
                              className="block text-xs font-medium"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              Password
                            </label>
                            <PasswordInput
                              id="tea-pass"
                              value={teaPass}
                              onChange={(e) => setTeaPass(e.target.value)}
                              placeholder="Enter faculty password"
                              className="w-full h-11 px-3.5 rounded-xl text-sm border"
                              style={{
                                backgroundColor: 'var(--bg-surface-alt)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-primary)',
                              }}
                            />
                          </div>
                          {teaError && (
                            <p
                              className="text-xs flex items-center gap-2 font-medium"
                              style={{ color: 'var(--status-err)' }}
                            >
                              <AlertCircle className="w-4 h-4 shrink-0" />
                              {teaError}
                            </p>
                          )}
                          <button
                            type="submit"
                            className="w-full h-11 rounded-xl text-sm font-semibold border cursor-pointer"
                            style={{
                              backgroundColor: 'var(--bg-surface-alt)',
                              borderColor: 'var(--border-strong)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            Continue to optional MFA
                          </button>
                        </form>
                      </>
                    ) : (
                      <form onSubmit={handleTeacherMfa} className="space-y-5">
                        <div className="space-y-1.5">
                          <h2
                            className="font-display text-lg font-semibold"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            Faculty MFA verification
                          </h2>
                          <p
                            className="text-sm"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            Enter the 6-digit single-use verification code issued for {teaEmail}.
                            {teaPreviewCode && (
                              <>
                                {' '}
                                Preview code:{' '}
                                <span className="font-mono-tabular font-semibold" style={{ color: 'var(--accent-text)' }}>
                                  {teaPreviewCode}
                                </span>
                              </>
                            )}
                          </p>
                        </div>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={teaMfa}
                          onChange={(e) => setTeaMfa(e.target.value.replace(/\D/g, ''))}
                          placeholder="000000"
                          className="w-full h-12 px-4 rounded-xl text-lg font-mono-tabular tracking-[0.4em] text-center border"
                          style={{
                            backgroundColor: 'var(--bg-surface-alt)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-primary)',
                          }}
                        />
                        {teaError && (
                          <p
                            className="text-xs flex items-center gap-2 font-medium"
                            style={{ color: 'var(--status-err)' }}
                          >
                            <AlertCircle className="w-4 h-4 shrink-0" />
                            {teaError}
                          </p>
                        )}
                        <div className="flex gap-3">
                          <button
                            type="button"
                            onClick={() => setTeaStep('credentials')}
                            className="h-11 px-4 rounded-xl text-sm font-medium border cursor-pointer"
                            style={{
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            Back
                          </button>
                          <button
                            type="submit"
                            className="vr-btn-primary flex-1 h-11 rounded-xl text-sm cursor-pointer"
                          >
                            Verify & enter Teacher Portal
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                {selectedPortal === 'it' && (
                  <div className="space-y-5">
                    {isLocked && (
                      <div
                        className="p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        style={{
                          backgroundColor: 'var(--status-err-soft)',
                          borderColor: 'var(--status-err)',
                        }}
                      >
                        <div className="text-xs space-y-1">
                          <p
                            className="font-semibold"
                            style={{ color: 'var(--status-err)' }}
                          >
                            IT sign-in locked (brute-force protection)
                          </p>
                          <p style={{ color: 'var(--text-secondary)' }}>
                            Repeated failed attempts logged to the audit trail.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            resetITLockout();
                            setItError('');
                          }}
                          className="h-8 px-3 rounded-lg text-xs font-semibold border cursor-pointer whitespace-nowrap shrink-0"
                          style={{
                            borderColor: 'var(--border-strong)',
                            backgroundColor: 'var(--bg-surface)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          Reset demo lock
                        </button>
                      </div>
                    )}

                    {itSetupRequired ? (
                      <form onSubmit={handleITSetup} className="space-y-4">
                        <div className="space-y-1.5">
                          <h2
                            className="font-display text-lg font-semibold"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            Register initial IT admin account
                          </h2>
                          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                            First-time setup. Choose your IT email and password (stored as a scrypt hash)
                            to manage students, open any student dashboard by email, and invite more IT staff.
                          </p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="space-y-1.5">
                            <label htmlFor="it-setup-name" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                              Full name (optional)
                            </label>
                            <input
                              id="it-setup-name"
                              type="text"
                              value={itSetupName}
                              onChange={(e) => setItSetupName(e.target.value)}
                              placeholder="e.g., Marcus Cole"
                              className="w-full h-11 px-3.5 rounded-xl text-sm border"
                              style={{
                                backgroundColor: 'var(--bg-surface-alt)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-primary)',
                              }}
                            />
                          </div>
                          <div className="space-y-1.5">
                            <label htmlFor="it-setup-email" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                              IT email (optional)
                            </label>
                            <input
                              id="it-setup-email"
                              type="email"
                              value={itSetupEmail}
                              onChange={(e) => setItSetupEmail(e.target.value)}
                              placeholder={DEMO_ACCOUNTS.it.email}
                              className="w-full h-11 px-3.5 rounded-xl text-sm border"
                              style={{
                                backgroundColor: 'var(--bg-surface-alt)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-primary)',
                              }}
                            />
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <label htmlFor="it-setup-pass" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                            New IT password (min 8 characters)
                          </label>
                          <PasswordInput
                            id="it-setup-pass"
                            value={itSetupPass}
                            onChange={(e) => setItSetupPass(e.target.value)}
                            placeholder="Create a strong password"
                            className="w-full h-11 px-3.5 rounded-xl text-sm border"
                            style={{
                              backgroundColor: 'var(--bg-surface-alt)',
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-primary)',
                            }}
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label htmlFor="it-setup-confirm" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                            Confirm password
                          </label>
                          <PasswordInput
                            id="it-setup-confirm"
                            value={itSetupConfirm}
                            onChange={(e) => setItSetupConfirm(e.target.value)}
                            placeholder="Repeat password"
                            className="w-full h-11 px-3.5 rounded-xl text-sm border"
                            style={{
                              backgroundColor: 'var(--bg-surface-alt)',
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-primary)',
                            }}
                          />
                        </div>

                        {itSetupError && (
                          <p className="text-xs flex items-center gap-2 font-medium" style={{ color: 'var(--status-err)' }}>
                            <AlertCircle className="w-4 h-4 shrink-0" />
                            {itSetupError}
                          </p>
                        )}

                        <button
                          type="submit"
                          disabled={itBusy}
                          className="vr-btn-primary w-full h-12 rounded-xl text-sm cursor-pointer inline-flex items-center justify-center gap-2 disabled:opacity-60"
                        >
                          <ShieldCheck className="w-4 h-4" />
                          {itBusy ? 'Saving...' : 'Save IT admin account'}
                        </button>
                      </form>
                    ) : itStep === 'credentials' ? (
                      <div className="space-y-5">
                        {/* Sign In / Register IT Staff Switcher */}
                        <div
                          className="grid grid-cols-2 p-1 rounded-xl border"
                          style={{
                            backgroundColor: 'var(--bg-surface-alt)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setItMode('login');
                              setItError('');
                            }}
                            className="h-9 rounded-lg text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-1.5 transition-colors"
                            style={
                              itMode === 'login'
                                ? {
                                    backgroundColor: 'var(--bg-surface)',
                                    color: 'var(--text-primary)',
                                    boxShadow: '0 1px 2px rgba(0,0,0,0.08)',
                                  }
                                : { color: 'var(--text-muted)' }
                            }
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            Sign in
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setItMode('register');
                              setItRegError('');
                              setItRegSuccess('');
                            }}
                            className="h-9 rounded-lg text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-1.5 transition-colors"
                            style={
                              itMode === 'register'
                                ? {
                                    backgroundColor: 'var(--bg-surface)',
                                    color: 'var(--text-primary)',
                                    boxShadow: '0 1px 2px rgba(0,0,0,0.08)',
                                  }
                                : { color: 'var(--text-muted)' }
                            }
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            Register IT staff
                          </button>
                        </div>

                        {itMode === 'login' ? (
                          <form onSubmit={handleITCreds} className="space-y-5">
                            <div className="flex items-center justify-between gap-3">
                              <h2
                                className="font-display text-lg font-semibold"
                                style={{ color: 'var(--text-primary)' }}
                              >
                                IT & Registrar Authentication
                              </h2>
                              <button
                                type="button"
                                onClick={() => {
                                  setItEmail(DEMO_ACCOUNTS.it.email);
                                  setItError('');
                                }}
                                className="text-xs font-semibold cursor-pointer whitespace-nowrap"
                                style={{ color: 'var(--accent-text)' }}
                              >
                                Fill staff email
                              </button>
                            </div>

                            {itRegSuccess && (
                              <p
                                className="text-xs flex items-center gap-2 font-medium p-3 rounded-xl border"
                                style={{
                                  color: 'var(--status-ok)',
                                  borderColor: 'var(--status-ok)',
                                  backgroundColor: 'var(--status-ok-soft)',
                                }}
                              >
                                <CheckCircle2 className="w-4 h-4 shrink-0" />
                                {itRegSuccess}
                              </p>
                            )}

                            <div className="space-y-1.5">
                              <label
                                htmlFor="it-email"
                                className="block text-xs font-medium"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                IT staff email or badge ID
                              </label>
                              <input
                                id="it-email"
                                type="text"
                                value={itEmail}
                                onChange={(e) => setItEmail(e.target.value)}
                                placeholder="marcus.cole@university.edu"
                                className="w-full h-11 px-3.5 rounded-xl text-sm border"
                                style={{
                                  backgroundColor: 'var(--bg-surface-alt)',
                                  borderColor: 'var(--border-subtle)',
                                  color: 'var(--text-primary)',
                                }}
                              />
                            </div>

                            <div className="space-y-1.5">
                              <label
                                htmlFor="it-pass"
                                className="block text-xs font-medium"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                Password
                              </label>
                              <PasswordInput
                                id="it-pass"
                                value={itPass}
                                onChange={(e) => setItPass(e.target.value)}
                                placeholder="Enter IT password"
                                className="w-full h-11 px-3.5 rounded-xl text-sm border"
                                style={{
                                  backgroundColor: 'var(--bg-surface-alt)',
                                  borderColor: 'var(--border-subtle)',
                                  color: 'var(--text-primary)',
                                }}
                              />
                            </div>

                            {itError && (
                              <p
                                className="text-xs flex items-center gap-2 font-medium"
                                style={{ color: 'var(--status-err)' }}
                              >
                                <AlertCircle className="w-4 h-4 shrink-0" />
                                {itError}
                              </p>
                            )}

                            <button
                              type="submit"
                              disabled={isLocked || itBusy}
                              className="vr-btn-primary w-full h-12 rounded-xl text-sm cursor-pointer inline-flex items-center justify-center gap-2 disabled:opacity-60"
                            >
                              <Lock className="w-4 h-4" />
                              {itBusy ? 'Checking...' : 'Continue to mandatory MFA'}
                            </button>

                            <p
                              className="text-xs font-mono-tabular"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              Staff portal · {itUsingEnvOverride ? 'Primary managed via secret' : 'scrypt hashed credentials'}
                            </p>
                          </form>
                        ) : (
                          <form onSubmit={handleITRegister} className="space-y-4">
                            <div className="space-y-1">
                              <h2
                                className="font-display text-lg font-semibold"
                                style={{ color: 'var(--text-primary)' }}
                              >
                                Register IT personnel
                              </h2>
                              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                                Create your own IT account to review/delete students and open any student dashboard using your email.
                              </p>
                            </div>

                            {!itRegisterCodeConfigured && (
                              <div
                                className="p-3 rounded-xl border text-xs leading-relaxed"
                                style={{
                                  backgroundColor: 'var(--bg-surface-alt)',
                                  borderColor: 'var(--border-strong)',
                                  color: 'var(--text-secondary)',
                                }}
                              >
                                Self-registration is locked until an invite code is set as{' '}
                                <span className="font-mono-tabular font-semibold" style={{ color: 'var(--text-primary)' }}>
                                  IT_REGISTER_CODE
                                </span>{' '}
                                in Settings → Secrets. Existing IT admins can also add your account directly inside IT Console → Policy & IT personnel.
                              </div>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div className="space-y-1">
                                <label htmlFor="it-reg-name" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                                  Full name
                                </label>
                                <input
                                  id="it-reg-name"
                                  type="text"
                                  value={itRegName}
                                  onChange={(e) => setItRegName(e.target.value)}
                                  placeholder="e.g., Jordan Patel"
                                  className="w-full h-10 px-3 rounded-xl text-sm border"
                                  style={{
                                    backgroundColor: 'var(--bg-surface-alt)',
                                    borderColor: 'var(--border-subtle)',
                                    color: 'var(--text-primary)',
                                  }}
                                />
                              </div>
                              <div className="space-y-1">
                                <label htmlFor="it-reg-email" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                                  IT email
                                </label>
                                <input
                                  id="it-reg-email"
                                  type="email"
                                  value={itRegEmail}
                                  onChange={(e) => setItRegEmail(e.target.value)}
                                  placeholder="you@university.edu"
                                  className="w-full h-10 px-3 rounded-xl text-sm border"
                                  style={{
                                    backgroundColor: 'var(--bg-surface-alt)',
                                    borderColor: 'var(--border-subtle)',
                                    color: 'var(--text-primary)',
                                  }}
                                />
                              </div>
                              <div className="space-y-1 sm:col-span-2">
                                <label htmlFor="it-reg-dept" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                                  Department / Unit
                                </label>
                                <input
                                  id="it-reg-dept"
                                  type="text"
                                  value={itRegDept}
                                  onChange={(e) => setItRegDept(e.target.value)}
                                  placeholder="Information Security"
                                  className="w-full h-10 px-3 rounded-xl text-sm border"
                                  style={{
                                    backgroundColor: 'var(--bg-surface-alt)',
                                    borderColor: 'var(--border-subtle)',
                                    color: 'var(--text-primary)',
                                  }}
                                />
                              </div>
                              <div className="space-y-1">
                                <label htmlFor="it-reg-pass" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                                  Password
                                </label>
                                <PasswordInput
                                  id="it-reg-pass"
                                  value={itRegPass}
                                  onChange={(e) => setItRegPass(e.target.value)}
                                  placeholder="Min 8 characters"
                                  className="w-full h-10 px-3 rounded-xl text-sm border"
                                  style={{
                                    backgroundColor: 'var(--bg-surface-alt)',
                                    borderColor: 'var(--border-subtle)',
                                    color: 'var(--text-primary)',
                                  }}
                                />
                              </div>
                              <div className="space-y-1">
                                <label htmlFor="it-reg-confirm" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                                  Confirm password
                                </label>
                                <PasswordInput
                                  id="it-reg-confirm"
                                  value={itRegConfirm}
                                  onChange={(e) => setItRegConfirm(e.target.value)}
                                  placeholder="Repeat password"
                                  className="w-full h-10 px-3 rounded-xl text-sm border"
                                  style={{
                                    backgroundColor: 'var(--bg-surface-alt)',
                                    borderColor: 'var(--border-subtle)',
                                    color: 'var(--text-primary)',
                                  }}
                                />
                              </div>
                              <div className="space-y-1 sm:col-span-2">
                                <label htmlFor="it-reg-code" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                                  IT registration invite code
                                </label>
                                <PasswordInput
                                  id="it-reg-code"
                                  value={itRegCode}
                                  onChange={(e) => setItRegCode(e.target.value)}
                                  placeholder="Enter IT_REGISTER_CODE secret"
                                  className="w-full h-10 px-3 rounded-xl text-sm font-mono-tabular border"
                                  style={{
                                    backgroundColor: 'var(--bg-surface-alt)',
                                    borderColor: 'var(--border-subtle)',
                                    color: 'var(--text-primary)',
                                  }}
                                />
                              </div>
                            </div>

                            {itRegError && (
                              <p className="text-xs flex items-center gap-2 font-medium" style={{ color: 'var(--status-err)' }}>
                                <AlertCircle className="w-4 h-4 shrink-0" />
                                {itRegError}
                              </p>
                            )}

                            <button
                              type="submit"
                              disabled={itBusy || !itRegisterCodeConfigured}
                              className="vr-btn-primary w-full h-11 rounded-xl text-sm cursor-pointer inline-flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              <UserPlus className="w-4 h-4" />
                              {itBusy ? 'Registering…' : 'Create IT staff account'}
                            </button>
                          </form>
                        )}
                      </div>
                    ) : (
                      <form onSubmit={handleITMfa} className="space-y-5">
                        <div className="space-y-1.5">
                          <h2
                            className="font-display text-lg font-semibold"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            Mandatory single-use MFA
                          </h2>
                          <p
                            className="text-sm"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            Enter the 6-digit code generated for this session.
                            {itPreviewCode && (
                              <>
                                {' '}
                                Preview code:{' '}
                                <span className="font-mono-tabular font-semibold" style={{ color: 'var(--accent-text)' }}>
                                  {itPreviewCode}
                                </span>
                                .
                              </>
                            )}{' '}
                            Incorrect codes trigger automatic lockout after 4 attempts.
                          </p>
                        </div>

                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={itMfa}
                          onChange={(e) => setItMfa(e.target.value.replace(/\D/g, ''))}
                          placeholder="000000"
                          className="w-full h-12 px-4 rounded-xl text-lg font-mono-tabular tracking-[0.4em] text-center border"
                          style={{
                            backgroundColor: 'var(--bg-surface-alt)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-primary)',
                          }}
                        />

                        {itError && (
                          <p
                            className="text-xs flex items-center gap-2 font-medium"
                            style={{ color: 'var(--status-err)' }}
                          >
                            <AlertCircle className="w-4 h-4 shrink-0" />
                            {itError}
                          </p>
                        )}

                        <div className="flex gap-3">
                          <button
                            type="button"
                            onClick={() => setItStep('credentials')}
                            className="h-11 px-4 rounded-xl text-sm font-medium border cursor-pointer"
                            style={{
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            Back
                          </button>
                          <button
                            type="submit"
                            disabled={isLocked || itBusy}
                            className="vr-btn-primary flex-1 h-11 rounded-xl text-sm cursor-pointer disabled:opacity-60"
                          >
                            {itBusy ? 'Verifying...' : 'Verify & enter IT Console'}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Info Modal — Bottom Sheet on Phones, Centered Dialog on Tablet/Desktop */}
      {infoModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/60 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="vr-surface rounded-t-2xl sm:rounded-2xl max-w-lg w-full max-h-[92dvh] overflow-y-auto p-5 sm:p-6 pb-safe space-y-5">
            <div className="sm:hidden w-10 h-1 rounded-full mx-auto -mt-1 mb-1" style={{ backgroundColor: 'var(--border-strong)' }} />
            <div className="flex items-center justify-between">
              <h3
                className="font-display text-lg font-semibold"
                style={{ color: 'var(--text-primary)' }}
              >
                {infoModal === 'security'
                  ? 'Anti-Proxy Security Model'
                  : 'Demo Portal Credentials'}
              </h3>
              <button
                type="button"
                onClick={() => setInfoModal(null)}
                className="h-9 w-9 rounded-lg inline-flex items-center justify-center cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {infoModal === 'security' ? (
              <div
                className="space-y-3 text-sm leading-relaxed"
                style={{ color: 'var(--text-secondary)' }}
              >
                <p>
                  No single factor can mark attendance on its own. Every student
                  check-in verifies live presence, a signed short-lived QR token
                  ({state.policySettings.qrRotationSeconds}s rotation), classroom
                  beacon proximity ({state.policySettings.beaconRadiusMeters}m
                  radius), and a single bound device fingerprint.
                </p>
                <p>
                  Biometrics are stored exclusively as encrypted vector
                  embeddings—never raw photographs. Teacher and IT logins remain
                  completely isolated from student biometric verification.
                </p>
              </div>
            ) : (
              <div className="space-y-3 text-xs font-mono-tabular">
                <div className="vr-surface-alt rounded-xl p-3.5 space-y-1">
                  <div
                    className="font-sans font-semibold text-sm"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    Student Login
                  </div>
                  <div style={{ color: 'var(--text-secondary)' }}>
                    {DEMO_ACCOUNTS.student.email} / {DEMO_ACCOUNTS.student.password}
                  </div>
                </div>
                <div className="vr-surface-alt rounded-xl p-3.5 space-y-1">
                  <div
                    className="font-sans font-semibold text-sm"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    Teacher Login (or 1-click SSO)
                  </div>
                  <div style={{ color: 'var(--text-secondary)' }}>
                    {DEMO_ACCOUNTS.teacher.email} / {DEMO_ACCOUNTS.teacher.password} · server MFA code
                  </div>
                </div>
                <div className="vr-surface-alt rounded-xl p-3.5 space-y-1">
                  <div
                    className="font-sans font-semibold text-sm"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    IT Login (mandatory MFA)
                  </div>
                  <div style={{ color: 'var(--text-secondary)' }}>
                    {DEMO_ACCOUNTS.it.email} · {itSetupRequired ? 'Set password on first sign-in' : 'Configured password + server MFA'}
                  </div>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setInfoModal(null)}
              className="vr-btn-primary w-full h-10 rounded-xl text-sm cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
