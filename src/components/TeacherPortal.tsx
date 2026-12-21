import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  CalendarClock,
  Download,
  FileSpreadsheet,
  Play,
  QrCode,
  Search,
  ShieldCheck,
  Square,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { useVeriRoll } from '../context/VeriRollContext';
import { CourseSession, DirectoryUser } from '../types/attendance';
import { RotatingQR } from './RotatingQR';
import { ResponsiveDrawer } from './ResponsiveDrawer';
import { TopBar } from './TopBar';
import { StatusStamp } from './StatusStamp';
import type { StampTone } from './StatusStamp';
import { CampusLocationMap, CampusVenueMarker } from './CampusLocationMap';

type TeacherView = 'live' | 'schedule' | 'reports';
type RosterFilter = 'all' | 'checked_in' | 'flagged' | 'missing';

function formatShortDate(iso: string): string {
  return new Date(iso).toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
  });
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function sessionStatusStamp(status: CourseSession['status']): {
  tone: StampTone;
  label: string;
  glyph: string;
} {
  switch (status) {
    case 'live':
      return { tone: 'verified', label: 'Live', glyph: '●' };
    case 'scheduled':
      return { tone: 'neutral', label: 'Scheduled', glyph: '○' };
    case 'completed':
      return { tone: 'neutral', label: 'Completed', glyph: '●' };
    case 'cancelled_midway':
      return { tone: 'amber', label: 'Halted', glyph: '▲' };
    case 'cancelled':
      return { tone: 'alert', label: 'Cancelled', glyph: '–' };
    default:
      return { tone: 'neutral', label: String(status), glyph: '○' };
  }
}

export const TeacherPortal: React.FC = () => {
  const {
    state,
    qrToken,
    qrSecondsLeft,
    canReturnToIT,
    exitITSupportView,
    startSession,
    endSession,
    cancelSession,
    triggerRandomReverify,
    overrideAttendance,
  } = useVeriRoll();

  const auth = state.authSession!;
  const [view, setView] = useState<TeacherView>('live');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [rosterFilter, setRosterFilter] = useState<RosterFilter>('all');
  const [rosterSearch, setRosterSearch] = useState('');
  const [selectedCourseFilter, setSelectedCourseFilter] = useState<string>('all');
  const [reportSearch, setReportSearch] = useState('');

  // Action modals
  const [cancelTarget, setCancelTarget] = useState<CourseSession | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [singleOccurrenceOnly, setSingleOccurrenceOnly] = useState(true);
  const [confirmEndOpen, setConfirmEndOpen] = useState(false);

  // Student inspection / manual override drawer
  const [inspectStudent, setInspectStudent] = useState<DirectoryUser | null>(null);
  const [overrideReason, setOverrideReason] = useState('');
  const [overrideError, setOverrideError] = useState('');

  // Role-scoped strictly to signed-in teacher's assigned classes
  const teacherSessions = useMemo(
    () => state.sessions.filter((s) => s.teacherId === auth.userId),
    [state.sessions, auth.userId]
  );

  const liveSession = useMemo(
    () => teacherSessions.find((s) => s.status === 'live') ?? null,
    [teacherSessions]
  );

  const scheduledSessions = useMemo(
    () => teacherSessions.filter((s) => s.status === 'scheduled'),
    [teacherSessions]
  );

  const [selectedStartId, setSelectedStartId] = useState<string>(
    scheduledSessions[0]?.id ?? ''
  );

  const campusVenues: CampusVenueMarker[] = useMemo(
    () =>
      teacherSessions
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
    [teacherSessions]
  );

  // Live roster rows
  const rosterRows = useMemo(() => {
    if (!liveSession) return [];
    return liveSession.enrolledStudentIds
      .map((uid) => {
        const user = state.users.find((u) => u.id === uid);
        if (!user) return null;
        const record =
          state.attendance.find(
            (a) => a.sessionId === liveSession.id && a.userId === uid
          ) ?? null;
        const pendingFlag =
          state.fraudFlags.find(
            (f) =>
              f.sessionId === liveSession.id &&
              f.userId === uid &&
              f.resolution === 'pending'
          ) ?? null;
        const bucket: RosterFilter =
          record?.status === 'flagged' || pendingFlag
            ? 'flagged'
            : record?.status === 'present' ||
              record?.status === 'manual_override' ||
              record?.status === 'manual_verification'
            ? 'checked_in'
            : 'missing';
        return { user, record, pendingFlag, bucket };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [liveSession, state.users, state.attendance, state.fraudFlags]);

  const counts = useMemo(() => {
    return {
      enrolled: rosterRows.length,
      checkedIn: rosterRows.filter((r) => r.bucket === 'checked_in').length,
      flagged: rosterRows.filter((r) => r.bucket === 'flagged').length,
      missing: rosterRows.filter((r) => r.bucket === 'missing').length,
    };
  }, [rosterRows]);

  const filteredRoster = useMemo(() => {
    return rosterRows.filter((row) => {
      if (rosterFilter !== 'all' && row.bucket !== rosterFilter) return false;
      if (
        rosterSearch.trim() &&
        !`${row.user.name} ${row.user.universityId}`
          .toLowerCase()
          .includes(rosterSearch.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [rosterRows, rosterFilter, rosterSearch]);

  const assignedCourseCodes = useMemo(
    () => Array.from(new Set(teacherSessions.map((s) => s.courseCode))),
    [teacherSessions]
  );

  const reportSessions = useMemo(() => {
    return teacherSessions.filter((s) => {
      if (selectedCourseFilter !== 'all' && s.courseCode !== selectedCourseFilter) {
        return false;
      }
      if (
        reportSearch.trim() &&
        !`${s.courseCode} ${s.title} ${s.room} ${s.status}`
          .toLowerCase()
          .includes(reportSearch.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [teacherSessions, selectedCourseFilter, reportSearch]);

  const handleOverride = (
    status: 'present' | 'absent' | 'manual_override' | 'flagged',
    escalate = false
  ) => {
    if (!liveSession || !inspectStudent) return;
    if (!overrideReason.trim()) {
      setOverrideError('A justification reason is required for the audit log.');
      return;
    }
    setOverrideError('');
    overrideAttendance(
      liveSession.id,
      inspectStudent.id,
      status,
      overrideReason.trim(),
      escalate
    );
    setOverrideReason('');
    setInspectStudent(null);
  };

  const handleExportCSV = async () => {
    const courseToExport =
      selectedCourseFilter !== 'all'
        ? selectedCourseFilter
        : teacherSessions[0]?.courseCode ?? 'CS 301';
    try {
      const csv = await api.exportCourseCsv(courseToExport);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `veriroll-${courseToExport.replace(/\s+/g, '_')}-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Errors surfaced via API/toast if needed
    }
  };

  const navItems: Array<{ id: TeacherView; label: string; icon: React.FC<{ className?: string }> }> = [
    { id: 'live', label: 'Live session', icon: QrCode },
    { id: 'schedule', label: 'Sessions and cancel', icon: CalendarClock },
    { id: 'reports', label: 'Reports and CSV', icon: FileSpreadsheet },
  ];

  const inspectedRow = inspectStudent
    ? rosterRows.find((r) => r.user.id === inspectStudent.id) ?? null
    : null;

  return (
    <div className="min-h-dvh flex flex-col overflow-x-clip">
      <TopBar
        contextLabel={`Faculty — ${auth.name} (${auth.universityId})`}
        onMenuClick={() => setDrawerOpen(true)}
        menuLabel="Open Teacher navigation"
        showMenuBelow="lg"
      />

      {(auth.impersonatedBy || canReturnToIT) && (
        <div
          className="border-b px-4 sm:px-6 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
          style={{
            backgroundColor: 'var(--accent-soft)',
            borderColor: 'var(--foil-gold)',
            color: 'var(--text-primary)',
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-text)' }} />
            <span className="truncate">
              <strong className="font-semibold">IT support view</strong> — viewing{' '}
              {auth.name} ({auth.email})
              {auth.impersonatedBy ? ` as ${auth.impersonatedBy.email}` : ''}
            </span>
          </div>
          {canReturnToIT && (
            <button
              type="button"
              onClick={() => void exitITSupportView()}
              className="vr-control h-8 px-3 text-xs font-semibold border cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Return to IT console
            </button>
          )}
        </div>
      )}

      <div className="flex-1 flex flex-col lg:flex-row">
        {/* Desktop 240px Sidebar */}
        <aside
          className="hidden lg:flex lg:flex-col lg:w-60 shrink-0 border-r p-5 justify-between"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="space-y-6">
            <div className="px-2 space-y-1 border-b pb-4" style={{ borderColor: 'var(--border-subtle)' }}>
              <p className="font-display text-sm font-bold truncate" style={{ color: 'var(--text-primary)' }}>
                {auth.name}
              </p>
              <p className="font-mono-tabular text-xs" style={{ color: 'var(--text-muted)' }}>
                {auth.universityId}
              </p>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                {auth.authMethod === 'teacher_sso' ? 'University SSO' : 'Password with MFA'}
              </p>
            </div>

            <nav className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = view === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setView(item.id)}
                    className="vr-control w-full h-10 px-3 flex items-center gap-2.5 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap border"
                    style={{
                      backgroundColor: active ? 'var(--bg-surface-alt)' : 'transparent',
                      borderColor: active ? 'var(--border-strong)' : 'transparent',
                      color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          <div
            className="pt-4 border-t text-xs space-y-1.5"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-muted)',
            }}
          >
            <p className="font-medium" style={{ color: 'var(--text-secondary)' }}>
              Assigned courses
            </p>
            <p className="font-mono-tabular">{assignedCourseCodes.join(', ')}</p>
          </div>
        </aside>

        {/* Slide-Out Drawer on Phones & Tablets (<lg) */}
        <ResponsiveDrawer
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          title={auth.name}
          subtitle={
            auth.authMethod === 'teacher_sso'
              ? 'Faculty — University SSO'
              : 'Faculty — MFA verified'
          }
          footer={
            <div className="text-xs space-y-1" style={{ color: 'var(--text-muted)' }}>
              <p className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                Assigned courses
              </p>
              <p className="font-mono-tabular">{assignedCourseCodes.join(', ')}</p>
            </div>
          }
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setView(item.id);
                  setDrawerOpen(false);
                }}
                className="vr-control w-full min-h-[44px] px-3.5 flex items-center gap-3 text-sm font-medium transition-colors cursor-pointer border"
                style={{
                  backgroundColor: active ? 'var(--bg-surface-alt)' : 'transparent',
                  borderColor: active ? 'var(--border-strong)' : 'transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </ResponsiveDrawer>

        {/* Main Viewport */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-5 sm:py-6 lg:py-8 pb-safe max-w-[1280px] w-full mx-auto space-y-6">
          {/* VIEW 1: LIVE SESSION */}
          {view === 'live' && (
            <>
              {liveSession ? (
                <>
                  {/* Top action header */}
                  <div className="flex flex-wrap items-end justify-between gap-4 border-b pb-4" style={{ borderColor: 'var(--border-subtle)' }}>
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-3">
                        <StatusStamp tone="verified" label="Live" framed />
                        <span className="font-mono-tabular text-xs" style={{ color: 'var(--text-secondary)' }}>
                          {liveSession.courseCode} {liveSession.section}
                        </span>
                        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                          {liveSession.room}
                        </span>
                      </div>
                      <h1
                        className="font-display text-2xl sm:text-3xl font-bold tracking-tight"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {liveSession.title}
                      </h1>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => triggerRandomReverify(liveSession.id)}
                        className="vr-control h-10 px-4 text-xs font-semibold border cursor-pointer whitespace-nowrap transition-colors"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        Trigger random re-verify
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCancelTarget(liveSession);
                          setCancelReason('');
                        }}
                        className="vr-control h-10 px-4 text-xs font-semibold border cursor-pointer whitespace-nowrap"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--status-warn-border)',
                          color: 'var(--status-warn)',
                        }}
                      >
                        Cancel midway
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmEndOpen(true)}
                        className="vr-control h-10 px-4 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                        style={{
                          backgroundColor: 'var(--alert-red)',
                          color: '#EEF1F0',
                        }}
                      >
                        <Square className="w-3.5 h-3.5 fill-current" />
                        End session
                      </button>
                    </div>
                  </div>

                  {/* Summary Strip (flat hairline cells) */}
                  <div
                    className="vr-surface grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    {[
                      { label: 'Enrolled', value: counts.enrolled, color: 'var(--text-primary)' },
                      { label: 'Checked in', value: counts.checkedIn, color: 'var(--status-ok)' },
                      { label: 'Flagged', value: counts.flagged, color: 'var(--status-warn)' },
                      { label: 'Pending', value: counts.missing, color: 'var(--text-secondary)' },
                    ].map((stat) => (
                      <div
                        key={stat.label}
                        className="p-4 sm:p-5 space-y-1"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                          {stat.label}
                        </p>
                        <p
                          className="font-mono-tabular text-2xl font-bold"
                          style={{ color: stat.color }}
                        >
                          {stat.value}
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* Projected QR + Live Roster 2-Column Split */}
                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                    {/* Projected Rotating QR + LASU Hall Pin */}
                    <div className="xl:col-span-5 space-y-6">
                      <section className="vr-surface p-6 sm:p-8 flex flex-col items-center justify-center">
                        <RotatingQR
                          token={qrToken}
                          secondsLeft={qrSecondsLeft}
                          totalSeconds={state.policySettings.qrRotationSeconds}
                          size={232}
                          courseCode={liveSession.courseCode}
                          room={liveSession.room}
                        />
                      </section>

                      {campusVenues.length > 0 && (
                        <CampusLocationMap
                          venues={campusVenues}
                          focusedVenueId={liveSession.id}
                          heightClass="h-[220px]"
                          title="Active hall geofence"
                        />
                      )}
                    </div>

                    {/* Live Roster Manifest */}
                    <section className="xl:col-span-7 vr-surface flex flex-col">
                      <div
                        className="p-4 border-b flex flex-wrap items-center justify-between gap-3"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <div className="flex items-center gap-1 overflow-x-auto">
                          {[
                            { id: 'all' as const, label: `All (${counts.enrolled})` },
                            { id: 'checked_in' as const, label: `Present (${counts.checkedIn})` },
                            { id: 'flagged' as const, label: `Flagged (${counts.flagged})` },
                            { id: 'missing' as const, label: `Pending (${counts.missing})` },
                          ].map((t) => {
                            const active = rosterFilter === t.id;
                            return (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => setRosterFilter(t.id)}
                                className="vr-control h-8 px-3 text-xs font-medium whitespace-nowrap cursor-pointer border"
                                style={{
                                  backgroundColor: active ? 'var(--bg-surface-alt)' : 'transparent',
                                  borderColor: active ? 'var(--border-strong)' : 'transparent',
                                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                                }}
                              >
                                {t.label}
                              </button>
                            );
                          })}
                        </div>

                        <div className="relative flex-1 min-w-[180px] max-w-[240px]">
                          <Search
                            className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2"
                            style={{ color: 'var(--text-muted)' }}
                          />
                          <input
                            type="text"
                            value={rosterSearch}
                            onChange={(e) => setRosterSearch(e.target.value)}
                            placeholder="Search student..."
                            className="vr-control w-full h-9 pl-8 pr-3 text-xs border"
                            style={{
                              backgroundColor: 'var(--bg-surface-alt)',
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-primary)',
                            }}
                          />
                        </div>
                      </div>

                      <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                        {filteredRoster.length === 0 ? (
                          <div
                            className="p-8 text-sm"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            No students match this filter.
                          </div>
                        ) : (
                          filteredRoster.map(({ user, record, pendingFlag, bucket }) => (
                            <button
                              key={user.id}
                              type="button"
                              onClick={() => {
                                setInspectStudent(user);
                                setOverrideReason('');
                                setOverrideError('');
                              }}
                              className="w-full px-5 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-[var(--bg-surface-alt)] transition-colors cursor-pointer"
                              style={{ borderColor: 'var(--border-subtle)' }}
                            >
                              <div className="min-w-0 space-y-0.5">
                                <div
                                  className="text-sm font-semibold truncate"
                                  style={{ color: 'var(--text-primary)' }}
                                >
                                  {user.name}
                                </div>
                                <div
                                  className="text-xs font-mono-tabular flex flex-wrap items-center gap-x-3 gap-y-0.5"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  <span>{user.matricNumber ?? user.universityId}</span>
                                  {user.level && <span>{user.level}</span>}
                                  {record?.createdAt && <span>{formatTime(record.createdAt)}</span>}
                                  {record?.faceMatchScore !== null &&
                                    record?.faceMatchScore !== undefined && (
                                      <span>cosine {record.faceMatchScore.toFixed(2)}</span>
                                    )}
                                </div>
                              </div>

                              <div className="shrink-0">
                                {bucket === 'flagged' ? (
                                  <StatusStamp
                                    tone="amber"
                                    label={
                                      pendingFlag
                                        ? pendingFlag.flagType.replace('_', ' ')
                                        : 'Flagged'
                                    }
                                  />
                                ) : bucket === 'checked_in' ? (
                                  <StatusStamp
                                    tone={
                                      record?.status === 'manual_override'
                                        ? 'gold'
                                        : 'verified'
                                    }
                                    label={
                                      record?.status === 'manual_verification'
                                        ? 'Manual'
                                        : record?.status === 'manual_override'
                                        ? 'Override'
                                        : 'Present'
                                    }
                                  />
                                ) : (
                                  <StatusStamp tone="neutral" label="Pending" />
                                )}
                              </div>
                            </button>
                          ))
                        )}
                      </div>
                    </section>
                  </div>
                </>
              ) : (
                /* No Live Session Empty State */
                <div className="vr-surface p-8 sm:p-10 space-y-5 max-w-2xl">
                  <div className="flex items-center gap-2.5">
                    <QrCode className="w-5 h-5" style={{ color: 'var(--text-primary)' }} />
                    <StatusStamp tone="neutral" label="Idle" />
                  </div>
                  <div className="space-y-1.5">
                    <h1
                      className="font-display text-2xl font-bold tracking-tight"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      No live session active
                    </h1>
                    <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                      Select one of your assigned Lagos State University classes below to begin rotating QR projection and live roster tracking.
                    </p>
                  </div>
                  {scheduledSessions.length > 0 ? (
                    <div className="flex flex-col sm:flex-row gap-3">
                      <select
                        value={selectedStartId || scheduledSessions[0].id}
                        onChange={(e) => setSelectedStartId(e.target.value)}
                        className="vr-control flex-1 h-11 px-3 text-sm border"
                        style={{
                          backgroundColor: 'var(--bg-surface-alt)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {scheduledSessions.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.courseCode} — {s.title} ({s.room})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          startSession(selectedStartId || scheduledSessions[0].id)
                        }
                        className="vr-btn-primary h-11 px-5 text-sm cursor-pointer inline-flex items-center justify-center gap-2 whitespace-nowrap"
                      >
                        <Play className="w-4 h-4 fill-current" />
                        Start session
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setView('schedule')}
                      className="vr-btn-primary h-11 px-5 text-sm cursor-pointer"
                    >
                      View assigned sessions
                    </button>
                  )}
                </div>
              )}
            </>
          )}

          {/* VIEW 2: SESSIONS & CANCELLATION */}
          {view === 'schedule' && (
            <div className="space-y-6">
              <div className="space-y-1">
                <h1
                  className="font-display text-2xl font-bold tracking-tight"
                  style={{ color: 'var(--text-primary)' }}
                >
                  Assigned sessions and cancellation
                </h1>
                <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                  Only classes assigned to {auth.name} are listed. Cancelling hides check-in for students and preserves records if halted midway.
                </p>
              </div>

              {campusVenues.length > 0 && (
                <CampusLocationMap
                  venues={campusVenues}
                  focusedVenueId={liveSession?.id ?? null}
                  heightClass="h-[240px]"
                  title="Assigned LASU lecture halls"
                />
              )}

              <div className="vr-surface divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {teacherSessions.map((ses) => {
                  const stamp = sessionStatusStamp(ses.status);
                  return (
                    <div
                      key={ses.id}
                      className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <div className="space-y-1 min-w-0">
                        <div
                          className="text-xs font-mono-tabular flex flex-wrap items-center gap-x-3 gap-y-0.5"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <span>{ses.courseCode} {ses.section}</span>
                          <span>{ses.room}</span>
                          <span>{formatShortDate(ses.scheduledStart)}</span>
                        </div>
                        <h3
                          className="font-display text-base font-semibold"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {ses.title}
                        </h3>
                        {ses.cancellationReason && (
                          <p className="text-xs" style={{ color: 'var(--status-err)' }}>
                            {ses.status === 'cancelled_midway' ? 'Halted midway — ' : 'Cancelled — '}
                            {ses.cancellationReason}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        {ses.status === 'live' && (
                          <button
                            type="button"
                            onClick={() => setView('live')}
                            className="vr-btn-primary h-9 px-4 text-xs cursor-pointer whitespace-nowrap"
                          >
                            Open live QR
                          </button>
                        )}
                        {ses.status === 'scheduled' && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                startSession(ses.id);
                                setView('live');
                              }}
                              className="vr-btn-primary h-9 px-4 text-xs cursor-pointer whitespace-nowrap"
                            >
                              Start session
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCancelTarget(ses);
                                setCancelReason('');
                              }}
                              className="vr-control h-9 px-3.5 text-xs font-semibold border cursor-pointer whitespace-nowrap"
                              style={{
                                borderColor: 'var(--status-err-border)',
                                color: 'var(--status-err)',
                              }}
                            >
                              Cancel class
                            </button>
                          </>
                        )}
                        {(ses.status === 'completed' ||
                          ses.status === 'cancelled' ||
                          ses.status === 'cancelled_midway') && (
                          <StatusStamp
                            tone={stamp.tone}
                            glyph={stamp.glyph}
                            label={stamp.label}
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* VIEW 3: REPORTS & CSV */}
          {view === 'reports' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="space-y-1">
                  <h1
                    className="font-display text-2xl font-bold tracking-tight"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    Attendance reports
                  </h1>
                  <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                    Cancelled classes are excluded from attendance percentages. Midway halts preserve recorded check-ins.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="vr-btn-primary h-10 px-4 text-xs cursor-pointer inline-flex items-center gap-2 whitespace-nowrap"
                >
                  <Download className="w-4 h-4" />
                  Export CSV
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={selectedCourseFilter}
                  onChange={(e) => setSelectedCourseFilter(e.target.value)}
                  className="vr-control h-10 px-3 text-xs font-medium border"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <option value="all">All assigned courses</option>
                  {assignedCourseCodes.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <div className="relative flex-1 min-w-[200px] max-w-xs">
                  <Search
                    className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2"
                    style={{ color: 'var(--text-muted)' }}
                  />
                  <input
                    type="text"
                    value={reportSearch}
                    onChange={(e) => setReportSearch(e.target.value)}
                    placeholder="Filter course or status..."
                    className="vr-control w-full h-10 pl-8 pr-3 text-xs border"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              </div>

              {/* Phone Ledger (<md) */}
              <div className="md:hidden vr-surface divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {reportSessions.map((ses) => {
                  const recs = state.attendance.filter((a) => a.sessionId === ses.id);
                  const verified = recs.filter(
                    (a) =>
                      a.status === 'present' ||
                      a.status === 'manual_override' ||
                      a.status === 'manual_verification'
                  ).length;
                  const flagged = recs.filter((a) => a.status === 'flagged').length;
                  const rate =
                    ses.status === 'cancelled'
                      ? 'Excluded'
                      : ses.enrolledStudentIds.length > 0
                      ? `${Math.round((verified / ses.enrolledStudentIds.length) * 100)}%`
                      : '0%';
                  const stamp = sessionStatusStamp(ses.status);
                  return (
                    <article
                      key={ses.id}
                      className="p-4 space-y-3"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <div
                            className="font-mono-tabular text-[11px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {formatShortDate(ses.scheduledStart)} — {ses.room}
                          </div>
                          <h3
                            className="font-display text-sm font-semibold truncate"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {ses.courseCode} — {ses.title}
                          </h3>
                        </div>
                        <StatusStamp tone={stamp.tone} glyph={stamp.glyph} label={stamp.label} />
                      </div>

                      <div
                        className="pt-3 border-t grid grid-cols-3 gap-2 text-xs"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <div>
                          <div style={{ color: 'var(--text-muted)' }}>Verified</div>
                          <div
                            className="font-mono-tabular font-semibold mt-0.5"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {verified}/{ses.enrolledStudentIds.length}
                          </div>
                        </div>
                        <div>
                          <div style={{ color: 'var(--text-muted)' }}>Flagged</div>
                          <div
                            className="font-mono-tabular font-semibold mt-0.5"
                            style={{ color: flagged > 0 ? 'var(--status-warn)' : 'var(--text-primary)' }}
                          >
                            {flagged}
                          </div>
                        </div>
                        <div className="text-right">
                          <div style={{ color: 'var(--text-muted)' }}>Rate</div>
                          <div
                            className="font-mono-tabular font-semibold mt-0.5"
                            style={{
                              color:
                                ses.status === 'cancelled'
                                  ? 'var(--text-muted)'
                                  : 'var(--text-primary)',
                            }}
                          >
                            {rate}
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>

              {/* Tablet & Desktop Table (md+) */}
              <div className="hidden md:block vr-surface overflow-x-auto">
                <table className="w-full text-sm border-collapse min-w-[640px]">
                  <thead>
                    <tr
                      className="border-b text-xs text-left"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      <th className="px-5 py-3 font-medium">Course</th>
                      <th className="px-5 py-3 font-medium">Date</th>
                      <th className="px-5 py-3 font-medium">Status</th>
                      <th className="px-5 py-3 font-medium text-right">Verified</th>
                      <th className="px-5 py-3 font-medium text-right">Flagged</th>
                      <th className="px-5 py-3 font-medium text-right">Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                    {reportSessions.map((ses) => {
                      const recs = state.attendance.filter((a) => a.sessionId === ses.id);
                      const verified = recs.filter(
                        (a) =>
                          a.status === 'present' ||
                          a.status === 'manual_override' ||
                          a.status === 'manual_verification'
                      ).length;
                      const flagged = recs.filter((a) => a.status === 'flagged').length;
                      const rate =
                        ses.status === 'cancelled'
                          ? 'Excluded'
                          : ses.enrolledStudentIds.length > 0
                          ? `${Math.round((verified / ses.enrolledStudentIds.length) * 100)}%`
                          : '0%';
                      const stamp = sessionStatusStamp(ses.status);
                      return (
                        <tr
                          key={ses.id}
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          <td className="px-5 py-3.5">
                            <div
                              className="font-semibold"
                              style={{ color: 'var(--text-primary)' }}
                            >
                              {ses.courseCode} — {ses.title}
                            </div>
                            <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                              {ses.room}
                            </div>
                          </td>
                          <td
                            className="px-5 py-3.5 font-mono-tabular text-xs"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {formatShortDate(ses.scheduledStart)}
                          </td>
                          <td className="px-5 py-3.5">
                            <StatusStamp tone={stamp.tone} glyph={stamp.glyph} label={stamp.label} />
                          </td>
                          <td className="px-5 py-3.5 font-mono-tabular text-right">
                            {verified}/{ses.enrolledStudentIds.length}
                          </td>
                          <td className="px-5 py-3.5 font-mono-tabular text-right">
                            {flagged}
                          </td>
                          <td
                            className="px-5 py-3.5 font-mono-tabular text-right font-semibold"
                            style={{
                              color:
                                ses.status === 'cancelled'
                                  ? 'var(--text-muted)'
                                  : 'var(--text-primary)',
                            }}
                          >
                            {rate}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* MANUAL OVERRIDE / EVIDENCE MODAL */}
      {inspectStudent && liveSession && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/70"
          role="dialog"
          aria-modal="true"
        >
          <div className="vr-surface max-w-lg w-full max-h-[92dvh] overflow-y-auto p-5 sm:p-6 pb-safe space-y-5">
            <div className="flex items-start justify-between gap-3 border-b pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="space-y-0.5">
                <h3
                  className="font-display text-lg font-bold"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {inspectStudent.name}
                </h3>
                <p
                  className="font-mono-tabular text-xs"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {inspectStudent.matricNumber ?? inspectStudent.universityId} — {inspectStudent.department}
                  {inspectStudent.level ? `, ${inspectStudent.level}` : ''}
                </p>
                <p
                  className="font-mono-tabular text-[11px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {inspectStudent.email}
                  {inspectStudent.phone ? `, ${inspectStudent.phone}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectStudent(null)}
                className="vr-control h-9 w-9 inline-flex items-center justify-center cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
                aria-label="Close inspection dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {inspectedRow?.pendingFlag && (
              <div
                className="p-3.5 border text-xs space-y-1.5"
                style={{
                  backgroundColor: 'var(--status-warn-soft)',
                  borderColor: 'var(--status-warn-border)',
                }}
              >
                <StatusStamp
                  tone="amber"
                  label={inspectedRow.pendingFlag.flagType.replace('_', ' ')}
                />
                <p style={{ color: 'var(--text-secondary)' }}>
                  {inspectedRow.pendingFlag.details}
                </p>
              </div>
            )}

            <div className="space-y-1.5">
              <label
                className="block text-xs font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                Required justification (logged immutably with lecturer ID and timestamp)
              </label>
              <textarea
                rows={3}
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                placeholder="Confirmed student in front row; temporary Wi-Fi drop."
                className="vr-control w-full p-3 text-sm border resize-none"
                style={{
                  backgroundColor: 'var(--bg-surface-alt)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
              {overrideError && (
                <p className="text-xs font-medium" style={{ color: 'var(--status-err)' }}>
                  {overrideError}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => handleOverride('manual_override')}
                className="vr-btn-primary h-10 px-3 text-xs cursor-pointer"
              >
                Approve present
              </button>
              <button
                type="button"
                onClick={() => handleOverride('absent')}
                className="vr-control h-10 px-3 text-xs font-semibold border cursor-pointer"
                style={{
                  borderColor: 'var(--status-err-border)',
                  color: 'var(--status-err)',
                }}
              >
                Mark absent
              </button>
              <button
                type="button"
                onClick={() => handleOverride('flagged', true)}
                className="vr-control h-10 px-3 text-xs font-semibold border cursor-pointer"
                style={{
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                Escalate to IT
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CANCEL CLASS MODAL */}
      {cancelTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/70"
          role="dialog"
          aria-modal="true"
        >
          <div className="vr-surface max-w-md w-full max-h-[92dvh] overflow-y-auto p-5 sm:p-6 pb-safe space-y-5">
            <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
              <h3
                className="font-display text-lg font-bold flex items-center gap-2"
                style={{ color: 'var(--text-primary)' }}
              >
                <Ban className="w-5 h-5" style={{ color: 'var(--status-err)' }} />
                Cancel {cancelTarget.courseCode}
              </h3>
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="vr-control h-9 w-9 inline-flex items-center justify-center cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
                aria-label="Close cancellation dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              {cancelTarget.status === 'live'
                ? 'Existing check-ins will be preserved and the session will be marked halted midway.'
                : 'No attendance records will be created and students will see this cancellation notice instead of check-in.'}
            </p>
            <div className="flex flex-wrap gap-2">
              {['Instructor illness', 'University closure', 'Room issue'].map(
                (preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setCancelReason(preset)}
                    className="vr-control h-8 px-3 text-xs border cursor-pointer"
                    style={{
                      backgroundColor:
                        cancelReason === preset
                          ? 'var(--bg-surface-hover)'
                          : 'var(--bg-surface-alt)',
                      borderColor:
                        cancelReason === preset
                          ? 'var(--border-strong)'
                          : 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {preset}
                  </button>
                )
              )}
            </div>
            <textarea
              rows={2}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Reason shown to students..."
              className="vr-control w-full p-3 text-sm border resize-none"
              style={{
                backgroundColor: 'var(--bg-surface-alt)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
            {cancelTarget.isRecurring && (
              <label className="flex items-center gap-2 text-xs cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
                <input
                  type="checkbox"
                  checked={singleOccurrenceOnly}
                  onChange={(e) => setSingleOccurrenceOnly(e.target.checked)}
                />
                Cancel only this occurrence and keep the weekly series
              </label>
            )}
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="vr-control flex-1 h-10 text-sm font-medium border cursor-pointer"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                Keep session
              </button>
              <button
                type="button"
                onClick={() => {
                  cancelSession(
                    cancelTarget.id,
                    cancelReason,
                    singleOccurrenceOnly
                  );
                  setCancelTarget(null);
                }}
                className="vr-control flex-1 h-10 text-sm font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'var(--alert-red)',
                  color: '#EEF1F0',
                }}
              >
                Confirm cancellation
              </button>
            </div>
          </div>
        </div>
      )}

      {/* END SESSION CONFIRMATION */}
      {confirmEndOpen && liveSession && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/70"
          role="dialog"
          aria-modal="true"
        >
          <div className="vr-surface max-w-sm w-full max-h-[92dvh] overflow-y-auto p-5 sm:p-6 pb-safe space-y-5">
            <h3
              className="font-display text-lg font-bold"
              style={{ color: 'var(--text-primary)' }}
            >
              End {liveSession.courseCode} session?
            </h3>
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              Finalizes the roster ({counts.checkedIn} checked in,{' '}
              {counts.flagged} flagged) and stops QR rotation.
            </p>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setConfirmEndOpen(false)}
                className="vr-control flex-1 h-10 text-sm font-medium border cursor-pointer"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                Keep live
              </button>
              <button
                type="button"
                onClick={() => {
                  endSession(liveSession.id);
                  setConfirmEndOpen(false);
                }}
                className="vr-btn-primary flex-1 h-10 text-sm cursor-pointer"
              >
                Finalize and lock
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
