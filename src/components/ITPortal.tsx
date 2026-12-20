import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  ClipboardList,
  Database,
  Eye,
  LogIn,
  RefreshCw,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  AllAccountsDirectoryResponse,
  AllAccountSummary,
  api,
  StudentReviewResponse,
} from '../lib/api';
import { INITIAL_SYSTEM_SERVICES } from '../data/seedData';
import { useVeriRoll } from '../context/VeriRollContext';
import { AuditCategory, FraudFlagType, FraudSeverity } from '../types/attendance';
import { PasswordInput } from './PasswordInput';
import { ResponsiveDrawer } from './ResponsiveDrawer';
import { TopBar } from './TopBar';

type ITView =
  | 'fraud'
  | 'rebind'
  | 'enrollments'
  | 'accounts'
  | 'audit'
  | 'health'
  | 'settings';

function formatStamp(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} · ${d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })}`;
}

export const ITPortal: React.FC = () => {
  const {
    state,
    chainStatus,
    adminHealth,
    resolveFraudFlag,
    decideRebindRequest,
    resetEnrollment,
    requestDataDeletion,
    deleteStudentAccount,
    deleteAnyAccount,
    setAccountStatus,
    openStudentDashboardAsIT,
    openAccountDashboardAsIT,
    canReturnToIT,
    exitITSupportView,
    createITUser,
    bulkImportStudents,
    updatePolicySettings,
    toggleGracefulDegradation,
    toggleDeviceBinding,
    verifyAuditChain,
    refreshAdminHealth,
  } = useVeriRoll();

  const auth = state.authSession!;
  const [view, setView] = useState<ITView>('fraud');
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Fraud queue filters
  const [flagTypeFilter, setFlagTypeFilter] = useState<'all' | FraudFlagType>('all');
  const [severityFilter, setSeverityFilter] = useState<'all' | FraudSeverity>('all');
  const [flagSort, setFlagSort] = useState<'newest' | 'severity'>('newest');
  const [fraudNote, setFraudNote] = useState<Record<string, string>>({});

  // Enrollment search + bulk CSV modal + student dashboard lookup
  const [enrollSearch, setEnrollSearch] = useState('');
  const [impersonateEmail, setImpersonateEmail] = useState('');
  const [impersonateBusy, setImpersonateBusy] = useState(false);
  const [impersonateError, setImpersonateError] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [csvText, setCsvText] = useState(
    'Clara Jensen,STU-21004,clara.jensen@university.edu,Computer Science\nOwen Park,STU-21019,owen.park@university.edu,Data Science'
  );

  // Student review & permanent delete modal
  const [reviewStudentId, setReviewStudentId] = useState<string | null>(null);
  const [reviewData, setReviewData] = useState<StudentReviewResponse | null>(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Unified Accounts directory (Students, Teachers, IT) + staff creation state
  const [accountsDir, setAccountsDir] = useState<AllAccountsDirectoryResponse | null>(null);
  const [accountsLoading, setAccountsLoading] = useState(false);
  const [mongoReconnecting, setMongoReconnecting] = useState(false);
  const [accountsError, setAccountsError] = useState('');
  const [accountSearch, setAccountSearch] = useState('');
  const [accountRoleFilter, setAccountRoleFilter] = useState<'all' | 'student' | 'teacher' | 'it' | 'suspended'>('all');
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AllAccountSummary | null>(null);
  const [deleteTargetBusy, setDeleteTargetBusy] = useState(false);
  const [deleteTargetError, setDeleteTargetError] = useState('');
  const [itStaffName, setItStaffName] = useState('');
  const [itStaffEmail, setItStaffEmail] = useState('');
  const [itStaffId, setItStaffId] = useState('');
  const [itStaffDept, setItStaffDept] = useState('Information Security');
  const [itStaffPass, setItStaffPass] = useState('');
  const [itStaffBusy, setItStaffBusy] = useState(false);
  const [itStaffError, setItStaffError] = useState('');

  // Audit log filters
  const [auditCategory, setAuditCategory] = useState<'all' | AuditCategory>('all');
  const [auditSearch, setAuditSearch] = useState('');

  // Settings local draft synced from state
  const [faceThreshold, setFaceThreshold] = useState(
    state.policySettings.faceSimilarityThreshold
  );
  const [qrInterval, setQrInterval] = useState(
    state.policySettings.qrRotationSeconds
  );
  const [beaconRadius, setBeaconRadius] = useState(
    state.policySettings.beaconRadiusMeters
  );
  const [reverifyMins, setReverifyMins] = useState(
    state.policySettings.reverifyIntervalMinutes
  );

  const pendingFraudCount = state.fraudFlags.filter(
    (f) => f.resolution === 'pending' || f.resolution === 'escalated'
  ).length;
  const pendingRebindCount = state.rebindRequests.filter(
    (r) => r.status === 'pending'
  ).length;

  const filteredFlags = useMemo(() => {
    const rank: Record<FraudSeverity, number> = { high: 3, medium: 2, low: 1 };
    return state.fraudFlags
      .filter((f) => {
        if (flagTypeFilter !== 'all' && f.flagType !== flagTypeFilter) return false;
        if (severityFilter !== 'all' && f.severity !== severityFilter) return false;
        return true;
      })
      .sort((a, b) => {
        if (flagSort === 'severity') return rank[b.severity] - rank[a.severity];
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
  }, [state.fraudFlags, flagTypeFilter, severityFilter, flagSort]);

  const students = useMemo(() => {
    return state.users
      .filter((u) => u.role === 'student')
      .filter((u) =>
        enrollSearch.trim()
          ? `${u.name} ${u.universityId} ${u.matricNumber ?? ''} ${u.email} ${u.phone ?? ''} ${u.department} ${u.level ?? ''}`
              .toLowerCase()
              .includes(enrollSearch.toLowerCase())
          : true
      );
  }, [state.users, enrollSearch]);

  const parsedImportRows = useMemo(() => {
    return csvText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [name = '', universityId = '', email = '', department = ''] = line
          .split(',')
          .map((p) => p.trim());
        const valid = Boolean(name && universityId && email.includes('@'));
        return { name, universityId, email, department, valid };
      });
  }, [csvText]);

  const filteredAudit = useMemo(() => {
    return state.auditLog.filter((entry) => {
      if (auditCategory !== 'all' && entry.category !== auditCategory) return false;
      if (
        auditSearch.trim() &&
        !`${entry.actorName} ${entry.action} ${entry.details}`
          .toLowerCase()
          .includes(auditSearch.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [state.auditLog, auditCategory, auditSearch]);

  const loadAccountsDirectory = useCallback(async () => {
    setAccountsLoading(true);
    setAccountsError('');
    try {
      const data = await api.getAllAccounts();
      setAccountsDir(data);
    } catch (err) {
      setAccountsError(
        err instanceof Error ? err.message : 'Unable to load accounts from the database.'
      );
    } finally {
      setAccountsLoading(false);
    }
  }, []);

  const handleReconnectMongo = useCallback(async () => {
    setMongoReconnecting(true);
    setAccountsError('');
    try {
      const result = await api.reconnectMongo();
      await loadAccountsDirectory();
      if (!result.ok) {
        setAccountsError(result.mongo.detail);
      }
    } catch (err) {
      setAccountsError(
        err instanceof Error ? err.message : 'Unable to reach MongoDB right now.'
      );
    } finally {
      setMongoReconnecting(false);
    }
  }, [loadAccountsDirectory]);

  useEffect(() => {
    if (view === 'accounts') {
      void loadAccountsDirectory();
    }
  }, [view, loadAccountsDirectory]);

  const fallbackAccounts: AllAccountSummary[] = useMemo(
    () =>
      state.users.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        universityId: u.universityId,
        matricNumber: u.matricNumber ?? null,
        department: u.department,
        level: u.level ?? null,
        phone: u.phone ?? null,
        role: u.role,
        accountStatus: u.accountStatus ?? 'active',
        suspendedAt: u.suspendedAt ?? null,
        suspendedReason: u.suspendedReason ?? null,
        hasPasswordCredential: true,
        authMethod: 'scrypt_hash',
        isPrimary: u.id === 'u-it-1',
        embeddingStatus: u.embeddingStatus,
        enrolledCoursesCount: 0,
        attendanceCount: 0,
      })),
    [state.users]
  );

  const allAccounts = accountsDir?.accounts ?? fallbackAccounts;
  const accountCounts = useMemo(() => {
    if (accountsDir?.counts) return accountsDir.counts;
    return allAccounts.reduce(
      (acc, u) => {
        acc[u.role] += 1;
        if (u.accountStatus === 'suspended') acc.suspended += 1;
        return acc;
      },
      { student: 0, teacher: 0, it: 0, suspended: 0 }
    );
  }, [accountsDir, allAccounts]);

  const filteredAccounts = useMemo(() => {
    const q = accountSearch.trim().toLowerCase();
    return allAccounts.filter((acc) => {
      if (accountRoleFilter === 'suspended' && acc.accountStatus !== 'suspended') return false;
      if (
        (accountRoleFilter === 'student' ||
          accountRoleFilter === 'teacher' ||
          accountRoleFilter === 'it') &&
        acc.role !== accountRoleFilter
      ) {
        return false;
      }
      if (!q) return true;
      return `${acc.name} ${acc.email} ${acc.universityId} ${acc.matricNumber ?? ''} ${acc.phone ?? ''} ${acc.department} ${acc.role}`
        .toLowerCase()
        .includes(q);
    });
  }, [allAccounts, accountRoleFilter, accountSearch]);

  const navItems: Array<{
    id: ITView;
    label: string;
    icon: React.FC<{ className?: string }>;
    count?: number;
  }> = [
    { id: 'fraud', label: 'Fraud Queue', icon: ShieldAlert, count: pendingFraudCount },
    { id: 'rebind', label: 'Re-Bind Approvals', icon: Smartphone, count: pendingRebindCount },
    { id: 'enrollments', label: 'Enrollments', icon: Users },
    { id: 'accounts', label: 'Accounts', icon: ShieldCheck, count: accountsDir?.total ?? allAccounts.length },
    { id: 'audit', label: 'Audit Log', icon: ClipboardList },
    { id: 'health', label: 'System Health', icon: Activity },
    { id: 'settings', label: 'Policy Settings', icon: Settings2 },
  ];

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvText(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const openStudentReview = async (studentId: string) => {
    setReviewStudentId(studentId);
    setReviewData(null);
    setReviewError('');
    setConfirmDelete(false);
    setReviewLoading(true);
    try {
      const data = await api.getStudentReview(studentId);
      setReviewData(data);
    } catch (err) {
      setReviewError(
        err instanceof Error ? err.message : 'Unable to load student details.'
      );
    } finally {
      setReviewLoading(false);
    }
  };

  const closeStudentReview = () => {
    if (deleteBusy) return;
    setReviewStudentId(null);
    setReviewData(null);
    setReviewError('');
    setConfirmDelete(false);
  };

  const handleConfirmDeleteStudent = async (studentId: string) => {
    setDeleteBusy(true);
    setReviewError('');
    const res = await deleteStudentAccount(studentId);
    setDeleteBusy(false);
    if (!res.ok) {
      setReviewError(res.error ?? 'Failed to delete student.');
      return;
    }
    setReviewStudentId(null);
    setReviewData(null);
    setConfirmDelete(false);
  };

  const handleOpenDashboardByEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = impersonateEmail.trim();
    if (!target) {
      setImpersonateError('Enter a student email or matriculation number.');
      return;
    }
    setImpersonateBusy(true);
    setImpersonateError('');
    const res = await openStudentDashboardAsIT(target);
    setImpersonateBusy(false);
    if (!res.ok) {
      setImpersonateError(res.error ?? 'Student account not found.');
    }
  };

  const handleCreateITStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itStaffName.trim() || !itStaffEmail.trim() || itStaffPass.length < 8) {
      setItStaffError('Enter a name, valid email, and password (min 8 characters).');
      return;
    }
    setItStaffBusy(true);
    setItStaffError('');
    const res = await createITUser({
      name: itStaffName.trim(),
      email: itStaffEmail.trim(),
      universityId: itStaffId.trim() || undefined,
      department: itStaffDept.trim() || 'Information Security',
      password: itStaffPass,
    });
    setItStaffBusy(false);
    if (!res.ok) {
      setItStaffError(res.error ?? 'Unable to create IT account.');
      return;
    }
    setItStaffName('');
    setItStaffEmail('');
    setItStaffId('');
    setItStaffPass('');
    void loadAccountsDirectory();
  };

  const handleToggleSuspend = async (acc: AllAccountSummary) => {
    setActionBusyId(acc.id);
    const nextStatus = acc.accountStatus === 'suspended' ? 'active' : 'suspended';
    await setAccountStatus(acc.id, nextStatus);
    await loadAccountsDirectory();
    setActionBusyId(null);
  };

  const handleConfirmDeleteAny = async () => {
    if (!deleteTarget) return;
    setDeleteTargetBusy(true);
    setDeleteTargetError('');
    const res = await deleteAnyAccount(deleteTarget.id);
    setDeleteTargetBusy(false);
    if (!res.ok) {
      setDeleteTargetError(res.error ?? 'Failed to delete account.');
      return;
    }
    setDeleteTarget(null);
    await loadAccountsDirectory();
  };

  const serviceRows = useMemo(() => {
    if (adminHealth?.services?.length) {
      return adminHealth.services;
    }
    return INITIAL_SYSTEM_SERVICES.map((srv) => {
      if (
        srv.id === 'srv-face' &&
        state.policySettings.gracefulDegradationQrLocationOnly
      ) {
        return {
          ...srv,
          status: 'degraded' as const,
          detail: 'Graceful fallback active: QR + Location Only bypass enabled',
        };
      }
      return srv;
    });
  }, [adminHealth, state.policySettings.gracefulDegradationQrLocationOnly]);

  return (
    <div className="min-h-dvh flex flex-col overflow-x-clip">
      <TopBar
        contextLabel={`IT Console · ${auth.name} (${auth.universityId})`}
        onMenuClick={() => setDrawerOpen(true)}
        menuLabel="Open IT navigation"
        showMenuBelow="lg"
      />

      {(auth.impersonatedBy || canReturnToIT) && (
        <div
          className="border-b px-4 sm:px-6 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
          style={{
            backgroundColor: 'var(--accent-soft)',
            borderColor: 'var(--accent)',
            color: 'var(--text-primary)',
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-text)' }} />
            <span className="truncate">
              <strong className="font-semibold">IT Support View</strong> · Viewing{' '}
              {auth.name} ({auth.email})
              {auth.impersonatedBy ? ` as ${auth.impersonatedBy.email}` : ''}
            </span>
          </div>
          {canReturnToIT && (
            <button
              type="button"
              onClick={() => void exitITSupportView()}
              className="h-8 px-3 rounded-lg text-xs font-semibold border cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Return to IT Console
            </button>
          )}
        </div>
      )}

      <div className="flex-1 flex flex-col lg:flex-row">
        {/* Desktop Sidebar */}
        <aside
          className="hidden lg:flex lg:flex-col lg:w-60 shrink-0 border-r p-5 justify-between"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="space-y-6">
            <div className="px-2 space-y-0.5">
              <p className="text-xs font-medium" style={{ color: 'var(--accent-text)' }}>
                Security & Registrar
              </p>
              <p
                className="font-display text-sm font-bold truncate"
                style={{ color: 'var(--text-primary)' }}
              >
                {auth.name}
              </p>
              <p
                className="font-mono-tabular text-[11px]"
                style={{ color: 'var(--text-muted)' }}
              >
                MFA-verified session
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
                    className="w-full h-10 px-3 rounded-lg flex items-center justify-between gap-2 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
                    style={{
                      backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                      color: active ? 'var(--accent-text)' : 'var(--text-secondary)',
                    }}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.count !== undefined && item.count > 0 && (
                      <span
                        className="font-mono-tabular text-xs font-semibold shrink-0"
                        style={{ color: 'var(--status-warn)' }}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div
            className="pt-4 border-t text-xs space-y-1"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-muted)',
            }}
          >
            <p className="font-mono-tabular">
              Audit entries: {state.auditLog.length}
            </p>
            <p className="font-mono-tabular">
              QR TTL: {state.policySettings.qrRotationSeconds}s
            </p>
          </div>
        </aside>

        {/* Slide-Out Drawer on Phones & Tablets (<lg) */}
        <ResponsiveDrawer
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          title={auth.name}
          subtitle="IT · MFA-verified session"
          footer={
            <div className="text-xs space-y-1 font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
              <p>Audit entries: {state.auditLog.length}</p>
              <p>QR TTL: {state.policySettings.qrRotationSeconds}s</p>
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
                className="w-full min-h-[44px] px-3.5 rounded-lg flex items-center justify-between gap-2 text-sm font-medium transition-colors cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                  color: active ? 'var(--accent-text)' : 'var(--text-secondary)',
                }}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.count !== undefined && item.count > 0 && (
                  <span
                    className="font-mono-tabular text-xs font-semibold shrink-0"
                    style={{ color: 'var(--status-warn)' }}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </ResponsiveDrawer>

        {/* Main Viewport */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-5 sm:py-6 lg:py-8 pb-safe max-w-[1280px] w-full mx-auto space-y-6">
          {/* 1. FRAUD QUEUE */}
          {view === 'fraud' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="space-y-1">
                  <h1
                    className="font-display text-2xl sm:text-3xl font-bold tracking-tight"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    Fraud review queue
                  </h1>
                  <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                    University-wide flagged events from device mismatches, failed
                    re-verifications, and low biometric match scores.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2.5">
                  <select
                    value={flagTypeFilter}
                    onChange={(e) => setFlagTypeFilter(e.target.value as 'all' | FraudFlagType)}
                    className="h-9 px-3 rounded-lg text-xs border"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value="all">All flag types</option>
                    <option value="device_mismatch">Device mismatch</option>
                    <option value="reverify_failed">Re-verify failed</option>
                    <option value="face_fail">Face fail</option>
                    <option value="qr_replay">QR replay</option>
                  </select>
                  <select
                    value={severityFilter}
                    onChange={(e) => setSeverityFilter(e.target.value as 'all' | FraudSeverity)}
                    className="h-9 px-3 rounded-lg text-xs border"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value="all">All severities</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      setFlagSort((s) => (s === 'newest' ? 'severity' : 'newest'))
                    }
                    className="h-9 px-3 rounded-lg text-xs font-medium border cursor-pointer whitespace-nowrap"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    Sort: {flagSort === 'newest' ? 'Newest' : 'Severity'}
                  </button>
                </div>
              </div>

              <div className="vr-surface rounded-2xl divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {filteredFlags.length === 0 ? (
                  <div className="p-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
                    No flagged events match the active filters.
                  </div>
                ) : (
                  filteredFlags.map((flag) => (
                    <div
                      key={flag.id}
                      className="p-5 space-y-3"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs font-mono-tabular">
                            <span
                              className="font-semibold"
                              style={{
                                color:
                                  flag.severity === 'high'
                                    ? 'var(--status-err)'
                                    : 'var(--status-warn)',
                              }}
                            >
                              {flag.severity} · {flag.flagType.replace('_', ' ')}
                            </span>
                            <span style={{ color: 'var(--text-muted)' }}>·</span>
                            <span style={{ color: 'var(--text-muted)' }}>
                              {flag.courseCode}
                            </span>
                            <span style={{ color: 'var(--text-muted)' }}>·</span>
                            <span style={{ color: 'var(--text-muted)' }}>
                              {formatStamp(flag.createdAt)}
                            </span>
                          </div>
                          <h3
                            className="font-display text-base font-semibold"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {flag.studentName}
                          </h3>
                          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                            {flag.details}
                          </p>
                        </div>

                        <span
                          className="text-xs font-semibold font-mono-tabular"
                          style={{
                            color:
                              flag.resolution === 'resolved' ||
                              flag.resolution === 'dismissed'
                                ? 'var(--status-ok)'
                                : flag.resolution === 'escalated'
                                ? 'var(--status-err)'
                                : 'var(--status-warn)',
                          }}
                        >
                          {flag.resolution}
                        </span>
                      </div>

                      {(flag.resolution === 'pending' ||
                        flag.resolution === 'escalated') && (
                        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                          <input
                            type="text"
                            value={fraudNote[flag.id] ?? ''}
                            onChange={(e) =>
                              setFraudNote((prev) => ({
                                ...prev,
                                [flag.id]: e.target.value,
                              }))
                            }
                            placeholder="Audit note (e.g., ID verified in person)..."
                            className="flex-1 h-9 px-3 rounded-lg text-xs border"
                            style={{
                              backgroundColor: 'var(--bg-surface-alt)',
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-primary)',
                            }}
                          />
                          <div className="flex gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                resolveFraudFlag(
                                  flag.id,
                                  'resolved',
                                  fraudNote[flag.id] || 'Verified by IT'
                                )
                              }
                              className="vr-btn-primary h-9 px-3.5 rounded-lg text-xs cursor-pointer whitespace-nowrap"
                            >
                              Resolve
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                resolveFraudFlag(
                                  flag.id,
                                  'dismissed',
                                  fraudNote[flag.id] || 'False positive'
                                )
                              }
                              className="h-9 px-3 rounded-lg text-xs font-medium border cursor-pointer whitespace-nowrap"
                              style={{
                                borderColor: 'var(--border-strong)',
                                color: 'var(--text-primary)',
                              }}
                            >
                              Dismiss
                            </button>
                            {flag.resolution !== 'escalated' && (
                              <button
                                type="button"
                                onClick={() =>
                                  resolveFraudFlag(
                                    flag.id,
                                    'escalated',
                                    fraudNote[flag.id] || 'Escalated for dean review'
                                  )
                                }
                                className="h-9 px-3 rounded-lg text-xs font-medium border cursor-pointer whitespace-nowrap"
                                style={{
                                  borderColor: 'var(--status-err)',
                                  color: 'var(--status-err)',
                                }}
                              >
                                Escalate
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {flag.reviewedBy && (
                        <p className="text-xs font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
                          Reviewed by {flag.reviewedBy}
                          {flag.resolutionNote ? ` · ${flag.resolutionNote}` : ''}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* 2. DEVICE RE-BIND APPROVALS */}
          {view === 'rebind' && (
            <div className="space-y-6">
              <div className="space-y-1">
                <h1
                  className="font-display text-2xl sm:text-3xl font-bold tracking-tight"
                  style={{ color: 'var(--text-primary)' }}
                >
                  Device re-bind approvals
                </h1>
                <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                  Escalated transfer requests where automated face matching failed
                  twice and manual ID verification is required.
                </p>
              </div>

              <div className="vr-surface rounded-2xl divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {state.rebindRequests.map((req) => (
                  <div
                    key={req.id}
                    className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="space-y-2 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono-tabular">
                        <span style={{ color: 'var(--text-muted)' }}>
                          {req.universityId}
                        </span>
                        <span style={{ color: 'var(--text-muted)' }}>·</span>
                        <span style={{ color: 'var(--text-muted)' }}>
                          {req.verificationMethod === 'admin_manual'
                            ? `Manual ID review (${req.failedFaceAttempts} failed matches)`
                            : 'Self-service Face + OTP'}
                        </span>
                      </div>
                      <h3
                        className="font-display text-base font-semibold"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {req.studentName}
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono-tabular">
                        <div className="vr-surface-alt rounded-lg p-2.5">
                          <span style={{ color: 'var(--text-muted)' }}>Old: </span>
                          <span style={{ color: 'var(--text-secondary)' }}>
                            {req.oldDeviceLabel} ({req.oldDeviceFingerprint})
                          </span>
                        </div>
                        <div className="vr-surface-alt rounded-lg p-2.5">
                          <span style={{ color: 'var(--text-muted)' }}>New: </span>
                          <span style={{ color: 'var(--text-primary)' }}>
                            {req.newDeviceLabel} ({req.newDeviceFingerprint})
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      {req.status === 'pending' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => decideRebindRequest(req.id, 'approved')}
                            className="vr-btn-primary h-9 px-4 rounded-lg text-xs cursor-pointer whitespace-nowrap"
                          >
                            Approve transfer
                          </button>
                          <button
                            type="button"
                            onClick={() => decideRebindRequest(req.id, 'rejected')}
                            className="h-9 px-3.5 rounded-lg text-xs font-semibold border cursor-pointer whitespace-nowrap"
                            style={{
                              borderColor: 'var(--status-err)',
                              color: 'var(--status-err)',
                            }}
                          >
                            Reject
                          </button>
                        </>
                      ) : (
                        <span
                          className="text-xs font-mono-tabular font-semibold"
                          style={{
                            color:
                              req.status === 'approved'
                                ? 'var(--status-ok)'
                                : 'var(--status-err)',
                          }}
                        >
                          {req.status}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 3. ENROLLMENT MANAGEMENT */}
          {view === 'enrollments' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="space-y-1">
                  <h1
                    className="font-display text-2xl sm:text-3xl font-bold tracking-tight"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    Enrollment management
                  </h1>
                  <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                    Review student credentials, open a student dashboard by email,
                    reset biometric vectors, or permanently remove an account.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setImportOpen(true)}
                  className="vr-btn-primary h-10 px-4 rounded-xl text-xs cursor-pointer inline-flex items-center gap-2 whitespace-nowrap"
                >
                  <Upload className="w-4 h-4" />
                  Bulk import CSV
                </button>
              </div>

              {/* Access Student Dashboard by Email */}
              <form
                onSubmit={handleOpenDashboardByEmail}
                className="vr-surface rounded-2xl p-4 sm:p-5 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                  <div className="space-y-1 flex-1 min-w-0">
                    <label
                      htmlFor="it-impersonate-email"
                      className="block text-xs font-semibold"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      Open student dashboard by email
                    </label>
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      Starts a time-limited, audited IT support session using your IT login.
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2 sm:w-[420px] shrink-0">
                    <input
                      id="it-impersonate-email"
                      type="text"
                      value={impersonateEmail}
                      onChange={(e) => {
                        setImpersonateEmail(e.target.value);
                        if (impersonateError) setImpersonateError('');
                      }}
                      placeholder="student@university.edu or matric #"
                      className="flex-1 h-10 px-3.5 rounded-xl text-sm border"
                      style={{
                        backgroundColor: 'var(--bg-surface-alt)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <button
                      type="submit"
                      disabled={impersonateBusy}
                      className="h-10 px-4 rounded-xl text-xs font-semibold border cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-60"
                      style={{
                        backgroundColor: 'var(--accent-soft)',
                        borderColor: 'var(--accent)',
                        color: 'var(--accent-text)',
                      }}
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      {impersonateBusy ? 'Opening…' : 'Open dashboard'}
                    </button>
                  </div>
                </div>
                {impersonateError && (
                  <p className="text-xs flex items-center gap-1.5 font-medium" style={{ color: 'var(--status-err)' }}>
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    {impersonateError}
                  </p>
                )}
              </form>

              <div className="relative max-w-sm">
                <Search
                  className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2"
                  style={{ color: 'var(--text-muted)' }}
                />
                <input
                  type="text"
                  value={enrollSearch}
                  onChange={(e) => setEnrollSearch(e.target.value)}
                  placeholder="Search by name, matric #, email, phone, dept, or level..."
                  className="w-full h-10 pl-9 pr-3 rounded-xl text-sm border"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              {/* Phone Stacked Enrollment Cards (<md) */}
              <div className="md:hidden space-y-3">
                {students.map((stu) => (
                  <article key={stu.id} className="vr-surface rounded-2xl p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <h3 className="font-display text-sm font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                          {stu.name}
                        </h3>
                        <p className="font-mono-tabular text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                          {stu.matricNumber ?? stu.universityId} · {stu.department}
                          {stu.level ? ` · ${stu.level}` : ''}
                        </p>
                        {stu.phone && (
                          <p className="font-mono-tabular text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                            {stu.phone}
                            {stu.verifiedVia ? ` · verified (${stu.verifiedVia})` : ''}
                          </p>
                        )}
                      </div>
                      <span
                        className="text-xs font-mono-tabular font-semibold shrink-0"
                        style={{
                          color:
                            stu.embeddingStatus === 'active'
                              ? 'var(--status-ok)'
                              : stu.embeddingStatus === 'deleted'
                              ? 'var(--status-err)'
                              : 'var(--status-warn)',
                        }}
                      >
                        {stu.embeddingStatus}
                      </span>
                    </div>

                    <div
                      className="pt-2.5 border-t grid grid-cols-2 gap-2 text-[11px] font-mono-tabular"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <div className="min-w-0">
                        <div className="font-sans" style={{ color: 'var(--text-muted)' }}>Consent</div>
                        <div className="truncate mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                          {stu.consentRecordId ?? '—'}
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="font-sans" style={{ color: 'var(--text-muted)' }}>Device</div>
                        <div className="truncate mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                          {stu.boundDeviceFingerprint ?? 'Unbound'}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void openStudentReview(stu.id)}
                        className="flex-1 min-h-[40px] px-3 rounded-lg text-xs font-semibold border cursor-pointer inline-flex items-center justify-center gap-1.5"
                        style={{
                          backgroundColor: 'var(--accent-soft)',
                          borderColor: 'var(--accent)',
                          color: 'var(--accent-text)',
                        }}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Review
                      </button>
                      <button
                        type="button"
                        onClick={() => resetEnrollment(stu.id)}
                        className="flex-1 min-h-[40px] px-3 rounded-lg text-xs font-medium border cursor-pointer inline-flex items-center justify-center gap-1.5"
                        style={{
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Reset
                      </button>
                      {stu.embeddingStatus !== 'deleted' && (
                        <button
                          type="button"
                          onClick={() => requestDataDeletion(stu.id)}
                          className="flex-1 min-h-[40px] px-3 rounded-lg text-xs font-medium border cursor-pointer inline-flex items-center justify-center gap-1.5"
                          style={{
                            borderColor: 'var(--status-err)',
                            color: 'var(--status-err)',
                          }}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Purge
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>

              {/* Tablet & Desktop Table (md+) */}
              <div className="hidden md:block vr-surface rounded-2xl overflow-x-auto">
                <table className="w-full text-sm border-collapse min-w-[680px]">
                  <thead>
                    <tr
                      className="border-b text-xs text-left"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      <th className="px-5 py-3 font-medium">Student</th>
                      <th className="px-5 py-3 font-medium">Vector status</th>
                      <th className="px-5 py-3 font-medium">Consent record</th>
                      <th className="px-5 py-3 font-medium">Bound device</th>
                      <th className="px-5 py-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                    {students.map((stu) => (
                      <tr key={stu.id} style={{ borderColor: 'var(--border-subtle)' }}>
                        <td className="px-5 py-3.5">
                          <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {stu.name}
                          </div>
                          <div className="font-mono-tabular text-xs" style={{ color: 'var(--text-muted)' }}>
                            {stu.matricNumber ?? stu.universityId} · {stu.department}
                            {stu.level ? ` · ${stu.level}` : ''}
                          </div>
                          {(stu.phone || stu.verifiedVia) && (
                            <div className="font-mono-tabular text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                              {stu.phone ?? stu.email}
                              {stu.verifiedVia ? ` · OTP verified (${stu.verifiedVia})` : ''}
                            </div>
                          )}
                        </td>
                        <td
                          className="px-5 py-3.5 text-xs font-mono-tabular font-semibold"
                          style={{
                            color:
                              stu.embeddingStatus === 'active'
                                ? 'var(--status-ok)'
                                : stu.embeddingStatus === 'deleted'
                                ? 'var(--status-err)'
                                : 'var(--status-warn)',
                          }}
                        >
                          {stu.embeddingStatus}
                        </td>
                        <td className="px-5 py-3.5 font-mono-tabular text-xs" style={{ color: 'var(--text-secondary)' }}>
                          {stu.consentRecordId ?? '—'}
                        </td>
                        <td className="px-5 py-3.5 font-mono-tabular text-xs" style={{ color: 'var(--text-secondary)' }}>
                          {stu.boundDeviceFingerprint ?? 'Unbound'}
                        </td>
                        <td className="px-5 py-3.5 text-right space-x-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => void openStudentReview(stu.id)}
                            className="h-8 px-2.5 rounded-lg text-xs font-semibold border cursor-pointer inline-flex items-center gap-1"
                            style={{
                              backgroundColor: 'var(--accent-soft)',
                              borderColor: 'var(--accent)',
                              color: 'var(--accent-text)',
                            }}
                          >
                            <Eye className="w-3 h-3" />
                            Review
                          </button>
                          <button
                            type="button"
                            onClick={() => resetEnrollment(stu.id)}
                            className="h-8 px-2.5 rounded-lg text-xs font-medium border cursor-pointer inline-flex items-center gap-1"
                            style={{
                              borderColor: 'var(--border-strong)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            <RefreshCw className="w-3 h-3" />
                            Reset
                          </button>
                          {stu.embeddingStatus !== 'deleted' && (
                            <button
                              type="button"
                              onClick={() => requestDataDeletion(stu.id)}
                              className="h-8 px-2.5 rounded-lg text-xs font-medium border cursor-pointer inline-flex items-center gap-1"
                              style={{
                                borderColor: 'var(--status-err)',
                                color: 'var(--status-err)',
                              }}
                            >
                              <Trash2 className="w-3 h-3" />
                              Purge
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 4. IMMUTABLE AUDIT LOG */}
          {view === 'audit' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="space-y-1">
                  <h1
                    className="font-display text-2xl sm:text-3xl font-bold tracking-tight"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    Immutable audit log
                  </h1>
                  <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                    Append-only timestamped ledger covering logins, check-ins,
                    overrides, cancellations, re-binds, and policy changes.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2.5">
                  <select
                    value={auditCategory}
                    onChange={(e) => setAuditCategory(e.target.value as 'all' | AuditCategory)}
                    className="h-9 px-3 rounded-lg text-xs border"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value="all">All categories</option>
                    <option value="auth">Auth</option>
                    <option value="checkin">Check-in</option>
                    <option value="override">Override</option>
                    <option value="cancel">Cancellation</option>
                    <option value="fraud">Fraud</option>
                    <option value="rebind">Re-bind</option>
                    <option value="enrollment">Enrollment</option>
                    <option value="system">System</option>
                  </select>
                  <div className="relative min-w-[200px]">
                    <Search
                      className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2"
                      style={{ color: 'var(--text-muted)' }}
                    />
                    <input
                      type="text"
                      value={auditSearch}
                      onChange={(e) => setAuditSearch(e.target.value)}
                      placeholder="Filter actor or event..."
                      className="w-full h-9 pl-8 pr-3 rounded-lg text-xs border"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* SHA-256 Hash-Chain Integrity Bar */}
              <div
                className="vr-surface rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border"
                style={{
                  borderColor:
                    chainStatus && !chainStatus.valid
                      ? 'var(--status-err)'
                      : 'var(--border-subtle)',
                }}
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    {chainStatus && !chainStatus.valid ? (
                      <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: 'var(--status-err)' }} />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--status-ok)' }} />
                    )}
                    <span style={{ color: 'var(--text-primary)' }}>
                      {chainStatus
                        ? chainStatus.valid
                          ? `Hash chain intact (${chainStatus.verifiedCount} records verified)`
                          : `Integrity mismatch at ${chainStatus.brokenAtId}`
                        : 'SHA-256 hash-chained audit ledger'}
                    </span>
                  </div>
                  <p className="text-xs font-mono-tabular truncate pl-6" style={{ color: 'var(--text-muted)' }}>
                    {chainStatus ? `Head hash: ${chainStatus.headHash.slice(0, 24)}…` : 'Click verify to recompute every link from GENESIS.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void verifyAuditChain()}
                  className="h-9 px-3.5 rounded-lg text-xs font-semibold border cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                  style={{
                    backgroundColor: 'var(--bg-surface-alt)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Verify Hash Chain
                </button>
              </div>

              <div className="vr-surface rounded-2xl divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {filteredAudit.map((entry) => (
                  <div
                    key={entry.id}
                    className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-2 text-xs"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="font-semibold text-sm font-display"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {entry.action}
                        </span>
                        <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>
                          ·
                        </span>
                        <span className="font-mono-tabular" style={{ color: 'var(--accent-text)' }}>
                          {entry.category}
                        </span>
                        <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>
                          ·
                        </span>
                        <span style={{ color: 'var(--text-secondary)' }}>
                          {entry.actorName} ({entry.actorRole})
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        {entry.details}
                      </p>
                    </div>
                    <span
                      className="font-mono-tabular whitespace-nowrap shrink-0"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {formatStamp(entry.timestamp)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 5. SYSTEM HEALTH & GRACEFUL DEGRADATION */}
          {view === 'health' && (
            <div className="space-y-6">
              <div className="space-y-1">
                <h1
                  className="font-display text-2xl sm:text-3xl font-bold tracking-tight"
                  style={{ color: 'var(--text-primary)' }}
                >
                  System health & resilience
                </h1>
                <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                  Monitor service reliability and activate one-click graceful
                  degradation fallbacks during campus outages without redeploying.
                </p>
              </div>

              {/* Feature Flag Controls */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="vr-surface rounded-2xl p-6 flex flex-col justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3">
                      <h2
                        className="font-display text-base font-bold"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        QR + Location Only fallback
                      </h2>
                      <span
                        className="text-xs font-mono-tabular font-semibold"
                        style={{
                          color: state.policySettings
                            .gracefulDegradationQrLocationOnly
                            ? 'var(--status-warn)'
                            : 'var(--status-ok)',
                        }}
                      >
                        {state.policySettings.gracefulDegradationQrLocationOnly
                          ? 'Active'
                          : 'Standby'}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      If face-match latency spikes, temporarily skip biometric
                      capture so classes keep running. Check-ins are tagged as
                      degraded verification in the audit log.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={toggleGracefulDegradation}
                    className="h-10 px-4 rounded-xl text-xs font-semibold cursor-pointer border transition-colors"
                    style={
                      state.policySettings.gracefulDegradationQrLocationOnly
                        ? {
                            backgroundColor: 'var(--accent)',
                            color: 'var(--accent-ink)',
                            borderColor: 'var(--accent)',
                          }
                        : {
                            backgroundColor: 'var(--bg-surface-alt)',
                            borderColor: 'var(--border-strong)',
                            color: 'var(--text-primary)',
                          }
                    }
                  >
                    {state.policySettings.gracefulDegradationQrLocationOnly
                      ? 'Restore full 4-factor verification'
                      : 'Enable QR + Location fallback'}
                  </button>
                </div>

                <div className="vr-surface rounded-2xl p-6 flex flex-col justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3">
                      <h2
                        className="font-display text-base font-bold"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        Device-binding enforcement
                      </h2>
                      <span
                        className="text-xs font-mono-tabular font-semibold"
                        style={{
                          color: state.policySettings.deviceBindingEnforced
                            ? 'var(--status-ok)'
                            : 'var(--status-warn)',
                        }}
                      >
                        {state.policySettings.deviceBindingEnforced
                          ? 'Enforced'
                          : 'Paused'}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      Temporarily suspend strict single-device hard-locks
                      university-wide if an OS update alters hardware identifiers.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={toggleDeviceBinding}
                    className="h-10 px-4 rounded-xl text-xs font-semibold cursor-pointer border transition-colors"
                    style={
                      !state.policySettings.deviceBindingEnforced
                        ? {
                            backgroundColor: 'var(--accent)',
                            color: 'var(--accent-ink)',
                            borderColor: 'var(--accent)',
                          }
                        : {
                            backgroundColor: 'var(--bg-surface-alt)',
                            borderColor: 'var(--border-strong)',
                            color: 'var(--text-primary)',
                          }
                    }
                  >
                    {state.policySettings.deviceBindingEnforced
                      ? 'Pause device-binding flag'
                      : 'Re-enable strict device binding'}
                  </button>
                </div>
              </div>

              {/* Service Health Table */}
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                  Backend service telemetry
                </h2>
                <button
                  type="button"
                  onClick={() => void refreshAdminHealth()}
                  className="h-8 px-3 rounded-lg text-xs font-medium border cursor-pointer inline-flex items-center gap-1.5"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <RefreshCw className="w-3 h-3" />
                  Refresh metrics
                </button>
              </div>
              <div className="vr-surface rounded-2xl divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {serviceRows.map((srv) => (
                  <div
                    key={srv.id}
                    className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        {srv.status === 'nominal' ? (
                          <CheckCircle2
                            className="w-4 h-4 shrink-0"
                            style={{ color: 'var(--status-ok)' }}
                          />
                        ) : (
                          <AlertTriangle
                            className="w-4 h-4 shrink-0"
                            style={{ color: 'var(--status-warn)' }}
                          />
                        )}
                        <span
                          className="font-semibold text-sm"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {srv.name}
                        </span>
                      </div>
                      <p className="text-xs pl-6" style={{ color: 'var(--text-muted)' }}>
                        {srv.detail}
                      </p>
                    </div>
                    <div
                      className="flex items-center gap-4 text-xs font-mono-tabular pl-6 sm:pl-0 shrink-0"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <span>{srv.latencyMs}ms</span>
                      <span>{srv.errorRatePct.toFixed(2)}% err</span>
                      <span
                        className="font-semibold"
                        style={{
                          color:
                            srv.status === 'nominal'
                              ? 'var(--status-ok)'
                              : 'var(--status-warn)',
                        }}
                      >
                        {srv.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Active Backend Security Safeguards */}
              {adminHealth?.safeguards && (
                <div className="vr-surface rounded-2xl p-5 sm:p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-display text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                      Enforced backend safeguards
                    </h2>
                    <span className="text-xs font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
                      IT auth: {adminHealth.metrics.itUsingEnvOverride ? 'env secret override' : 'scrypt claimed hash'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                    {adminHealth.safeguards.map((sg) => (
                      <div
                        key={sg.id}
                        className="vr-surface-alt rounded-xl px-3.5 py-2.5 flex items-center gap-2.5"
                      >
                        <CheckCircle2
                          className="w-3.5 h-3.5 shrink-0"
                          style={{ color: sg.active ? 'var(--status-ok)' : 'var(--status-warn)' }}
                        />
                        <span style={{ color: 'var(--text-primary)' }}>{sg.label}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 3B. ALL ACCOUNTS DIRECTORY (Students, Teachers, IT) */}
          {view === 'accounts' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="space-y-1">
                  <h1
                    className="font-display text-2xl sm:text-3xl font-bold tracking-tight"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    All accounts
                  </h1>
                  <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                    Manage every Student, Teacher, and IT account — view their dashboard,
                    suspend or restore login access, or permanently remove them from the database.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void loadAccountsDirectory()}
                  disabled={accountsLoading}
                  className="h-10 px-4 rounded-xl text-xs font-semibold border cursor-pointer inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-60"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${accountsLoading ? 'animate-spin' : ''}`} />
                  {accountsLoading ? 'Refreshing…' : 'Refresh from DB'}
                </button>
              </div>

              {/* Active Database Source Banner */}
              <div
                className="vr-surface rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border"
                style={{
                  borderColor:
                    accountsDir?.source === 'mongodb'
                      ? 'var(--status-ok)'
                      : 'var(--status-warn)',
                }}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <Database
                    className="w-5 h-5 shrink-0 mt-0.5"
                    style={{
                      color:
                        accountsDir?.source === 'mongodb'
                          ? 'var(--status-ok)'
                          : 'var(--status-warn)',
                    }}
                  />
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {accountsDir?.source === 'mongodb'
                        ? `Live MongoDB connected (${accountsDir.mongo.dbName}${accountsDir.mongo.latencyMs !== null ? ` · ${accountsDir.mongo.latencyMs}ms` : ''})`
                        : accountsDir
                        ? `Using local fallback store (${accountsDir.mongo.dbName})`
                        : 'Checking database connection…'}
                    </div>
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {accountsDir?.source === 'mongodb'
                        ? 'Suspensions, new accounts, and permanent deletions apply directly to MongoDB.'
                        : accountsDir?.mongo.detail ||
                          'Loading live credential storage details from the server.'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  {accountsDir && accountsDir.source !== 'mongodb' && (
                    <button
                      type="button"
                      onClick={() => void handleReconnectMongo()}
                      disabled={mongoReconnecting}
                      className="h-9 px-3.5 rounded-lg text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
                      style={{
                        backgroundColor: 'var(--accent)',
                        color: '#ffffff',
                      }}
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${mongoReconnecting ? 'animate-spin' : ''}`} />
                      {mongoReconnecting ? 'Connecting…' : 'Retry MongoDB'}
                    </button>
                  )}
                  <span
                    className="font-mono-tabular text-xs font-semibold shrink-0"
                    style={{ color: 'var(--accent-text)' }}
                  >
                    {accountsDir?.total ?? allAccounts.length} total
                  </span>
                </div>
              </div>

              {accountsError && (
                <p className="text-xs flex items-center gap-1.5 font-medium" style={{ color: 'var(--status-err)' }}>
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  {accountsError}
                </p>
              )}

              {/* Role/Status Filter Bar + Search */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: 'all', label: `All (${allAccounts.length})` },
                      { id: 'student', label: `Students (${accountCounts.student})` },
                      { id: 'teacher', label: `Teachers (${accountCounts.teacher})` },
                      { id: 'it', label: `IT (${accountCounts.it})` },
                      { id: 'suspended', label: `Suspended (${accountCounts.suspended})` },
                    ] as const
                  ).map((filter) => {
                    const active = accountRoleFilter === filter.id;
                    return (
                      <button
                        key={filter.id}
                        type="button"
                        onClick={() => setAccountRoleFilter(filter.id)}
                        className="h-9 px-3 rounded-lg text-xs font-semibold border cursor-pointer whitespace-nowrap transition-colors"
                        style={{
                          backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                          borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                          color: active ? 'var(--accent-text)' : 'var(--text-secondary)',
                        }}
                      >
                        {filter.label}
                      </button>
                    );
                  })}
                </div>

                <div className="relative md:w-72 shrink-0">
                  <Search
                    className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2"
                    style={{ color: 'var(--text-muted)' }}
                  />
                  <input
                    type="text"
                    value={accountSearch}
                    onChange={(e) => setAccountSearch(e.target.value)}
                    placeholder="Search name, email, ID, dept..."
                    className="w-full h-9 pl-9 pr-3 rounded-lg text-xs border"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              </div>

              {/* Mobile Stacked Cards (<md) */}
              <div className="md:hidden space-y-3">
                {filteredAccounts.length === 0 ? (
                  <div className="vr-surface rounded-2xl p-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
                    No accounts match your filter.
                  </div>
                ) : (
                  filteredAccounts.map((acc) => {
                    const isSelf = acc.id === auth.userId;
                    const isSuspended = acc.accountStatus === 'suspended';
                    const isLastIT = acc.role === 'it' && accountCounts.it <= 1;
                    const busy = actionBusyId === acc.id;
                    return (
                      <article key={acc.id} className="vr-surface rounded-2xl p-4 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="font-display text-sm font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                              {acc.name}
                              {isSelf && (
                                <span className="ml-1.5 font-mono-tabular text-[11px]" style={{ color: 'var(--accent-text)' }}>
                                  (you)
                                </span>
                              )}
                            </h3>
                            <p className="font-mono-tabular text-xs break-all" style={{ color: 'var(--text-muted)' }}>
                              {acc.email}
                            </p>
                          </div>
                          <span
                            className="text-[11px] font-mono-tabular font-semibold uppercase shrink-0"
                            style={{
                              color: isSuspended
                                ? 'var(--status-err)'
                                : acc.role === 'it'
                                ? 'var(--accent-text)'
                                : 'var(--status-ok)',
                            }}
                          >
                            {isSuspended ? 'suspended' : acc.role}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-mono-tabular" style={{ color: 'var(--text-secondary)' }}>
                          <span>{acc.matricNumber ?? acc.universityId}</span>
                          <span>·</span>
                          <span>{acc.department}</span>
                          <span>·</span>
                          <span style={{ color: acc.authMethod === 'unconfigured' ? 'var(--status-warn)' : 'var(--text-muted)' }}>
                            {acc.authMethod === 'env_override'
                              ? 'env secret'
                              : acc.authMethod === 'scrypt_hash'
                              ? 'scrypt hash'
                              : 'no password'}
                          </span>
                        </div>

                        <div className="flex flex-wrap gap-2 pt-1">
                          <button
                            type="button"
                            disabled={isSelf || busy}
                            onClick={() => void openAccountDashboardAsIT(acc.id)}
                            className="flex-1 min-h-[38px] px-2.5 rounded-lg text-xs font-semibold border cursor-pointer inline-flex items-center justify-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                            style={{
                              backgroundColor: 'var(--accent-soft)',
                              borderColor: 'var(--accent)',
                              color: 'var(--accent-text)',
                            }}
                          >
                            <LogIn className="w-3.5 h-3.5" />
                            View
                          </button>
                          <button
                            type="button"
                            disabled={isSelf || busy}
                            onClick={() => void handleToggleSuspend(acc)}
                            className="flex-1 min-h-[38px] px-2.5 rounded-lg text-xs font-medium border cursor-pointer inline-flex items-center justify-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                            style={{
                              borderColor: isSuspended ? 'var(--status-ok)' : 'var(--status-warn)',
                              color: isSuspended ? 'var(--status-ok)' : 'var(--status-warn)',
                            }}
                          >
                            <Ban className="w-3.5 h-3.5" />
                            {isSuspended ? 'Restore' : 'Suspend'}
                          </button>
                          <button
                            type="button"
                            disabled={isSelf || isLastIT || busy}
                            onClick={() => {
                              setDeleteTarget(acc);
                              setDeleteTargetError('');
                            }}
                            className="min-h-[38px] px-3 rounded-lg text-xs font-medium border cursor-pointer inline-flex items-center justify-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                            style={{
                              borderColor: 'var(--status-err)',
                              color: 'var(--status-err)',
                            }}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete
                          </button>
                        </div>
                      </article>
                    );
                  })
                )}
              </div>

              {/* Tablet & Desktop Table (md+) */}
              <div className="hidden md:block vr-surface rounded-2xl overflow-x-auto">
                <table className="w-full text-sm border-collapse min-w-[780px]">
                  <thead>
                    <tr
                      className="border-b text-xs text-left"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      <th className="px-5 py-3 font-medium">Account</th>
                      <th className="px-4 py-3 font-medium">Role</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium">Credential</th>
                      <th className="px-5 py-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                    {filteredAccounts.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-5 py-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
                          No accounts match your filter.
                        </td>
                      </tr>
                    ) : (
                      filteredAccounts.map((acc) => {
                        const isSelf = acc.id === auth.userId;
                        const isSuspended = acc.accountStatus === 'suspended';
                        const isLastIT = acc.role === 'it' && accountCounts.it <= 1;
                        const busy = actionBusyId === acc.id;
                        return (
                          <tr key={acc.id} style={{ borderColor: 'var(--border-subtle)' }}>
                            <td className="px-5 py-3.5">
                              <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                                {acc.name}
                                {isSelf && (
                                  <span className="ml-2 font-mono-tabular text-[11px]" style={{ color: 'var(--accent-text)' }}>
                                    (you)
                                  </span>
                                )}
                              </div>
                              <div className="font-mono-tabular text-xs" style={{ color: 'var(--text-muted)' }}>
                                {acc.email} · {acc.matricNumber ?? acc.universityId} · {acc.department}
                              </div>
                            </td>
                            <td className="px-4 py-3.5 font-mono-tabular text-xs font-semibold uppercase" style={{ color: acc.role === 'it' ? 'var(--accent-text)' : 'var(--text-primary)' }}>
                              {acc.role}
                            </td>
                            <td
                              className="px-4 py-3.5 font-mono-tabular text-xs font-semibold"
                              style={{ color: isSuspended ? 'var(--status-err)' : 'var(--status-ok)' }}
                            >
                              {isSuspended ? 'Suspended' : 'Active'}
                            </td>
                            <td
                              className="px-4 py-3.5 font-mono-tabular text-xs"
                              style={{ color: acc.authMethod === 'unconfigured' ? 'var(--status-warn)' : 'var(--text-secondary)' }}
                            >
                              {acc.authMethod === 'env_override'
                                ? 'Env secret'
                                : acc.authMethod === 'scrypt_hash'
                                ? 'scrypt hash'
                                : 'Not set'}
                            </td>
                            <td className="px-5 py-3.5 text-right space-x-2 whitespace-nowrap">
                              <button
                                type="button"
                                disabled={isSelf || busy}
                                onClick={() => void openAccountDashboardAsIT(acc.id)}
                                className="h-8 px-2.5 rounded-lg text-xs font-semibold border cursor-pointer inline-flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                                style={{
                                  backgroundColor: 'var(--accent-soft)',
                                  borderColor: 'var(--accent)',
                                  color: 'var(--accent-text)',
                                }}
                                title={isSelf ? 'Currently signed in' : `Open ${acc.role} dashboard`}
                              >
                                <LogIn className="w-3 h-3" />
                                View
                              </button>
                              <button
                                type="button"
                                disabled={isSelf || busy}
                                onClick={() => void handleToggleSuspend(acc)}
                                className="h-8 px-2.5 rounded-lg text-xs font-medium border cursor-pointer inline-flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                                style={{
                                  borderColor: isSuspended ? 'var(--status-ok)' : 'var(--status-warn)',
                                  color: isSuspended ? 'var(--status-ok)' : 'var(--status-warn)',
                                }}
                                title={isSelf ? 'Cannot suspend your own account' : isSuspended ? 'Restore login' : 'Suspend login'}
                              >
                                <Ban className="w-3 h-3" />
                                {isSuspended ? 'Reactivate' : 'Suspend'}
                              </button>
                              <button
                                type="button"
                                disabled={isSelf || isLastIT || busy}
                                onClick={() => {
                                  setDeleteTarget(acc);
                                  setDeleteTargetError('');
                                }}
                                className="h-8 px-2.5 rounded-lg text-xs font-medium border cursor-pointer inline-flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                                style={{
                                  borderColor: 'var(--status-err)',
                                  color: 'var(--status-err)',
                                }}
                                title={isSelf ? 'Cannot delete your own account' : isLastIT ? 'Cannot delete last IT admin' : 'Permanently delete account'}
                              >
                                <Trash2 className="w-3 h-3" />
                                Delete
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Add IT Staff Member */}
              <form
                onSubmit={handleCreateITStaff}
                className="vr-surface rounded-2xl p-6 space-y-4 max-w-3xl"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 text-base font-display font-bold" style={{ color: 'var(--text-primary)' }}>
                    <UserPlus className="w-4 h-4" style={{ color: 'var(--accent-text)' }} />
                    Add IT staff member
                  </div>
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    New IT accounts sign in with mandatory MFA and can manage all student, teacher, and IT accounts.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="it-new-name" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Full name
                    </label>
                    <input
                      id="it-new-name"
                      type="text"
                      value={itStaffName}
                      onChange={(e) => setItStaffName(e.target.value)}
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
                    <label htmlFor="it-new-email" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                      IT email
                    </label>
                    <input
                      id="it-new-email"
                      type="email"
                      value={itStaffEmail}
                      onChange={(e) => setItStaffEmail(e.target.value)}
                      placeholder="jordan.patel@university.edu"
                      className="w-full h-10 px-3 rounded-xl text-sm border"
                      style={{
                        backgroundColor: 'var(--bg-surface-alt)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="it-new-id" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Staff badge ID (optional)
                    </label>
                    <input
                      id="it-new-id"
                      type="text"
                      value={itStaffId}
                      onChange={(e) => setItStaffId(e.target.value)}
                      placeholder="IT-209"
                      className="w-full h-10 px-3 rounded-xl text-sm font-mono-tabular border"
                      style={{
                        backgroundColor: 'var(--bg-surface-alt)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="it-new-dept" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Department
                    </label>
                    <input
                      id="it-new-dept"
                      type="text"
                      value={itStaffDept}
                      onChange={(e) => setItStaffDept(e.target.value)}
                      placeholder="Information Security"
                      className="w-full h-10 px-3 rounded-xl text-sm border"
                      style={{
                        backgroundColor: 'var(--bg-surface-alt)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <label htmlFor="it-new-pass" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Initial password (min 8 characters)
                    </label>
                    <PasswordInput
                      id="it-new-pass"
                      value={itStaffPass}
                      onChange={(e) => setItStaffPass(e.target.value)}
                      placeholder="Strong password"
                      className="w-full h-10 px-3 rounded-xl text-sm border"
                      style={{
                        backgroundColor: 'var(--bg-surface-alt)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>
                </div>
                {itStaffError && (
                  <p className="text-xs flex items-center gap-1.5 font-medium" style={{ color: 'var(--status-err)' }}>
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    {itStaffError}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={itStaffBusy}
                  className="vr-btn-primary h-10 px-4 rounded-xl text-xs cursor-pointer inline-flex items-center gap-2 disabled:opacity-60"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  {itStaffBusy ? 'Adding…' : 'Create IT account'}
                </button>
              </form>
            </div>
          )}

          {/* 6. POLICY SETTINGS */}
          {view === 'settings' && (
            <div className="space-y-6 max-w-2xl">
              <div className="space-y-1">
                <h1
                  className="font-display text-2xl sm:text-3xl font-bold tracking-tight"
                  style={{ color: 'var(--text-primary)' }}
                >
                  Policy thresholds
                </h1>
                <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                  Tune university verification strictness without a code change.
                  Updates immediately apply to QR rotation and Student checks.
                </p>
              </div>

              <div className="vr-surface rounded-2xl p-6 space-y-6">
                {[
                  {
                    label: 'Face match cosine similarity threshold',
                    value: faceThreshold,
                    display: faceThreshold.toFixed(2),
                    min: 0.75,
                    max: 0.95,
                    step: 0.01,
                    onChange: setFaceThreshold,
                  },
                  {
                    label: 'QR code rotation interval',
                    value: qrInterval,
                    display: `${qrInterval}s`,
                    min: 10,
                    max: 30,
                    step: 1,
                    onChange: setQrInterval,
                  },
                  {
                    label: 'Beacon / GPS proximity radius',
                    value: beaconRadius,
                    display: `${beaconRadius}m`,
                    min: 8,
                    max: 25,
                    step: 1,
                    onChange: setBeaconRadius,
                  },
                  {
                    label: 'Random re-verification session threshold',
                    value: reverifyMins,
                    display: `${reverifyMins} min`,
                    min: 15,
                    max: 90,
                    step: 5,
                    onChange: setReverifyMins,
                  },
                ].map((ctrl) => (
                  <div key={ctrl.label} className="space-y-2">
                    <div className="flex items-center justify-between text-sm">
                      <span style={{ color: 'var(--text-primary)' }}>
                        {ctrl.label}
                      </span>
                      <span
                        className="font-mono-tabular font-semibold"
                        style={{ color: 'var(--accent-text)' }}
                      >
                        {ctrl.display}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={ctrl.min}
                      max={ctrl.max}
                      step={ctrl.step}
                      value={ctrl.value}
                      onChange={(e) => ctrl.onChange(Number(e.target.value))}
                      className="vr-slider w-full cursor-pointer"
                    />
                  </div>
                ))}

                <button
                  type="button"
                  onClick={() =>
                    updatePolicySettings({
                      faceSimilarityThreshold: faceThreshold,
                      qrRotationSeconds: qrInterval,
                      beaconRadiusMeters: beaconRadius,
                      reverifyIntervalMinutes: reverifyMins,
                    })
                  }
                  className="vr-btn-primary w-full h-11 rounded-xl text-sm cursor-pointer"
                >
                  Save & apply thresholds
                </button>
              </div>

              <div className="vr-surface rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Manage all accounts
                  </p>
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    View, suspend, inspect dashboards, or delete any Student, Teacher, or IT account ({accountsDir?.total ?? allAccounts.length} total).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setView('accounts')}
                  className="h-9 px-4 rounded-xl text-xs font-semibold border cursor-pointer whitespace-nowrap shrink-0"
                  style={{
                    backgroundColor: 'var(--accent-soft)',
                    borderColor: 'var(--accent)',
                    color: 'var(--accent-text)',
                  }}
                >
                  Open Accounts
                </button>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* BULK IMPORT CSV MODAL (Bottom Sheet on Phones) */}
      {importOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/70 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="vr-surface rounded-t-2xl sm:rounded-2xl max-w-xl w-full max-h-[92dvh] overflow-y-auto p-5 sm:p-6 pb-safe space-y-4">
            <div className="sm:hidden w-10 h-1 rounded-full mx-auto -mt-1" style={{ backgroundColor: 'var(--border-strong)' }} />
            <div className="flex items-center justify-between">
              <h3
                className="font-display text-lg font-bold"
                style={{ color: 'var(--text-primary)' }}
              >
                Bulk import student roster (CSV)
              </h3>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="h-9 w-9 rounded-lg inline-flex items-center justify-center cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 text-xs">
              <span style={{ color: 'var(--text-muted)' }}>
                Format: Name, University ID, Email, Department
              </span>
              <label
                className="h-8 px-3 rounded-lg border inline-flex items-center gap-1.5 cursor-pointer font-medium"
                style={{
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                <Upload className="w-3.5 h-3.5" />
                Upload .csv
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={handleFileUpload}
                />
              </label>
            </div>

            <textarea
              rows={4}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="w-full p-3 rounded-xl font-mono-tabular text-xs border resize-none"
              style={{
                backgroundColor: 'var(--bg-surface-alt)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />

            <div className="vr-surface-alt rounded-xl p-3 space-y-1.5 max-h-40 overflow-y-auto text-xs font-mono-tabular">
              {parsedImportRows.map((row, idx) => (
                <div
                  key={`${row.universityId}-${idx}`}
                  className="flex justify-between gap-2"
                >
                  <span style={{ color: row.valid ? 'var(--text-primary)' : 'var(--status-err)' }}>
                    {row.name || 'Invalid row'} · {row.universityId || 'No ID'}
                  </span>
                  <span style={{ color: row.valid ? 'var(--status-ok)' : 'var(--status-err)' }}>
                    {row.valid ? 'valid' : 'invalid'}
                  </span>
                </div>
              ))}
            </div>

            <button
              type="button"
              disabled={!parsedImportRows.some((r) => r.valid)}
              onClick={() => {
                bulkImportStudents(parsedImportRows.filter((r) => r.valid));
                setImportOpen(false);
              }}
              className="vr-btn-primary w-full h-11 rounded-xl text-sm cursor-pointer"
            >
              Import {parsedImportRows.filter((r) => r.valid).length} valid record(s)
            </button>
          </div>
        </div>
      )}

      {/* STUDENT REVIEW & PERMANENT DELETE MODAL */}
      {reviewStudentId && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/70 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="vr-surface rounded-t-2xl sm:rounded-2xl max-w-xl w-full max-h-[92dvh] overflow-y-auto p-5 sm:p-6 pb-safe space-y-5">
            <div className="sm:hidden w-10 h-1 rounded-full mx-auto -mt-1" style={{ backgroundColor: 'var(--border-strong)' }} />
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-0.5 min-w-0">
                <h3
                  className="font-display text-lg font-bold truncate"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {reviewData?.student.name ?? 'Student record review'}
                </h3>
                <p className="font-mono-tabular text-xs" style={{ color: 'var(--text-muted)' }}>
                  {reviewData
                    ? `${reviewData.student.matricNumber ?? reviewData.student.universityId} · ${reviewData.student.department}`
                    : 'Loading account & credentials…'}
                </p>
              </div>
              <button
                type="button"
                onClick={closeStudentReview}
                className="h-9 w-9 rounded-lg inline-flex items-center justify-center cursor-pointer shrink-0"
                style={{ color: 'var(--text-secondary)' }}
                aria-label="Close review modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {reviewLoading ? (
              <div className="py-10 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
                Loading student credentials and records…
              </div>
            ) : reviewData ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="vr-surface-alt rounded-xl p-3.5 space-y-1">
                    <div style={{ color: 'var(--text-muted)' }}>Email</div>
                    <div className="font-mono-tabular break-all" style={{ color: 'var(--text-primary)' }}>
                      {reviewData.student.email}
                    </div>
                  </div>
                  <div className="vr-surface-alt rounded-xl p-3.5 space-y-1">
                    <div style={{ color: 'var(--text-muted)' }}>Phone</div>
                    <div className="font-mono-tabular" style={{ color: 'var(--text-primary)' }}>
                      {reviewData.student.phone ?? '—'}
                    </div>
                  </div>
                  <div className="vr-surface-alt rounded-xl p-3.5 space-y-1">
                    <div style={{ color: 'var(--text-muted)' }}>Level & Matric #</div>
                    <div className="font-mono-tabular" style={{ color: 'var(--text-primary)' }}>
                      {reviewData.student.level ?? '—'} · {reviewData.student.matricNumber ?? reviewData.student.universityId}
                    </div>
                  </div>
                  <div className="vr-surface-alt rounded-xl p-3.5 space-y-1">
                    <div style={{ color: 'var(--text-muted)' }}>OTP Verification</div>
                    <div className="font-mono-tabular" style={{ color: reviewData.student.verifiedVia ? 'var(--status-ok)' : 'var(--text-secondary)' }}>
                      {reviewData.student.verifiedVia
                        ? `Verified (${reviewData.student.verifiedVia})`
                        : 'Seed / admin roster'}
                    </div>
                  </div>
                </div>

                {/* Safe Credentials Summary (never exposes raw hashes or vectors) */}
                <div className="vr-surface-alt rounded-xl p-4 space-y-2.5 text-xs">
                  <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Stored credentials & security state
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono-tabular">
                    <div className="flex justify-between gap-2">
                      <span style={{ color: 'var(--text-muted)' }}>Password hash</span>
                      <span style={{ color: reviewData.hasPasswordCredential ? 'var(--status-ok)' : 'var(--status-warn)' }}>
                        {reviewData.hasPasswordCredential ? 'Present (scrypt)' : 'None'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span style={{ color: 'var(--text-muted)' }}>Face vector</span>
                      <span style={{ color: reviewData.hasEncryptedEmbedding ? 'var(--status-ok)' : 'var(--status-warn)' }}>
                        {reviewData.hasEncryptedEmbedding ? 'Encrypted (AES)' : reviewData.student.embeddingStatus}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span style={{ color: 'var(--text-muted)' }}>Consent ID</span>
                      <span className="truncate" style={{ color: 'var(--text-primary)' }}>
                        {reviewData.student.consentRecordId ?? '—'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span style={{ color: 'var(--text-muted)' }}>Bound device</span>
                      <span className="truncate" style={{ color: 'var(--text-primary)' }}>
                        {reviewData.student.boundDeviceFingerprint ?? 'Unbound'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Linked Database Record Counts */}
                <div className="grid grid-cols-4 gap-2 text-center font-mono-tabular text-xs">
                  {[
                    { label: 'Courses', value: reviewData.stats.enrolledCoursesCount },
                    { label: 'Logs', value: reviewData.stats.attendanceCount },
                    { label: 'Flags', value: reviewData.stats.fraudFlagCount },
                    { label: 'Re-binds', value: reviewData.stats.rebindCount },
                  ].map((s) => (
                    <div key={s.label} className="vr-surface-alt rounded-xl py-2.5 px-1">
                      <div className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                        {s.value}
                      </div>
                      <div className="font-sans text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {s.label}
                      </div>
                    </div>
                  ))}
                </div>

                {reviewData.enrolledCourses.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                      Enrolled courses
                    </div>
                    <div className="space-y-1.5 max-h-32 overflow-y-auto">
                      {reviewData.enrolledCourses.map((c) => (
                        <div
                          key={c.id}
                          className="vr-surface-alt rounded-lg px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="truncate" style={{ color: 'var(--text-primary)' }}>
                            <span className="font-mono-tabular font-semibold">{c.courseCode}</span> · {c.title}
                          </span>
                          <span className="font-mono-tabular shrink-0" style={{ color: 'var(--text-muted)' }}>
                            {c.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {reviewError && (
                  <p className="text-xs flex items-center gap-1.5 font-medium" style={{ color: 'var(--status-err)' }}>
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    {reviewError}
                  </p>
                )}

                {/* Actions */}
                <div className="space-y-3 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const email = reviewData.student.email;
                        closeStudentReview();
                        void openStudentDashboardAsIT(email);
                      }}
                      className="vr-btn-primary flex-1 min-h-[40px] px-4 rounded-xl text-xs cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      Open student dashboard
                    </button>
                    <button
                      type="button"
                      onClick={() => void resetEnrollment(reviewData.student.id)}
                      className="min-h-[40px] px-3.5 rounded-xl text-xs font-medium border cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                      style={{
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Reset bio
                    </button>
                    {reviewData.student.embeddingStatus !== 'deleted' && (
                      <button
                        type="button"
                        onClick={() => void requestDataDeletion(reviewData.student.id)}
                        className="min-h-[40px] px-3.5 rounded-xl text-xs font-medium border cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                        style={{
                          borderColor: 'var(--status-warn)',
                          color: 'var(--status-warn)',
                        }}
                      >
                        Purge bio
                      </button>
                    )}
                  </div>

                  {!confirmDelete ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="w-full min-h-[40px] px-4 rounded-xl text-xs font-semibold border cursor-pointer inline-flex items-center justify-center gap-1.5"
                      style={{
                        borderColor: 'var(--status-err)',
                        color: 'var(--status-err)',
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete student & all credentials from database
                    </button>
                  ) : (
                    <div
                      className="rounded-xl p-3.5 border space-y-3"
                      style={{
                        backgroundColor: 'var(--status-err-soft)',
                        borderColor: 'var(--status-err)',
                      }}
                    >
                      <p className="text-xs leading-relaxed font-medium" style={{ color: 'var(--text-primary)' }}>
                        Permanently delete <span className="font-bold">{reviewData.student.name}</span>,
                        their login credentials, biometric vector, attendance history, fraud flags,
                        re-bind requests, and course enrollments? This cannot be undone.
                      </p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={deleteBusy}
                          onClick={() => setConfirmDelete(false)}
                          className="flex-1 h-9 px-3 rounded-lg text-xs font-medium border cursor-pointer disabled:opacity-50"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={deleteBusy}
                          onClick={() => void handleConfirmDeleteStudent(reviewData.student.id)}
                          className="flex-1 h-9 px-3 rounded-lg text-xs font-semibold cursor-pointer text-white disabled:opacity-50"
                          style={{ backgroundColor: 'var(--status-err)' }}
                        >
                          {deleteBusy ? 'Deleting…' : 'Confirm permanent delete'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <p className="text-sm" style={{ color: 'var(--status-err)' }}>
                {reviewError || 'Unable to load student details.'}
              </p>
            )}
          </div>
        </div>
      )}

      {/* PERMANENT DELETE CONFIRMATION MODAL (ALL ROLES) */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/70 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="vr-surface rounded-t-2xl sm:rounded-2xl max-w-md w-full p-5 sm:p-6 pb-safe space-y-4">
            <div className="sm:hidden w-10 h-1 rounded-full mx-auto -mt-1" style={{ backgroundColor: 'var(--border-strong)' }} />
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-0.5 min-w-0">
                <h3 className="font-display text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                  Permanently delete account?
                </h3>
                <p className="font-mono-tabular text-xs break-all" style={{ color: 'var(--text-muted)' }}>
                  {deleteTarget.role.toUpperCase()} · {deleteTarget.email}
                </p>
              </div>
              <button
                type="button"
                disabled={deleteTargetBusy}
                onClick={() => setDeleteTarget(null)}
                className="h-9 w-9 rounded-lg inline-flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-50"
                style={{ color: 'var(--text-secondary)' }}
                aria-label="Close delete confirmation"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              This permanently removes <strong style={{ color: 'var(--text-primary)' }}>{deleteTarget.name}</strong> and
              their login credentials from the database
              {deleteTarget.role === 'student'
                ? ', along with their biometric vector, attendance records, fraud flags, re-bind requests, and course enrollments'
                : ''}
              . Any active sessions will be revoked immediately. This cannot be undone.
            </p>

            {deleteTargetError && (
              <p className="text-xs flex items-center gap-1.5 font-medium" style={{ color: 'var(--status-err)' }}>
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                {deleteTargetError}
              </p>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={deleteTargetBusy}
                onClick={() => setDeleteTarget(null)}
                className="flex-1 h-10 px-4 rounded-xl text-xs font-medium border cursor-pointer disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--bg-surface-alt)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteTargetBusy}
                onClick={() => void handleConfirmDeleteAny()}
                className="flex-1 h-10 px-4 rounded-xl text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: 'var(--status-err)' }}
              >
                {deleteTargetBusy ? 'Deleting…' : 'Delete permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
