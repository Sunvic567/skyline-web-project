import crypto from 'crypto';
import type { PendingTransactionConfirmation } from '../types.ts';
import { normalizePnr } from './authToken.ts';

const CONFIRMATION_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_ENTRIES = 500;

interface StoredConfirmation {
  record: PendingTransactionConfirmation;
  expiresAtMs: number;
  consumed: boolean;
}

const pendingStore = new Map<string, StoredConfirmation>();

function pruneExpired(): void {
  const now = Date.now();
  for (const [id, entry] of pendingStore.entries()) {
    if (entry.consumed || now > entry.expiresAtMs) {
      pendingStore.delete(id);
    }
  }
  if (pendingStore.size > MAX_PENDING_ENTRIES) {
    const oldestKey = pendingStore.keys().next().value;
    if (oldestKey) pendingStore.delete(oldestKey);
  }
}

export function createPendingConfirmation(
  input: Omit<PendingTransactionConfirmation, 'confirmationId' | 'expiresAt' | 'status'>
): PendingTransactionConfirmation {
  pruneExpired();
  const confirmationId = `cfm_${crypto.randomBytes(18).toString('base64url')}`;
  const expiresAtMs = Date.now() + CONFIRMATION_TTL_MS;
  const record: PendingTransactionConfirmation = {
    ...input,
    bookingReference: normalizePnr(input.bookingReference),
    confirmationId,
    expiresAt: new Date(expiresAtMs).toISOString(),
    status: 'pending',
  };
  pendingStore.set(confirmationId, {
    record,
    expiresAtMs,
    consumed: false,
  });
  return record;
}

export function consumePendingConfirmation(
  confirmationId: string,
  verifiedReference: string
):
  | { ok: true; confirmation: PendingTransactionConfirmation }
  | { ok: false; statusCode: number; error: string } {
  pruneExpired();
  if (!confirmationId || typeof confirmationId !== 'string') {
    return { ok: false, statusCode: 400, error: 'Missing confirmationId.' };
  }
  const entry = pendingStore.get(confirmationId.trim());
  if (!entry) {
    return {
      ok: false,
      statusCode: 404,
      error: 'Confirmation request not found or expired. Please ask the assistant again.',
    };
  }
  if (entry.consumed) {
    return {
      ok: false,
      statusCode: 409,
      error: 'This confirmation request has already been used.',
    };
  }
  if (Date.now() > entry.expiresAtMs) {
    pendingStore.delete(confirmationId.trim());
    return {
      ok: false,
      statusCode: 410,
      error: 'This confirmation request expired. Please ask the assistant again.',
    };
  }
  if (normalizePnr(entry.record.bookingReference) !== normalizePnr(verifiedReference)) {
    return {
      ok: false,
      statusCode: 403,
      error: 'Verified booking token does not match this confirmation request.',
    };
  }

  // Mark consumed before executing the Firestore transaction to prevent replay or double submit.
  entry.consumed = true;
  pendingStore.delete(confirmationId.trim());
  return { ok: true, confirmation: entry.record };
}

export function cancelPendingConfirmation(
  confirmationId: string,
  verifiedReference: string
): { ok: true } | { ok: false; statusCode: number; error: string } {
  const entry = pendingStore.get((confirmationId || '').trim());
  if (!entry) {
    return { ok: true };
  }
  if (normalizePnr(entry.record.bookingReference) !== normalizePnr(verifiedReference)) {
    return {
      ok: false,
      statusCode: 403,
      error: 'Verified booking token does not match this confirmation request.',
    };
  }
  entry.consumed = true;
  pendingStore.delete(confirmationId.trim());
  return { ok: true };
}
