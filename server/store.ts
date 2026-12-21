import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeAuditHash,
  encryptEmbedding,
  hashDeviceFull,
  hashPassword,
  signQRToken,
  verifyPassword,
} from './security.ts';
import { mongoAdapter } from './mongo.ts';
import type { EncryptedEmbedding, SignedQRPayload, TokenRole } from './security.ts';

// Confined server-side data directory (only stores salted scrypt hashes, device HMACs, AES-GCM vectors, and audit hashes)
const DATA_DIR = path.resolve(process.cwd(), '.data');
const DB_FILE = path.resolve(DATA_DIR, 'veriroll-store.json');

export interface ServerUser {
  id: string;
  name: string;
  universityId: string;
  matricNumber?: string | null;
  email: string;
  phone?: string | null;
  role: TokenRole;
  department: string;
  level?: string | null;
  emailVerifiedAt?: string | null;
  phoneVerifiedAt?: string | null;
  verifiedVia?: 'email' | 'phone' | null;
  passwordHash: string;
  enrolledAt: string | null;
  consentRecordId: string | null;
  embeddingStatus: 'active' | 'pending' | 'deleted';
  encryptedEmbedding: EncryptedEmbedding | null;
  boundDeviceFingerprint: string | null;
  boundDeviceHashFull: string | null;
  deviceLabel: string | null;
  previousDeviceId: string | null;
  accessibilityFallback: boolean;
  assignedCourseCodes?: string[];
  accountStatus?: 'active' | 'suspended';
  suspendedAt?: string | null;
  suspendedReason?: string | null;
}

export interface ServerSession {
  id: string;
  courseCode: string;
  title: string;
  section: string;
  teacherId: string;
  teacherName: string;
  room: string;
  beaconUuid: string;
  beaconLat: number;
  beaconLng: number;
  scheduledStart: string;
  scheduledEnd: string;
  durationMinutes: number;
  isRecurring: boolean;
  status: 'scheduled' | 'live' | 'completed' | 'cancelled' | 'cancelled_midway';
  enrolledStudentIds: string[];
  cancelledBy?: string | null;
  cancellationReason?: string | null;
  cancelledAt?: string | null;
}

export interface ServerAttendance {
  id: string;
  sessionId: string;
  userId: string;
  faceMatchScore: number | null;
  qrTokenId: string | null;
  locationVerified: boolean;
  deviceVerified: boolean;
  degradedMode: boolean;
  status: 'present' | 'flagged' | 'manual_override' | 'manual_verification' | 'absent';
  overrideReason?: string | null;
  overrideBy?: string | null;
  createdAt: string;
}

export interface ServerFraudFlag {
  id: string;
  attendanceRecordId: string | null;
  sessionId: string;
  userId: string;
  studentName: string;
  courseCode: string;
  flagType: 'device_mismatch' | 'reverify_failed' | 'face_fail' | 'qr_replay';
  severity: 'high' | 'medium' | 'low';
  details: string;
  createdAt: string;
  reviewedBy: string | null;
  resolution: 'pending' | 'resolved' | 'escalated' | 'dismissed';
  resolutionNote?: string | null;
}

export interface ServerRebindRequest {
  id: string;
  userId: string;
  studentName: string;
  universityId: string;
  oldDeviceFingerprint: string;
  oldDeviceLabel: string;
  newDeviceFingerprint: string;
  newDeviceHashFull: string;
  newDeviceLabel: string;
  verificationMethod: 'face_plus_otp' | 'admin_manual';
  failedFaceAttempts: number;
  status: 'pending' | 'approved' | 'rejected';
  requestedAt: string;
  reviewedBy: string | null;
}

export interface ServerAuditEntry {
  id: string;
  timestamp: string;
  actorRole: TokenRole | 'system';
  actorName: string;
  category: 'auth' | 'checkin' | 'override' | 'cancel' | 'fraud' | 'rebind' | 'enrollment' | 'system';
  action: string;
  details: string;
  prevHash: string;
  hash: string;
}

export interface ServerPolicySettings {
  faceSimilarityThreshold: number;
  qrRotationSeconds: number;
  beaconRadiusMeters: number;
  reverifyIntervalMinutes: number;
  gracefulDegradationQrLocationOnly: boolean;
  deviceBindingEnforced: boolean;
}

export interface ServerReverifyPrompt {
  id: string;
  sessionId: string;
  courseCode: string;
  room: string;
  targetUserId: string;
  triggeredAt: number;
  expiresAt: number;
  triggeredBy: string;
  status: 'active' | 'confirmed' | 'expired';
}

export interface CheckInFlowState {
  flowId: string;
  sessionId: string;
  userId: string;
  createdAt: number;
  expiresAt: number;
  faceDone: boolean;
  faceScore: number | null;
  qrDone: boolean;
  qrTokenId: string | null;
  locationDone: boolean;
  degradedMode: boolean;
}

export interface PersistedData {
  itAdminClaimedHash: string | null;
  users: ServerUser[];
  sessions: ServerSession[];
  attendance: ServerAttendance[];
  fraudFlags: ServerFraudFlag[];
  rebindRequests: ServerRebindRequest[];
  auditLog: ServerAuditEntry[];
  policySettings: ServerPolicySettings;
  reverifyPrompt: ServerReverifyPrompt | null;
}

// Deterministic demo embedding generator (16-dim normalized vector)
export function makeUnitVector(seed: number): number[] {
  const vec: number[] = [];
  for (let i = 0; i < 16; i++) {
    vec.push(Math.sin(seed * (i + 1) * 1.13));
  }
  const norm = Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0)) || 1;
  return vec.map((v) => Number((v / norm).toFixed(5)));
}

function buildInitialAudit(): ServerAuditEntry[] {
  const now = Date.now();
  const rawEntries: Array<{
    timestamp: string;
    actorRole: TokenRole | 'system';
    actorName: string;
    category: ServerAuditEntry['category'];
    action: string;
    details: string;
  }> = [
    {
      timestamp: new Date(now - 7 * 86_400_000).toISOString(),
      actorRole: 'teacher',
      actorName: 'Dr. Elena Vance',
      category: 'cancel',
      action: 'Session cancelled midway',
      details: 'CS 301 halted due to Science Theatre power fault; 2 existing check-ins preserved.',
    },
    {
      timestamp: new Date(now - 4 * 86_400_000).toISOString(),
      actorRole: 'teacher',
      actorName: 'Dr. Elena Vance',
      category: 'cancel',
      action: 'Session cancelled',
      details: 'CS 412 single occurrence cancelled — instructor illness. Excluded from reports.',
    },
    {
      timestamp: new Date(now - 14 * 60_000).toISOString(),
      actorRole: 'teacher',
      actorName: 'Dr. Elena Vance',
      category: 'system',
      action: 'Session started',
      details: 'CS 301 Section A opened in Science Lecture Theatre, LASU Ojo — rotating HMAC QR interval 15s.',
    },
    {
      timestamp: new Date(now - 11 * 60_000).toISOString(),
      actorRole: 'student',
      actorName: 'Noah Patel',
      category: 'checkin',
      action: 'Attendance verified',
      details: 'CS 301 — cosine 0.94, QR QRT-884102, location verified, device matched.',
    },
    {
      timestamp: new Date(now - 7 * 60_000).toISOString(),
      actorRole: 'system',
      actorName: 'Policy Engine',
      category: 'fraud',
      action: 'Device mismatch flagged',
      details: 'Devon Brooks (STU-20744) blocked on unrecognized device in CS 301.',
    },
    {
      timestamp: new Date(now - 6 * 60_000).toISOString(),
      actorRole: 'teacher',
      actorName: 'Dr. Elena Vance',
      category: 'override',
      action: 'Manual verification recorded',
      details: 'Hana Takahashi marked under accessibility biometric accommodation.',
    },
  ];

  // Build hash chain forward from GENESIS
  let prevHash = 'GENESIS';
  const chained: ServerAuditEntry[] = [];
  for (let i = 0; i < rawEntries.length; i++) {
    const e = rawEntries[i];
    const id = `aud-seed-${i + 1}`;
    const hash = computeAuditHash(
      prevHash,
      id,
      e.timestamp,
      e.actorRole,
      e.actorName,
      e.category,
      e.action,
      e.details
    );
    chained.push({ ...e, id, prevHash, hash });
    prevHash = hash;
  }
  return chained;
}

function createSeedData(): PersistedData {
  const now = Date.now();
  const minsAgo = (m: number) => new Date(now - m * 60_000).toISOString();
  const hoursAgo = (h: number) => new Date(now - h * 3_600_000).toISOString();
  const daysAgo = (d: number) => new Date(now - d * 86_400_000).toISOString();
  const minsAhead = (m: number) => new Date(now + m * 60_000).toISOString();

  // Demo non-privileged student & teacher accounts use salted scrypt hashes derived from env or demo seed
  const demoStudentHash = hashPassword(process.env.DEMO_STUDENT_PASSWORD || 'campus-demo');
  const demoTeacherHash = hashPassword(process.env.DEMO_TEACHER_PASSWORD || 'faculty-demo');

  const users: ServerUser[] = [
    {
      id: 'u-stu-1',
      name: 'Maya Lin',
      universityId: 'STU-20418',
      email: 'maya.lin@university.edu',
      role: 'student',
      department: 'Computer Science',
      level: '300 Level',
      passwordHash: demoStudentHash,
      enrolledAt: daysAgo(42),
      consentRecordId: 'CNS-90214',
      embeddingStatus: 'active',
      encryptedEmbedding: encryptEmbedding(makeUnitVector(11)),
      boundDeviceFingerprint: 'sha256:8f4c...d19a',
      boundDeviceHashFull: hashDeviceFull('veriroll-bound-u-stu-1'),
      deviceLabel: 'iPhone 15 Pro (iOS 18)',
      previousDeviceId: 'sha256:2a11...7b03',
      accessibilityFallback: false,
    },
    {
      id: 'u-stu-2',
      name: 'Noah Patel',
      universityId: 'STU-20503',
      email: 'noah.patel@university.edu',
      role: 'student',
      department: 'Computer Science',
      level: '300 Level',
      passwordHash: demoStudentHash,
      enrolledAt: daysAgo(40),
      consentRecordId: 'CNS-90241',
      embeddingStatus: 'active',
      encryptedEmbedding: encryptEmbedding(makeUnitVector(23)),
      boundDeviceFingerprint: 'sha256:3c9e...a82f',
      boundDeviceHashFull: hashDeviceFull('veriroll-bound-u-stu-2'),
      deviceLabel: 'Pixel 9 (Android 15)',
      previousDeviceId: null,
      accessibilityFallback: false,
    },
    {
      id: 'u-stu-3',
      name: 'Sofia Morales',
      universityId: 'STU-20612',
      email: 'sofia.morales@university.edu',
      role: 'student',
      department: 'Computer Science',
      level: '300 Level',
      passwordHash: demoStudentHash,
      enrolledAt: daysAgo(38),
      consentRecordId: 'CNS-90302',
      embeddingStatus: 'active',
      encryptedEmbedding: encryptEmbedding(makeUnitVector(37)),
      boundDeviceFingerprint: 'sha256:7d12...c44e',
      boundDeviceHashFull: hashDeviceFull('veriroll-bound-u-stu-3'),
      deviceLabel: 'iPhone 14 (iOS 18)',
      previousDeviceId: null,
      accessibilityFallback: false,
    },
    {
      id: 'u-stu-4',
      name: 'Devon Brooks',
      universityId: 'STU-20744',
      email: 'devon.brooks@university.edu',
      role: 'student',
      department: 'Electrical Engineering',
      level: '200 Level',
      passwordHash: demoStudentHash,
      enrolledAt: daysAgo(35),
      consentRecordId: 'CNS-90388',
      embeddingStatus: 'active',
      encryptedEmbedding: encryptEmbedding(makeUnitVector(41)),
      boundDeviceFingerprint: 'sha256:9b50...f10c',
      boundDeviceHashFull: hashDeviceFull('veriroll-bound-u-stu-4'),
      deviceLabel: 'Galaxy S24 (Android 15)',
      previousDeviceId: 'sha256:1f08...44ab',
      accessibilityFallback: false,
    },
    {
      id: 'u-stu-5',
      name: 'Hana Takahashi',
      universityId: 'STU-20819',
      email: 'hana.takahashi@university.edu',
      role: 'student',
      department: 'Computer Science',
      level: '300 Level',
      passwordHash: demoStudentHash,
      enrolledAt: daysAgo(30),
      consentRecordId: 'CNS-90415',
      embeddingStatus: 'active',
      encryptedEmbedding: encryptEmbedding(makeUnitVector(53)),
      boundDeviceFingerprint: 'sha256:5e2a...88d1',
      boundDeviceHashFull: hashDeviceFull('veriroll-bound-u-stu-5'),
      deviceLabel: 'iPhone 16 (iOS 18)',
      previousDeviceId: null,
      accessibilityFallback: true,
    },
    {
      id: 'u-stu-6',
      name: 'Liam O’Connor',
      universityId: 'STU-20905',
      email: 'liam.oconnor@university.edu',
      role: 'student',
      department: 'Computer Science',
      level: '200 Level',
      passwordHash: demoStudentHash,
      enrolledAt: null,
      consentRecordId: null,
      embeddingStatus: 'pending',
      encryptedEmbedding: null,
      boundDeviceFingerprint: null,
      boundDeviceHashFull: null,
      deviceLabel: null,
      previousDeviceId: null,
      accessibilityFallback: false,
    },
    {
      id: 'u-stu-7',
      name: 'Amara Okafor',
      universityId: 'STU-20941',
      email: 'amara.okafor@university.edu',
      role: 'student',
      department: 'Computer Science',
      level: '400 Level',
      passwordHash: demoStudentHash,
      enrolledAt: daysAgo(27),
      consentRecordId: 'CNS-90509',
      embeddingStatus: 'active',
      encryptedEmbedding: encryptEmbedding(makeUnitVector(67)),
      boundDeviceFingerprint: 'sha256:6a73...e92b',
      boundDeviceHashFull: hashDeviceFull('veriroll-bound-u-stu-7'),
      deviceLabel: 'Pixel 8a (Android 15)',
      previousDeviceId: null,
      accessibilityFallback: false,
    },
    {
      id: 'u-tea-1',
      name: 'Dr. Elena Vance',
      universityId: 'FAC-0114',
      email: 'elena.vance@university.edu',
      role: 'teacher',
      department: 'Computer Science',
      passwordHash: demoTeacherHash,
      enrolledAt: null,
      consentRecordId: null,
      embeddingStatus: 'pending',
      encryptedEmbedding: null,
      boundDeviceFingerprint: null,
      boundDeviceHashFull: null,
      deviceLabel: null,
      previousDeviceId: null,
      accessibilityFallback: false,
      assignedCourseCodes: ['CS 301', 'CS 412'],
    },
    {
      id: 'u-tea-2',
      name: 'Prof. Julian Mercer',
      universityId: 'FAC-0208',
      email: 'julian.mercer@university.edu',
      role: 'teacher',
      department: 'Electrical Engineering',
      passwordHash: demoTeacherHash,
      enrolledAt: null,
      consentRecordId: null,
      embeddingStatus: 'pending',
      encryptedEmbedding: null,
      boundDeviceFingerprint: null,
      boundDeviceHashFull: null,
      deviceLabel: null,
      previousDeviceId: null,
      accessibilityFallback: false,
      assignedCourseCodes: ['EE 240'],
    },
    {
      id: 'u-it-1',
      name: 'Marcus Cole',
      universityId: 'IT-0009',
      email: 'marcus.cole@university.edu',
      role: 'it',
      department: 'Identity & Campus Security',
      passwordHash: '', // Governed strictly by process.env.IT_ADMIN_PASSWORD or one-time bootstrap claim
      enrolledAt: null,
      consentRecordId: null,
      embeddingStatus: 'pending',
      encryptedEmbedding: null,
      boundDeviceFingerprint: null,
      boundDeviceHashFull: null,
      deviceLabel: null,
      previousDeviceId: null,
      accessibilityFallback: false,
    },
  ];

  const cs301Roster = ['u-stu-1', 'u-stu-2', 'u-stu-3', 'u-stu-4', 'u-stu-5', 'u-stu-6', 'u-stu-7'];

  const sessions: ServerSession[] = [
    {
      id: 'ses-cs301-live',
      courseCode: 'CS 301',
      title: 'Distributed Systems',
      section: 'Section A',
      teacherId: 'u-tea-1',
      teacherName: 'Dr. Elena Vance',
      room: 'Science Lecture Theatre, LASU Ojo',
      beaconUuid: 'LASU-SCI-0011',
      beaconLat: 6.4671,
      beaconLng: 3.2007,
      scheduledStart: minsAgo(14),
      scheduledEnd: minsAhead(61),
      durationMinutes: 75,
      isRecurring: true,
      status: 'live',
      enrolledStudentIds: cs301Roster,
    },
    {
      id: 'ses-cs412-next',
      courseCode: 'CS 412',
      title: 'Applied Cryptography',
      section: 'Section B',
      teacherId: 'u-tea-1',
      teacherName: 'Dr. Elena Vance',
      room: 'Senate Computer Lab, LASU Ojo',
      beaconUuid: 'LASU-SEN-0042',
      beaconLat: 6.4678,
      beaconLng: 3.2014,
      scheduledStart: minsAhead(110),
      scheduledEnd: minsAhead(170),
      durationMinutes: 60,
      isRecurring: true,
      status: 'scheduled',
      enrolledStudentIds: ['u-stu-1', 'u-stu-2', 'u-stu-3', 'u-stu-7'],
    },
    {
      id: 'ses-cs301-prev1',
      courseCode: 'CS 301',
      title: 'Distributed Systems',
      section: 'Section A',
      teacherId: 'u-tea-1',
      teacherName: 'Dr. Elena Vance',
      room: 'Science Lecture Theatre, LASU Ojo',
      beaconUuid: 'LASU-SCI-0011',
      beaconLat: 6.4671,
      beaconLng: 3.2007,
      scheduledStart: daysAgo(2),
      scheduledEnd: new Date(now - 2 * 86_400_000 + 75 * 60_000).toISOString(),
      durationMinutes: 75,
      isRecurring: true,
      status: 'completed',
      enrolledStudentIds: cs301Roster,
    },
    {
      id: 'ses-cs412-cancel',
      courseCode: 'CS 412',
      title: 'Applied Cryptography',
      section: 'Section B',
      teacherId: 'u-tea-1',
      teacherName: 'Dr. Elena Vance',
      room: 'Senate Computer Lab, LASU Ojo',
      beaconUuid: 'LASU-SEN-0042',
      beaconLat: 6.4678,
      beaconLng: 3.2014,
      scheduledStart: daysAgo(4),
      scheduledEnd: new Date(now - 4 * 86_400_000 + 60 * 60_000).toISOString(),
      durationMinutes: 60,
      isRecurring: true,
      status: 'cancelled',
      enrolledStudentIds: ['u-stu-1', 'u-stu-2', 'u-stu-3', 'u-stu-7'],
      cancelledBy: 'Dr. Elena Vance',
      cancellationReason: 'Instructor illness — single session occurrence cancelled',
      cancelledAt: daysAgo(4),
    },
    {
      id: 'ses-cs301-midway',
      courseCode: 'CS 301',
      title: 'Distributed Systems',
      section: 'Section A',
      teacherId: 'u-tea-1',
      teacherName: 'Dr. Elena Vance',
      room: 'Science Lecture Theatre, LASU Ojo',
      beaconUuid: 'LASU-SCI-0011',
      beaconLat: 6.4671,
      beaconLng: 3.2007,
      scheduledStart: daysAgo(7),
      scheduledEnd: new Date(now - 7 * 86_400_000 + 75 * 60_000).toISOString(),
      durationMinutes: 75,
      isRecurring: true,
      status: 'cancelled_midway',
      enrolledStudentIds: cs301Roster,
      cancelledBy: 'Dr. Elena Vance',
      cancellationReason: 'Power fault in Science Theatre — existing check-ins preserved',
      cancelledAt: daysAgo(7),
    },
    {
      id: 'ses-ee240-sched',
      courseCode: 'EE 240',
      title: 'Signal Processing',
      section: 'Section A',
      teacherId: 'u-tea-2',
      teacherName: 'Prof. Julian Mercer',
      room: 'Engineering Auditorium, LASU Ojo',
      beaconUuid: 'LASU-ENG-0008',
      beaconLat: 6.4664,
      beaconLng: 3.1998,
      scheduledStart: minsAhead(45),
      scheduledEnd: minsAhead(120),
      durationMinutes: 75,
      isRecurring: true,
      status: 'scheduled',
      enrolledStudentIds: ['u-stu-1', 'u-stu-4', 'u-stu-5'],
    },
  ];

  const attendance: ServerAttendance[] = [
    {
      id: 'att-live-2',
      sessionId: 'ses-cs301-live',
      userId: 'u-stu-2',
      faceMatchScore: 0.94,
      qrTokenId: 'QRT-884102',
      locationVerified: true,
      deviceVerified: true,
      degradedMode: false,
      status: 'present',
      createdAt: minsAgo(11),
    },
    {
      id: 'att-live-3',
      sessionId: 'ses-cs301-live',
      userId: 'u-stu-3',
      faceMatchScore: 0.91,
      qrTokenId: 'QRT-884309',
      locationVerified: true,
      deviceVerified: true,
      degradedMode: false,
      status: 'present',
      createdAt: minsAgo(9),
    },
    {
      id: 'att-live-4',
      sessionId: 'ses-cs301-live',
      userId: 'u-stu-4',
      faceMatchScore: 0.89,
      qrTokenId: 'QRT-884512',
      locationVerified: true,
      deviceVerified: false,
      degradedMode: false,
      status: 'flagged',
      createdAt: minsAgo(7),
    },
    {
      id: 'att-live-5',
      sessionId: 'ses-cs301-live',
      userId: 'u-stu-5',
      faceMatchScore: null,
      qrTokenId: 'QRT-884644',
      locationVerified: true,
      deviceVerified: true,
      degradedMode: false,
      status: 'manual_verification',
      overrideReason: 'Approved accessibility biometric exemption',
      overrideBy: 'Dr. Elena Vance',
      createdAt: minsAgo(6),
    },
    {
      id: 'att-p1-1',
      sessionId: 'ses-cs301-prev1',
      userId: 'u-stu-1',
      faceMatchScore: 0.93,
      qrTokenId: 'QRT-741001',
      locationVerified: true,
      deviceVerified: true,
      degradedMode: false,
      status: 'present',
      createdAt: daysAgo(2),
    },
    {
      id: 'att-p1-2',
      sessionId: 'ses-cs301-prev1',
      userId: 'u-stu-2',
      faceMatchScore: 0.9,
      qrTokenId: 'QRT-741118',
      locationVerified: true,
      deviceVerified: true,
      degradedMode: false,
      status: 'present',
      createdAt: daysAgo(2),
    },
    {
      id: 'att-p1-3',
      sessionId: 'ses-cs301-prev1',
      userId: 'u-stu-3',
      faceMatchScore: 0.88,
      qrTokenId: 'QRT-741290',
      locationVerified: true,
      deviceVerified: true,
      degradedMode: false,
      status: 'manual_override',
      overrideReason: 'Spotty hallway Wi-Fi; verified seated in row 3',
      overrideBy: 'Dr. Elena Vance',
      createdAt: daysAgo(2),
    },
    {
      id: 'att-p1-7',
      sessionId: 'ses-cs301-prev1',
      userId: 'u-stu-7',
      faceMatchScore: 0.92,
      qrTokenId: 'QRT-741803',
      locationVerified: true,
      deviceVerified: true,
      degradedMode: false,
      status: 'present',
      createdAt: daysAgo(2),
    },
    {
      id: 'att-mw-1',
      sessionId: 'ses-cs301-midway',
      userId: 'u-stu-1',
      faceMatchScore: 0.95,
      qrTokenId: 'QRT-610200',
      locationVerified: true,
      deviceVerified: true,
      degradedMode: false,
      status: 'present',
      createdAt: daysAgo(7),
    },
    {
      id: 'att-mw-2',
      sessionId: 'ses-cs301-midway',
      userId: 'u-stu-2',
      faceMatchScore: 0.91,
      qrTokenId: 'QRT-610402',
      locationVerified: true,
      deviceVerified: true,
      degradedMode: false,
      status: 'present',
      createdAt: daysAgo(7),
    },
  ];

  const fraudFlags: ServerFraudFlag[] = [
    {
      id: 'flg-101',
      attendanceRecordId: 'att-live-4',
      sessionId: 'ses-cs301-live',
      userId: 'u-stu-4',
      studentName: 'Devon Brooks',
      courseCode: 'CS 301',
      flagType: 'device_mismatch',
      severity: 'high',
      details: 'Presented device hash sha256:4d1a...0c29 does not match bound hardware sha256:9b50...f10c.',
      createdAt: minsAgo(7),
      reviewedBy: null,
      resolution: 'pending',
    },
    {
      id: 'flg-102',
      attendanceRecordId: null,
      sessionId: 'ses-cs301-prev1',
      userId: 'u-stu-7',
      studentName: 'Amara Okafor',
      courseCode: 'CS 301',
      flagType: 'reverify_failed',
      severity: 'medium',
      details: 'Did not respond within 60s random mid-session re-verification window.',
      createdAt: daysAgo(2),
      reviewedBy: null,
      resolution: 'pending',
    },
    {
      id: 'flg-103',
      attendanceRecordId: null,
      sessionId: 'ses-ee240-sched',
      userId: 'u-stu-6',
      studentName: 'Liam O’Connor',
      courseCode: 'EE 240',
      flagType: 'face_fail',
      severity: 'medium',
      details: 'Two consecutive liveness attempts below 0.85 cosine threshold (0.68, 0.71).',
      createdAt: hoursAgo(18),
      reviewedBy: null,
      resolution: 'pending',
    },
  ];

  const rebindRequests: ServerRebindRequest[] = [
    {
      id: 'rbd-201',
      userId: 'u-stu-4',
      studentName: 'Devon Brooks',
      universityId: 'STU-20744',
      oldDeviceFingerprint: 'sha256:9b50...f10c',
      oldDeviceLabel: 'Galaxy S24 (Android 15)',
      newDeviceFingerprint: 'sha256:4d1a...0c29',
      newDeviceHashFull: hashDeviceFull('veriroll-pending-u-stu-4-new'),
      newDeviceLabel: 'Pixel 9 Pro (Android 15)',
      verificationMethod: 'admin_manual',
      failedFaceAttempts: 2,
      status: 'pending',
      requestedAt: minsAgo(22),
      reviewedBy: null,
    },
    {
      id: 'rbd-202',
      userId: 'u-stu-1',
      studentName: 'Maya Lin',
      universityId: 'STU-20418',
      oldDeviceFingerprint: 'sha256:2a11...7b03',
      oldDeviceLabel: 'iPhone 13 (iOS 17)',
      newDeviceFingerprint: 'sha256:8f4c...d19a',
      newDeviceHashFull: hashDeviceFull('veriroll-bound-u-stu-1'),
      newDeviceLabel: 'iPhone 15 Pro (iOS 18)',
      verificationMethod: 'face_plus_otp',
      failedFaceAttempts: 0,
      status: 'approved',
      requestedAt: daysAgo(19),
      reviewedBy: 'Automated (Face + Email OTP)',
    },
  ];

  return {
    itAdminClaimedHash: null,
    users,
    sessions,
    attendance,
    fraudFlags,
    rebindRequests,
    auditLog: buildInitialAudit(),
    policySettings: {
      faceSimilarityThreshold: 0.85,
      qrRotationSeconds: 15,
      beaconRadiusMeters: 12,
      reverifyIntervalMinutes: 45,
      gracefulDegradationQrLocationOnly: false,
      deviceBindingEnforced: true,
    },
    reverifyPrompt: null,
  };
}

class VeriRollServerStore {
  public data: PersistedData;
  public activeQRTokens = new Map<string, SignedQRPayload>();
  public redeemedTokenIds = new Set<string>();
  public activeFlows = new Map<string, CheckInFlowState>();
  public lockoutState = new Map<string, { failedAttempts: number; lockedUntil: number | null }>();
  public asyncQueueDepth = 0;
  public processedAsyncWrites = 0;
  public totalApiErrors = 0;
  public totalApiRequests = 0;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<(event: string, sessionId?: string) => void>();

  constructor() {
    this.data = this.load();
    this.ensureLiveQRToken();
    // Periodically rotate QR tokens & clear expired flow states
    setInterval(() => {
      this.ensureLiveQRToken();
      this.checkExpiredReverify();
      this.pruneFlows();
    }, 1000);
  }

  private migrateCampusData(persisted: PersistedData): boolean {
    let changed = false;
    const roomMap: Record<string, { room: string; uuid: string; lat: number; lng: number }> = {
      'Hall 204 · North Wing': {
        room: 'Science Lecture Theatre, LASU Ojo',
        uuid: 'LASU-SCI-0011',
        lat: 6.4671,
        lng: 3.2007,
      },
      'Lab 118 · Turing Center': {
        room: 'Senate Computer Lab, LASU Ojo',
        uuid: 'LASU-SEN-0042',
        lat: 6.4678,
        lng: 3.2014,
      },
      'Room 302 · Faraday Hall': {
        room: 'Engineering Auditorium, LASU Ojo',
        uuid: 'LASU-ENG-0008',
        lat: 6.4664,
        lng: 3.1998,
      },
    };
    for (const s of persisted.sessions || []) {
      const mapped = roomMap[s.room];
      if (mapped || (typeof s.beaconLat === 'number' && Math.abs(s.beaconLat - 37.87) < 0.1)) {
        const target = mapped ?? {
          room: s.room,
          uuid: s.beaconUuid,
          lat: 6.4671,
          lng: 3.2007,
        };
        if (mapped) {
          s.room = target.room;
          s.beaconUuid = target.uuid;
        }
        s.beaconLat = target.lat;
        s.beaconLng = target.lng;
        changed = true;
      }
    }
    return changed;
  }

  private load(): PersistedData {
    try {
      const resolved = path.resolve(DB_FILE);
      if (resolved.startsWith(DATA_DIR + path.sep) && fs.existsSync(resolved)) {
        const raw = fs.readFileSync(resolved, 'utf8');
        const parsed = JSON.parse(raw) as PersistedData;
        if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.auditLog)) {
          this.migrateCampusData(parsed);
          return parsed;
        }
      }
    } catch {
      // Fall back to fresh seed
    }
    return createSeedData();
  }

  public async initMongo(): Promise<void> {
    const hydrated = await mongoAdapter.connectAndHydrate(this.data);
    if (hydrated) {
      const migrated = this.migrateCampusData(hydrated);
      this.data = hydrated;
      if (migrated) {
        this.scheduleSave();
      }
      this.ensureLiveQRToken();
    }
  }

  public scheduleSave(): void {
    mongoAdapter.queueSync(this.data);
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      try {
        if (!fs.existsSync(DATA_DIR)) {
          fs.mkdirSync(DATA_DIR, { recursive: true });
        }
        const resolved = path.resolve(DB_FILE);
        if (!resolved.startsWith(DATA_DIR + path.sep)) return;
        fs.writeFileSync(resolved, JSON.stringify(this.data), 'utf8');
      } catch {
        // Non-fatal in ephemeral containers
      }
    }, 150);
  }

  public subscribe(fn: (event: string, sessionId?: string) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  public emit(event: string, sessionId?: string): void {
    for (const fn of this.listeners) {
      fn(event, sessionId);
    }
  }

  // --- IT Admin First-Run Claim / Env Override ---
  public isITPasswordConfigured(): boolean {
    return Boolean(process.env.IT_ADMIN_PASSWORD?.trim() || this.data.itAdminClaimedHash);
  }

  public isITUsingEnvOverride(): boolean {
    return Boolean(process.env.IT_ADMIN_PASSWORD?.trim());
  }

  public isITRegisterCodeConfigured(): boolean {
    return Boolean(process.env.IT_REGISTER_CODE?.trim());
  }

  public verifyITRegisterCode(candidate: string): boolean {
    const code = process.env.IT_REGISTER_CODE?.trim();
    if (!code || !candidate) return false;
    const a = crypto.createHash('sha256').update(candidate.trim()).digest();
    const b = crypto.createHash('sha256').update(code).digest();
    return crypto.timingSafeEqual(a, b);
  }

  public verifyITPassword(candidate: string): boolean {
    const envPass = process.env.IT_ADMIN_PASSWORD?.trim();
    if (envPass) {
      // Constant-time compare against env override
      const a = crypto.createHash('sha256').update(candidate).digest();
      const b = crypto.createHash('sha256').update(envPass).digest();
      return crypto.timingSafeEqual(a, b);
    }
    if (!this.data.itAdminClaimedHash) return false;
    return verifyPassword(candidate, this.data.itAdminClaimedHash);
  }

  public claimITPassword(password: string, profile?: { name?: string; email?: string }): boolean {
    if (this.isITPasswordConfigured()) return false;
    const hashed = hashPassword(password);
    this.data.itAdminClaimedHash = hashed;
    const itUser = this.data.users.find((u) => u.id === 'u-it-1' || u.role === 'it');
    if (itUser) {
      itUser.passwordHash = hashed;
      if (profile?.name?.trim()) {
        itUser.name = profile.name.trim().slice(0, 100);
      }
      if (profile?.email?.trim()) {
        const lower = profile.email.trim().toLowerCase();
        const takenByOther = this.data.users.some(
          (u) => u.id !== itUser.id && u.email.toLowerCase() === lower
        );
        if (!takenByOther) {
          itUser.email = lower;
        }
      }
    }
    this.appendAudit(
      'system',
      'Bootstrap Guard',
      'auth',
      'IT admin account claimed',
      `First-run IT credential (${itUser?.email ?? 'primary'}) hashed with scrypt and bootstrap route permanently locked.`
    );
    this.scheduleSave();
    return true;
  }

  // --- Immutable Hash-Chained Audit Append & Verify ---
  public appendAudit(
    actorRole: TokenRole | 'system',
    actorName: string,
    category: ServerAuditEntry['category'],
    action: string,
    details: string
  ): ServerAuditEntry {
    const last = this.data.auditLog[this.data.auditLog.length - 1];
    const prevHash = last ? last.hash : 'GENESIS';
    const id = `aud-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const timestamp = new Date().toISOString();
    const hash = computeAuditHash(
      prevHash,
      id,
      timestamp,
      actorRole,
      actorName,
      category,
      action,
      details
    );
    const entry: ServerAuditEntry = {
      id,
      timestamp,
      actorRole,
      actorName,
      category,
      action,
      details,
      prevHash,
      hash,
    };
    this.data.auditLog.push(entry);
    this.scheduleSave();
    this.emit('audit_updated');
    return entry;
  }

  public verifyAuditChain(): {
    valid: boolean;
    verifiedCount: number;
    brokenAtId: string | null;
    headHash: string;
  } {
    let prevHash = 'GENESIS';
    for (const entry of this.data.auditLog) {
      if (entry.prevHash !== prevHash) {
        return {
          valid: false,
          verifiedCount: this.data.auditLog.indexOf(entry),
          brokenAtId: entry.id,
          headHash: prevHash,
        };
      }
      const recomputed = computeAuditHash(
        entry.prevHash,
        entry.id,
        entry.timestamp,
        entry.actorRole,
        entry.actorName,
        entry.category,
        entry.action,
        entry.details
      );
      if (recomputed !== entry.hash) {
        return {
          valid: false,
          verifiedCount: this.data.auditLog.indexOf(entry),
          brokenAtId: entry.id,
          headHash: prevHash,
        };
      }
      prevHash = entry.hash;
    }
    return {
      valid: true,
      verifiedCount: this.data.auditLog.length,
      brokenAtId: null,
      headHash: prevHash,
    };
  }

  // --- Atomic Single-Redemption QR Lock ---
  public redeemQRTokenAtomic(tokenId: string): boolean {
    if (this.redeemedTokenIds.has(tokenId)) return false;
    this.redeemedTokenIds.add(tokenId);
    return true;
  }

  public ensureLiveQRToken(): void {
    const now = Date.now();
    for (const ses of this.data.sessions) {
      if (ses.status !== 'live') {
        this.activeQRTokens.delete(ses.id);
        continue;
      }
      const current = this.activeQRTokens.get(ses.id);
      if (!current || now >= current.expiresAt) {
        const rotated = signQRToken(ses.id, this.data.policySettings.qrRotationSeconds);
        this.activeQRTokens.set(ses.id, rotated);
        this.emit('qr_rotated', ses.id);
      }
    }
  }

  public enqueueAsyncWrite(task: () => void): void {
    this.asyncQueueDepth += 1;
    setTimeout(() => {
      try {
        task();
        this.processedAsyncWrites += 1;
        this.scheduleSave();
      } finally {
        this.asyncQueueDepth = Math.max(0, this.asyncQueueDepth - 1);
      }
    }, 35);
  }

  private checkExpiredReverify(): void {
    const prompt = this.data.reverifyPrompt;
    if (prompt && prompt.status === 'active' && Date.now() >= prompt.expiresAt) {
      prompt.status = 'expired';
      const target = this.data.users.find((u) => u.id === prompt.targetUserId);
      const rec = this.data.attendance.find(
        (a) => a.sessionId === prompt.sessionId && a.userId === prompt.targetUserId
      );
      if (rec) rec.status = 'flagged';
      this.data.fraudFlags.unshift({
        id: `flg-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
        attendanceRecordId: rec?.id ?? null,
        sessionId: prompt.sessionId,
        userId: prompt.targetUserId,
        studentName: target?.name ?? 'Student',
        courseCode: prompt.courseCode,
        flagType: 'reverify_failed',
        severity: 'medium',
        details: 'No response within 60s random re-verification window (not auto-marked absent).',
        createdAt: new Date().toISOString(),
        reviewedBy: null,
        resolution: 'pending',
      });
      this.appendAudit(
        'system',
        'Policy Engine',
        'fraud',
        'Re-verification expired',
        `${target?.name ?? 'Student'} flagged in ${prompt.courseCode} for missed mid-session check.`
      );
      this.scheduleSave();
      this.emit('roster_updated', prompt.sessionId);
    }
  }

  private pruneFlows(): void {
    const now = Date.now();
    for (const [id, flow] of this.activeFlows.entries()) {
      if (now >= flow.expiresAt) this.activeFlows.delete(id);
    }
  }

  // Strip sensitive fields (passwordHash, encryptedEmbedding, raw device hash) before returning users
  public toSafeUser(u: ServerUser) {
    return {
      id: u.id,
      name: u.name,
      universityId: u.universityId,
      matricNumber: u.matricNumber ?? null,
      email: u.email,
      phone: u.phone ?? null,
      role: u.role,
      department: u.department,
      level: u.level ?? null,
      emailVerifiedAt: u.emailVerifiedAt ?? null,
      phoneVerifiedAt: u.phoneVerifiedAt ?? null,
      verifiedVia: u.verifiedVia ?? null,
      enrolledAt: u.enrolledAt,
      consentRecordId: u.consentRecordId,
      embeddingStatus: u.embeddingStatus,
      boundDeviceFingerprint: u.boundDeviceFingerprint,
      deviceLabel: u.deviceLabel,
      previousDeviceId: u.previousDeviceId,
      accessibilityFallback: u.accessibilityFallback,
      assignedCourseCodes: u.assignedCourseCodes,
      accountStatus: u.accountStatus ?? 'active',
      suspendedAt: u.suspendedAt ?? null,
      suspendedReason: u.suspendedReason ?? null,
    };
  }
}

export const store = new VeriRollServerStore();
