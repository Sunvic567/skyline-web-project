import crypto from 'crypto';
import type { PendingTransactionConfirmation } from '../types.ts';
import { getAdminDb } from './adminDb.ts';
import { normalizePnr } from './authToken.ts';

const PENDING_CONFIRMATIONS_COL = 'pendingConfirmations';
const CONFIRMATION_TTL_MS = 10 * 60 * 1000; // 10 minutes
const CONFIRMATION_ID_RE = /^cfm_[A-Za-z0-9_-]{16,64}$/;

interface StoredConfirmationDoc extends PendingTransactionConfirmation {
  expiresAtMs: number;
  consumed: boolean;
  createdAt: string;
  consumedAt?: string;
  cancelledAt?: string;
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val !== undefined) out[key] = val;
  }
  return out as T;
}

function toPublicRecord(doc: StoredConfirmationDoc): PendingTransactionConfirmation {
  return {
    confirmationId: doc.confirmationId,
    type: doc.type,
    bookingReference: doc.bookingReference,
    passengerName: doc.passengerName,
    previousFlightNumber: doc.previousFlightNumber,
    ...(doc.newFlightNumber !== undefined ? { newFlightNumber: doc.newFlightNumber } : {}),
    ...(doc.route !== undefined ? { route: doc.route } : {}),
    ...(doc.schedule !== undefined ? { schedule: doc.schedule } : {}),
    ...(doc.seatsAvailable !== undefined ? { seatsAvailable: doc.seatsAvailable } : {}),
    ...(doc.amountEur !== undefined ? { amountEur: doc.amountEur } : {}),
    fareDifferenceEur: doc.fareDifferenceEur,
    ...(doc.reason !== undefined ? { reason: doc.reason } : {}),
    expiresAt: doc.expiresAt,
    status: doc.status,
  };
}

export async function createPendingConfirmation(
  input: Omit<PendingTransactionConfirmation, 'confirmationId' | 'expiresAt' | 'status'>
): Promise<PendingTransactionConfirmation> {
  const db = getAdminDb();
  const confirmationId = `cfm_${crypto.randomBytes(18).toString('base64url')}`;
  const now = Date.now();
  const expiresAtMs = now + CONFIRMATION_TTL_MS;

  const doc: StoredConfirmationDoc = stripUndefined({
    ...input,
    bookingReference: normalizePnr(input.bookingReference),
    confirmationId,
    expiresAt: new Date(expiresAtMs).toISOString(),
    expiresAtMs,
    status: 'pending' as const,
    consumed: false,
    createdAt: new Date(now).toISOString(),
  });

  await db.collection(PENDING_CONFIRMATIONS_COL).doc(confirmationId).set(doc);
  return toPublicRecord(doc);
}

export async function consumePendingConfirmation(
  confirmationId: string,
  verifiedReference: string
): Promise<
  | { ok: true; confirmation: PendingTransactionConfirmation }
  | { ok: false; statusCode: number; error: string }
> {
  const id = typeof confirmationId === 'string' ? confirmationId.trim() : '';
  if (!CONFIRMATION_ID_RE.test(id)) {
    return { ok: false, statusCode: 400, error: 'Invalid confirmationId.' };
  }

  const db = getAdminDb();
  const docRef = db.collection(PENDING_CONFIRMATIONS_COL).doc(id);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(docRef);
    if (!snap.exists) {
      return {
        ok: false as const,
        statusCode: 404,
        error: 'Confirmation request not found or expired. Please ask the assistant again.',
      };
    }

    const doc = snap.data() as StoredConfirmationDoc;
    if (normalizePnr(doc.bookingReference) !== normalizePnr(verifiedReference)) {
      return {
        ok: false as const,
        statusCode: 403,
        error: 'Verified booking token does not match this confirmation request.',
      };
    }
    if (doc.consumed || doc.status !== 'pending') {
      return {
        ok: false as const,
        statusCode: 409,
        error: 'This confirmation request has already been used or cancelled.',
      };
    }
    if (Date.now() > Number(doc.expiresAtMs)) {
      tx.update(docRef, { consumed: true, status: 'expired' });
      return {
        ok: false as const,
        statusCode: 410,
        error: 'This confirmation request expired. Please ask the assistant again.',
      };
    }

    // Mark consumed atomically inside Firestore before executing the booking transaction.
    tx.update(docRef, {
      consumed: true,
      status: 'confirmed',
      consumedAt: new Date().toISOString(),
    });

    return { ok: true as const, confirmation: toPublicRecord(doc) };
  });
}

export async function cancelPendingConfirmation(
  confirmationId: string,
  verifiedReference: string
): Promise<{ ok: true } | { ok: false; statusCode: number; error: string }> {
  const id = typeof confirmationId === 'string' ? confirmationId.trim() : '';
  if (!CONFIRMATION_ID_RE.test(id)) {
    return { ok: true };
  }

  const db = getAdminDb();
  const docRef = db.collection(PENDING_CONFIRMATIONS_COL).doc(id);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(docRef);
    if (!snap.exists) {
      return { ok: true as const };
    }
    const doc = snap.data() as StoredConfirmationDoc;
    if (normalizePnr(doc.bookingReference) !== normalizePnr(verifiedReference)) {
      return {
        ok: false as const,
        statusCode: 403,
        error: 'Verified booking token does not match this confirmation request.',
      };
    }
    if (!doc.consumed && doc.status === 'pending') {
      tx.update(docRef, {
        consumed: true,
        status: 'declined',
        cancelledAt: new Date().toISOString(),
      });
    }
    return { ok: true as const };
  });
}
