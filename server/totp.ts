import crypto from 'node:crypto';

export type OTPPurpose =
  | 'teacher_mfa'
  | 'it_mfa'
  | 'rebind_email_otp'
  | 'student_register_otp';

export type OTPChannel = 'email' | 'phone';

interface OTPChallenge {
  id: string;
  userId: string;
  purpose: OTPPurpose;
  codeHash: string;
  expiresAt: number;
  attempts: number;
  consumed: boolean;
}

export interface PendingRegistration {
  challengeId: string;
  name: string;
  matricNumber: string;
  department: string;
  level: string;
  email: string;
  phone: string;
  passwordHash: string;
  channel: OTPChannel;
  createdAt: number;
  expiresAt: number;
  lastSentAt: number;
  resendCount: number;
}

export interface OTPDeliveryResult {
  deliveryMode: 'live' | 'preview';
  channel: OTPChannel;
  maskedDestination: string;
  providerNote: string;
  spamNotice: string;
  previewCode?: string;
}

const challenges = new Map<string, OTPChallenge>();
const pendingRegistrations = new Map<string, PendingRegistration>();
const MAX_PENDING_REGISTRATIONS = 500;
const PENDING_TTL_MS = 10 * 60_000;

function hashCode(code: string, challengeId: string): string {
  return crypto
    .createHash('sha256')
    .update(`${challengeId}:${code.trim()}`)
    .digest('hex');
}

export function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  if (!domain) return '***';
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

export function maskPhone(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, '');
  if (digits.length <= 4) return '••••';
  return `${digits.slice(0, 3)} •••• ${digits.slice(-4)}`;
}

export function createOTPChallenge(
  userId: string,
  purpose: OTPPurpose,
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

  // In production SMTP/SMS delivery replaces previewCode
  return { challengeId, expiresAt, previewCode: code };
}

export function verifyOTPChallenge(
  challengeId: string,
  expectedPurpose: OTPPurpose,
  submittedCode: string,
  expectedUserId?: string
): { ok: boolean; error?: string; userId?: string } {
  const ch = challenges.get(challengeId);
  if (!ch || ch.consumed || ch.purpose !== expectedPurpose) {
    return { ok: false, error: 'Verification code expired or invalid. Please request a new code.' };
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
    return { ok: false, error: 'Too many invalid verification codes. Please restart registration.' };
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

export function invalidateOTPChallenge(challengeId: string): void {
  const ch = challenges.get(challengeId);
  if (ch) ch.consumed = true;
}

// --- Pending Student Registration Store (in-memory only until OTP passes) ---
function prunePendingRegistrations(): void {
  const now = Date.now();
  for (const [id, reg] of pendingRegistrations.entries()) {
    if (now >= reg.expiresAt) pendingRegistrations.delete(id);
  }
}

export function savePendingRegistration(
  data: Omit<PendingRegistration, 'createdAt' | 'expiresAt' | 'lastSentAt' | 'resendCount'>
): PendingRegistration {
  prunePendingRegistrations();
  // Remove any previous pending registration for the same email/matric/phone
  for (const [id, existing] of pendingRegistrations.entries()) {
    if (
      existing.email === data.email ||
      existing.matricNumber === data.matricNumber ||
      existing.phone === data.phone
    ) {
      pendingRegistrations.delete(id);
      invalidateOTPChallenge(id);
    }
  }
  // Bound memory use
  if (pendingRegistrations.size >= MAX_PENDING_REGISTRATIONS) {
    const oldestKey = pendingRegistrations.keys().next().value;
    if (oldestKey) {
      pendingRegistrations.delete(oldestKey);
      invalidateOTPChallenge(oldestKey);
    }
  }
  const now = Date.now();
  const record: PendingRegistration = {
    ...data,
    createdAt: now,
    expiresAt: now + PENDING_TTL_MS,
    lastSentAt: now,
    resendCount: 0,
  };
  pendingRegistrations.set(record.challengeId, record);
  return record;
}

export function getPendingRegistration(challengeId: string): PendingRegistration | null {
  prunePendingRegistrations();
  return pendingRegistrations.get(challengeId) ?? null;
}

export function deletePendingRegistration(challengeId: string): void {
  pendingRegistrations.delete(challengeId);
}

// --- Optional Live Email (Resend) & SMS (Twilio) OTP Delivery ---
export async function dispatchRegistrationOTP(opts: {
  channel: OTPChannel;
  email: string;
  phone: string;
  name: string;
  code: string;
}): Promise<OTPDeliveryResult> {
  const spamNotice =
    'If you selected email, please check your inbox as well as your Spam or Junk folder for the 6-digit VeriRoll code.';

  if (opts.channel === 'email') {
    const maskedDestination = maskEmail(opts.email);
    const apiKey = process.env.RESEND_API_KEY?.trim();
    const from = process.env.EMAIL_FROM?.trim();

    if (apiKey && from) {
      try {
        const response = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from,
            to: [opts.email],
            subject: 'Your VeriRoll Student Registration OTP',
            text: `Hello ${opts.name},\n\nYour one-time VeriRoll registration code is: ${opts.code}\n\nThis code expires in 5 minutes and can only be used once. If you did not request this, you can safely ignore this email.`,
          }),
        });
        if (response.ok) {
          return {
            deliveryMode: 'live',
            channel: 'email',
            maskedDestination,
            providerNote: `Sent via email to ${maskedDestination}.`,
            spamNotice,
          };
        }
      } catch {
        // Fall through to preview fallback if outbound email fails
      }
    }

    return {
      deliveryMode: 'preview',
      channel: 'email',
      maskedDestination,
      providerNote: `Preview mode (add RESEND_API_KEY & EMAIL_FROM in Settings -> Secrets for live email delivery to ${maskedDestination}).`,
      spamNotice,
      previewCode: opts.code,
    };
  }

  // Phone SMS via Twilio (optional env vars)
  const maskedDestination = maskPhone(opts.phone);
  const sid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const authToken = process.env.TWILIO_AUTH_TOKEN?.trim();
  const fromNum = process.env.TWILIO_FROM_NUMBER?.trim();

  if (sid && authToken && fromNum && /^AC[a-zA-Z0-9]{32}$/.test(sid)) {
    try {
      const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`;
      const body = new URLSearchParams({
        From: fromNum,
        To: opts.phone,
        Body: `VeriRoll registration code: ${opts.code}. Expires in 5 minutes. Do not share this code.`,
      });
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${sid}:${authToken}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
      });
      if (response.ok) {
        return {
          deliveryMode: 'live',
          channel: 'phone',
          maskedDestination,
          providerNote: `Sent via SMS to ${maskedDestination}.`,
          spamNotice,
        };
      }
    } catch {
      // Fall through to preview fallback if outbound SMS fails
    }
  }

  return {
    deliveryMode: 'preview',
    channel: 'phone',
    maskedDestination,
    providerNote: `Preview mode (add TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN & TWILIO_FROM_NUMBER in Settings -> Secrets for live SMS to ${maskedDestination}).`,
    spamNotice,
    previewCode: opts.code,
  };
}
