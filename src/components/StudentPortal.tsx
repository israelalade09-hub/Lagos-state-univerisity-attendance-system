import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  Check,
  History,
  Info,
  MapPin,
  QrCode,
  Radio,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { api, makeEmbeddingVector, STUDENT_SEED_BY_ID } from '../lib/api';
import { useVeriRoll } from '../context/VeriRollContext';
import { AttendanceStatus } from '../types/attendance';
import { TopBar } from './TopBar';
import { WebcamPreview } from './WebcamPreview';
import { StatusStamp, VerificationDotBoard } from './StatusStamp';
import type { CheckStepState, StampTone } from './StatusStamp';
import { CampusLocationMap } from './CampusLocationMap';

type StudentTab = 'checkin' | 'enroll' | 'rebind' | 'history';

const SIMILARITY_THRESHOLD = 0.85;

function statusStampProps(status: AttendanceStatus): { tone: StampTone; label: string; glyph: string } {
  switch (status) {
    case 'present':
      return { tone: 'verified', label: 'Present', glyph: '●' };
    case 'manual_override':
      return { tone: 'gold', label: 'Override', glyph: '◆' };
    case 'manual_verification':
      return { tone: 'verified', label: 'Manual', glyph: '●' };
    case 'flagged':
      return { tone: 'amber', label: 'Flagged', glyph: '▲' };
    default:
      return { tone: 'alert', label: 'Absent', glyph: '✕' };
  }
}

export const StudentPortal: React.FC = () => {
  const {
    state,
    qrToken,
    canReturnToIT,
    exitITSupportView,
    pushToast,
    refreshBootstrap,
    clearPendingRebindRedirect,
    requestManualVerification,
    respondToReverify,
    submitEnrollment,
    requestDataDeletion,
  } = useVeriRoll();

  const currentUser = useMemo(
    () =>
      state.users.find((u) => u.id === state.authSession?.userId) ??
      state.users.find((u) => u.role === 'student')!,
    [state.users, state.authSession?.userId]
  );

  const showDeviceRebindTab = Boolean(
    state.pendingRebindRedirect ||
      state.authSession?.deviceMatchStatus === 'unrecognized'
  );

  const [tab, setTab] = useState<StudentTab>(() =>
    showDeviceRebindTab ? 'rebind' : 'checkin'
  );
  const [nowTick, setNowTick] = useState<number>(Date.now());

  // 4-step Check-In state
  const [checkInStarted, setCheckInStarted] = useState(false);
  const [flowId, setFlowId] = useState<string | null>(null);
  const [stepIndex, setStepIndex] = useState<number>(1);
  const [faceDone, setFaceDone] = useState(false);
  const [faceScore, setFaceScore] = useState<number | null>(null);
  const [faceFailedOnce, setFaceFailedOnce] = useState(false);
  const [qrDone, setQrDone] = useState(false);
  const [scannedTokenId, setScannedTokenId] = useState<string | null>(null);
  const [qrScanError, setQrScanError] = useState('');
  const [manualQrInput, setManualQrInput] = useState('');
  const [locDone, setLocDone] = useState(false);
  const [deviceDone, setDeviceDone] = useState(false);
  const [deviceMismatchBlocked, setDeviceMismatchBlocked] = useState(false);
  const [manualNote, setManualNote] = useState('');
  const [showManualSheet, setShowManualSheet] = useState(false);
  const [busyStep, setBusyStep] = useState(false);
  const [isDegradedFlow, setIsDegradedFlow] = useState(false);

  // Enrollment state
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [enrollDeviceLabel, setEnrollDeviceLabel] = useState('iPhone 15 Pro (iOS 18)');
  const [capturingEnroll, setCapturingEnroll] = useState(false);

  // Device Re-Bind state
  const [rebindNewLabel, setRebindNewLabel] = useState('Pixel 9 Pro (Android 15)');
  const [rebindOtpChallengeId, setRebindOtpChallengeId] = useState<string | null>(null);
  const [rebindOtpPreview, setRebindOtpPreview] = useState('');
  const [rebindOtpInput, setRebindOtpInput] = useState('');
  const [rebindOtpSent, setRebindOtpSent] = useState(false);
  const [rebindFaceFails, setRebindFaceFails] = useState(0);
  const [rebindFaceMatched, setRebindFaceMatched] = useState(false);
  const [rebindBusy, setRebindBusy] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (state.pendingRebindRedirect) {
      setTab('rebind');
      clearPendingRebindRedirect();
    }
  }, [state.pendingRebindRedirect, clearPendingRebindRedirect]);

  useEffect(() => {
    if (!showDeviceRebindTab && tab === 'rebind') {
      setTab('checkin');
    }
  }, [showDeviceRebindTab, tab]);

  if (!currentUser) {
    return null;
  }

  const mySessions = useMemo(
    () =>
      state.sessions.filter((s) =>
        s.enrolledStudentIds.includes(currentUser.id)
      ),
    [state.sessions, currentUser.id]
  );

  const liveSession = useMemo(
    () => mySessions.find((s) => s.status === 'live') ?? null,
    [mySessions]
  );

  const campusVenues = useMemo(
    () =>
      mySessions
        .filter(
          (s) =>
            (s.status === 'live' || s.status === 'scheduled') &&
            typeof s.beaconLat === 'number' &&
            typeof s.beaconLng === 'number'
        )
        .map((s) => ({
          id: s.id,
          courseCode: s.courseCode,
          title: s.title,
          room: s.room,
          status: s.status,
          lat: s.beaconLat as number,
          lng: s.beaconLng as number,
        })),
    [mySessions]
  );

  const cancelledSessionNotice = useMemo(
    () =>
      mySessions.find(
        (s) => s.status === 'cancelled' || s.status === 'cancelled_midway'
      ) ?? null,
    [mySessions]
  );

  const myLiveRecord = useMemo(
    () =>
      liveSession
        ? state.attendance.find(
            (a) => a.sessionId === liveSession.id && a.userId === currentUser.id
          ) ?? null
        : null,
    [liveSession, state.attendance, currentUser.id]
  );

  const degradedMode = state.policySettings.gracefulDegradationQrLocationOnly;
  const isEnrolled = currentUser.embeddingStatus === 'active';
  const myRebindRequests = state.rebindRequests.filter(
    (r) => r.userId === currentUser.id
  );
  const activeReverify =
    state.reverifyPrompt &&
    state.reverifyPrompt.targetUserId === currentUser.id &&
    state.reverifyPrompt.status === 'active'
      ? state.reverifyPrompt
      : null;

  const reverifySecondsLeft = activeReverify
    ? Math.max(0, Math.ceil((activeReverify.expiresAt - nowTick) / 1000))
    : 0;

  // Compute attendance history rows (cancelled occurrences excluded from denominator)
  const historyRows = useMemo(() => {
    return mySessions.map((ses) => {
      const rec = state.attendance.find(
        (a) => a.sessionId === ses.id && a.userId === currentUser.id
      );
      return { session: ses, record: rec };
    });
  }, [mySessions, state.attendance, currentUser.id]);

  const countedSessions = historyRows.filter(
    (r) => r.session.status === 'completed' || r.session.status === 'live'
  );
  const presentCount = countedSessions.filter(
    (r) =>
      r.record &&
      (r.record.status === 'present' ||
        r.record.status === 'manual_override' ||
        r.record.status === 'manual_verification')
  ).length;

  const resetFlow = () => {
    setCheckInStarted(false);
    setFlowId(null);
    setStepIndex(1);
    setFaceDone(false);
    setFaceScore(null);
    setFaceFailedOnce(false);
    setQrDone(false);
    setScannedTokenId(null);
    setQrScanError('');
    setManualQrInput('');
    setLocDone(false);
    setDeviceDone(false);
    setDeviceMismatchBlocked(false);
    setIsDegradedFlow(false);
  };

  const handleStartCheckIn = async () => {
    if (!liveSession) return;
    setBusyStep(true);
    try {
      const challenge = await api.startCheckInChallenge(liveSession.id);
      setFlowId(challenge.flowId);
      setIsDegradedFlow(challenge.degradedMode);
      setCheckInStarted(true);
      setStepIndex(challenge.degradedMode ? 2 : 1);
      setFaceDone(challenge.degradedMode);
      setFaceScore(null);
      setFaceFailedOnce(false);
      setQrDone(false);
      setScannedTokenId(null);
      setQrScanError('');
      setLocDone(false);
      setDeviceDone(false);
      setDeviceMismatchBlocked(false);
    } catch (err) {
      pushToast(
        'Cannot start check-in',
        err instanceof Error ? err.message : undefined,
        'err'
      );
    } finally {
      setBusyStep(false);
    }
  };

  const runFaceCheck = async (simulateFail = false) => {
    if (!flowId) return;
    setBusyStep(true);
    try {
      const seed = STUDENT_SEED_BY_ID[currentUser.id] ?? 11;
      const embedding = simulateFail ? undefined : makeEmbeddingVector(seed);
      const res = await api.verifyCheckInFace(flowId, embedding, simulateFail);
      setFaceScore(res.faceScore);
      setFaceDone(true);
      setFaceFailedOnce(false);
      setStepIndex(2);
    } catch (err) {
      setFaceFailedOnce(true);
      pushToast(
        'Face liveness below threshold',
        err instanceof Error ? err.message : `Minimum cosine ${SIMILARITY_THRESHOLD.toFixed(2)} required.`,
        'warn'
      );
    } finally {
      setBusyStep(false);
    }
  };

  const runQRScan = async (simulateReplay = false) => {
    if (!flowId) return;
    setQrScanError('');
    setBusyStep(true);
    try {
      const opts = manualQrInput.trim()
        ? { qrPayload: manualQrInput.trim(), simulateReplay }
        : { useActiveProjectorToken: true, simulateReplay };
      const res = await api.verifyCheckInQR(flowId, opts);
      setScannedTokenId(res.qrTokenId);
      setQrDone(true);
      setStepIndex(3);
    } catch (err) {
      setQrScanError(
        err instanceof Error ? err.message : 'Expired or replayed QR token rejected.'
      );
      pushToast('QR token rejected', 'Single-use or expiration check failed.', 'err');
    } finally {
      setBusyStep(false);
    }
  };

  const runLocationCheck = async () => {
    if (!flowId || !liveSession) return;
    setBusyStep(true);
    try {
      await api.verifyCheckInLocation(flowId, liveSession.beaconUuid);
      setLocDone(true);
      setStepIndex(4);
    } catch (err) {
      pushToast(
        'Location check failed',
        err instanceof Error ? err.message : 'Ensure you are inside the lecture hall.',
        'err'
      );
    } finally {
      setBusyStep(false);
    }
  };

  const runDeviceFinalize = async (simulateMismatch = false) => {
    if (!flowId) return;
    setBusyStep(true);
    try {
      await api.finalizeCheckIn(
        flowId,
        `veriroll-bound-${currentUser.id}`,
        simulateMismatch
      );
      setDeviceDone(true);
      setDeviceMismatchBlocked(false);
      await refreshBootstrap();
      pushToast(
        'Attendance pass stamped',
        `Recorded in ${liveSession?.courseCode ?? 'lecture'}.`,
        'ok'
      );
    } catch (err) {
      if (simulateMismatch) {
        setDeviceMismatchBlocked(true);
      }
      await refreshBootstrap();
      pushToast(
        'Device mismatch flagged',
        err instanceof Error ? err.message : 'Hardware binding mismatch.',
        'err'
      );
    } finally {
      setBusyStep(false);
    }
  };

  const handleManualRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!liveSession) return;
    await requestManualVerification(
      liveSession.id,
      manualNote || 'Student submitted fallback manual verification.'
    );
    setShowManualSheet(false);
    setManualNote('');
  };

  const handleCompleteEnrollment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!consentAccepted) return;
    setCapturingEnroll(true);
    await submitEnrollment(enrollDeviceLabel);
    setCapturingEnroll(false);
  };

  const handleSendRebindOTP = async () => {
    setRebindBusy(true);
    try {
      const res = await api.requestRebindOTP();
      setRebindOtpChallengeId(res.challengeId);
      setRebindOtpPreview(res.previewCode);
      setRebindOtpSent(true);
      pushToast('One-time code sent', `Dispatched to ${res.email}.`, 'ok');
    } catch (err) {
      pushToast('Unable to send OTP', err instanceof Error ? err.message : undefined, 'err');
    } finally {
      setRebindBusy(false);
    }
  };

  const handleRebindSubmit = async (method: 'face_plus_otp' | 'admin_manual') => {
    setRebindBusy(true);
    try {
      const res = await api.submitRebindRequest({
        newDeviceLabel: rebindNewLabel,
        deviceFingerprint: `veriroll-bound-${currentUser.id}`,
        method,
        failedFaceAttempts: rebindFaceFails,
        challengeId: rebindOtpChallengeId ?? undefined,
        otpCode: rebindOtpInput.trim() || undefined,
      });
      await refreshBootstrap();
      pushToast(
        res.approved ? 'Device binding transferred' : 'Submitted to IT queue',
        res.approved
          ? `${rebindNewLabel} verified with face and email OTP.`
          : 'IT Administrator review ticket created.',
        res.approved ? 'ok' : 'neutral'
      );
      if (res.approved) {
        setTab('checkin');
      }
    } catch (err) {
      pushToast('Re-bind request error', err instanceof Error ? err.message : undefined, 'err');
    } finally {
      setRebindBusy(false);
    }
  };

  // Compute live 4-factor verification dot board states
  const fourFactorBoard = useMemo(() => {
    const faceState: CheckStepState = isDegradedFlow || degradedMode
      ? 'skipped'
      : myLiveRecord
      ? myLiveRecord.faceMatchScore !== null
        ? 'done'
        : 'skipped'
      : faceDone
      ? 'done'
      : faceFailedOnce
      ? 'flagged'
      : checkInStarted && stepIndex === 1
      ? 'active'
      : 'idle';

    const qrState: CheckStepState = myLiveRecord
      ? myLiveRecord.qrTokenId
        ? 'done'
        : 'idle'
      : qrDone
      ? 'done'
      : checkInStarted && stepIndex === 2
      ? 'active'
      : 'idle';

    const locState: CheckStepState = myLiveRecord
      ? myLiveRecord.locationVerified
        ? 'done'
        : 'flagged'
      : locDone
      ? 'done'
      : checkInStarted && stepIndex === 3
      ? 'active'
      : 'idle';

    const devState: CheckStepState = myLiveRecord
      ? myLiveRecord.deviceVerified
        ? 'done'
        : 'flagged'
      : deviceDone
      ? 'done'
      : deviceMismatchBlocked
      ? 'flagged'
      : checkInStarted && stepIndex === 4
      ? 'active'
      : 'idle';

    return [
      { key: 'face' as const, label: 'face', state: faceState },
      { key: 'qr' as const, label: 'QR', state: qrState },
      { key: 'location' as const, label: 'location', state: locState },
      { key: 'device' as const, label: 'device', state: devState },
    ];
  }, [
    isDegradedFlow,
    degradedMode,
    myLiveRecord,
    faceDone,
    faceFailedOnce,
    qrDone,
    locDone,
    deviceDone,
    deviceMismatchBlocked,
    checkInStarted,
    stepIndex,
  ]);

  const navItems: Array<{ id: StudentTab; label: string; icon: React.ReactNode }> = [
    { id: 'checkin', label: 'Check in', icon: <UserCheck className="w-4 h-4" /> },
    { id: 'enroll', label: 'Enrollment', icon: <Camera className="w-4 h-4" /> },
    ...(showDeviceRebindTab
      ? [{ id: 'rebind' as const, label: 'Device re-bind', icon: <Smartphone className="w-4 h-4" /> }]
      : []),
    { id: 'history', label: 'History', icon: <History className="w-4 h-4" /> },
  ];

  return (
    <div
      className="min-h-screen pb-safe-nav"
      style={{ backgroundColor: 'var(--bg-canvas)' }}
    >
      <TopBar
        showMenuBelow="md"
        centerLinks={navItems.map((n) => ({
          label: n.label,
          active: tab === n.id,
          onClick: () => setTab(n.id),
        }))}
        contextLabel={`${currentUser.name} — ${currentUser.universityId}`}
      />

      {canReturnToIT && (
        <div
          className="border-b px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--foil-gold)',
            borderLeftWidth: '4px',
            borderLeftColor: 'var(--foil-gold)',
          }}
        >
          <p className="text-xs sm:text-sm" style={{ color: 'var(--text-primary)' }}>
            IT Support view active for <strong>{currentUser.name}</strong>{' '}
            <span className="font-mono-tabular">({currentUser.universityId})</span>
          </p>
          <button
            type="button"
            onClick={() => void exitITSupportView()}
            className="px-3 py-1.5 vr-btn-primary text-xs inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Return to IT console
          </button>
        </div>
      )}

      {/* Random Mid-Session Re-Verification Modal */}
      {activeReverify && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="vr-surface max-w-md w-full p-6 space-y-4"
            style={{ borderColor: 'var(--foil-gold)', borderWidth: '2px' }}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <StatusStamp tone="gold" label="Active re-check" framed />
                <h2
                  className="font-display text-lg font-bold mt-2"
                  style={{ color: 'var(--text-primary)' }}
                >
                  Confirm mid-lecture presence
                </h2>
              </div>
              <span
                className="font-mono-tabular text-lg font-bold px-2.5 py-1 border"
                style={{
                  borderColor: 'var(--foil-gold)',
                  color: 'var(--accent-text)',
                }}
              >
                {reverifySecondsLeft}s
              </span>
            </div>

            <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {activeReverify.triggeredBy} requested a mid-session confirmation for{' '}
              <strong style={{ color: 'var(--text-primary)' }}>{activeReverify.courseCode}</strong>{' '}
              in {activeReverify.room}. If it expires, IT will flag the record for review rather than auto-marking absent.
            </p>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => void respondToReverify(true)}
                className="flex-1 py-2.5 px-4 text-sm vr-btn-verify cursor-pointer"
              >
                Confirm I am in room
              </button>
              <button
                type="button"
                onClick={() => void respondToReverify(false)}
                className="py-2.5 px-4 text-sm border vr-control cursor-pointer"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                Flag for teacher review
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Verified Pass Container */}
      <main className="max-w-4xl mx-auto px-4 sm:px-6 pt-5 sm:pt-7 space-y-5 text-left">
        {/* Clean Header Strip (no eyebrow label!) */}
        <div
          className="flex flex-wrap items-end justify-between gap-3 pb-4 border-b"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div>
            <h1
              className="font-display text-2xl sm:text-3xl font-bold tracking-tight"
              style={{ color: 'var(--text-primary)' }}
            >
              {tab === 'checkin'
                ? 'Lecture check-in pass'
                : tab === 'enroll'
                ? 'Biometric and device enrollment'
                : tab === 'rebind'
                ? 'Device re-binding request'
                : `Attendance history — ${currentUser.universityId}`}
            </h1>
            <p className="text-sm mt-1 flex flex-wrap items-center gap-x-3 gap-y-1" style={{ color: 'var(--text-secondary)' }}>
              <span>{currentUser.name}</span>
              <span>{currentUser.department}</span>
              {currentUser.level && <span>{currentUser.level}</span>}
              <span className="font-mono-tabular">{currentUser.universityId}</span>
            </p>
          </div>

          <StatusStamp
            tone={isEnrolled ? 'verified' : 'amber'}
            label={isEnrolled ? 'Enrolled' : 'Pending face'}
            framed
          />
        </div>

        {/* Distinct Urgent Degraded-Mode Banner (matches PDF spec: flag-amber hairline + stamp icon) */}
        {degradedMode && (
          <div
            role="status"
            className="vr-surface p-4 flex items-start justify-between gap-4"
            style={{
              borderColor: 'var(--status-warn-border)',
              borderLeftWidth: '4px',
              borderLeftColor: 'var(--status-warn-border)',
              backgroundColor: 'var(--status-warn-soft)',
            }}
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <StatusStamp tone="amber" label="Simplified check-in mode active" />
              </div>
              <p className="text-xs sm:text-sm" style={{ color: 'var(--text-primary)' }}>
                IT enabled QR + location verification while face-match services recover.
              </p>
            </div>
          </div>
        )}

        {/* TAB 1: CHECK IN */}
        {tab === 'checkin' && (
          <div className="space-y-5">
            {state.authSession?.deviceMatchStatus === 'unrecognized' && (
              <div
                className="vr-surface p-4 flex flex-wrap items-center justify-between gap-3"
                style={{
                  borderColor: 'var(--status-warn-border)',
                  borderLeftWidth: '4px',
                  borderLeftColor: 'var(--status-warn-border)',
                }}
              >
                <div className="space-y-0.5">
                  <StatusStamp tone="amber" label="New phone detected" />
                  <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                    Complete device re-binding to unlock full attendance check-in on this handset.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('rebind')}
                  className="px-3.5 py-2 text-xs font-semibold vr-btn-primary cursor-pointer"
                >
                  Open device re-bind
                </button>
              </div>
            )}

            {liveSession ? (
              <div className="vr-surface p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span
                        className="font-mono-tabular text-xs font-semibold px-2 py-0.5 border"
                        style={{
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {liveSession.courseCode}
                      </span>
                      <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {liveSession.section}
                      </span>
                    </div>
                    <h2
                      className="font-display text-xl sm:text-2xl font-bold mt-2"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {liveSession.title}
                    </h2>
                    <p
                      className="text-xs sm:text-sm mt-1 flex flex-wrap items-center gap-x-3 gap-y-1"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <span>{liveSession.room}</span>
                      <span>{liveSession.teacherName}</span>
                    </p>
                  </div>

                  <StatusStamp
                    tone={myLiveRecord ? 'verified' : 'gold'}
                    label={myLiveRecord ? 'Verified' : 'Check-in open'}
                    framed
                  />
                </div>

                {/* Live 4-Step Verification Board */}
                <VerificationDotBoard checks={fourFactorBoard} />

                {myLiveRecord ? (
                  <div
                    className="p-4 sm:p-5 border space-y-4"
                    style={{
                      backgroundColor: 'var(--bg-surface-alt)',
                      borderColor:
                        myLiveRecord.status === 'flagged'
                          ? 'var(--status-warn-border)'
                          : 'var(--status-ok-border)',
                      borderLeftWidth: '4px',
                      borderLeftColor:
                        myLiveRecord.status === 'flagged'
                          ? 'var(--status-warn-border)'
                          : 'var(--status-ok-border)',
                    }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                          {myLiveRecord.status === 'flagged'
                            ? 'Check-in flagged for verification review'
                            : 'Verified attendance pass stamped'}
                        </p>
                        <p className="font-mono-tabular text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                          Receipt {myLiveRecord.id} at {new Date(myLiveRecord.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </p>
                      </div>
                      <StatusStamp
                        {...statusStampProps(myLiveRecord.status)}
                        framed
                      />
                    </div>

                    <div
                      className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t text-xs"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <div>
                        <p style={{ color: 'var(--text-muted)' }}>Face similarity</p>
                        <p className="font-mono-tabular font-semibold mt-0.5" style={{ color: 'var(--text-primary)' }}>
                          {myLiveRecord.faceMatchScore !== null
                            ? myLiveRecord.faceMatchScore.toFixed(2)
                            : 'Exempt / Bypassed'}
                        </p>
                      </div>
                      <div>
                        <p style={{ color: 'var(--text-muted)' }}>QR token</p>
                        <p className="font-mono-tabular font-semibold mt-0.5" style={{ color: 'var(--text-primary)' }}>
                          {myLiveRecord.qrTokenId ?? 'Manual'}
                        </p>
                      </div>
                      <div>
                        <p style={{ color: 'var(--text-muted)' }}>Campus location</p>
                        <p className="font-semibold mt-0.5" style={{ color: myLiveRecord.locationVerified ? 'var(--status-ok)' : 'var(--status-warn)' }}>
                          {myLiveRecord.locationVerified ? 'Verified' : 'Unverified'}
                        </p>
                      </div>
                      <div>
                        <p style={{ color: 'var(--text-muted)' }}>Bound device</p>
                        <p className="font-semibold mt-0.5" style={{ color: myLiveRecord.deviceVerified ? 'var(--status-ok)' : 'var(--status-err)' }}>
                          {myLiveRecord.deviceVerified ? 'Matched' : 'Mismatch'}
                        </p>
                      </div>
                    </div>
                  </div>
                ) : !isEnrolled && !degradedMode ? (
                  <div
                    className="p-4 border space-y-3"
                    style={{
                      backgroundColor: 'var(--bg-surface-alt)',
                      borderColor: 'var(--status-warn-border)',
                      borderLeftWidth: '4px',
                      borderLeftColor: 'var(--status-warn-border)',
                    }}
                  >
                    <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                      Biometric enrollment required before check-in
                    </p>
                    <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                      Enroll your on-device vector and bind this handset once to check into {liveSession.courseCode}.
                    </p>
                    <button
                      type="button"
                      onClick={() => setTab('enroll')}
                      className="px-4 py-2 text-xs vr-btn-primary cursor-pointer"
                    >
                      Enroll face and device
                    </button>
                  </div>
                ) : !checkInStarted ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <button
                      type="button"
                      onClick={handleStartCheckIn}
                      disabled={busyStep}
                      className="px-5 py-2.5 text-sm vr-btn-verify inline-flex items-center gap-2 cursor-pointer"
                    >
                      {busyStep ? 'Starting check-in' : 'Begin verification pass'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowManualSheet((v) => !v)}
                      className="px-3.5 py-2 text-xs border vr-control cursor-pointer"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      Request manual verification
                    </button>
                  </div>
                ) : (
                  /* Active Check-In Steps */
                  <div
                    className="border p-4 sm:p-5 space-y-4"
                    style={{
                      borderColor: 'var(--foil-gold)',
                      backgroundColor: 'var(--bg-surface-alt)',
                    }}
                  >
                    {/* Step 1: Face Match */}
                    {stepIndex === 1 && !isDegradedFlow && (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="font-display text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                            Face liveness and embedding check
                          </h3>
                          <StatusStamp tone="gold" label="Verifying" />
                        </div>

                        <WebcamPreview
                          promptText="Look straight ahead and blink once"
                          verified={faceDone}
                          failed={faceFailedOnce}
                          active={tab === 'checkin' && stepIndex === 1}
                        />

                        {faceFailedOnce && (
                          <div
                            className="p-3 border text-xs flex items-start gap-2"
                            style={{
                              backgroundColor: 'var(--status-warn-soft)',
                              borderColor: 'var(--status-warn-border)',
                              color: 'var(--status-warn)',
                            }}
                          >
                            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                            <span>
                              Face score fell below {SIMILARITY_THRESHOLD.toFixed(2)}. Adjust lighting and retry, or request teacher manual check-in.
                            </span>
                          </div>
                        )}

                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={busyStep}
                            onClick={() => void runFaceCheck(false)}
                            className="px-4 py-2.5 text-sm vr-btn-verify cursor-pointer"
                          >
                            {busyStep ? 'Matching vector' : 'Verify face vector'}
                          </button>
                          <button
                            type="button"
                            disabled={busyStep}
                            onClick={() => void runFaceCheck(true)}
                            className="px-3.5 py-2.5 text-xs border vr-control cursor-pointer"
                            style={{
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            Simulate poor lighting
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowManualSheet(true)}
                            className="px-3.5 py-2.5 text-xs border vr-control cursor-pointer"
                            style={{
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            Manual verification
                          </button>
                          <button
                            type="button"
                            onClick={resetFlow}
                            className="px-3 py-2.5 text-xs underline cursor-pointer"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Step 2: Rotating QR Scan */}
                    {stepIndex === 2 && (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="font-display text-base font-bold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                            <QrCode className="w-4 h-4" />
                            Scan classroom rotating QR
                          </h3>
                          <StatusStamp tone="gold" label="15s window" />
                        </div>

                        {faceScore !== null && (
                          <p className="text-xs" style={{ color: 'var(--status-ok)' }}>
                            Face embedding matched ({faceScore.toFixed(2)} cosine similarity).
                          </p>
                        )}

                        <div className="space-y-2">
                          <label
                            htmlFor="qr-manual-payload"
                            className="block text-xs font-medium"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            Optional signed QR payload override
                          </label>
                          <input
                            id="qr-manual-payload"
                            type="text"
                            value={manualQrInput}
                            onChange={(e) => setManualQrInput(e.target.value)}
                            placeholder={qrToken?.payload || 'Use active classroom projector QR'}
                            className="w-full px-3 py-2 font-mono-tabular text-xs border vr-control"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-primary)',
                            }}
                          />
                        </div>

                        {qrScanError && (
                          <p className="text-xs" style={{ color: 'var(--status-err)' }}>
                            {qrScanError}
                          </p>
                        )}

                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={busyStep}
                            onClick={() => void runQRScan(false)}
                            className="px-4 py-2.5 text-sm vr-btn-verify cursor-pointer"
                          >
                            {busyStep ? 'Validating HMAC' : 'Scan live projector QR'}
                          </button>
                          <button
                            type="button"
                            disabled={busyStep}
                            onClick={() => void runQRScan(true)}
                            className="px-3.5 py-2.5 text-xs border vr-control cursor-pointer"
                            style={{
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            Simulate replay attempt
                          </button>
                          <button
                            type="button"
                            onClick={resetFlow}
                            className="px-3 py-2.5 text-xs underline cursor-pointer"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Step 3: Campus & Room Location */}
                    {stepIndex === 3 && (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="font-display text-base font-bold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                            <Radio className="w-4 h-4" />
                            Verify hall proximity in {liveSession.room}
                          </h3>
                          <StatusStamp tone="gold" label="Proximity" />
                        </div>

                        <div
                          className="p-3 border text-xs grid grid-cols-1 sm:grid-cols-2 gap-3"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          <div>
                            <p style={{ color: 'var(--text-muted)' }}>QR token claimed</p>
                            <p className="font-mono-tabular font-semibold mt-0.5" style={{ color: 'var(--text-primary)' }}>
                              {scannedTokenId}
                            </p>
                          </div>
                          <div>
                            <p style={{ color: 'var(--text-muted)' }}>Classroom beacon</p>
                            <p className="font-mono-tabular font-semibold mt-0.5" style={{ color: 'var(--text-primary)' }}>
                              {liveSession.beaconUuid}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={busyStep}
                            onClick={() => void runLocationCheck()}
                            className="px-4 py-2.5 text-sm vr-btn-verify cursor-pointer inline-flex items-center gap-1.5"
                          >
                            <MapPin className="w-4 h-4" />
                            {busyStep ? 'Checking signal' : 'Confirm hall location'}
                          </button>
                          <button
                            type="button"
                            onClick={resetFlow}
                            className="px-3 py-2.5 text-xs underline cursor-pointer"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Step 4: Bound Device Check */}
                    {stepIndex === 4 && (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="font-display text-base font-bold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                            <Smartphone className="w-4 h-4" />
                            Confirm bound student device
                          </h3>
                          <StatusStamp
                            tone={deviceMismatchBlocked ? 'alert' : 'gold'}
                            label={deviceMismatchBlocked ? 'Blocked' : 'Final step'}
                          />
                        </div>

                        <div
                          className="p-3 border text-xs grid grid-cols-1 sm:grid-cols-2 gap-3"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          <div>
                            <p style={{ color: 'var(--text-muted)' }}>Registered device</p>
                            <p className="font-semibold mt-0.5" style={{ color: 'var(--text-primary)' }}>
                              {currentUser.deviceLabel ?? 'Current browser session'}
                            </p>
                          </div>
                          <div>
                            <p style={{ color: 'var(--text-muted)' }}>Fingerprint</p>
                            <p className="font-mono-tabular mt-0.5" style={{ color: 'var(--text-primary)' }}>
                              {currentUser.boundDeviceFingerprint ?? 'Auto-bind on check-in'}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={busyStep}
                            onClick={() => void runDeviceFinalize(false)}
                            className="px-4 py-2.5 text-sm vr-btn-verify cursor-pointer"
                          >
                            {busyStep ? 'Stamping pass' : 'Stamp verified attendance'}
                          </button>
                          <button
                            type="button"
                            disabled={busyStep}
                            onClick={() => void runDeviceFinalize(true)}
                            className="px-3.5 py-2.5 text-xs border vr-control cursor-pointer"
                            style={{
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            Simulate unrecognized phone
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {showManualSheet && !myLiveRecord && (
                  <form
                    onSubmit={handleManualRequest}
                    className="p-4 border space-y-3"
                    style={{
                      backgroundColor: 'var(--bg-surface-alt)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                      Submit fallback manual verification to lecturer
                    </p>
                    <input
                      type="text"
                      value={manualNote}
                      onChange={(e) => setManualNote(e.target.value)}
                      placeholder="Seat row or reason (for example, Row 3 front camera broken)"
                      className="w-full px-3 py-2 text-xs border vr-control"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        className="px-3.5 py-2 text-xs vr-btn-primary cursor-pointer"
                      >
                        Send to lecturer
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowManualSheet(false)}
                        className="px-3 py-2 text-xs border vr-control cursor-pointer"
                        style={{
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        Close
                      </button>
                    </div>
                  </form>
                )}
              </div>
            ) : cancelledSessionNotice ? (
              <div
                className="vr-surface p-5 space-y-2"
                style={{
                  borderColor: 'var(--status-warn-border)',
                  borderLeftWidth: '4px',
                  borderLeftColor: 'var(--status-warn-border)',
                }}
              >
                <StatusStamp tone="neutral" label="Cancelled — excluded from your record" glyph="–" />
                <h2 className="font-display text-lg font-bold pt-1" style={{ color: 'var(--text-primary)' }}>
                  {cancelledSessionNotice.courseCode} — {cancelledSessionNotice.title}
                </h2>
                <p className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
                  {cancelledSessionNotice.cancellationReason || 'This lecture occurrence was cancelled by the instructor.'}
                </p>
              </div>
            ) : (
              <div className="vr-surface p-5">
                <StatusStamp tone="neutral" label="Idle" />
                <p className="text-sm mt-2" style={{ color: 'var(--text-secondary)' }}>
                  No live lecture check-in is open right now.
                </p>
              </div>
            )}

            {/* Lagos State University Interactive Campus Map */}
            <CampusLocationMap
              venues={campusVenues}
              focusedVenueId={liveSession?.id ?? null}
              heightClass="h-[240px] sm:h-[260px]"
              title="Lagos State University lecture halls"
            />
          </div>
        )}

        {/* TAB 2: ENROLLMENT */}
        {tab === 'enroll' && (
          <div className="space-y-5">
            <div className="vr-surface p-5 sm:p-6 space-y-5">
              <div
                className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div>
                  <h2 className="font-display text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                    Biometric vector status
                  </h2>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    Only encrypted 16-dimensional embeddings are stored; raw camera images never leave your device.
                  </p>
                </div>
                <StatusStamp
                  tone={isEnrolled ? 'verified' : 'amber'}
                  label={isEnrolled ? 'Active vector' : 'Not enrolled'}
                  framed
                />
              </div>

              {isEnrolled ? (
                <div className="space-y-4">
                  <div
                    className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-4 border text-xs"
                    style={{
                      backgroundColor: 'var(--bg-surface-alt)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div>
                      <p style={{ color: 'var(--text-muted)' }}>Consent record</p>
                      <p className="font-mono-tabular font-semibold mt-0.5" style={{ color: 'var(--text-primary)' }}>
                        {currentUser.consentRecordId ?? '—'}
                      </p>
                    </div>
                    <div>
                      <p style={{ color: 'var(--text-muted)' }}>Bound phone</p>
                      <p className="font-semibold mt-0.5" style={{ color: 'var(--text-primary)' }}>
                        {currentUser.deviceLabel ?? 'Registered handset'}
                      </p>
                    </div>
                    <div>
                      <p style={{ color: 'var(--text-muted)' }}>Accommodation</p>
                      <p className="font-semibold mt-0.5" style={{ color: 'var(--text-primary)' }}>
                        {currentUser.accessibilityFallback ? 'Accessibility exemption active' : 'Standard'}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      Removing biometric data revokes your encrypted face vector immediately.
                    </p>
                    <button
                      type="button"
                      onClick={() => void requestDataDeletion(currentUser.id)}
                      className="px-3.5 py-2 text-xs font-semibold border vr-control inline-flex items-center gap-1.5 cursor-pointer"
                      style={{
                        borderColor: 'var(--status-err-border)',
                        color: 'var(--status-err)',
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete biometric data
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleCompleteEnrollment} className="space-y-4">
                  <WebcamPreview
                    promptText="Center face inside oval to capture vector"
                    verified={false}
                    active={tab === 'enroll'}
                  />

                  <div>
                    <label
                      htmlFor="enroll-device-label"
                      className="block text-xs font-medium mb-1.5"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Device name to bind with your pass
                    </label>
                    <input
                      id="enroll-device-label"
                      type="text"
                      value={enrollDeviceLabel}
                      onChange={(e) => setEnrollDeviceLabel(e.target.value)}
                      className="w-full px-3 py-2 text-sm border vr-control"
                      style={{
                        backgroundColor: 'var(--bg-surface-alt)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                      required
                    />
                  </div>

                  <label
                    className="flex items-start gap-2.5 p-3 border cursor-pointer text-xs"
                    style={{
                      backgroundColor: 'var(--bg-surface-alt)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={consentAccepted}
                      onChange={(e) => setConsentAccepted(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      I consent to storing an AES-256-GCM encrypted numeric face vector and binding this device for Lagos State University attendance verification.
                    </span>
                  </label>

                  <button
                    type="submit"
                    disabled={!consentAccepted || capturingEnroll}
                    className="px-5 py-2.5 text-sm vr-btn-primary cursor-pointer"
                  >
                    {capturingEnroll ? 'Saving encrypted vector' : 'Complete enrollment'}
                  </button>
                </form>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: CONDITIONAL DEVICE RE-BIND */}
        {tab === 'rebind' && showDeviceRebindTab && (
          <div className="space-y-5">
            <div className="vr-surface p-5 sm:p-6 space-y-4">
              <div
                className="flex items-start justify-between gap-3 pb-4 border-b"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div>
                  <h2 className="font-display text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                    Re-bind new device
                  </h2>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    Automated transfer unlocks with face verification + 6-digit email OTP, or escalate manually to IT.
                  </p>
                </div>
                <StatusStamp tone="amber" label="Unrecognized" framed />
              </div>

              <div>
                <label
                  htmlFor="rebind-new-label"
                  className="block text-xs font-medium mb-1.5"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  New phone model
                </label>
                <input
                  id="rebind-new-label"
                  type="text"
                  value={rebindNewLabel}
                  onChange={(e) => setRebindNewLabel(e.target.value)}
                  className="w-full px-3 py-2 text-sm border vr-control"
                  style={{
                    backgroundColor: 'var(--bg-surface-alt)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 border space-y-3" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface-alt)' }}>
                  <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Step 1 — Face verification
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setRebindFaceMatched(true)}
                      className="px-3 py-2 text-xs vr-btn-primary cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Check className="w-3.5 h-3.5" />
                      {rebindFaceMatched ? 'Face matched' : 'Verify face match'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRebindFaceMatched(false);
                        setRebindFaceFails((c) => c + 1);
                      }}
                      className="px-3 py-2 text-xs border vr-control cursor-pointer"
                      style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                    >
                      Face failed ({rebindFaceFails})
                    </button>
                  </div>
                </div>

                <div className="p-4 border space-y-3" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface-alt)' }}>
                  <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Step 2 — 6-digit email OTP
                  </p>
                  {!rebindOtpSent ? (
                    <button
                      type="button"
                      disabled={rebindBusy}
                      onClick={() => void handleSendRebindOTP()}
                      className="px-3 py-2 text-xs vr-btn-primary cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Send email OTP
                    </button>
                  ) : (
                    <div className="space-y-2">
                      {rebindOtpPreview && (
                        <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          Code: <span className="font-mono-tabular font-bold">{rebindOtpPreview}</span>
                        </p>
                      )}
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={rebindOtpInput}
                        onChange={(e) => setRebindOtpInput(e.target.value.replace(/\D/g, ''))}
                        placeholder="6-digit OTP"
                        className="w-full px-3 py-1.5 font-mono-tabular text-sm border vr-control"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-primary)',
                        }}
                      />
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={rebindBusy || !rebindFaceMatched || rebindOtpInput.length < 6}
                  onClick={() => void handleRebindSubmit('face_plus_otp')}
                  className="px-4 py-2.5 text-xs vr-btn-primary cursor-pointer"
                >
                  Approve automated device transfer
                </button>
                <button
                  type="button"
                  disabled={rebindBusy}
                  onClick={() => void handleRebindSubmit('admin_manual')}
                  className="px-4 py-2.5 text-xs border vr-control cursor-pointer inline-flex items-center gap-1.5"
                  style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  Submit manual IT ticket
                </button>
              </div>

              {myRebindRequests.length > 0 && (
                <div className="pt-4 border-t space-y-2" style={{ borderColor: 'var(--border-subtle)' }}>
                  <p className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    Recent transfer requests
                  </p>
                  <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                    {myRebindRequests.map((req) => (
                      <div key={req.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div>
                          <p className="font-medium" style={{ color: 'var(--text-primary)' }}>
                            {req.oldDeviceLabel} to {req.newDeviceLabel}
                          </p>
                          <p className="font-mono-tabular text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {new Date(req.requestedAt).toLocaleDateString()}
                          </p>
                        </div>
                        <StatusStamp
                          tone={
                            req.status === 'approved'
                              ? 'verified'
                              : req.status === 'rejected'
                              ? 'alert'
                              : 'amber'
                          }
                          label={
                            req.status === 'approved'
                              ? 'Approved'
                              : req.status === 'rejected'
                              ? 'Rejected'
                              : 'Pending'
                          }
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: ATTENDANCE HISTORY (Stamped Manifest Table Matching Spec Wireframe) */}
        {tab === 'history' && (
          <div className="space-y-4">
            <div className="vr-surface">
              <div
                className="px-4 sm:px-5 py-3.5 border-b flex flex-wrap items-center justify-between gap-2"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex items-center gap-3">
                  <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                    Session ledger
                  </span>
                  <span className="font-mono-tabular text-xs" style={{ color: 'var(--text-muted)' }}>
                    {presentCount}/{countedSessions.length} attended
                  </span>
                </div>
                <span className="text-xs flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
                  <Info className="w-3.5 h-3.5" />
                  Cancelled occurrences are excluded from your total
                </span>
              </div>

              <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {historyRows.map(({ session, record }) => {
                  const dateLabel = new Date(session.scheduledStart).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                  });
                  const isCancelled =
                    session.status === 'cancelled' || session.status === 'cancelled_midway';

                  let stamp: { tone: StampTone; label: string; glyph: string };
                  if (isCancelled && !record) {
                    stamp = { tone: 'neutral', label: 'Cancelled', glyph: '–' };
                  } else if (record) {
                    stamp = statusStampProps(record.status);
                  } else if (session.status === 'scheduled' || session.status === 'live') {
                    stamp = {
                      tone: session.status === 'live' ? 'gold' : 'neutral',
                      label: session.status === 'live' ? 'Live' : 'Scheduled',
                      glyph: session.status === 'live' ? '◆' : '○',
                    };
                  } else {
                    stamp = { tone: 'alert', label: 'Absent', glyph: '✕' };
                  }

                  return (
                    <div
                      key={session.id}
                      className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs sm:text-sm"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                          <span
                            className="font-mono-tabular text-xs w-14 shrink-0"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {dateLabel}
                          </span>
                          <span
                            className="font-mono-tabular font-semibold"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {session.courseCode}
                          </span>
                          <span style={{ color: 'var(--text-primary)' }}>{session.room}</span>
                        </div>
                        {isCancelled && !record && (
                          <p className="text-xs mt-1 sm:ml-[4.25rem]" style={{ color: 'var(--text-muted)' }}>
                            Cancelled — excluded from your record
                          </p>
                        )}
                        {record?.overrideReason && (
                          <p className="text-xs mt-1 sm:ml-[4.25rem]" style={{ color: 'var(--text-secondary)' }}>
                            {record.overrideReason}
                          </p>
                        )}
                      </div>

                      <div className="sm:shrink-0 self-start sm:self-center">
                        <StatusStamp {...stamp} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation Bar (<md) */}
      <nav
        aria-label="Student sections"
        className="fixed bottom-0 inset-x-0 z-40 md:hidden border-t pb-safe grid"
        style={{
          gridTemplateColumns: `repeat(${navItems.length}, minmax(0, 1fr))`,
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {navItems.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className="py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-[11px] font-medium cursor-pointer border-t-2"
              style={{
                color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                borderColor: active ? 'var(--text-primary)' : 'transparent',
              }}
            >
              {item.icon}
              <span className="truncate max-w-full">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
