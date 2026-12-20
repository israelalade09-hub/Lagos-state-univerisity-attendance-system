import crypto from 'node:crypto';

interface OTPChallenge {
  id: string;
  userId: string;
  purpose: 'teacher_mfa' | 'it_mfa' | 'rebind_email_otp';
  codeHash: string;
  expiresAt: number;
  attempts: number;
  consumed: boolean;
}

const challenges = new Map<string, OTPChallenge>();

function hashCode(code: string, challengeId: string): string {
  return crypto
    .createHash('sha256')
    .update(`${challengeId}:${code.trim()}`)
    .digest('hex');
}

export function createOTPChallenge(
  userId: string,
  purpose: OTPChallenge['purpose'],
  ttlSeconds = 300
): { challengeId: string; expiresAt: number; previewCode: string } {
  // Prune expired entries
  const now = Date.now();
  for (const [id, ch] of challenges.entries()) {
    if (now >= ch.expiresAt || ch.consumed) challenges.delete(id);
  }

  const challengeId = `otp_${crypto.randomBytes(12).toString('hex')}`;
  const code = String(crypto.randomInt(100000, 999999));
  const expiresAt = now + ttlSeconds * 1000;

  challenges.set(challengeId, {
    id: challengeId,
    userId,
    purpose,
    codeHash: hashCode(code, challengeId),
    expiresAt,
    attempts: 0,
    consumed: false,
  });

  // In production SMTP/authenticator delivery replaces previewCode
  return { challengeId, expiresAt, previewCode: code };
}

export function verifyOTPChallenge(
  challengeId: string,
  expectedPurpose: OTPChallenge['purpose'],
  submittedCode: string,
  expectedUserId?: string
): { ok: boolean; error?: string; userId?: string } {
  const ch = challenges.get(challengeId);
  if (!ch || ch.consumed || ch.purpose !== expectedPurpose) {
    return { ok: false, error: 'Verification code expired or invalid. Please start again.' };
  }
  if (expectedUserId && ch.userId !== expectedUserId) {
    return { ok: false, error: 'Verification challenge does not match this account.' };
  }
  if (Date.now() >= ch.expiresAt) {
    ch.consumed = true;
    return { ok: false, error: 'Verification code expired. Please request a new code.' };
  }
  if (ch.attempts >= 5) {
    ch.consumed = true;
    return { ok: false, error: 'Too many invalid verification codes. Please restart sign-in.' };
  }

  ch.attempts += 1;
  const candidate = Buffer.from(hashCode(submittedCode, ch.id), 'hex');
  const expected = Buffer.from(ch.codeHash, 'hex');
  if (candidate.length !== expected.length || !crypto.timingSafeEqual(candidate, expected)) {
    return { ok: false, error: `Invalid 6-digit code. Attempt ${ch.attempts}/5.` };
  }

  ch.consumed = true;
  return { ok: true, userId: ch.userId };
}
