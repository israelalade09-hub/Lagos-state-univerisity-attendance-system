import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  GraduationCap,
  KeyRound,
  Lock,
  ShieldCheck,
  Smartphone,
  UserCheck,
  X,
} from 'lucide-react';
import { DEMO_ACCOUNTS } from '../data/seedData';
import { useVeriRoll } from '../context/VeriRollContext';
import { UserRole } from '../types/attendance';
import { ResponsiveDrawer } from './ResponsiveDrawer';
import { TopBar } from './TopBar';

export const LoginGateway: React.FC = () => {
  const {
    state,
    itSetupRequired,
    itUsingEnvOverride,
    setupITAdmin,
    loginStudent,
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
  const [stuId, setStuId] = useState('');
  const [stuPass, setStuPass] = useState('');
  const [simulateNewDevice, setSimulateNewDevice] = useState(false);
  const [stuError, setStuError] = useState('');
  const [stuBusy, setStuBusy] = useState(false);

  // Teacher form state
  const [teaEmail, setTeaEmail] = useState('');
  const [teaPass, setTeaPass] = useState('');
  const [teaStep, setTeaStep] = useState<'credentials' | 'mfa'>('credentials');
  const [teaChallengeId, setTeaChallengeId] = useState('');
  const [teaPreviewCode, setTeaPreviewCode] = useState('');
  const [teaMfa, setTeaMfa] = useState('');
  const [teaError, setTeaError] = useState('');
  const [teaBusy, setTeaBusy] = useState(false);

  // IT form & first-run claim state
  const [itSetupPass, setItSetupPass] = useState('');
  const [itSetupConfirm, setItSetupConfirm] = useState('');
  const [itSetupError, setItSetupError] = useState('');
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

  const openPortal = (role: UserRole) => {
    setSelectedPortal(role);
    setStuError('');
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
  };

  const handleStudentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStuBusy(true);
    setStuError('');
    const res = await loginStudent(stuId, stuPass, simulateNewDevice);
    setStuBusy(false);
    if (!res.ok) setStuError(res.error ?? 'Sign-in failed.');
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
    const res = await setupITAdmin(itSetupPass, itSetupConfirm);
    setItBusy(false);
    if (!res.ok) {
      setItSetupError(res.error ?? 'Unable to set IT password.');
      return;
    }
    setItEmail(DEMO_ACCOUNTS.it.email);
    setItPass(itSetupPass);
    setItSetupPass('');
    setItSetupConfirm('');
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
                        University email or student ID
                      </label>
                      <input
                        id="stu-id"
                        type="text"
                        value={stuId}
                        onChange={(e) => setStuId(e.target.value)}
                        placeholder="maya.lin@university.edu or STU-20418"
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
                      <input
                        id="stu-pass"
                        type="password"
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

                    {/* Device Fingerprint Simulation Toggle */}
                    <label
                      className="flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer"
                      style={{
                        backgroundColor: 'var(--bg-surface-alt)',
                        borderColor: simulateNewDevice
                          ? 'var(--status-warn)'
                          : 'var(--border-subtle)',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={simulateNewDevice}
                        onChange={(e) => setSimulateNewDevice(e.target.checked)}
                        className="mt-0.5 accent-[#facc15]"
                      />
                      <div className="text-xs leading-relaxed">
                        <span
                          className="font-semibold block"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          Simulate sign-in from an unrecognized phone
                        </span>
                        <span style={{ color: 'var(--text-muted)' }}>
                          {simulateNewDevice
                            ? 'Triggers the Device Re-Bind flow immediately after sign-in.'
                            : 'Hardware hash sha256:8f4c...d19a matches your bound device.'}
                        </span>
                      </div>
                    </label>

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
                      disabled={stuBusy}
                      className="vr-btn-primary w-full h-12 rounded-xl text-sm cursor-pointer inline-flex items-center justify-center gap-2 disabled:opacity-60"
                    >
                      <UserCheck className="w-4 h-4" />
                      {stuBusy ? 'Verifying...' : 'Sign in as Student'}
                    </button>

                    <p
                      className="text-xs font-mono-tabular"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Demo: {DEMO_ACCOUNTS.student.email} · {DEMO_ACCOUNTS.student.universityId}
                    </p>
                  </form>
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
                            <input
                              id="tea-pass"
                              type="password"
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
                      <form onSubmit={handleITSetup} className="space-y-5">
                        <div className="space-y-1.5">
                          <h2
                            className="font-display text-lg font-semibold"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            Set initial IT admin password
                          </h2>
                          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                            First-time setup for <span className="font-mono-tabular">{DEMO_ACCOUNTS.it.email}</span>.
                            This password is hashed with scrypt and locks setup once saved. For deployed environments, you can also set <span className="font-mono-tabular">IT_ADMIN_PASSWORD</span> in Settings → Secrets.
                          </p>
                        </div>

                        <div className="space-y-1.5">
                          <label htmlFor="it-setup-pass" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                            New IT password (min 8 characters)
                          </label>
                          <input
                            id="it-setup-pass"
                            type="password"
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
                          <input
                            id="it-setup-confirm"
                            type="password"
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
                          {itBusy ? 'Saving...' : 'Save IT admin password'}
                        </button>
                      </form>
                    ) : itStep === 'credentials' ? (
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
                          <input
                            id="it-pass"
                            type="password"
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
                          Staff account: {DEMO_ACCOUNTS.it.email} · {itUsingEnvOverride ? 'Managed via secret' : 'Claimed scrypt hash'}
                        </p>
                      </form>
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
