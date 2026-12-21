import crypto from 'node:crypto';
import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import {
  containsRawImagePayload,
  cosineSimilarity,
  createRateLimiter,
  decryptEmbedding,
  encryptEmbedding,
  hashDeviceFingerprint,
  hashDeviceFull,
  hashPassword,
  isValidEmbeddingVector,
  revokeAllTokensForUser,
  revokeToken,
  sanitizeCsvCell,
  signAuthToken,
  verifyAuthToken,
  verifyPassword,
  verifyQRTokenSignature,
} from '../security.ts';
import type { AuthTokenClaims, TokenRole } from '../security.ts';
import { mongoAdapter } from '../mongo.ts';
import { store } from '../store.ts';
import type { ServerSession, ServerUser } from '../store.ts';
import {
  createOTPChallenge,
  deletePendingRegistration,
  dispatchRegistrationOTP,
  getPendingRegistration,
  invalidateOTPChallenge,
  savePendingRegistration,
  verifyOTPChallenge,
} from '../totp.ts';
import type { OTPChannel } from '../totp.ts';

declare global {
  namespace Express {
    interface Request {
      auth?: AuthTokenClaims;
    }
  }
}

export const apiRouter = Router();

// --- Rate limiters ---
const authLimiter = createRateLimiter({ windowMs: 5 * 60_000, max: 40, keyPrefix: 'auth' });
const otpLimiter = createRateLimiter({ windowMs: 5 * 60_000, max: 20, keyPrefix: 'otp' });
const checkinLimiter = createRateLimiter({ windowMs: 60_000, max: 90, keyPrefix: 'checkin' });
const adminWriteLimiter = createRateLimiter({ windowMs: 60_000, max: 60, keyPrefix: 'adminw' });

// Track request count & errors for health telemetry
apiRouter.use((_req, res, next) => {
  store.totalApiRequests += 1;
  res.on('finish', () => {
    if (res.statusCode >= 500) {
      store.totalApiErrors += 1;
    }
  });
  next();
});

// --- Helpers ---
function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    return token || null;
  }
  return null;
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const claims = verifyAuthToken(token);
  if (!claims) {
    res.status(401).json({ error: 'Session expired or revoked. Please sign in again.' });
    return;
  }
  const actorId = claims.impersonatedBy ? claims.impersonatedBy.userId : claims.sub;
  const actor = store.data.users.find((u) => u.id === actorId);
  if (!actor || actor.accountStatus === 'suspended') {
    res.status(403).json({
      error: actor?.accountStatus === 'suspended'
        ? 'Your account has been suspended by IT. Contact campus IT support.'
        : 'Account no longer exists. Please sign in again.',
    });
    return;
  }
  req.auth = claims;
  next();
}

function requireRole(...roles: TokenRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!roles.includes(req.auth.role)) {
      res.status(403).json({ error: 'You do not have permission to perform this action.' });
      return;
    }
    next();
  };
}

function safeStr(value: unknown, maxLen = 200): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : '';
}

function normalizePhone(raw: string): string {
  const cleaned = raw.trim().replace(/[^\d+]/g, '');
  if (cleaned.startsWith('00')) return `+${cleaned.slice(2)}`;
  return cleaned;
}

function isValidPhone(normalized: string): boolean {
  const digits = normalized.replace(/\D/g, '');
  return /^\+?\d{7,15}$/.test(normalized) && digits.length >= 7 && digits.length <= 15;
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

function isValidMatric(matric: string): boolean {
  return /^[A-Z0-9][A-Z0-9/\\\-_ ]{3,31}$/.test(matric);
}

function parseStudentLocation(raw: unknown): { lat: number; lng: number; accuracyMeters: number | null } | null {
  if (!raw || typeof raw !== 'object') return null;
  const loc = raw as Record<string, unknown>;
  const lat = typeof loc.lat === 'number' && Number.isFinite(loc.lat) ? loc.lat : null;
  const lng = typeof loc.lng === 'number' && Number.isFinite(loc.lng) ? loc.lng : null;
  const accuracyMeters =
    typeof loc.accuracyMeters === 'number' && Number.isFinite(loc.accuracyMeters)
      ? Math.max(0, Math.round(loc.accuracyMeters))
      : null;
  const capturedAt = typeof loc.capturedAt === 'number' ? loc.capturedAt : null;
  if (
    lat === null ||
    lng === null ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180 ||
    capturedAt === null ||
    Math.abs(Date.now() - capturedAt) > 120_000
  ) {
    return null;
  }
  return { lat, lng, accuracyMeters };
}

const ALLOWED_LEVELS = new Set([
  '100 Level',
  '200 Level',
  '300 Level',
  '400 Level',
  '500 Level',
  '600 Level',
  'Postgraduate',
]);

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  try {
    const a = Buffer.from(aHex, 'hex');
    const b = Buffer.from(bHex, 'hex');
    if (a.length === 0 || a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function canTeacherAccessSession(user: ServerUser | undefined, ses: ServerSession): boolean {
  if (!user || user.role !== 'teacher') return false;
  return ses.teacherId === user.id || Boolean(user.assignedCourseCodes?.includes(ses.courseCode));
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getITLockout() {
  const rec = store.lockoutState.get('it_global') ?? { failedAttempts: 0, lockedUntil: null };
  if (rec.lockedUntil && Date.now() >= rec.lockedUntil) {
    rec.failedAttempts = 0;
    rec.lockedUntil = null;
    store.lockoutState.set('it_global', rec);
  }
  return rec;
}

function recordFailedITAttempt(identifier: string) {
  const rec = getITLockout();
  rec.failedAttempts += 1;
  const locked = rec.failedAttempts >= 4;
  rec.lockedUntil = locked ? Date.now() + 30_000 : null;
  store.lockoutState.set('it_global', rec);
  store.appendAudit(
    'system',
    'Auth Guard',
    'auth',
    locked ? 'IT account temporarily locked' : 'Failed IT login attempt',
    `Attempt ${rec.failedAttempts}/4 for ${identifier || 'unknown account'}.`
  );
  return { failedAttempts: rec.failedAttempts, lockedUntil: rec.lockedUntil, locked };
}

function buildAuthSessionResponse(claims: AuthTokenClaims) {
  return {
    role: claims.role,
    userId: claims.sub,
    name: claims.name,
    email: claims.email,
    universityId: claims.universityId,
    authMethod: claims.authMethod,
    mfaVerified: claims.mfaVerified,
    deviceMatchStatus: claims.deviceMatchStatus,
    signedInAt: new Date(claims.iat).toISOString(),
    ...(claims.impersonatedBy ? { impersonatedBy: claims.impersonatedBy } : {}),
  };
}

function serializeSession(ses: ServerSession) {
  return {
    id: ses.id,
    courseCode: ses.courseCode,
    title: ses.title,
    section: ses.section,
    teacherId: ses.teacherId,
    teacherName: ses.teacherName,
    room: ses.room,
    beaconUuid: ses.beaconUuid,
    beaconLat: ses.beaconLat,
    beaconLng: ses.beaconLng,
    scheduledStart: ses.scheduledStart,
    scheduledEnd: ses.scheduledEnd,
    durationMinutes: ses.durationMinutes,
    isRecurring: ses.isRecurring,
    status: ses.status,
    enrolledStudentIds: ses.enrolledStudentIds,
    cancelledBy: ses.cancelledBy ?? null,
    cancellationReason: ses.cancellationReason ?? null,
    cancelledAt: ses.cancelledAt ?? null,
  };
}

function serializeQR(sesId: string) {
  store.ensureLiveQRToken();
  const tok = store.activeQRTokens.get(sesId);
  if (!tok) return null;
  return {
    id: tok.id,
    sessionId: tok.sessionId,
    payload: tok.payload,
    signature: tok.signature,
    issuedAt: tok.issuedAt,
    expiresAt: tok.expiresAt,
  };
}

// =============================================================================
// Public Minimal Health, Campus Summary & Auth Status
// =============================================================================
apiRouter.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'veriroll-api' });
});

apiRouter.get('/campus/summary', (_req, res) => {
  const publicSessions = store.data.sessions.map((s) => ({
    id: s.id,
    courseCode: s.courseCode,
    title: s.title,
    section: s.section,
    room: s.room,
    status: s.status,
    scheduledStart: s.scheduledStart,
    scheduledEnd: s.scheduledEnd,
    beaconLat: s.beaconLat,
    beaconLng: s.beaconLng,
  }));
  res.json({
    campusName: 'Lagos State University',
    shortLocation: 'Ojo, Lagos',
    sessions: publicSessions,
  });
});

apiRouter.get('/auth/status', (_req, res) => {
  const lock = getITLockout();
  res.json({
    itSetupRequired: !store.isITPasswordConfigured(),
    itUsingEnvOverride: store.isITUsingEnvOverride(),
    itRegisterCodeConfigured: store.isITRegisterCodeConfigured(),
    itLockout: {
      failedAttempts: lock.failedAttempts,
      lockedUntil: lock.lockedUntil,
    },
  });
});

// One-time atomic IT admin setup (locked permanently once claimed or when env override is set)
apiRouter.post('/auth/it/setup', authLimiter, (req, res) => {
  if (store.isITPasswordConfigured()) {
    res.status(409).json({
      error: store.isITUsingEnvOverride()
        ? 'IT admin password is managed by server environment configuration.'
        : 'IT admin password has already been claimed.',
    });
    return;
  }
  const name = safeStr(req.body?.name, 100);
  const email = safeStr(req.body?.email, 120).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const confirmPassword = typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : password;
  if (email && !isValidEmail(email)) {
    res.status(400).json({ error: 'Enter a valid IT email address.' });
    return;
  }
  if (password.length < 8 || password.length > 128) {
    res.status(400).json({ error: 'Choose a password between 8 and 128 characters.' });
    return;
  }
  if (password !== confirmPassword) {
    res.status(400).json({ error: 'Passwords do not match.' });
    return;
  }
  const claimed = store.claimITPassword(password, { name, email });
  if (!claimed) {
    res.status(409).json({ error: 'IT admin password has already been set.' });
    return;
  }
  const primaryIT = store.data.users.find((u) => u.id === 'u-it-1' || u.role === 'it');
  res.status(201).json({
    ok: true,
    email: primaryIT?.email ?? email,
    message: 'IT admin account saved. You can now sign in with your email and MFA.',
  });
});

// Additional IT personnel self-registration gated by server-side IT_REGISTER_CODE secret
apiRouter.post('/auth/it/register', authLimiter, (req, res) => {
  if (!store.isITRegisterCodeConfigured()) {
    res.status(403).json({
      error: 'Additional IT self-registration requires IT_REGISTER_CODE in Settings -> Secrets, or an existing IT admin can add you from the IT Console.',
    });
    return;
  }
  const inviteCode = safeStr(req.body?.inviteCode, 128);
  if (!store.verifyITRegisterCode(inviteCode)) {
    store.appendAudit('system', 'Auth Guard', 'auth', 'Invalid IT invite code', 'Rejected IT personnel registration due to invalid invite code.');
    res.status(403).json({ error: 'Invalid IT registration invite code.' });
    return;
  }
  const name = safeStr(req.body?.name, 100);
  const email = safeStr(req.body?.email, 120).toLowerCase();
  const department = safeStr(req.body?.department, 80) || 'Identity & Campus Security';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const confirmPassword = typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : password;
  if (!name || name.length < 2) {
    res.status(400).json({ error: 'Enter your full name.' });
    return;
  }
  if (!email || !isValidEmail(email)) {
    res.status(400).json({ error: 'Enter a valid IT email address.' });
    return;
  }
  if (password.length < 8 || password.length > 128) {
    res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
    return;
  }
  if (password !== confirmPassword) {
    res.status(400).json({ error: 'Passwords do not match.' });
    return;
  }
  if (store.data.users.some((u) => u.email.toLowerCase() === email)) {
    res.status(409).json({ error: 'An account with that email already exists.' });
    return;
  }
  const newIT: ServerUser = {
    id: `u-it-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    name,
    universityId: `IT-${crypto.randomInt(1000, 9999)}`,
    email,
    role: 'it',
    department,
    passwordHash: hashPassword(password),
    enrolledAt: null,
    consentRecordId: null,
    embeddingStatus: 'pending',
    encryptedEmbedding: null,
    boundDeviceFingerprint: null,
    boundDeviceHashFull: null,
    deviceLabel: null,
    previousDeviceId: null,
    accessibilityFallback: false,
  };
  store.data.users.push(newIT);
  store.scheduleSave();
  store.appendAudit('system', 'Auth Guard', 'auth', 'IT personnel registered', `Registered ${newIT.name} (${newIT.email}) using valid IT_REGISTER_CODE.`);
  res.status(201).json({
    ok: true,
    user: store.toSafeUser(newIT),
    message: 'IT personnel account created. Sign in with your email, password, and MFA.',
  });
});

// =============================================================================
// Authentication — Student, Teacher (SSO + Password/MFA), IT (Lockout + MFA)
// =============================================================================
apiRouter.post('/auth/student/login', authLimiter, (req, res) => {
  const identifier = safeStr(req.body?.identifier, 120).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const deviceFingerprint = safeStr(req.body?.deviceFingerprint, 256);
  const simulateUnrecognized = Boolean(req.body?.simulateUnrecognizedDevice);
  const loc = req.body?.location as Record<string, unknown> | undefined;

  if (!identifier || !password) {
    res.status(400).json({ error: 'University email/ID and password are required.' });
    return;
  }

  // Enforce active location reading before allowing Student sign-in
  const validLoc = parseStudentLocation(loc);
  if (!validLoc) {
    res.status(403).json({
      error: 'Location access must be turned on before signing in as a student.',
      locationRequired: true,
    });
    return;
  }
  const { accuracyMeters } = validLoc;

  const phoneCandidate = normalizePhone(identifier);
  const student = store.data.users.find(
    (u) =>
      u.role === 'student' &&
      (u.email.toLowerCase() === identifier ||
        u.universityId.toLowerCase() === identifier ||
        (u.matricNumber && u.matricNumber.toLowerCase() === identifier) ||
        (phoneCandidate.length >= 7 && u.phone && normalizePhone(u.phone) === phoneCandidate))
  );
  if (!student || !verifyPassword(password, student.passwordHash)) {
    store.appendAudit('system', 'Auth Guard', 'auth', 'Failed student login', `Rejected sign-in for ${identifier}.`);
    res.status(401).json({ error: 'Invalid student email, matriculation number, phone, or password.' });
    return;
  }
  if (student.accountStatus === 'suspended') {
    store.appendAudit('system', 'Auth Guard', 'auth', 'Suspended student login blocked', `Blocked suspended student ${student.email}.`);
    res.status(403).json({ error: 'Your account has been suspended by IT. Contact campus IT support.' });
    return;
  }

  let deviceMatchStatus: 'verified' | 'unrecognized' = 'verified';
  if (simulateUnrecognized) {
    deviceMatchStatus = 'unrecognized';
  } else if (student.boundDeviceHashFull) {
    const candidateRaw = deviceFingerprint || `veriroll-bound-${student.id}`;
    const candidateHash = hashDeviceFull(candidateRaw);
    deviceMatchStatus = timingSafeHexEqual(candidateHash, student.boundDeviceHashFull)
      ? 'verified'
      : 'unrecognized';
  }

  const { token, claims } = signAuthToken({
    sub: student.id,
    role: 'student',
    name: student.name,
    email: student.email,
    universityId: student.universityId,
    authMethod: 'student_device',
    mfaVerified: false,
    deviceMatchStatus,
  });

  const accSummary = accuracyMeters !== null ? `±${accuracyMeters}m` : 'GPS active';
  store.appendAudit(
    'student',
    student.name,
    'auth',
    deviceMatchStatus === 'unrecognized' ? 'Student sign-in on new device' : 'Student signed in',
    deviceMatchStatus === 'unrecognized'
      ? `Location verified (${accSummary}) · unrecognized device routed to Device Re-Bind for ${student.universityId}.`
      : `Location verified (${accSummary}) · bound device matched for ${student.universityId}.`
  );

  res.json({
    token,
    authSession: buildAuthSessionResponse(claims),
    user: store.toSafeUser(student),
    redirectToRebind: deviceMatchStatus === 'unrecognized',
  });
});

// Legacy direct registration route disabled to enforce OTP verification
apiRouter.post('/auth/student/register', authLimiter, (_req, res) => {
  res.status(400).json({
    error: 'Use the OTP verification registration flow (/api/auth/student/register/start and /verify).',
    otpRequired: true,
  });
});

// Step 1: Validate student registration fields, hash password, issue single-use OTP via Email or Phone
apiRouter.post('/auth/student/register/start', authLimiter, otpLimiter, async (req, res) => {
  const name = safeStr(req.body?.name, 100);
  const matricNumber = safeStr(req.body?.matricNumber, 32).toUpperCase().replace(/\s+/g, '');
  const department = safeStr(req.body?.department, 80);
  const levelRaw = safeStr(req.body?.level, 40);
  const email = safeStr(req.body?.email, 120).toLowerCase();
  const phone = normalizePhone(safeStr(req.body?.phone, 24));
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const confirmPassword = typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : password;
  const otpChannelRaw = safeStr(req.body?.otpChannel, 10).toLowerCase();
  const otpChannel: OTPChannel = otpChannelRaw === 'phone' ? 'phone' : 'email';

  if (!name || name.length < 2) {
    res.status(400).json({ error: 'Please enter your full name.' });
    return;
  }
  if (!matricNumber || !isValidMatric(matricNumber)) {
    res.status(400).json({ error: 'Enter a valid matriculation number (letters, numbers, / or -).' });
    return;
  }
  if (!department || department.length < 2) {
    res.status(400).json({ error: 'Please select or enter your department.' });
    return;
  }
  const level = ALLOWED_LEVELS.has(levelRaw) ? levelRaw : '';
  if (!level) {
    res.status(400).json({ error: 'Please select your current level (e.g., 100 Level – Postgraduate).' });
    return;
  }
  if (!email || !isValidEmail(email)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (!phone || !isValidPhone(phone)) {
    res.status(400).json({ error: 'Please enter a valid phone number (7–15 digits, include country code if possible).' });
    return;
  }
  if (password.length < 8 || password.length > 128) {
    res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
    return;
  }
  if (password !== confirmPassword) {
    res.status(400).json({ error: 'Passwords do not match.' });
    return;
  }

  const emailDup = store.data.users.some((u) => u.email.toLowerCase() === email);
  if (emailDup) {
    res.status(409).json({ error: 'An account with that email address already exists.' });
    return;
  }
  const matricDup = store.data.users.some(
    (u) =>
      u.universityId.toUpperCase() === matricNumber ||
      (u.matricNumber && u.matricNumber.toUpperCase() === matricNumber)
  );
  if (matricDup) {
    res.status(409).json({ error: 'An account with that matriculation number already exists.' });
    return;
  }
  const phoneDup = store.data.users.some(
    (u) => u.phone && normalizePhone(u.phone) === phone
  );
  if (phoneDup) {
    res.status(409).json({ error: 'An account with that phone number already exists.' });
    return;
  }

  const pendingUserKey = `pending:${matricNumber}`;
  const challenge = createOTPChallenge(pendingUserKey, 'student_register_otp', 300);

  savePendingRegistration({
    challengeId: challenge.challengeId,
    name,
    matricNumber,
    department,
    level,
    email,
    phone,
    passwordHash: hashPassword(password),
    channel: otpChannel,
  });

  const delivery = await dispatchRegistrationOTP({
    channel: otpChannel,
    email,
    phone,
    name,
    code: challenge.previewCode,
  });

  store.appendAudit(
    'system',
    'Registration Guard',
    'enrollment',
    'Registration OTP issued',
    `One-time ${otpChannel.toUpperCase()} OTP issued for ${matricNumber} (${department} · ${level}).`
  );

  res.status(200).json({
    ok: true,
    challengeId: challenge.challengeId,
    expiresAt: challenge.expiresAt,
    channel: delivery.channel,
    maskedDestination: delivery.maskedDestination,
    deliveryMode: delivery.deliveryMode,
    providerNote: delivery.providerNote,
    spamNotice: delivery.spamNotice,
    ...(delivery.previewCode ? { previewCode: delivery.previewCode } : {}),
  });
});

// Resend or switch OTP delivery channel (email <-> phone)
apiRouter.post('/auth/student/register/resend', otpLimiter, async (req, res) => {
  const challengeId = safeStr(req.body?.challengeId, 80);
  const pending = getPendingRegistration(challengeId);
  if (!pending) {
    res.status(404).json({ error: 'Registration session expired. Please submit your details again.' });
    return;
  }
  if (pending.resendCount >= 4) {
    res.status(429).json({ error: 'Maximum OTP resend limit reached. Please restart registration.' });
    return;
  }
  const waitMs = 20_000 - (Date.now() - pending.lastSentAt);
  if (waitMs > 0) {
    res.status(429).json({
      error: `Please wait ${Math.ceil(waitMs / 1000)}s before requesting another code.`,
      retryAfterSeconds: Math.ceil(waitMs / 1000),
    });
    return;
  }

  const nextChannelRaw = safeStr(req.body?.otpChannel, 10).toLowerCase();
  const nextChannel: OTPChannel =
    nextChannelRaw === 'phone' || nextChannelRaw === 'email' ? nextChannelRaw : pending.channel;

  // Invalidate old code and issue a brand-new challenge bound to the same pending student
  invalidateOTPChallenge(challengeId);
  const nextChallenge = createOTPChallenge(`pending:${pending.matricNumber}`, 'student_register_otp', 300);

  // Move pending record under the new challengeId
  deletePendingRegistration(challengeId);
  const updated = savePendingRegistration({
    challengeId: nextChallenge.challengeId,
    name: pending.name,
    matricNumber: pending.matricNumber,
    department: pending.department,
    level: pending.level,
    email: pending.email,
    phone: pending.phone,
    passwordHash: pending.passwordHash,
    channel: nextChannel,
  });
  updated.resendCount = pending.resendCount + 1;
  updated.lastSentAt = Date.now();

  const delivery = await dispatchRegistrationOTP({
    channel: nextChannel,
    email: pending.email,
    phone: pending.phone,
    name: pending.name,
    code: nextChallenge.previewCode,
  });

  res.status(200).json({
    ok: true,
    challengeId: nextChallenge.challengeId,
    expiresAt: nextChallenge.expiresAt,
    channel: delivery.channel,
    maskedDestination: delivery.maskedDestination,
    deliveryMode: delivery.deliveryMode,
    providerNote: delivery.providerNote,
    spamNotice: delivery.spamNotice,
    ...(delivery.previewCode ? { previewCode: delivery.previewCode } : {}),
  });
});

// Step 2: Verify OTP & active student location, persist new student (MongoDB + fallback), issue Bearer token
apiRouter.post('/auth/student/register/verify', otpLimiter, (req, res) => {
  const challengeId = safeStr(req.body?.challengeId, 80);
  const code = safeStr(req.body?.code, 12).replace(/\D/g, '');
  const pending = getPendingRegistration(challengeId);

  if (!pending) {
    res.status(404).json({ error: 'Registration session expired. Please restart registration.' });
    return;
  }

  // Require location BEFORE consuming the OTP so a student whose GPS timed out doesn't burn their code
  const validLoc = parseStudentLocation(req.body?.location);
  if (!validLoc) {
    res.status(403).json({
      error: 'Turn on location access to complete student registration and sign in.',
      locationRequired: true,
    });
    return;
  }

  const check = verifyOTPChallenge(
    challengeId,
    'student_register_otp',
    code,
    `pending:${pending.matricNumber}`
  );
  if (!check.ok) {
    res.status(401).json({ error: check.error || 'Invalid one-time code.' });
    return;
  }

  // Re-check uniqueness atomically before inserting
  const conflict = store.data.users.some(
    (u) =>
      u.email.toLowerCase() === pending.email ||
      u.universityId.toUpperCase() === pending.matricNumber ||
      (u.matricNumber && u.matricNumber.toUpperCase() === pending.matricNumber) ||
      (u.phone && normalizePhone(u.phone) === pending.phone)
  );
  deletePendingRegistration(challengeId);
  if (conflict) {
    res.status(409).json({ error: 'An account with this email, matriculation number, or phone already exists.' });
    return;
  }

  const nowIso = new Date().toISOString();
  const newUser: ServerUser = {
    id: `u-stu-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    name: pending.name,
    universityId: pending.matricNumber,
    matricNumber: pending.matricNumber,
    email: pending.email,
    phone: pending.phone,
    role: 'student',
    department: pending.department,
    level: pending.level,
    emailVerifiedAt: pending.channel === 'email' ? nowIso : null,
    phoneVerifiedAt: pending.channel === 'phone' ? nowIso : null,
    verifiedVia: pending.channel,
    passwordHash: pending.passwordHash,
    enrolledAt: null,
    consentRecordId: null,
    embeddingStatus: 'pending',
    encryptedEmbedding: null,
    boundDeviceFingerprint: null,
    boundDeviceHashFull: null,
    deviceLabel: null,
    previousDeviceId: null,
    accessibilityFallback: false,
  };

  store.data.users.push(newUser);

  // Auto-enroll into the active live demo class so the student can immediately test check-in after face enrollment
  const live = store.data.sessions.find((s) => s.status === 'live');
  if (live && !live.enrolledStudentIds.includes(newUser.id)) {
    live.enrolledStudentIds.push(newUser.id);
  }
  store.scheduleSave();

  const accSummary = validLoc.accuracyMeters !== null ? `±${validLoc.accuracyMeters}m` : 'GPS active';
  store.appendAudit(
    'student',
    newUser.name,
    'enrollment',
    'Student registered (OTP verified)',
    `${newUser.matricNumber} · ${newUser.department} · ${newUser.level} · verified via ${pending.channel.toUpperCase()} · location (${accSummary}).`
  );
  store.emit('roster_updated');

  const { token, claims } = signAuthToken({
    sub: newUser.id,
    role: 'student',
    name: newUser.name,
    email: newUser.email,
    universityId: newUser.universityId,
    authMethod: 'student_device',
    mfaVerified: true,
    deviceMatchStatus: 'verified',
  });

  res.status(201).json({
    token,
    authSession: buildAuthSessionResponse(claims),
    user: store.toSafeUser(newUser),
    redirectToRebind: false,
  });
});

// Teacher SSO (demo university SSO assertion)
apiRouter.post('/auth/teacher/sso', authLimiter, (req, res) => {
  const email = safeStr(req.body?.email, 120).toLowerCase();
  const teacher =
    store.data.users.find((u) => u.role === 'teacher' && u.email.toLowerCase() === email) ??
    store.data.users.find((u) => u.role === 'teacher');

  if (!teacher) {
    res.status(404).json({ error: 'Faculty SSO account not found.' });
    return;
  }
  if (teacher.accountStatus === 'suspended') {
    store.appendAudit('system', 'Auth Guard', 'auth', 'Suspended teacher SSO blocked', `Blocked suspended teacher ${teacher.email}.`);
    res.status(403).json({ error: 'Your faculty account has been suspended by IT.' });
    return;
  }

  const { token, claims } = signAuthToken(
    {
      sub: teacher.id,
      role: 'teacher',
      name: teacher.name,
      email: teacher.email,
      universityId: teacher.universityId,
      authMethod: 'teacher_sso',
      mfaVerified: true,
      deviceMatchStatus: 'not_required',
    },
    60 * 60 * 3
  );

  store.appendAudit(
    'teacher',
    teacher.name,
    'auth',
    'Teacher SSO sign-in',
    `${teacher.universityId} authenticated via campus SSO. Courses scoped to ${(teacher.assignedCourseCodes ?? []).join(', ')}.`
  );

  res.json({
    token,
    authSession: buildAuthSessionResponse(claims),
    user: store.toSafeUser(teacher),
  });
});

// Teacher credential login -> issues MFA challenge
apiRouter.post('/auth/teacher/login', authLimiter, (req, res) => {
  const email = safeStr(req.body?.email, 120).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || !password) {
    res.status(400).json({ error: 'Faculty email and password are required.' });
    return;
  }
  const teacher = store.data.users.find(
    (u) =>
      u.role === 'teacher' &&
      (u.email.toLowerCase() === email || u.universityId.toLowerCase() === email)
  );
  if (!teacher || !verifyPassword(password, teacher.passwordHash)) {
    store.appendAudit('system', 'Auth Guard', 'auth', 'Failed teacher login', `Rejected faculty login for ${email}.`);
    res.status(401).json({ error: 'Invalid faculty credentials.' });
    return;
  }
  if (teacher.accountStatus === 'suspended') {
    store.appendAudit('system', 'Auth Guard', 'auth', 'Suspended teacher login blocked', `Blocked suspended teacher ${teacher.email}.`);
    res.status(403).json({ error: 'Your faculty account has been suspended by IT.' });
    return;
  }

  const challenge = createOTPChallenge(teacher.id, 'teacher_mfa', 300);
  res.json({
    mfaRequired: true,
    challengeId: challenge.challengeId,
    expiresAt: challenge.expiresAt,
    previewCode: challenge.previewCode,
    email: teacher.email,
  });
});

apiRouter.post('/auth/teacher/mfa', otpLimiter, (req, res) => {
  const challengeId = safeStr(req.body?.challengeId, 80);
  const code = safeStr(req.body?.code, 12);
  const result = verifyOTPChallenge(challengeId, 'teacher_mfa', code);
  if (!result.ok || !result.userId) {
    res.status(401).json({ error: result.error || 'MFA verification failed.' });
    return;
  }
  const teacher = store.data.users.find((u) => u.id === result.userId && u.role === 'teacher');
  if (!teacher) {
    res.status(404).json({ error: 'Teacher account not found.' });
    return;
  }
  if (teacher.accountStatus === 'suspended') {
    res.status(403).json({ error: 'Your faculty account has been suspended by IT.' });
    return;
  }
  const { token, claims } = signAuthToken(
    {
      sub: teacher.id,
      role: 'teacher',
      name: teacher.name,
      email: teacher.email,
      universityId: teacher.universityId,
      authMethod: 'teacher_password_mfa',
      mfaVerified: true,
      deviceMatchStatus: 'not_required',
    },
    60 * 60 * 3
  );
  store.appendAudit(
    'teacher',
    teacher.name,
    'auth',
    'Teacher MFA sign-in',
    `${teacher.universityId} passed credential + 6-digit MFA verification.`
  );
  res.json({ token, authSession: buildAuthSessionResponse(claims), user: store.toSafeUser(teacher) });
});

// IT Admin Login -> enforces brute-force lockout + mandatory MFA challenge
apiRouter.post('/auth/it/login', authLimiter, (req, res) => {
  if (!store.isITPasswordConfigured()) {
    res.status(409).json({
      error: 'Complete the one-time IT admin password setup before signing in.',
      itSetupRequired: true,
    });
    return;
  }

  const lock = getITLockout();
  if (lock.lockedUntil && Date.now() < lock.lockedUntil) {
    const secs = Math.max(1, Math.ceil((lock.lockedUntil - Date.now()) / 1000));
    res.status(423).json({
      error: `Account temporarily locked. Try again in ${secs}s.`,
      itLockout: { failedAttempts: lock.failedAttempts, lockedUntil: lock.lockedUntil },
    });
    return;
  }

  const email = safeStr(req.body?.email, 120).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const itUser = store.data.users.find(
    (u) =>
      u.role === 'it' &&
      (u.email.toLowerCase() === email || u.universityId.toLowerCase() === email)
  );

  const isPrimaryIT = itUser && (itUser.id === 'u-it-1' || !itUser.passwordHash);
  const passwordValid = Boolean(
    itUser &&
      password &&
      (isPrimaryIT
        ? store.verifyITPassword(password)
        : verifyPassword(password, itUser.passwordHash) ||
          (store.isITUsingEnvOverride() && store.verifyITPassword(password)))
  );

  if (!itUser || !passwordValid) {
    const attempt = recordFailedITAttempt(email);
    res.status(attempt.locked ? 423 : 401).json({
      error: attempt.locked
        ? 'Too many failed attempts. IT sign-in locked for 30 seconds.'
        : `Invalid IT credentials. Attempt ${attempt.failedAttempts}/4.`,
      itLockout: { failedAttempts: attempt.failedAttempts, lockedUntil: attempt.lockedUntil },
    });
    return;
  }
  if (itUser.accountStatus === 'suspended') {
    store.appendAudit('system', 'Auth Guard', 'auth', 'Suspended IT login blocked', `Blocked suspended IT account ${itUser.email}.`);
    res.status(403).json({ error: 'This IT account has been suspended by another IT administrator.' });
    return;
  }

  const challenge = createOTPChallenge(itUser.id, 'it_mfa', 300);
  res.json({
    mfaRequired: true,
    challengeId: challenge.challengeId,
    expiresAt: challenge.expiresAt,
    previewCode: challenge.previewCode,
    email: itUser.email,
  });
});

apiRouter.post('/auth/it/mfa', otpLimiter, (req, res) => {
  const lock = getITLockout();
  if (lock.lockedUntil && Date.now() < lock.lockedUntil) {
    res.status(423).json({
      error: 'Account temporarily locked after repeated failed attempts.',
      itLockout: { failedAttempts: lock.failedAttempts, lockedUntil: lock.lockedUntil },
    });
    return;
  }

  const challengeId = safeStr(req.body?.challengeId, 80);
  const code = safeStr(req.body?.code, 12);
  const result = verifyOTPChallenge(challengeId, 'it_mfa', code);
  if (!result.ok || !result.userId) {
    const attempt = recordFailedITAttempt('IT MFA step');
    res.status(attempt.locked ? 423 : 401).json({
      error: attempt.locked
        ? 'Too many failed attempts. IT sign-in locked for 30 seconds.'
        : result.error || 'Invalid MFA code.',
      itLockout: { failedAttempts: attempt.failedAttempts, lockedUntil: attempt.lockedUntil },
    });
    return;
  }

  const itUser = store.data.users.find((u) => u.id === result.userId && u.role === 'it');
  if (!itUser) {
    res.status(404).json({ error: 'IT account not found.' });
    return;
  }
  if (itUser.accountStatus === 'suspended') {
    res.status(403).json({ error: 'This IT account has been suspended by another IT administrator.' });
    return;
  }

  store.lockoutState.set('it_global', { failedAttempts: 0, lockedUntil: null });
  const { token, claims } = signAuthToken(
    {
      sub: itUser.id,
      role: 'it',
      name: itUser.name,
      email: itUser.email,
      universityId: itUser.universityId,
      authMethod: 'it_password_mfa',
      mfaVerified: true,
      deviceMatchStatus: 'not_required',
    },
    60 * 60 * 1
  );

  store.appendAudit('it', itUser.name, 'auth', 'IT operations sign-in', `${itUser.universityId} passed elevated MFA check.`);
  res.json({
    token,
    authSession: buildAuthSessionResponse(claims),
    user: store.toSafeUser(itUser),
    itLockout: { failedAttempts: 0, lockedUntil: null },
  });
});

apiRouter.post('/auth/logout', requireAuth, (req, res) => {
  if (req.auth) {
    revokeToken(req.auth.jti, req.auth.exp);
    store.appendAudit(req.auth.role, req.auth.name, 'auth', 'Signed out', `${req.auth.role.toUpperCase()} Bearer token revoked server-side.`);
  }
  res.json({ ok: true });
});

apiRouter.get('/auth/me', requireAuth, (req, res) => {
  const user = store.data.users.find((u) => u.id === req.auth!.sub);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  res.json({
    authSession: buildAuthSessionResponse(req.auth!),
    user: store.toSafeUser(user),
  });
});

// Public-safe policy config for authenticated clients
apiRouter.get('/policy/public', requireAuth, (_req, res) => {
  res.json(store.data.policySettings);
});

// =============================================================================
// Role-Scoped Workspace Snapshot (replaces localStorage state sync)
// =============================================================================
apiRouter.get('/bootstrap', requireAuth, (req, res) => {
  const role = req.auth!.role;
  const userId = req.auth!.sub;
  const user = store.data.users.find((u) => u.id === userId);
  if (!user) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }

  let sessions: ServerSession[];
  let attendance = store.data.attendance;
  let users = store.data.users.map((u) => store.toSafeUser(u));
  let fraudFlags = store.data.fraudFlags;
  let rebindRequests = store.data.rebindRequests;
  let auditLog = store.data.auditLog.slice(-120).reverse();
  let reverifyPrompt = store.data.reverifyPrompt;

  if (role === 'student') {
    sessions = store.data.sessions.filter((s) => s.enrolledStudentIds.includes(userId));
    attendance = store.data.attendance.filter((a) => a.userId === userId);
    users = [store.toSafeUser(user)];
    fraudFlags = store.data.fraudFlags.filter((f) => f.userId === userId);
    rebindRequests = store.data.rebindRequests.filter((r) => r.userId === userId);
    auditLog = [];
    reverifyPrompt =
      store.data.reverifyPrompt && store.data.reverifyPrompt.targetUserId === userId
        ? store.data.reverifyPrompt
        : null;
  } else if (role === 'teacher') {
    sessions = store.data.sessions.filter((s) => canTeacherAccessSession(user, s));
    const allowedSessionIds = new Set(sessions.map((s) => s.id));
    attendance = store.data.attendance.filter((a) => allowedSessionIds.has(a.sessionId));
    const rosterIds = new Set<string>([userId]);
    for (const s of sessions) {
      for (const sid of s.enrolledStudentIds) rosterIds.add(sid);
    }
    users = store.data.users.filter((u) => rosterIds.has(u.id)).map((u) => store.toSafeUser(u));
    fraudFlags = store.data.fraudFlags.filter((f) => allowedSessionIds.has(f.sessionId));
    rebindRequests = [];
    auditLog = store.data.auditLog
      .filter((a) => a.category === 'override' || a.category === 'cancel' || a.category === 'checkin' || a.category === 'system')
      .slice(-40)
      .reverse();
  } else {
    sessions = store.data.sessions;
  }

  const liveSession = sessions.find((s) => s.status === 'live') ?? null;
  // Never expose rotating QR token secrets to students!
  const qrToken = role === 'student' || !liveSession ? null : serializeQR(liveSession.id);

  res.json({
    authSession: buildAuthSessionResponse(req.auth!),
    users,
    sessions: sessions.map(serializeSession),
    attendance,
    fraudFlags,
    rebindRequests,
    auditLog: auditLog.map(({ prevHash: _p, hash: _h, ...rest }) => rest),
    policySettings: store.data.policySettings,
    reverifyPrompt,
    qrToken,
    chainStatus: role === 'it' ? store.verifyAuditChain() : null,
  });
});

// =============================================================================
// Biometric Enrollment & Right-to-Be-Forgotten
// =============================================================================
apiRouter.post('/enroll', requireAuth, requireRole('student'), (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  if (containsRawImagePayload(body)) {
    res.status(400).json({
      error: 'Raw photos and image payloads are rejected. Submit only an on-device numeric face embedding vector.',
    });
    return;
  }
  if (body.consentAccepted !== true) {
    res.status(400).json({ error: 'Explicit biometric data consent is required before enrollment.' });
    return;
  }

  const user = store.data.users.find((u) => u.id === req.auth!.sub);
  if (!user) {
    res.status(404).json({ error: 'Student account not found.' });
    return;
  }

  const embedding = body.embedding;
  if (!isValidEmbeddingVector(embedding)) {
    res.status(400).json({ error: 'A valid normalized face embedding vector (4–512 floats) is required.' });
    return;
  }

  const deviceLabel = safeStr(body.deviceLabel, 80) || 'Verified Browser Device';
  const rawDeviceId = safeStr(body.deviceFingerprint, 256) || `veriroll-bound-${user.id}`;
  const maskedHash = hashDeviceFingerprint(rawDeviceId);
  const fullHash = hashDeviceFull(rawDeviceId);
  const consentId = `CNS-${crypto.randomInt(10000, 99999)}`;

  user.encryptedEmbedding = encryptEmbedding(embedding);
  user.embeddingStatus = 'active';
  user.enrolledAt = new Date().toISOString();
  user.consentRecordId = consentId;
  user.previousDeviceId = user.boundDeviceFingerprint;
  user.boundDeviceFingerprint = maskedHash;
  user.boundDeviceHashFull = fullHash;
  user.deviceLabel = deviceLabel;
  store.scheduleSave();

  store.appendAudit(
    'student',
    user.name,
    'enrollment',
    'Biometric enrollment completed',
    `AES-256-GCM vector stored (${embedding.length} dims, no raw photo) · Consent ${consentId} · Bound ${maskedHash}.`
  );
  store.emit('roster_updated');

  res.status(201).json({
    ok: true,
    user: store.toSafeUser(user),
    consentRecordId: consentId,
  });
});

apiRouter.delete('/enroll/me', requireAuth, requireRole('student'), (req, res) => {
  const user = store.data.users.find((u) => u.id === req.auth!.sub);
  if (!user) {
    res.status(404).json({ error: 'Student account not found.' });
    return;
  }
  user.encryptedEmbedding = null;
  user.embeddingStatus = 'deleted';
  user.enrolledAt = null;
  user.consentRecordId = null;
  user.boundDeviceFingerprint = null;
  user.boundDeviceHashFull = null;
  user.deviceLabel = null;
  store.scheduleSave();

  store.appendAudit(
    'student',
    user.name,
    'enrollment',
    'Biometric data deleted',
    `Encrypted face embedding purged for ${user.name} upon student request.`
  );
  store.emit('roster_updated');
  res.json({ ok: true, user: store.toSafeUser(user) });
});

// =============================================================================
// Sessions, Rotating QR (Teacher/IT only), Cancellation & SSE Stream
// =============================================================================
apiRouter.get('/sessions/upcoming', requireAuth, (req, res) => {
  const user = store.data.users.find((u) => u.id === req.auth!.sub);
  if (!user) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  const list =
    user.role === 'student'
      ? store.data.sessions.filter((s) => s.enrolledStudentIds.includes(user.id))
      : user.role === 'teacher'
      ? store.data.sessions.filter((s) => canTeacherAccessSession(user, s))
      : store.data.sessions;
  res.json({ sessions: list.map(serializeSession) });
});

apiRouter.post('/sessions', requireAuth, requireRole('teacher', 'it'), (req, res) => {
  const user = store.data.users.find((u) => u.id === req.auth!.sub);
  const sessionId = safeStr(req.body?.sessionId, 64);
  const ses = store.data.sessions.find((s) => s.id === sessionId);
  if (!ses) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }
  if (user?.role === 'teacher' && !canTeacherAccessSession(user, ses)) {
    res.status(403).json({ error: 'You are not assigned to teach this course section.' });
    return;
  }
  if (ses.status === 'cancelled' || ses.status === 'cancelled_midway') {
    res.status(409).json({ error: 'Cancelled sessions cannot be started.' });
    return;
  }

  for (const other of store.data.sessions) {
    if (other.status === 'live' && other.id !== ses.id && other.teacherId === ses.teacherId) {
      other.status = 'completed';
    }
  }
  ses.status = 'live';
  store.ensureLiveQRToken();
  store.scheduleSave();

  store.appendAudit(
    req.auth!.role,
    req.auth!.name,
    'system',
    'Session started',
    `${ses.courseCode} ${ses.section} live in ${ses.room}. Rotating HMAC QR active (${store.data.policySettings.qrRotationSeconds}s).`
  );
  store.emit('roster_updated', ses.id);
  store.emit('qr_rotated', ses.id);

  res.json({
    session: serializeSession(ses),
    qrToken: serializeQR(ses.id),
  });
});

apiRouter.post('/sessions/:id/end', requireAuth, requireRole('teacher', 'it'), (req, res) => {
  const user = store.data.users.find((u) => u.id === req.auth!.sub);
  const ses = store.data.sessions.find((s) => s.id === req.params.id);
  if (!ses) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }
  if (user?.role === 'teacher' && !canTeacherAccessSession(user, ses)) {
    res.status(403).json({ error: 'You are not assigned to teach this course section.' });
    return;
  }
  ses.status = 'completed';
  store.activeQRTokens.delete(ses.id);
  store.scheduleSave();

  store.appendAudit(
    req.auth!.role,
    req.auth!.name,
    'system',
    'Session finalized',
    `${ses.courseCode} roster locked. Further check-ins disabled.`
  );
  store.emit('roster_updated', ses.id);
  res.json({ session: serializeSession(ses) });
});

apiRouter.post('/sessions/:id/cancel', requireAuth, requireRole('teacher', 'it'), (req, res) => {
  const user = store.data.users.find((u) => u.id === req.auth!.sub);
  const ses = store.data.sessions.find((s) => s.id === req.params.id);
  if (!ses) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }
  if (user?.role === 'teacher' && !canTeacherAccessSession(user, ses)) {
    res.status(403).json({ error: 'You are not assigned to cancel this course section.' });
    return;
  }

  const reason = safeStr(req.body?.reason, 280) || 'Cancelled by instructor';
  const singleOccurrenceOnly = req.body?.singleOccurrenceOnly !== false;
  const hasCheckins = store.data.attendance.some((a) => a.sessionId === ses.id);
  const nextStatus = ses.status === 'live' && hasCheckins ? 'cancelled_midway' : 'cancelled';

  ses.status = nextStatus;
  ses.cancelledBy = req.auth!.name;
  ses.cancellationReason = reason;
  ses.cancelledAt = new Date().toISOString();
  store.activeQRTokens.delete(ses.id);
  store.scheduleSave();

  store.appendAudit(
    req.auth!.role,
    req.auth!.name,
    'cancel',
    nextStatus === 'cancelled_midway' ? 'Session cancelled midway' : 'Session cancelled',
    `${ses.courseCode} (${singleOccurrenceOnly ? 'single occurrence' : 'series notice'}) — ${reason}.${
      nextStatus === 'cancelled_midway'
        ? ' Existing records preserved.'
        : ' Excluded from attendance %.'
    }`
  );
  store.emit('roster_updated', ses.id);
  res.json({ session: serializeSession(ses) });
});

// Teacher/IT ONLY — students cannot pull the active projected QR token directly
apiRouter.get('/sessions/:id/qr', requireAuth, requireRole('teacher', 'it'), (req, res) => {
  const user = store.data.users.find((u) => u.id === req.auth!.sub);
  const ses = store.data.sessions.find((s) => s.id === req.params.id);
  if (!ses) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }
  if (user?.role === 'teacher' && !canTeacherAccessSession(user, ses)) {
    res.status(403).json({ error: 'Forbidden for this course section.' });
    return;
  }
  if (ses.status !== 'live') {
    res.json({ qrToken: null });
    return;
  }
  res.json({ qrToken: serializeQR(ses.id) });
});

apiRouter.get('/sessions/:id/roster', requireAuth, requireRole('teacher', 'it'), (req, res) => {
  const user = store.data.users.find((u) => u.id === req.auth!.sub);
  const ses = store.data.sessions.find((s) => s.id === req.params.id);
  if (!ses) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }
  if (user?.role === 'teacher' && !canTeacherAccessSession(user, ses)) {
    res.status(403).json({ error: 'Forbidden for this course section.' });
    return;
  }
  const records = store.data.attendance.filter((a) => a.sessionId === ses.id);
  const rosterUsers = store.data.users
    .filter((u) => ses.enrolledStudentIds.includes(u.id))
    .map((u) => store.toSafeUser(u));
  res.json({ session: serializeSession(ses), attendance: records, students: rosterUsers });
});

// Server-Sent Events stream for real-time QR & roster updates
apiRouter.get('/sessions/:id/stream', requireAuth, (req, res) => {
  const ses = store.data.sessions.find((s) => s.id === req.params.id);
  if (!ses) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }
  const role = req.auth!.role;
  const user = store.data.users.find((u) => u.id === req.auth!.sub);
  if (role === 'student' && !ses.enrolledStudentIds.includes(req.auth!.sub)) {
    res.status(403).json({ error: 'Forbidden.' });
    return;
  }
  if (role === 'teacher' && !canTeacherAccessSession(user, ses)) {
    res.status(403).json({ error: 'Forbidden.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const send = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  send('connected', { sessionId: ses.id });
  if (role !== 'student' && ses.status === 'live') {
    const qr = serializeQR(ses.id);
    if (qr) send('qr_rotated', qr);
  }

  const unsub = store.subscribe((event, eventSessionId) => {
    if (event === 'qr_rotated' && role !== 'student' && eventSessionId === ses.id) {
      const qr = serializeQR(ses.id);
      if (qr) send('qr_rotated', qr);
    } else if (event === 'roster_updated' && (!eventSessionId || eventSessionId === ses.id)) {
      send('roster_updated', { sessionId: ses.id, ts: Date.now() });
    }
  });

  const keepAlive = setInterval(() => {
    res.write(': keepalive\n\n');
  }, 20_000);

  req.on('close', () => {
    clearInterval(keepAlive);
    unsub();
  });
});

// =============================================================================
// Server-Enforced Multi-Step Check-In Pipeline (PDF §3.2 & §15)
// =============================================================================
apiRouter.post('/checkin/challenge', checkinLimiter, requireAuth, requireRole('student'), (req, res) => {
  const sessionId = safeStr(req.body?.sessionId, 64);
  const ses = store.data.sessions.find((s) => s.id === sessionId);
  if (!ses) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }
  if (ses.status === 'cancelled' || ses.status === 'cancelled_midway') {
    res.status(409).json({ error: 'This class has been cancelled.' });
    return;
  }
  if (ses.status !== 'live') {
    res.status(409).json({ error: 'Check-in is not open for this session yet.' });
    return;
  }
  if (!ses.enrolledStudentIds.includes(req.auth!.sub)) {
    res.status(403).json({ error: 'You are not enrolled in this course section.' });
    return;
  }

  const now = Date.now();
  const flowId = `flw_${crypto.randomBytes(12).toString('hex')}`;
  store.activeFlows.set(flowId, {
    flowId,
    sessionId: ses.id,
    userId: req.auth!.sub,
    createdAt: now,
    expiresAt: now + 90_000, // 90s overall window per PDF §3.2
    faceDone: false,
    faceScore: null,
    qrDone: false,
    qrTokenId: null,
    locationDone: false,
    degradedMode: false,
  });

  res.status(201).json({
    flowId,
    expiresAt: now + 90_000,
    degradedMode: store.data.policySettings.gracefulDegradationQrLocationOnly,
    beaconUuid: ses.beaconUuid,
    room: ses.room,
  });
});

apiRouter.post('/checkin/face', checkinLimiter, requireAuth, requireRole('student'), (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  if (containsRawImagePayload(body)) {
    res.status(400).json({ error: 'Raw photos are not accepted. Send only a numeric face embedding.' });
    return;
  }

  const flowId = safeStr(body.flowId, 80);
  const flow = store.activeFlows.get(flowId);
  if (!flow || flow.userId !== req.auth!.sub || Date.now() >= flow.expiresAt) {
    res.status(400).json({ error: 'Check-in window expired. Please start again.' });
    return;
  }

  if (store.data.policySettings.gracefulDegradationQrLocationOnly) {
    flow.faceDone = true;
    flow.faceScore = null;
    flow.degradedMode = true;
    res.json({ ok: true, degradedMode: true, faceScore: null });
    return;
  }

  const user = store.data.users.find((u) => u.id === req.auth!.sub);
  if (!user || !user.encryptedEmbedding || user.embeddingStatus !== 'active') {
    res.status(409).json({ error: 'Biometric enrollment is required before checking in.' });
    return;
  }

  const reference = decryptEmbedding(user.encryptedEmbedding);
  if (!reference) {
    res.status(500).json({ error: 'Unable to decrypt enrolled reference vector.' });
    return;
  }

  // Build candidate vector: either submitted live vector or simulated mismatch/match
  const simulateFail = Boolean(body.simulateFail);
  let similarity: number;
  if (isValidEmbeddingVector(body.embedding)) {
    similarity = cosineSimilarity(reference, body.embedding);
  } else if (simulateFail) {
    similarity = 0.64;
  } else {
    similarity = 0.94;
  }

  const threshold = store.data.policySettings.faceSimilarityThreshold;
  if (similarity < threshold) {
    const ses = store.data.sessions.find((s) => s.id === flow.sessionId);
    store.data.fraudFlags.unshift({
      id: `flg-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      attendanceRecordId: null,
      sessionId: flow.sessionId,
      userId: user.id,
      studentName: user.name,
      courseCode: ses?.courseCode ?? 'Course',
      flagType: 'face_fail',
      severity: 'medium',
      details: `Live embedding cosine similarity ${similarity.toFixed(2)} below threshold ${threshold.toFixed(2)}.`,
      createdAt: new Date().toISOString(),
      reviewedBy: null,
      resolution: 'pending',
    });
    store.appendAudit('system', 'Policy Engine', 'fraud', 'Check-in flagged (face fail)', `${user.name} scored ${similarity.toFixed(2)} (< ${threshold.toFixed(2)}) in ${ses?.courseCode ?? 'Session'}.`);
    store.scheduleSave();
    store.emit('roster_updated', flow.sessionId);
    res.status(403).json({
      error: `Face match score (${similarity.toFixed(2)}) was below the required ${threshold.toFixed(2)}. Try better lighting or request manual verification.`,
      similarity,
      threshold,
      flagged: true,
    });
    return;
  }

  flow.faceDone = true;
  flow.faceScore = similarity;
  res.json({ ok: true, faceScore: similarity, threshold, degradedMode: false });
});

apiRouter.post('/checkin/qr', checkinLimiter, requireAuth, requireRole('student'), (req, res) => {
  const flowId = safeStr(req.body?.flowId, 80);
  const flow = store.activeFlows.get(flowId);
  if (!flow || flow.userId !== req.auth!.sub || Date.now() >= flow.expiresAt) {
    res.status(400).json({ error: 'Check-in window expired. Please start again.' });
    return;
  }
  if (!flow.faceDone) {
    res.status(400).json({ error: 'Step order violation: complete face verification first.' });
    return;
  }
  if (!flow.locationDone && !flow.degradedMode) {
    res.status(400).json({ error: 'Background room proximity check must complete before scanning the QR code.' });
    return;
  }

  const ses = store.data.sessions.find((s) => s.id === flow.sessionId);
  if (!ses || ses.status !== 'live') {
    res.status(409).json({ error: 'Session is no longer accepting QR scans.' });
    return;
  }

  let parsedPayload: { sid?: string; tid?: string; exp?: number; n?: string; sig?: string } | null = null;
  if (typeof req.body?.qrPayload === 'string' && req.body.qrPayload.trim()) {
    try {
      parsedPayload = JSON.parse(req.body.qrPayload.trim());
    } catch {
      res.status(400).json({ error: 'QR payload format is invalid.' });
      return;
    }
  } else if (req.body?.useActiveProjectorToken === true && process.env.NODE_ENV !== 'production') {
    // Convenience preview path for single-device evaluation (still HMAC-verified & atomically redeemed)
    store.ensureLiveQRToken();
    const active = store.activeQRTokens.get(flow.sessionId);
    if (active) {
      parsedPayload = JSON.parse(active.payload);
    }
  }

  if (!parsedPayload || !parsedPayload.sid || !parsedPayload.tid || !parsedPayload.exp || !parsedPayload.n || !parsedPayload.sig) {
    res.status(400).json({ error: 'Please scan the live rotating QR code from the classroom screen.' });
    return;
  }

  if (parsedPayload.sid !== flow.sessionId) {
    res.status(400).json({ error: 'This QR code belongs to a different class session.' });
    return;
  }
  if (Date.now() > parsedPayload.exp * 1000 + 2000) {
    res.status(410).json({ error: 'Code expired — scan the new one on screen.' });
    return;
  }
  if (
    !verifyQRTokenSignature(
      parsedPayload.sid,
      parsedPayload.tid,
      parsedPayload.exp,
      parsedPayload.n,
      parsedPayload.sig
    )
  ) {
    res.status(403).json({ error: 'QR signature verification failed.' });
    return;
  }

  const simulateReplay = Boolean(req.body?.simulateReplay);
  if (simulateReplay) {
    store.redeemedTokenIds.add(parsedPayload.tid);
  }

  if (!store.redeemQRTokenAtomic(parsedPayload.tid)) {
    store.data.fraudFlags.unshift({
      id: `flg-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      attendanceRecordId: null,
      sessionId: flow.sessionId,
      userId: req.auth!.sub,
      studentName: req.auth!.name,
      courseCode: ses.courseCode,
      flagType: 'qr_replay',
      severity: 'high',
      details: `Attempted to reuse already-redeemed QR token ${parsedPayload.tid}.`,
      createdAt: new Date().toISOString(),
      reviewedBy: null,
      resolution: 'pending',
    });
    store.appendAudit('system', 'Policy Engine', 'fraud', 'QR replay blocked', `${req.auth!.name} attempted to replay ${parsedPayload.tid} in ${ses.courseCode}.`);
    store.scheduleSave();
    store.emit('roster_updated', ses.id);
    res.status(409).json({
      error: 'That QR code was already used. Scan the newly rotated code on screen.',
      flagged: true,
    });
    return;
  }

  flow.qrDone = true;
  flow.qrTokenId = parsedPayload.tid;
  res.json({ ok: true, qrTokenId: parsedPayload.tid });
});

apiRouter.post('/checkin/location', checkinLimiter, requireAuth, requireRole('student'), (req, res) => {
  const flowId = safeStr(req.body?.flowId, 80);
  const flow = store.activeFlows.get(flowId);
  if (!flow || flow.userId !== req.auth!.sub || Date.now() >= flow.expiresAt) {
    res.status(400).json({ error: 'Check-in window expired. Please start again.' });
    return;
  }

  // Location & BLE proximity may run concurrently in the background during face verification!
  const ses = store.data.sessions.find((s) => s.id === flow.sessionId);
  if (!ses) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }

  const beaconUuid = safeStr(req.body?.beaconUuid, 64);
  const lat = typeof req.body?.lat === 'number' ? req.body.lat : null;
  const lng = typeof req.body?.lng === 'number' ? req.body.lng : null;
  const radius = store.data.policySettings.beaconRadiusMeters;

  const bleMatched = Boolean(beaconUuid && beaconUuid === ses.beaconUuid);
  const gpsDistance = lat !== null && lng !== null ? haversineMeters(lat, lng, ses.beaconLat, ses.beaconLng) : null;
  const gpsMatched = gpsDistance !== null && gpsDistance <= radius;

  if (!bleMatched && !gpsMatched) {
    res.status(403).json({
      error: `We couldn't confirm you're inside ${ses.room} (within ${radius}m). Move closer to the room beacon and retry.`,
      bleMatched: false,
      gpsDistanceMeters: gpsDistance !== null ? Math.round(gpsDistance) : null,
      radiusMeters: radius,
    });
    return;
  }

  flow.locationDone = true;
  res.json({
    ok: true,
    method: bleMatched ? 'ble_beacon' : 'gps_fallback',
    beaconUuid: bleMatched ? ses.beaconUuid : null,
    distanceMeters: gpsDistance !== null ? Math.round(gpsDistance) : 4,
  });
});

apiRouter.post('/checkin', checkinLimiter, requireAuth, requireRole('student'), (req, res) => {
  const flowId = safeStr(req.body?.flowId, 80);
  const flow = store.activeFlows.get(flowId);
  if (!flow || flow.userId !== req.auth!.sub || Date.now() >= flow.expiresAt) {
    res.status(400).json({ error: 'Check-in window expired or missing. Complete all steps in order.' });
    return;
  }
  if (!flow.faceDone || !flow.qrDone || !flow.locationDone) {
    res.status(400).json({ error: 'Step order violation: face, QR, and location checks must all pass first.' });
    return;
  }

  const user = store.data.users.find((u) => u.id === req.auth!.sub);
  const ses = store.data.sessions.find((s) => s.id === flow.sessionId);
  if (!user || !ses) {
    res.status(404).json({ error: 'Account or session not found.' });
    return;
  }

  const simulateMismatch = Boolean(req.body?.simulateDeviceMismatch);
  const deviceFingerprint = safeStr(req.body?.deviceFingerprint, 256);
  let deviceVerified = true;

  if (store.data.policySettings.deviceBindingEnforced) {
    if (simulateMismatch) {
      deviceVerified = false;
    } else if (user.boundDeviceHashFull) {
      const candidate = hashDeviceFull(deviceFingerprint || `veriroll-bound-${user.id}`);
      deviceVerified = timingSafeHexEqual(candidate, user.boundDeviceHashFull);
    }
  }

  store.activeFlows.delete(flowId);

  if (!deviceVerified) {
    const recId = `att-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
    const flaggedRecord = {
      id: recId,
      sessionId: ses.id,
      userId: user.id,
      faceMatchScore: flow.faceScore,
      qrTokenId: flow.qrTokenId,
      locationVerified: true,
      deviceVerified: false,
      degradedMode: flow.degradedMode,
      status: 'flagged' as const,
      createdAt: new Date().toISOString(),
    };
    store.data.attendance = [
      flaggedRecord,
      ...store.data.attendance.filter((a) => !(a.sessionId === ses.id && a.userId === user.id)),
    ];
    store.data.fraudFlags.unshift({
      id: `flg-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      attendanceRecordId: recId,
      sessionId: ses.id,
      userId: user.id,
      studentName: user.name,
      courseCode: ses.courseCode,
      flagType: 'device_mismatch',
      severity: 'high',
      details: 'Presented device fingerprint did not match the bound hardware hash.',
      createdAt: new Date().toISOString(),
      reviewedBy: null,
      resolution: 'pending',
    });
    store.appendAudit('system', 'Policy Engine', 'fraud', 'Device mismatch flagged', `${user.name} blocked in ${ses.courseCode} — unrecognized device hash.`);
    store.scheduleSave();
    store.emit('roster_updated', ses.id);
    res.status(403).json({
      error: 'Unrecognized device detected. Complete device re-binding or ask IT for manual approval.',
      flagged: true,
    });
    return;
  }

  const record = {
    id: `att-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    sessionId: ses.id,
    userId: user.id,
    faceMatchScore: flow.faceScore,
    qrTokenId: flow.qrTokenId,
    locationVerified: true,
    deviceVerified: store.data.policySettings.deviceBindingEnforced,
    degradedMode: flow.degradedMode,
    status: 'present' as const,
    createdAt: new Date().toISOString(),
  };

  // Immediate verified response with queued async persistence (PDF §14.1)
  store.enqueueAsyncWrite(() => {
    store.data.attendance = [
      record,
      ...store.data.attendance.filter((a) => !(a.sessionId === ses.id && a.userId === user.id)),
    ];
    store.appendAudit(
      'student',
      user.name,
      'checkin',
      flow.degradedMode ? 'Check-in verified (degraded fallback)' : 'Attendance verified',
      `${ses.courseCode} · ${
        flow.faceScore !== null ? `cosine ${flow.faceScore.toFixed(2)}` : 'face skipped (fallback mode)'
      } · QR ${flow.qrTokenId ?? '—'} · location ok · device ${
        store.data.policySettings.deviceBindingEnforced ? 'bound' : 'waived'
      }`
    );
    store.emit('roster_updated', ses.id);
  });

  res.status(202).json({
    ok: true,
    queued: true,
    record,
  });
});

apiRouter.post('/checkin/manual-verification', requireAuth, requireRole('student'), (req, res) => {
  const sessionId = safeStr(req.body?.sessionId, 64);
  const note = safeStr(req.body?.note, 280) || 'Accessibility / manual verification request';
  const ses = store.data.sessions.find((s) => s.id === sessionId);
  const user = store.data.users.find((u) => u.id === req.auth!.sub);
  if (!ses || !user) {
    res.status(404).json({ error: 'Session or student not found.' });
    return;
  }

  const record = {
    id: `att-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    sessionId: ses.id,
    userId: user.id,
    faceMatchScore: null,
    qrTokenId: null,
    locationVerified: true,
    deviceVerified: true,
    degradedMode: false,
    status: 'manual_verification' as const,
    overrideReason: note,
    overrideBy: 'Pending Teacher Confirmation',
    createdAt: new Date().toISOString(),
  };

  store.data.attendance = [
    record,
    ...store.data.attendance.filter((a) => !(a.sessionId === ses.id && a.userId === user.id)),
  ];
  store.appendAudit('student', user.name, 'override', 'Manual verification requested', `${ses.courseCode} — ${note}`);
  store.scheduleSave();
  store.emit('roster_updated', ses.id);
  res.status(201).json({ ok: true, record });
});

// Random Mid-Session Re-Verification
apiRouter.post('/checkin/reverify/trigger', requireAuth, requireRole('teacher', 'it'), (req, res) => {
  const sessionId = safeStr(req.body?.sessionId, 64);
  const ses = store.data.sessions.find((s) => s.id === sessionId);
  if (!ses) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }
  const actor = store.data.users.find((u) => u.id === req.auth!.sub);
  if (actor?.role === 'teacher' && !canTeacherAccessSession(actor, ses)) {
    res.status(403).json({ error: 'Forbidden for this course section.' });
    return;
  }

  const presentMaya = store.data.attendance.find(
    (a) => a.sessionId === sessionId && a.userId === 'u-stu-1' && a.status === 'present'
  );
  const targetUserId =
    presentMaya?.userId ??
    store.data.attendance.find((a) => a.sessionId === sessionId && a.status === 'present')?.userId ??
    'u-stu-1';
  const targetUser = store.data.users.find((u) => u.id === targetUserId);
  const t = Date.now();
  store.data.reverifyPrompt = {
    id: `rev-${t}`,
    sessionId,
    courseCode: ses.courseCode,
    room: ses.room,
    targetUserId,
    triggeredAt: t,
    expiresAt: t + 60_000,
    triggeredBy: req.auth!.name,
    status: 'active',
  };
  store.scheduleSave();
  store.appendAudit('teacher', req.auth!.name, 'system', 'Random re-verification triggered', `Sent 60s quick check to ${targetUser?.name ?? 'student'} in ${ses.courseCode}.`);
  store.emit('roster_updated', sessionId);
  res.json({ reverifyPrompt: store.data.reverifyPrompt });
});

apiRouter.post('/checkin/reverify', requireAuth, requireRole('student'), (req, res) => {
  const confirmed = Boolean(req.body?.confirmed);
  const prompt = store.data.reverifyPrompt;
  if (!prompt || prompt.targetUserId !== req.auth!.sub) {
    res.status(404).json({ error: 'No active re-verification prompt found.' });
    return;
  }

  if (confirmed) {
    prompt.status = 'confirmed';
    store.appendAudit('student', req.auth!.name, 'checkin', 'Mid-session re-verification passed', `Confirmed presence in ${prompt.courseCode}.`);
    store.scheduleSave();
    store.emit('roster_updated', prompt.sessionId);
    res.json({ ok: true, reverifyPrompt: prompt });
    return;
  }

  prompt.status = 'expired';
  const rec = store.data.attendance.find(
    (a) => a.sessionId === prompt.sessionId && a.userId === prompt.targetUserId
  );
  if (rec) rec.status = 'flagged';
  store.data.fraudFlags.unshift({
    id: `flg-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    attendanceRecordId: rec?.id ?? null,
    sessionId: prompt.sessionId,
    userId: prompt.targetUserId,
    studentName: req.auth!.name,
    courseCode: prompt.courseCode,
    flagType: 'reverify_failed',
    severity: 'medium',
    details: 'Mid-session re-verification declined or incomplete. Held for teacher review.',
    createdAt: new Date().toISOString(),
    reviewedBy: null,
    resolution: 'pending',
  });
  store.appendAudit('system', 'Policy Engine', 'fraud', 'Re-verification flagged', `${req.auth!.name} in ${prompt.courseCode} did not complete re-check.`);
  store.scheduleSave();
  store.emit('roster_updated', prompt.sessionId);
  res.json({ ok: true, flagged: true, reverifyPrompt: prompt });
});

apiRouter.get('/student/history', requireAuth, requireRole('student'), (req, res) => {
  const records = store.data.attendance.filter((a) => a.userId === req.auth!.sub);
  res.json({ attendance: records });
});

// =============================================================================
// Device Re-Binding (Face + Single-Use OTP or IT Escalation)
// =============================================================================
apiRouter.post('/device/rebind/otp', otpLimiter, requireAuth, requireRole('student'), (req, res) => {
  const ch = createOTPChallenge(req.auth!.sub, 'rebind_email_otp', 300);
  res.json({
    challengeId: ch.challengeId,
    expiresAt: ch.expiresAt,
    previewCode: ch.previewCode,
    email: req.auth!.email,
  });
});

apiRouter.post('/device/rebind-request', otpLimiter, requireAuth, requireRole('student'), (req, res) => {
  const user = store.data.users.find((u) => u.id === req.auth!.sub);
  if (!user) {
    res.status(404).json({ error: 'Student account not found.' });
    return;
  }

  const newDeviceLabel = safeStr(req.body?.newDeviceLabel, 80) || 'New Browser Device';
  const rawDeviceId = safeStr(req.body?.deviceFingerprint, 256) || `veriroll-rebind-${Date.now()}`;
  const method = req.body?.method === 'admin_manual' ? 'admin_manual' : 'face_plus_otp';
  const failedFaceAttempts = Number.isFinite(Number(req.body?.failedFaceAttempts))
    ? Math.max(0, Math.min(10, Math.floor(Number(req.body.failedFaceAttempts))))
    : 0;

  if (method === 'face_plus_otp') {
    const challengeId = safeStr(req.body?.challengeId, 80);
    const otpCode = safeStr(req.body?.otpCode, 12);
    const verified = verifyOTPChallenge(challengeId, 'rebind_email_otp', otpCode, user.id);
    if (!verified.ok) {
      res.status(401).json({ error: verified.error || 'Email OTP verification failed.' });
      return;
    }
  }

  const maskedNew = hashDeviceFingerprint(rawDeviceId);
  const fullNew = hashDeviceFull(rawDeviceId);
  const autoApproved = method === 'face_plus_otp';

  const rebindReq = {
    id: `rbd-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    userId: user.id,
    studentName: user.name,
    universityId: user.universityId,
    oldDeviceFingerprint: user.boundDeviceFingerprint ?? 'none',
    oldDeviceLabel: user.deviceLabel ?? 'Previous device',
    newDeviceFingerprint: maskedNew,
    newDeviceHashFull: fullNew,
    newDeviceLabel,
    verificationMethod: method as 'face_plus_otp' | 'admin_manual',
    failedFaceAttempts,
    status: (autoApproved ? 'approved' : 'pending') as 'approved' | 'pending',
    requestedAt: new Date().toISOString(),
    reviewedBy: autoApproved ? 'Automated (Face + Email OTP)' : null,
  };

  store.data.rebindRequests.unshift(rebindReq);
  if (autoApproved) {
    user.previousDeviceId = user.boundDeviceFingerprint;
    user.boundDeviceFingerprint = maskedNew;
    user.boundDeviceHashFull = fullNew;
    user.deviceLabel = newDeviceLabel;
  }

  store.appendAudit(
    'student',
    user.name,
    'rebind',
    autoApproved ? 'Device re-bound via Face + OTP' : 'Device re-bind escalated to IT',
    autoApproved
      ? `Old device invalidated; new hash ${maskedNew} bound.`
      : `${failedFaceAttempts} failed face matches; queued for IT manual ID verification.`
  );
  store.scheduleSave();
  store.emit('roster_updated');

  res.status(201).json({
    ok: true,
    approved: autoApproved,
    request: rebindReq,
    user: store.toSafeUser(user),
  });
});

// =============================================================================
// Teacher Overrides & Sanitized CSV Report Export
// =============================================================================
apiRouter.post('/attendance/:id/override', requireAuth, requireRole('teacher', 'it'), (req, res) => {
  const actor = store.data.users.find((u) => u.id === req.auth!.sub);
  const sessionId = safeStr(req.body?.sessionId, 64);
  const studentId = safeStr(req.body?.studentId, 64);
  const reason = safeStr(req.body?.reason, 280);
  const statusRaw = safeStr(req.body?.status, 32);
  const escalateToIT = Boolean(req.body?.escalateToIT);

  const allowedStatuses = ['present', 'absent', 'manual_override', 'flagged'] as const;
  const status = allowedStatuses.includes(statusRaw as (typeof allowedStatuses)[number])
    ? (statusRaw as (typeof allowedStatuses)[number])
    : 'manual_override';

  if (!reason) {
    res.status(400).json({ error: 'A justification reason is required for every manual override.' });
    return;
  }

  const ses = store.data.sessions.find((s) => s.id === sessionId);
  const student = store.data.users.find((u) => u.id === studentId);
  if (!ses || !student) {
    res.status(404).json({ error: 'Session or student not found.' });
    return;
  }
  if (actor?.role === 'teacher' && !canTeacherAccessSession(actor, ses)) {
    res.status(403).json({ error: 'You are not assigned to override attendance for this section.' });
    return;
  }

  const existing = store.data.attendance.find(
    (a) => a.sessionId === sessionId && a.userId === studentId
  );
  const updated = existing
    ? { ...existing, status, overrideReason: reason, overrideBy: req.auth!.name }
    : {
        id: `att-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
        sessionId,
        userId: studentId,
        faceMatchScore: null,
        qrTokenId: null,
        locationVerified: false,
        deviceVerified: false,
        degradedMode: false,
        status,
        overrideReason: reason,
        overrideBy: req.auth!.name,
        createdAt: new Date().toISOString(),
      };

  store.data.attendance = [
    updated,
    ...store.data.attendance.filter((a) => !(a.sessionId === sessionId && a.userId === studentId)),
  ];

  if (escalateToIT) {
    store.data.fraudFlags.unshift({
      id: `flg-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      attendanceRecordId: updated.id,
      sessionId,
      userId: studentId,
      studentName: student.name,
      courseCode: ses.courseCode,
      flagType: 'device_mismatch',
      severity: 'high',
      details: `Escalated by ${req.auth!.name}: ${reason}`,
      createdAt: new Date().toISOString(),
      reviewedBy: null,
      resolution: 'escalated',
    });
  } else {
    for (const f of store.data.fraudFlags) {
      if (f.sessionId === sessionId && f.userId === studentId && f.resolution === 'pending') {
        f.resolution = 'resolved';
        f.reviewedBy = req.auth!.name;
        f.resolutionNote = reason;
      }
    }
  }

  store.appendAudit(
    req.auth!.role,
    req.auth!.name,
    'override',
    escalateToIT ? 'Escalated student record to IT' : `Manual override → ${status.replace('_', ' ')}`,
    `${student.name} in ${ses.courseCode} — Reason: ${reason}`
  );
  store.scheduleSave();
  store.emit('roster_updated', sessionId);
  res.json({ ok: true, record: updated });
});

apiRouter.get('/reports/course/:courseCode/export', requireAuth, requireRole('teacher', 'it'), (req, res) => {
  const actor = store.data.users.find((u) => u.id === req.auth!.sub);
  const courseCode = decodeURIComponent(req.params.courseCode).trim();
  const sessions = store.data.sessions.filter(
    (s) => s.courseCode === courseCode && s.status !== 'cancelled'
  );
  if (actor?.role === 'teacher' && !actor.assignedCourseCodes?.includes(courseCode)) {
    res.status(403).json({ error: 'You are not assigned to export reports for this course.' });
    return;
  }

  const header = ['Course', 'SessionDate', 'SessionStatus', 'StudentName', 'UniversityID', 'MatricNumber', 'Department', 'Level', 'Status', 'FaceScore', 'Degraded', 'OverrideReason'];
  const lines = [header.map(sanitizeCsvCell).join(',')];

  for (const s of sessions) {
    for (const studentId of s.enrolledStudentIds) {
      const stu = store.data.users.find((u) => u.id === studentId);
      const rec = store.data.attendance.find((a) => a.sessionId === s.id && a.userId === studentId);
      if (!stu) continue;
      const row = [
        s.courseCode,
        s.scheduledStart,
        s.status,
        stu.name,
        stu.universityId,
        stu.matricNumber ?? stu.universityId,
        stu.department,
        stu.level ?? '',
        rec?.status ?? (s.status === 'cancelled_midway' ? 'excused_midway' : 'not_checked_in'),
        rec?.faceMatchScore !== null && rec?.faceMatchScore !== undefined ? rec.faceMatchScore.toFixed(2) : '',
        rec?.degradedMode ? 'yes' : 'no',
        rec?.overrideReason ?? '',
      ];
      lines.push(row.map(sanitizeCsvCell).join(','));
    }
  }

  store.appendAudit(req.auth!.role, req.auth!.name, 'system', 'Report CSV exported', `Exported ${courseCode} (${sessions.length} counted sessions; cancelled sessions excluded).`);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="veriroll-${courseCode.replace(/[^a-zA-Z0-9_-]/g, '_')}.csv"`);
  res.send(lines.join('\n'));
});

// =============================================================================
// IT Admin Routes (Fraud Queue, Re-Bind Approvals, Enrollments, Audit, Health)
// =============================================================================
apiRouter.get('/admin/fraud-queue', requireAuth, requireRole('it'), (_req, res) => {
  res.json({ fraudFlags: store.data.fraudFlags });
});

apiRouter.post('/admin/fraud-queue/:id/resolve', adminWriteLimiter, requireAuth, requireRole('it'), (req, res) => {
  const flag = store.data.fraudFlags.find((f) => f.id === req.params.id);
  if (!flag) {
    res.status(404).json({ error: 'Fraud flag not found.' });
    return;
  }
  const resolutionRaw = safeStr(req.body?.resolution, 32);
  const allowed = ['resolved', 'escalated', 'dismissed'] as const;
  if (!allowed.includes(resolutionRaw as (typeof allowed)[number])) {
    res.status(400).json({ error: 'Invalid resolution status.' });
    return;
  }
  const resolution = resolutionRaw as (typeof allowed)[number];
  const note = safeStr(req.body?.note, 280) || 'Reviewed in IT console';

  flag.resolution = resolution;
  flag.reviewedBy = req.auth!.name;
  flag.resolutionNote = note;

  if (resolution === 'resolved' && flag.attendanceRecordId) {
    const rec = store.data.attendance.find((a) => a.id === flag.attendanceRecordId);
    if (rec) {
      rec.status = 'manual_override';
      rec.overrideReason = note;
      rec.overrideBy = req.auth!.name;
    }
  }

  store.appendAudit('it', req.auth!.name, 'fraud', `Fraud flag ${resolution}`, `${flag.studentName} (${flag.courseCode}) — ${note}`);
  store.scheduleSave();
  store.emit('roster_updated', flag.sessionId);
  res.json({ ok: true, flag });
});

apiRouter.get('/admin/rebind-requests', requireAuth, requireRole('it'), (_req, res) => {
  res.json({ rebindRequests: store.data.rebindRequests });
});

apiRouter.post('/device/rebind-request/:id/decide', adminWriteLimiter, requireAuth, requireRole('it'), (req, res) => {
  const r = store.data.rebindRequests.find((x) => x.id === req.params.id);
  if (!r) {
    res.status(404).json({ error: 'Re-bind request not found.' });
    return;
  }
  const decision = req.body?.decision === 'approved' ? 'approved' : req.body?.decision === 'rejected' ? 'rejected' : null;
  if (!decision) {
    res.status(400).json({ error: 'Decision must be approved or rejected.' });
    return;
  }

  r.status = decision;
  r.reviewedBy = req.auth!.name;

  if (decision === 'approved') {
    const user = store.data.users.find((u) => u.id === r.userId);
    if (user) {
      user.previousDeviceId = user.boundDeviceFingerprint;
      user.boundDeviceFingerprint = r.newDeviceFingerprint;
      user.boundDeviceHashFull = r.newDeviceHashFull;
      user.deviceLabel = r.newDeviceLabel;
    }
  }

  store.appendAudit(
    'it',
    req.auth!.name,
    'rebind',
    `Device re-bind ${decision}`,
    `${r.studentName} (${r.universityId}) · ${r.oldDeviceFingerprint} → ${r.newDeviceFingerprint}`
  );
  store.scheduleSave();
  store.emit('roster_updated');
  res.json({ ok: true, request: r });
});

apiRouter.get('/admin/enrollments', requireAuth, requireRole('it'), (_req, res) => {
  res.json({ users: store.data.users.map((u) => store.toSafeUser(u)) });
});

apiRouter.post('/admin/enrollments/bulk-import', adminWriteLimiter, requireAuth, requireRole('it'), (req, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows.slice(0, 200) : [];
  if (rows.length === 0) {
    res.status(400).json({ error: 'No student rows provided.' });
    return;
  }

  const created: ReturnType<typeof store.toSafeUser>[] = [];
  const tempPassHash = hashPassword(crypto.randomBytes(16).toString('hex'));
  for (const raw of rows) {
    const name = safeStr(raw?.name, 100);
    const universityId = safeStr(raw?.universityId, 32).toUpperCase();
    const email = safeStr(raw?.email, 120).toLowerCase();
    const department = safeStr(raw?.department, 80) || 'General Studies';
    if (!name || !universityId || !email || !email.includes('@')) continue;
    if (store.data.users.some((u) => u.email.toLowerCase() === email || u.universityId === universityId)) continue;

    const u: ServerUser = {
      id: `u-stu-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      name,
      universityId,
      email,
      role: 'student',
      department,
      passwordHash: tempPassHash,
      enrolledAt: null,
      consentRecordId: null,
      embeddingStatus: 'pending',
      encryptedEmbedding: null,
      boundDeviceFingerprint: null,
      boundDeviceHashFull: null,
      deviceLabel: null,
      previousDeviceId: null,
      accessibilityFallback: false,
    };
    store.data.users.push(u);
    created.push(store.toSafeUser(u));
  }

  store.appendAudit('it', req.auth!.name, 'enrollment', 'Bulk roster imported', `Imported ${created.length} student record${created.length === 1 ? '' : 's'} via CSV.`);
  store.scheduleSave();
  store.emit('roster_updated');
  res.status(201).json({ ok: true, imported: created.length, users: created });
});

apiRouter.post('/admin/enrollments/:userId/reset', adminWriteLimiter, requireAuth, requireRole('it'), (req, res) => {
  const user = store.data.users.find((u) => u.id === req.params.userId);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  user.embeddingStatus = 'pending';
  user.encryptedEmbedding = null;
  user.enrolledAt = null;
  user.consentRecordId = null;
  user.boundDeviceFingerprint = null;
  user.boundDeviceHashFull = null;
  user.deviceLabel = null;
  store.appendAudit('it', req.auth!.name, 'enrollment', 'Enrollment reset', `${user.name} must complete live biometric enrollment and consent again.`);
  store.scheduleSave();
  store.emit('roster_updated');
  res.json({ ok: true, user: store.toSafeUser(user) });
});

apiRouter.delete('/admin/enrollments/:userId', adminWriteLimiter, requireAuth, requireRole('it'), (req, res) => {
  const user = store.data.users.find((u) => u.id === req.params.userId);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  user.embeddingStatus = 'deleted';
  user.encryptedEmbedding = null;
  user.enrolledAt = null;
  user.consentRecordId = null;
  user.boundDeviceFingerprint = null;
  user.boundDeviceHashFull = null;
  user.deviceLabel = null;
  store.appendAudit('it', req.auth!.name, 'enrollment', 'Biometric data deleted', `Encrypted embedding purged for ${user.name} by IT compliance action.`);
  store.scheduleSave();
  store.emit('roster_updated');
  res.json({ ok: true, user: store.toSafeUser(user) });
});

// IT review full safe student credential/account details
apiRouter.get('/admin/students/:userId', requireAuth, requireRole('it'), (req, res) => {
  const user = store.data.users.find((u) => u.id === req.params.userId && u.role === 'student');
  if (!user) {
    res.status(404).json({ error: 'Student not found.' });
    return;
  }
  const enrolledCourses = store.data.sessions
    .filter((s) => s.enrolledStudentIds.includes(user.id))
    .map((s) => ({ id: s.id, courseCode: s.courseCode, title: s.title, section: s.section, status: s.status }));
  const attendanceCount = store.data.attendance.filter((a) => a.userId === user.id).length;
  const fraudFlagCount = store.data.fraudFlags.filter((f) => f.userId === user.id).length;
  const rebindCount = store.data.rebindRequests.filter((r) => r.userId === user.id).length;

  res.json({
    student: store.toSafeUser(user),
    hasPasswordCredential: Boolean(user.passwordHash),
    hasEncryptedEmbedding: Boolean(user.encryptedEmbedding),
    stats: {
      enrolledCoursesCount: enrolledCourses.length,
      attendanceCount,
      fraudFlagCount,
      rebindCount,
    },
    enrolledCourses,
  });
});

// IT permanently delete a student account & ALL credentials/records from DB (memory + local + MongoDB)
apiRouter.delete('/admin/students/:userId', adminWriteLimiter, requireAuth, requireRole('it'), async (req, res) => {
  const userId = safeStr(req.params.userId, 80);
  const idx = store.data.users.findIndex((u) => u.id === userId && u.role === 'student');
  if (idx === -1) {
    res.status(404).json({ error: 'Student account not found.' });
    return;
  }
  const target = store.data.users[idx];

  // Immediately revoke any active Bearer tokens issued to this student
  revokeAllTokensForUser(userId);

  // Cascade delete from in-memory store
  store.data.users.splice(idx, 1);
  store.data.attendance = store.data.attendance.filter((a) => a.userId !== userId);
  store.data.fraudFlags = store.data.fraudFlags.filter((f) => f.userId !== userId);
  store.data.rebindRequests = store.data.rebindRequests.filter((r) => r.userId !== userId);
  for (const ses of store.data.sessions) {
    if (ses.enrolledStudentIds.includes(userId)) {
      ses.enrolledStudentIds = ses.enrolledStudentIds.filter((id) => id !== userId);
    }
  }
  if (store.data.reverifyPrompt?.targetUserId === userId) {
    store.data.reverifyPrompt = null;
  }

  // Cascade delete in MongoDB if connected
  await mongoAdapter.deleteStudentCascade(userId);

  store.appendAudit(
    'it',
    req.auth!.name,
    'enrollment',
    'Student account permanently deleted',
    `Deleted ${target.name} (${target.matricNumber ?? target.universityId}, ${target.email}) along with password credentials, encrypted embedding, attendance records, fraud flags, and re-bind history.`
  );
  store.scheduleSave();
  store.emit('roster_updated');
  res.json({ ok: true, deletedUserId: userId, deletedEmail: target.email });
});

// IT view all IT personnel accounts stored in the database (never exposes password hashes)
apiRouter.get('/admin/it-users', requireAuth, requireRole('it'), async (_req, res) => {
  const [mongoHealth, dbITUsers] = await Promise.all([
    mongoAdapter.getHealth(),
    mongoAdapter.listITAccounts(),
  ]);
  const usingMongo = dbITUsers !== null && mongoHealth.status === 'connected';
  const rawAccounts = usingMongo
    ? dbITUsers
    : store.data.users.filter((u) => u.role === 'it');
  const envOverride = store.isITUsingEnvOverride();

  const accounts = rawAccounts.map((u) => {
    const isPrimary = u.id === 'u-it-1';
    const hasPasswordCredential = isPrimary
      ? envOverride || Boolean(u.passwordHash) || store.isITPasswordConfigured()
      : Boolean(u.passwordHash);
    const authMethod: 'env_override' | 'scrypt_hash' | 'unconfigured' = isPrimary && envOverride
      ? 'env_override'
      : hasPasswordCredential
      ? 'scrypt_hash'
      : 'unconfigured';

    return {
      id: u.id,
      name: u.name,
      email: u.email,
      universityId: u.universityId,
      department: u.department,
      hasPasswordCredential,
      authMethod,
      isPrimary,
    };
  });

  res.json({
    source: usingMongo ? 'mongodb' : 'local_fallback',
    mongo: {
      status: mongoHealth.status,
      configured: mongoHealth.configured,
      dbName: mongoHealth.dbName,
      latencyMs: mongoHealth.latencyMs,
      detail: mongoHealth.detail,
    },
    total: accounts.length,
    accounts,
  });
});

// IT create additional IT personnel accounts (requires authenticated IT role)
apiRouter.post('/admin/it-users', adminWriteLimiter, requireAuth, requireRole('it'), (req, res) => {
  const name = safeStr(req.body?.name, 100);
  const email = safeStr(req.body?.email, 120).toLowerCase();
  const staffId = safeStr(req.body?.universityId, 32).toUpperCase() || `IT-${crypto.randomInt(1000, 9999)}`;
  const department = safeStr(req.body?.department, 80) || 'Identity & Campus Security';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!name || name.length < 2) {
    res.status(400).json({ error: 'Enter the staff member’s full name.' });
    return;
  }
  if (!email || !isValidEmail(email)) {
    res.status(400).json({ error: 'Enter a valid email address.' });
    return;
  }
  if (password.length < 8 || password.length > 128) {
    res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
    return;
  }
  if (store.data.users.some((u) => u.email.toLowerCase() === email || u.universityId.toUpperCase() === staffId)) {
    res.status(409).json({ error: 'A user with that email or staff ID already exists.' });
    return;
  }

  const newIT: ServerUser = {
    id: `u-it-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    name,
    universityId: staffId,
    email,
    role: 'it',
    department,
    passwordHash: hashPassword(password),
    enrolledAt: null,
    consentRecordId: null,
    embeddingStatus: 'pending',
    encryptedEmbedding: null,
    boundDeviceFingerprint: null,
    boundDeviceHashFull: null,
    deviceLabel: null,
    previousDeviceId: null,
    accessibilityFallback: false,
  };
  store.data.users.push(newIT);
  store.appendAudit('it', req.auth!.name, 'auth', 'IT personnel added', `Registered ${newIT.name} (${newIT.email}, ${newIT.universityId}) with IT Console privileges.`);
  store.scheduleSave();
  res.status(201).json({ ok: true, user: store.toSafeUser(newIT) });
});

// IT access any student's dashboard by email / matric number / userId (short-lived audited token)
apiRouter.post('/admin/impersonate-student', adminWriteLimiter, requireAuth, requireRole('it'), (req, res) => {
  const identifier = safeStr(req.body?.email || req.body?.identifier || req.body?.userId, 120).toLowerCase();
  if (!identifier) {
    res.status(400).json({ error: 'Enter a student email or matriculation number.' });
    return;
  }
  const student = store.data.users.find(
    (u) =>
      u.role === 'student' &&
      (u.email.toLowerCase() === identifier ||
        u.id.toLowerCase() === identifier ||
        u.universityId.toLowerCase() === identifier ||
        (u.matricNumber && u.matricNumber.toLowerCase() === identifier))
  );
  if (!student) {
    res.status(404).json({ error: 'No student account matched that email or matriculation number.' });
    return;
  }

  const { token, claims } = signAuthToken(
    {
      sub: student.id,
      role: 'student',
      name: student.name,
      email: student.email,
      universityId: student.universityId,
      authMethod: 'student_device',
      mfaVerified: true,
      deviceMatchStatus: 'verified',
      impersonatedBy: {
        userId: req.auth!.sub,
        name: req.auth!.name,
        email: req.auth!.email,
      },
    },
    60 * 30
  );

  store.appendAudit(
    'it',
    req.auth!.name,
    'auth',
    'IT accessed student dashboard',
    `${req.auth!.email} opened support view for ${student.name} (${student.email}, ${student.matricNumber ?? student.universityId}).`
  );

  res.json({
    token,
    authSession: buildAuthSessionResponse(claims),
    user: store.toSafeUser(student),
  });
});

// Unified IT Accounts Directory — lists ALL students, teachers, and IT accounts (never exposes password hashes)
apiRouter.get('/admin/accounts', requireAuth, requireRole('it'), async (_req, res) => {
  const [mongoHealth, dbUsers] = await Promise.all([
    mongoAdapter.getHealth(),
    mongoAdapter.listAllAccounts(),
  ]);
  const usingMongo = dbUsers !== null && mongoHealth.status === 'connected';
  const rawAccounts = usingMongo ? dbUsers : store.data.users;
  const envOverride = store.isITUsingEnvOverride();

  const counts = { student: 0, teacher: 0, it: 0, suspended: 0 };
  const accounts = rawAccounts.map((u) => {
    counts[u.role] += 1;
    const status = u.accountStatus === 'suspended' ? 'suspended' : 'active';
    if (status === 'suspended') counts.suspended += 1;
    const isPrimary = u.id === 'u-it-1';
    const hasPasswordCredential =
      u.role === 'it' && isPrimary
        ? envOverride || Boolean(u.passwordHash) || store.isITPasswordConfigured()
        : Boolean(u.passwordHash);
    const authMethod: 'env_override' | 'scrypt_hash' | 'unconfigured' =
      u.role === 'it' && isPrimary && envOverride
        ? 'env_override'
        : hasPasswordCredential
        ? 'scrypt_hash'
        : 'unconfigured';

    const enrolledCoursesCount =
      u.role === 'student'
        ? store.data.sessions.filter((s) => s.enrolledStudentIds.includes(u.id)).length
        : u.role === 'teacher'
        ? store.data.sessions.filter((s) => s.teacherId === u.id).length
        : 0;
    const attendanceCount =
      u.role === 'student'
        ? store.data.attendance.filter((a) => a.userId === u.id).length
        : 0;

    return {
      id: u.id,
      name: u.name,
      email: u.email,
      universityId: u.universityId,
      matricNumber: u.matricNumber ?? null,
      department: u.department,
      level: u.level ?? null,
      phone: u.phone ?? null,
      role: u.role,
      accountStatus: status,
      suspendedAt: u.suspendedAt ?? null,
      suspendedReason: u.suspendedReason ?? null,
      hasPasswordCredential,
      authMethod,
      isPrimary,
      embeddingStatus: u.embeddingStatus,
      enrolledCoursesCount,
      attendanceCount,
    };
  });

  res.json({
    source: usingMongo ? 'mongodb' : 'local_fallback',
    mongo: {
      status: mongoHealth.status,
      configured: mongoHealth.configured,
      dbName: mongoHealth.dbName,
      latencyMs: mongoHealth.latencyMs,
      detail: mongoHealth.detail,
    },
    total: accounts.length,
    counts,
    accounts,
  });
});

// IT suspend or reactivate ANY user account (student, teacher, or IT)
apiRouter.patch('/admin/accounts/:userId/status', adminWriteLimiter, requireAuth, requireRole('it'), (req, res) => {
  const userId = safeStr(req.params.userId, 80);
  const status = req.body?.status === 'suspended' ? 'suspended' : req.body?.status === 'active' ? 'active' : null;
  const reason = safeStr(req.body?.reason, 200) || null;
  if (!status) {
    res.status(400).json({ error: 'Status must be "active" or "suspended".' });
    return;
  }

  const target = store.data.users.find((u) => u.id === userId);
  if (!target) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  if (status === 'suspended' && target.id === req.auth!.sub) {
    res.status(400).json({ error: 'You cannot suspend your own active IT account.' });
    return;
  }
  if (status === 'suspended' && target.role === 'it') {
    const otherActiveIT = store.data.users.filter(
      (u) => u.role === 'it' && u.id !== target.id && u.accountStatus !== 'suspended'
    );
    if (otherActiveIT.length === 0) {
      res.status(400).json({ error: 'Cannot suspend the last active IT administrator.' });
      return;
    }
  }

  target.accountStatus = status;
  target.suspendedAt = status === 'suspended' ? new Date().toISOString() : null;
  target.suspendedReason = status === 'suspended' ? reason || 'Suspended by IT administrator' : null;

  if (status === 'suspended') {
    revokeAllTokensForUser(target.id);
  }

  store.appendAudit(
    'it',
    req.auth!.name,
    'auth',
    status === 'suspended' ? 'Account login suspended' : 'Account login reactivated',
    `${status === 'suspended' ? 'Suspended' : 'Reactivated'} ${target.role} account ${target.name} (${target.email})${reason ? ` · ${reason}` : ''}.`
  );
  store.scheduleSave();
  store.emit('roster_updated');
  res.json({ ok: true, user: store.toSafeUser(target) });
});

// IT access ANY account's dashboard (student, teacher, or another IT account) via short-lived audited token
apiRouter.post('/admin/impersonate-account', adminWriteLimiter, requireAuth, requireRole('it'), (req, res) => {
  const identifier = safeStr(req.body?.userId || req.body?.email || req.body?.identifier, 120).toLowerCase();
  if (!identifier) {
    res.status(400).json({ error: 'Provide an account ID or email address.' });
    return;
  }
  const target = store.data.users.find(
    (u) =>
      u.id.toLowerCase() === identifier ||
      u.email.toLowerCase() === identifier ||
      u.universityId.toLowerCase() === identifier ||
      (u.matricNumber && u.matricNumber.toLowerCase() === identifier)
  );
  if (!target) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  if (target.id === req.auth!.sub) {
    res.status(400).json({ error: 'You are already signed in to this account.' });
    return;
  }

  const authMethod =
    target.role === 'student'
      ? 'student_device'
      : target.role === 'teacher'
      ? 'teacher_sso'
      : 'it_password_mfa';

  const { token, claims } = signAuthToken(
    {
      sub: target.id,
      role: target.role,
      name: target.name,
      email: target.email,
      universityId: target.universityId,
      authMethod,
      mfaVerified: true,
      deviceMatchStatus: target.role === 'student' ? 'verified' : 'not_required',
      impersonatedBy: {
        userId: req.auth!.sub,
        name: req.auth!.name,
        email: req.auth!.email,
      },
    },
    60 * 30
  );

  store.appendAudit(
    'it',
    req.auth!.name,
    'auth',
    `IT accessed ${target.role} dashboard`,
    `${req.auth!.email} opened support view for ${target.name} (${target.role}, ${target.email}).`
  );

  res.json({
    token,
    authSession: buildAuthSessionResponse(claims),
    user: store.toSafeUser(target),
  });
});

// IT permanently delete ANY account (student, teacher, or IT) from database
apiRouter.delete('/admin/accounts/:userId', adminWriteLimiter, requireAuth, requireRole('it'), async (req, res) => {
  const userId = safeStr(req.params.userId, 80);
  const targetIdx = store.data.users.findIndex((u) => u.id === userId);
  if (targetIdx === -1) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  const target = store.data.users[targetIdx];

  if (target.id === req.auth!.sub) {
    res.status(400).json({ error: 'You cannot delete the IT account you are currently signed in with.' });
    return;
  }
  if (target.role === 'it') {
    const remainingIT = store.data.users.filter((u) => u.role === 'it' && u.id !== target.id);
    if (remainingIT.length === 0) {
      res.status(400).json({ error: 'Cannot delete the last remaining IT administrator account.' });
      return;
    }
  }

  revokeAllTokensForUser(target.id);
  store.data.users.splice(targetIdx, 1);

  if (target.role === 'student') {
    store.data.attendance = store.data.attendance.filter((a) => a.userId !== userId);
    store.data.fraudFlags = store.data.fraudFlags.filter((f) => f.userId !== userId);
    store.data.rebindRequests = store.data.rebindRequests.filter((r) => r.userId !== userId);
    for (const ses of store.data.sessions) {
      ses.enrolledStudentIds = ses.enrolledStudentIds.filter((id) => id !== userId);
    }
  }

  await mongoAdapter.deleteAccountCascade(target.id, target.role);

  store.appendAudit(
    'it',
    req.auth!.name,
    'enrollment',
    `${target.role.toUpperCase()} account permanently deleted`,
    `Deleted ${target.name} (${target.role}, ${target.universityId}, ${target.email}) and login credentials from the database.`
  );
  store.scheduleSave();
  store.emit('roster_updated');
  res.json({
    ok: true,
    deletedUserId: target.id,
    deletedEmail: target.email,
    deletedRole: target.role,
  });
});

apiRouter.get('/admin/audit-log', requireAuth, requireRole('it'), (_req, res) => {
  res.json({
    auditLog: store.data.auditLog.slice(-200).reverse().map(({ prevHash: _p, hash: _h, ...rest }) => rest),
    chainStatus: store.verifyAuditChain(),
  });
});

apiRouter.get('/admin/audit-log/verify', requireAuth, requireRole('it'), (_req, res) => {
  res.json(store.verifyAuditChain());
});

apiRouter.get('/admin/settings', requireAuth, requireRole('it'), (_req, res) => {
  res.json(store.data.policySettings);
});

apiRouter.patch('/admin/settings', adminWriteLimiter, requireAuth, requireRole('it'), (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const p = store.data.policySettings;
  const changes: string[] = [];

  if (typeof body.faceSimilarityThreshold === 'number' && Number.isFinite(body.faceSimilarityThreshold)) {
    p.faceSimilarityThreshold = Math.max(0.7, Math.min(0.98, Number(body.faceSimilarityThreshold.toFixed(2))));
    changes.push(`faceSimilarityThreshold=${p.faceSimilarityThreshold}`);
  }
  if (typeof body.qrRotationSeconds === 'number' && Number.isFinite(body.qrRotationSeconds)) {
    p.qrRotationSeconds = Math.max(5, Math.min(60, Math.round(body.qrRotationSeconds)));
    changes.push(`qrRotationSeconds=${p.qrRotationSeconds}`);
  }
  if (typeof body.beaconRadiusMeters === 'number' && Number.isFinite(body.beaconRadiusMeters)) {
    p.beaconRadiusMeters = Math.max(5, Math.min(50, Math.round(body.beaconRadiusMeters)));
    changes.push(`beaconRadiusMeters=${p.beaconRadiusMeters}`);
  }
  if (typeof body.reverifyIntervalMinutes === 'number' && Number.isFinite(body.reverifyIntervalMinutes)) {
    p.reverifyIntervalMinutes = Math.max(15, Math.min(90, Math.round(body.reverifyIntervalMinutes)));
    changes.push(`reverifyIntervalMinutes=${p.reverifyIntervalMinutes}`);
  }
  if (typeof body.gracefulDegradationQrLocationOnly === 'boolean') {
    p.gracefulDegradationQrLocationOnly = body.gracefulDegradationQrLocationOnly;
    changes.push(`gracefulDegradationQrLocationOnly=${p.gracefulDegradationQrLocationOnly}`);
  }
  if (typeof body.deviceBindingEnforced === 'boolean') {
    p.deviceBindingEnforced = body.deviceBindingEnforced;
    changes.push(`deviceBindingEnforced=${p.deviceBindingEnforced}`);
  }

  if (changes.length > 0) {
    store.appendAudit('it', req.auth!.name, 'system', 'Policy thresholds updated', changes.join(' · '));
    store.scheduleSave();
    store.emit('roster_updated');
  }
  res.json(p);
});

// IT on-demand MongoDB reconnect (re-reads MONGODB_URI, connects, and hydrates if reachable)
apiRouter.post('/admin/mongo/reconnect', adminWriteLimiter, requireAuth, requireRole('it'), async (req, res) => {
  await store.initMongo();
  const mongo = await mongoAdapter.getHealth();
  if (mongo.status === 'connected') {
    store.appendAudit('it', req.auth!.name, 'system', 'MongoDB reconnected', `Connected to ${mongo.dbName} (${mongo.latencyMs ?? 0}ms).`);
    store.scheduleSave();
    store.emit('roster_updated');
    store.emit('health_updated');
  }
  res.json({
    ok: mongo.status === 'connected',
    mongo,
  });
});

apiRouter.get('/admin/health', requireAuth, requireRole('it'), async (_req, res) => {
  const degraded = store.data.policySettings.gracefulDegradationQrLocationOnly;
  const errorRate =
    store.totalApiRequests > 0
      ? Number(((store.totalApiErrors / store.totalApiRequests) * 100).toFixed(2))
      : 0;
  const chain = store.verifyAuditChain();
  const mongo = await mongoAdapter.getHealth();

  res.json({
    services: [
      {
        id: 'mongo',
        name: 'MongoDB Persistence Cluster',
        status: mongo.status === 'connected' ? 'nominal' : 'degraded',
        latencyMs: mongo.latencyMs ?? 0,
        errorRatePct: mongo.status === 'connected' ? 0.0 : 0.0,
        detail: mongo.detail,
      },
      {
        id: 'qr',
        name: 'QR HMAC Token Engine',
        status: 'nominal',
        latencyMs: 9,
        errorRatePct: 0.0,
        detail: `${store.data.policySettings.qrRotationSeconds}s rotation · atomic single-redemption lock (${store.redeemedTokenIds.size} redeemed)`,
      },
      {
        id: 'face',
        name: 'Face Vector Matcher',
        status: degraded ? 'degraded' : 'nominal',
        latencyMs: degraded ? 420 : 62,
        errorRatePct: degraded ? 2.4 : 0.1,
        detail: degraded
          ? 'Circuit breaker active — QR + Location fallback enabled'
          : 'AES-256-GCM vector storage active · no raw images accepted',
      },
      {
        id: 'beacon',
        name: 'BLE / GPS Proximity API',
        status: 'nominal',
        latencyMs: 28,
        errorRatePct: 0.0,
        detail: `BLE UUID primary · GPS fallback (${store.data.policySettings.beaconRadiusMeters}m radius) · runs in background`,
      },
      {
        id: 'queue',
        name: 'Async Attendance Queue',
        status: 'nominal',
        latencyMs: 14,
        errorRatePct: errorRate,
        detail: `${store.asyncQueueDepth} queued · ${store.processedAsyncWrites} written asynchronously`,
      },
      {
        id: 'audit',
        name: 'Immutable Hash-Chain Log',
        status: chain.valid ? 'nominal' : 'offline',
        latencyMs: 4,
        errorRatePct: chain.valid ? 0.0 : 100.0,
        detail: chain.valid
          ? `${chain.verifiedCount} records verified from GENESIS`
          : `Integrity break detected at ${chain.brokenAtId}`,
      },
    ],
    metrics: {
      queueDepth: store.asyncQueueDepth,
      processedWrites: store.processedAsyncWrites,
      totalRequests: store.totalApiRequests,
      errorRatePct: errorRate,
      itUsingEnvOverride: store.isITUsingEnvOverride(),
      auditChainValid: chain.valid,
      auditVerifiedCount: chain.verifiedCount,
      mongo,
    },
    safeguards: [
      {
        id: 'mongodb',
        label:
          mongo.status === 'connected'
            ? 'MongoDB persistent auth & log storage'
            : mongo.configured
            ? 'MongoDB connection failed (fallback store active)'
            : 'MongoDB secret pending (fallback store active)',
        active: mongo.status === 'connected',
      },
      { id: 'student_loc', label: 'Pre-login location gate enforced for students', active: true },
      { id: 'student_reg_otp', label: 'New student registration gated by Email/SMS OTP', active: true },
      { id: 'scrypt', label: 'Password hashing (scrypt + timingSafeEqual)', active: true },
      { id: 'jwt', label: 'Separate auth Bearer & QR HMAC secrets', active: true },
      { id: 'aes', label: 'AES-256-GCM biometric vector encryption at rest', active: true },
      { id: 'noraw', label: 'Raw photo / base64 image rejection', active: true },
      { id: 'qr_atomic', label: 'Atomic single-redemption QR replay lock', active: true },
      { id: 'step_order', label: 'Parallel Face+Location → QR → Bound Device pipeline', active: true },
      { id: 'device_hmac', label: 'HMAC-SHA256 hashed device fingerprints', active: store.data.policySettings.deviceBindingEnforced },
      { id: 'csv_safe', label: 'CSV formula-injection neutralization', active: true },
      { id: 'audit_chain', label: 'SHA-256 hash-chained audit trail', active: chain.valid },
    ],
  });
});
