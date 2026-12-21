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

export function normalizePhone(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  // Keep digits and a leading '+' only
  let cleaned = trimmed.replace(/[^\d+]/g, '');
  if (cleaned.startsWith('00')) {
    cleaned = `+${cleaned.slice(2)}`;
  }
  const hasPlus = cleaned.startsWith('+');
  const digits = cleaned.replace(/\+/g, '');
  if (!digits) return '';

  // Normalize Nigerian numbers to strict E.164 (+234XXXXXXXXXX):
  // - "+234080..." or "234080..." (accidental trunk 0 after country code) -> "+23480..."
  if (/^2340[789][01]\d{8}$/.test(digits)) {
    return `+234${digits.slice(4)}`;
  }
  // - "23480..." (missing '+') -> "+23480..."
  if (/^234[789][01]\d{8}$/.test(digits)) {
    return `+${digits}`;
  }
  // - "08012345678", "081...", "070...", "090...", "091..." -> "+2348012345678"
  if (/^0[789][01]\d{8}$/.test(digits)) {
    return `+234${digits.slice(1)}`;
  }
  // - Bare 10-digit Nigerian mobile "8012345678" without leading 0 -> "+2348012345678"
  if (!hasPlus && /^[789][01]\d{8}$/.test(digits)) {
    return `+234${digits}`;
  }

  return hasPlus ? `+${digits}` : digits;
}

export function isValidPhone(normalized: string): boolean {
  const digits = normalized.replace(/\D/g, '');
  return /^\+?[1-9]\d{6,14}$/.test(normalized) && digits.length >= 7 && digits.length <= 15;
}

export function isE164Phone(normalized: string): boolean {
  return /^\+[1-9]\d{6,14}$/.test(normalized);
}

export function maskPhone(phone: string): string {
  const normalized = normalizePhone(phone);
  if (normalized.length <= 4) return '••••';
  const prefix = normalized.startsWith('+') ? normalized.slice(0, 4) : normalized.slice(0, 3);
  return `${prefix} •••• ${normalized.slice(-4)}`;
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
  if (opts.channel === 'email') {
    const spamNotice =
      'Check your inbox as well as your Spam or Junk folder for the 6-digit VeriRoll code.';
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
          signal: AbortSignal.timeout(10_000),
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
  const normalizedPhone = normalizePhone(opts.phone);
  const maskedDestination = maskPhone(normalizedPhone);
  const smsNotice =
    'SMS delivery uses E.164 format (e.g. +2348012345678). Carrier delivery may take up to 30 seconds.';
  const sid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const authToken = process.env.TWILIO_AUTH_TOKEN?.trim();
  const fromNum = process.env.TWILIO_FROM_NUMBER?.trim();
  const messagingServiceSid = process.env.TWILIO_MESSAGING_SERVICE_SID?.trim();

  const hasValidSid = Boolean(sid && /^AC[a-zA-Z0-9]{32}$/.test(sid));
  const hasSender = Boolean(
    (messagingServiceSid && /^MG[a-zA-Z0-9]{32}$/.test(messagingServiceSid)) || fromNum
  );

  let fallbackNote = `Live carrier SMS is off because Twilio secrets (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER or TWILIO_MESSAGING_SERVICE_SID) are not configured. Use the preview code below for ${maskedDestination}.`;

  if (hasValidSid && authToken && hasSender) {
    if (!isE164Phone(normalizedPhone)) {
      fallbackNote = `Could not send SMS to ${maskedDestination}: phone number must include a country code (e.g. +2348012345678). Showing preview code below.`;
    } else {
      try {
        const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid!)}/Messages.json`;
        const params = new URLSearchParams({
          To: normalizedPhone,
          Body: `VeriRoll registration code: ${opts.code}. Expires in 5 minutes. Do not share this code.`,
        });
        if (messagingServiceSid && /^MG[a-zA-Z0-9]{32}$/.test(messagingServiceSid)) {
          params.set('MessagingServiceSid', messagingServiceSid);
        } else if (fromNum) {
          params.set('From', fromNum);
        }

        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Basic ${Buffer.from(`${sid}:${authToken}`).toString('base64')}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: params.toString(),
          signal: AbortSignal.timeout(10_000),
        });

        if (response.ok) {
          return {
            deliveryMode: 'live',
            channel: 'phone',
            maskedDestination,
            providerNote: `Sent via SMS to ${maskedDestination}.`,
            spamNotice: smsNotice,
          };
        }

        // Parse Twilio diagnostic error without leaking secrets
        let twilioCode: number | undefined;
        let twilioMsg = `HTTP ${response.status}`;
        try {
          const errJson = (await response.json()) as { code?: number; message?: string };
          if (typeof errJson.code === 'number') twilioCode = errJson.code;
          if (typeof errJson.message === 'string' && errJson.message.trim()) {
            twilioMsg = errJson.message.trim();
          }
        } catch {
          // Ignore malformed error body
        }

        if (twilioCode === 21608) {
          fallbackNote = `Twilio trial accounts only send SMS to verified numbers (error 21608 for ${maskedDestination}). Use the preview code below or verify the number in Twilio.`;
        } else if (twilioCode === 21408) {
          fallbackNote = `SMS delivery to this country code is disabled in Twilio Geo Permissions (error 21408). Enable Nigeria (+234) in Twilio or use the preview code below.`;
        } else if (twilioCode === 21211 || twilioCode === 21614) {
          fallbackNote = `Twilio rejected ${maskedDestination} as an invalid mobile number (error ${twilioCode}). Use the preview code below.`;
        } else {
          fallbackNote = `Twilio SMS could not deliver to ${maskedDestination} (${twilioMsg}). Showing preview code below.`;
        }
      } catch {
        fallbackNote = `Twilio SMS network timeout or connection failure for ${maskedDestination}. Showing preview code below.`;
      }
    }
  } else if (sid || authToken || fromNum || messagingServiceSid) {
    fallbackNote =
      'Twilio SMS configuration is incomplete (check TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER or TWILIO_MESSAGING_SERVICE_SID). Showing preview code below.';
  }

  return {
    deliveryMode: 'preview',
    channel: 'phone',
    maskedDestination,
    providerNote: fallbackNote,
    spamNotice: smsNotice,
    previewCode: opts.code,
  };
}
