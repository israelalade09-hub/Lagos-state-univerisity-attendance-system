import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

// Runtime signing & encryption keys read from env with ephemeral CSPRNG fallbacks
const AUTH_SECRET = process.env.AUTH_SECRET?.trim()
  ? crypto.createHash('sha256').update(process.env.AUTH_SECRET.trim()).digest()
  : crypto.randomBytes(32);

const QR_HMAC_SECRET = process.env.QR_HMAC_SECRET?.trim()
  ? crypto.createHash('sha256').update(process.env.QR_HMAC_SECRET.trim()).digest()
  : crypto.randomBytes(32);

const EMBEDDING_ENC_KEY = process.env.EMBEDDING_ENC_KEY?.trim()
  ? crypto.createHash('sha256').update(process.env.EMBEDDING_ENC_KEY.trim()).digest()
  : crypto.randomBytes(32);

const DEVICE_PEPPER = process.env.DEVICE_PEPPER?.trim()
  ? crypto.createHash('sha256').update(process.env.DEVICE_PEPPER.trim()).digest()
  : crypto.randomBytes(32);

// --- Password Hashing (scrypt + per-user random salt + timingSafeEqual) ---
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexDigest] = parts;
  if (!salt || !hexDigest) return false;
  try {
    const candidate = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hexDigest, 'hex');
    if (candidate.length !== expected.length) return false;
    return crypto.timingSafeEqual(candidate, expected);
  } catch {
    return false;
  }
}

// --- Device Fingerprint Hashing (never store plaintext hardware UUIDs) ---
export function hashDeviceFingerprint(rawFingerprint: string): string {
  const digest = crypto
    .createHmac('sha256', DEVICE_PEPPER)
    .update(rawFingerprint.trim())
    .digest('hex');
  return `sha256:${digest.slice(0, 4)}...${digest.slice(-4)}`;
}

export function hashDeviceFull(rawFingerprint: string): string {
  return crypto
    .createHmac('sha256', DEVICE_PEPPER)
    .update(rawFingerprint.trim())
    .digest('hex');
}

// --- AES-256-GCM Encryption at Rest for Biometric Face Embeddings ---
export interface EncryptedEmbedding {
  alg: 'aes-256-gcm';
  iv: string;
  tag: string;
  ciphertext: string;
  dims: number;
}

export function encryptEmbedding(vector: number[]): EncryptedEmbedding {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', EMBEDDING_ENC_KEY, iv);
  const plaintext = Buffer.from(JSON.stringify(vector), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
    dims: vector.length,
  };
}

export function decryptEmbedding(blob: EncryptedEmbedding): number[] | null {
  try {
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      EMBEDDING_ENC_KEY,
      Buffer.from(blob.iv, 'base64')
    );
    decipher.setAuthTag(Buffer.from(blob.tag, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(blob.ciphertext, 'base64')),
      decipher.final(),
    ]);
    const parsed = JSON.parse(decrypted.toString('utf8'));
    if (!Array.isArray(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;
  return Number((dot / denom).toFixed(4));
}

export function isValidEmbeddingVector(input: unknown): input is number[] {
  if (!Array.isArray(input)) return false;
  if (input.length < 4 || input.length > 512) return false;
  return input.every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 10);
}

// Reject raw photo uploads / base64 image payloads per privacy spec (§4)
export function containsRawImagePayload(obj: Record<string, unknown>): boolean {
  const forbiddenKeys = ['rawPhoto', 'photo', 'image', 'imageBase64', 'dataUrl', 'snapshot'];
  for (const key of forbiddenKeys) {
    if (key in obj && obj[key] != null) return true;
  }
  for (const value of Object.values(obj)) {
    if (typeof value === 'string' && /^data:image\//i.test(value.trim())) {
      return true;
    }
  }
  return false;
}

// --- Distinct Auth Bearer Tokens (HS256-style signed with AUTH_SECRET + server revocation) ---
export type TokenRole = 'student' | 'teacher' | 'it';

export interface AuthTokenClaims {
  jti: string;
  sub: string;
  role: TokenRole;
  name: string;
  email: string;
  universityId: string;
  authMethod: string;
  mfaVerified: boolean;
  deviceMatchStatus: 'verified' | 'unrecognized' | 'not_required';
  impersonatedBy?: {
    userId: string;
    name: string;
    email: string;
  };
  iat: number;
  exp: number;
}

const revokedTokenIds = new Map<string, number>();
const userRevokedBefore = new Map<string, number>();

export function revokeToken(jti: string, expMs: number): void {
  revokedTokenIds.set(jti, expMs);
  // Prune expired revocations opportunistically
  const now = Date.now();
  for (const [id, expiry] of revokedTokenIds.entries()) {
    if (expiry < now) revokedTokenIds.delete(id);
  }
}

export function revokeAllTokensForUser(userId: string): void {
  userRevokedBefore.set(userId, Date.now());
}

function base64UrlEncode(buf: Buffer | string): string {
  return Buffer.from(buf).toString('base64url');
}

function base64UrlDecode(str: string): string {
  return Buffer.from(str, 'base64url').toString('utf8');
}

export function signAuthToken(
  claims: Omit<AuthTokenClaims, 'jti' | 'iat' | 'exp'>,
  ttlSeconds = 60 * 60 * 2
): { token: string; claims: AuthTokenClaims } {
  const now = Date.now();
  const fullClaims: AuthTokenClaims = {
    ...claims,
    jti: crypto.randomUUID(),
    iat: now,
    exp: now + ttlSeconds * 1000,
  };
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(JSON.stringify(fullClaims));
  const sig = crypto
    .createHmac('sha256', AUTH_SECRET)
    .update(`${header}.${payload}`)
    .digest('base64url');
  return { token: `${header}.${payload}.${sig}`, claims: fullClaims };
}

export function verifyAuthToken(token: string): AuthTokenClaims | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  if (!header || !payload || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', AUTH_SECRET)
    .update(`${header}.${payload}`)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const decoded = JSON.parse(base64UrlDecode(payload)) as AuthTokenClaims;
    if (!decoded || typeof decoded.exp !== 'number' || Date.now() >= decoded.exp) {
      return null;
    }
    if (revokedTokenIds.has(decoded.jti)) return null;
    const revokedAt = userRevokedBefore.get(decoded.sub);
    if (revokedAt && decoded.iat <= revokedAt) return null;
    return decoded;
  } catch {
    return null;
  }
}

// --- Separate Rotating QR Token HMAC Signing (distinct secret from user auth!) ---
export interface SignedQRPayload {
  id: string;
  sessionId: string;
  issuedAt: number;
  expiresAt: number;
  nonce: string;
  signature: string;
  payload: string;
}

export function signQRToken(sessionId: string, ttlSeconds: number): SignedQRPayload {
  const issuedAt = Date.now();
  const expiresAt = issuedAt + ttlSeconds * 1000;
  const id = `QRT-${crypto.randomInt(100000, 999999)}`;
  const nonce = crypto.randomBytes(6).toString('hex');
  const canonical = `${sessionId}.${id}.${Math.floor(expiresAt / 1000)}.${nonce}`;
  const signature = `hmac_${crypto
    .createHmac('sha256', QR_HMAC_SECRET)
    .update(canonical)
    .digest('hex')
    .slice(0, 16)}`;
  const payload = JSON.stringify({
    sid: sessionId,
    tid: id,
    exp: Math.floor(expiresAt / 1000),
    n: nonce,
    sig: signature,
  });
  return { id, sessionId, issuedAt, expiresAt, nonce, signature, payload };
}

export function verifyQRTokenSignature(
  sessionId: string,
  tokenId: string,
  expUnix: number,
  nonce: string,
  signature: string
): boolean {
  const canonical = `${sessionId}.${tokenId}.${expUnix}.${nonce}`;
  const expected = `hmac_${crypto
    .createHmac('sha256', QR_HMAC_SECRET)
    .update(canonical)
    .digest('hex')
    .slice(0, 16)}`;
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// --- Immutable Hash-Chained Audit Log Integrity ---
export function computeAuditHash(
  prevHash: string,
  id: string,
  timestamp: string,
  actorRole: string,
  actorName: string,
  category: string,
  action: string,
  details: string
): string {
  return crypto
    .createHash('sha256')
    .update(`${prevHash}|${id}|${timestamp}|${actorRole}|${actorName}|${category}|${action}|${details}`)
    .digest('hex');
}

// --- CSV Formula-Injection Sanitization (RFC 4180 + CWE-1236 mitigation) ---
export function sanitizeCsvCell(value: string): string {
  const trimmed = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(trimmed) ? `'${trimmed}` : trimmed;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

// --- Sliding-Window Rate Limiter Middleware ---
interface RateBucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(options: {
  windowMs: number;
  max: number;
  keyPrefix: string;
}) {
  const buckets = new Map<string, RateBucket>();
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${options.keyPrefix}:${ip}`;
    const now = Date.now();
    const existing = buckets.get(key);
    if (!existing || now >= existing.resetAt) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }
    if (existing.count >= options.max) {
      const retryAfter = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      res.status(429).json({
        error: 'Too many requests. Please wait before trying again.',
        retryAfterSeconds: retryAfter,
      });
      return;
    }
    existing.count += 1;
    next();
  };
}

// --- Security Headers & Request Tracing ---
export function applySecurityHeaders(req: Request, res: Response, next: NextFunction): void {
  const reqId = `req_${crypto.randomBytes(8).toString('hex')}`;
  req.headers['x-request-id'] = reqId;
  res.setHeader('X-Request-Id', reqId);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()');
  res.setHeader('X-XSS-Protection', '0');

  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
  }
  next();
}
