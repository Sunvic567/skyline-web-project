import crypto from 'crypto';

// Read signing secret from environment; fall back to an in-memory random key
// in single-instance dev mode (never persisted to disk or .env.example).
const configuredSecret = process.env.SESSION_SECRET?.trim();
if (!configuredSecret) {
  console.warn(
    '[auth] SESSION_SECRET is not set — using an ephemeral in-memory signing key. Set SESSION_SECRET in deployment secrets so booking tokens survive restarts.'
  );
}
const TOKEN_SECRET = configuredSecret || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

interface BookingTokenPayload {
  ref: string;
  exp: number;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf8');
}

function computeHmac(data: string): Buffer {
  return crypto.createHmac('sha256', TOKEN_SECRET).update(data).digest();
}

export function normalizePnr(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

export function signBookingToken(reference: string): { token: string; expiresAt: string } {
  const normalizedRef = normalizePnr(reference);
  const exp = Date.now() + TOKEN_TTL_MS;
  const payload: BookingTokenPayload = { ref: normalizedRef, exp };
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const sig = base64UrlEncode(computeHmac(encodedPayload));
  return {
    token: `${encodedPayload}.${sig}`,
    expiresAt: new Date(exp).toISOString(),
  };
}

export function verifyBookingToken(
  token: string | null | undefined
): { ok: true; reference: string } | { ok: false; error: string } {
  if (!token || typeof token !== 'string') {
    return { ok: false, error: 'Missing booking verification token.' };
  }
  const parts = token.split('.');
  if (parts.length !== 2) {
    return { ok: false, error: 'Malformed verification token.' };
  }
  const [encodedPayload, encodedSig] = parts;
  if (!encodedPayload || !encodedSig) {
    return { ok: false, error: 'Malformed verification token.' };
  }

  const expectedSig = base64UrlEncode(computeHmac(encodedPayload));
  const sigBuf = Buffer.from(encodedSig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { ok: false, error: 'Invalid verification token signature.' };
  }

  try {
    const payload = JSON.parse(base64UrlDecode(encodedPayload)) as Partial<BookingTokenPayload>;
    if (typeof payload.ref !== 'string' || typeof payload.exp !== 'number') {
      return { ok: false, error: 'Invalid token payload.' };
    }
    if (Date.now() > payload.exp) {
      return { ok: false, error: 'Booking verification session expired. Please verify again.' };
    }
    return { ok: true, reference: normalizePnr(payload.ref) };
  } catch {
    return { ok: false, error: 'Unable to parse verification token.' };
  }
}

export function extractBearerToken(authorizationHeader?: string): string | null {
  if (!authorizationHeader || typeof authorizationHeader !== 'string') return null;
  const match = authorizationHeader.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

export function safeEqualNormalizedStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a.trim().toLowerCase()).digest();
  const hashB = crypto.createHash('sha256').update(b.trim().toLowerCase()).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function safeEqualSecret(provided: string, expected: string): boolean {
  const hashA = crypto.createHash('sha256').update(provided).digest();
  const hashB = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}
