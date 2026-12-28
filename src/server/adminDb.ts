import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import {
  TRAVEL_POLICIES,
  getAllAlternativeFlights,
  getAllBookings,
  getAllFlights,
  getAllPassengers,
  getPolicyByTopic,
  resetDemoState,
} from './data.ts';
import { normalizePnr, safeEqualNormalizedStrings } from './authToken.ts';
import type {
  AgentTestRun,
  AlternativeFlightRecord,
  Booking,
  Flight,
  Passenger,
  SafeBookingView,
  SafePassengerProfile,
  TransactionReceipt,
  TravelPolicy,
} from '../types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const FLIGHTS_COL = 'flights';
const BOOKINGS_COL = 'bookings';
const PASSENGERS_COL = 'passengers';
const ALT_FLIGHTS_COL = 'alternative_flights';
const POLICIES_COL = 'airline_policies';
const TRANSACTIONS_COL = 'transactions';
const TEST_RUNS_COL = 'agentTestRuns';
const META_COL = 'demoMeta';
const META_DOC_ID = 'skybridge';
const SEED_VERSION = '2026-12-27-admin-v3';

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

export class AdminFirestoreAccessError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, statusCode = 503, code = 'ADMIN_FIRESTORE_UNAVAILABLE') {
    super(message);
    this.name = 'AdminFirestoreAccessError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

let cachedDb: Firestore | null = null;
let cachedConfig: FirebaseAppletConfig | null = null;

function readFirebaseConfig(): FirebaseAppletConfig {
  if (cachedConfig) return cachedConfig;
  const configPath = path.resolve(__dirname, '../../firebase-applet-config.json');
  const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as FirebaseAppletConfig;
  if (!raw.projectId || raw.projectId === 'remixed-project-id') {
    throw new AdminFirestoreAccessError(
      'Firebase is not provisioned yet. Configure Firebase before starting server-side access.',
      503,
      'FIREBASE_NOT_PROVISIONED'
    );
  }
  cachedConfig = raw;
  return raw;
}

export function getAdminDb(): Firestore {
  if (cachedDb) return cachedDb;
  const cfg = readFirebaseConfig();
  const app = getApps().length
    ? getApp()
    : initializeApp({ projectId: cfg.projectId });
  const dbId = cfg.firestoreDatabaseId?.trim();
  cachedDb = dbId && dbId !== '(default)' ? getFirestore(app, dbId) : getFirestore(app);
  return cachedDb;
}

function isPermissionDeniedError(error: unknown): boolean {
  const errObj = error as { code?: number | string; message?: string };
  const rawMsg = errObj?.message ?? String(error);
  return (
    errObj?.code === 7 ||
    errObj?.code === 'permission-denied' ||
    errObj?.code === 'PERMISSION_DENIED' ||
    /PERMISSION_DENIED|Missing or insufficient permissions|403/i.test(rawMsg)
  );
}

async function runWithIamRetry<T>(op: () => Promise<T>): Promise<T> {
  const delays = [150, 350];
  let lastError: unknown;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      return await op();
    } catch (error) {
      lastError = error;
      if (!isPermissionDeniedError(error) || attempt === delays.length) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
    }
  }
  throw lastError;
}

function wrapAdminError(error: unknown): never {
  if (error instanceof AdminFirestoreAccessError) throw error;
  const errObj = error as { code?: number | string; message?: string };
  const rawMsg = errObj?.message ?? String(error);

  if (isPermissionDeniedError(error)) {
    throw new AdminFirestoreAccessError(
      'Server-side Firebase Admin SDK access was denied by IAM (403 PERMISSION_DENIED). Confirm your Firebase project is user-owned (upgraded from Starter Tier if needed) and grant Cloud Datastore User (roles/datastore.user) to the AI Studio preview service account.',
      503,
      'ADMIN_PERMISSION_DENIED'
    );
  }

  throw new AdminFirestoreAccessError(rawMsg || 'Authoritative Firestore operation failed.', 500, 'ADMIN_FIRESTORE_ERROR');
}

function stripUndefined<T extends object>(obj: T): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) clean[key] = value;
  }
  return clean;
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  return `${local[0]}***@${domain}`;
}

export function maskPhone(phone: string): string {
  const trimmed = phone.trim();
  if (trimmed.length <= 4) return '****';
  return `•••• ${trimmed.slice(-4)}`;
}

function toSafeBookingView(booking: Booking): SafeBookingView {
  return {
    reference: booking.reference,
    passengerId: booking.passengerId,
    passengerName: booking.passengerName,
    flightNumber: booking.flightNumber,
    originalFlightNumber: booking.originalFlightNumber,
    travelDate: booking.travelDate,
    status: booking.status,
    cabin: booking.cabin,
    seat: booking.seat,
    baggage: booking.baggage,
    emailMasked: maskEmail(booking.email ?? ''),
    phoneMasked: maskPhone(booking.phone ?? ''),
    ticketPriceEur: booking.ticketPriceEur,
    loyaltyTier: booking.loyaltyTier,
    history: [...(booking.history ?? [])],
  };
}

function toSafePassengerProfile(passenger: Passenger): SafePassengerProfile {
  return {
    passengerId: passenger.passengerId,
    fullName: passenger.fullName,
    loyaltyTier: passenger.loyaltyTier,
    preferredLanguage: passenger.preferredLanguage,
    homeAirport: passenger.homeAirport,
    emailMasked: maskEmail(passenger.email),
    phoneMasked: maskPhone(passenger.phone),
  };
}

function serializePolicyForFirestore(policy: TravelPolicy): Record<string, unknown> {
  const base: Record<string, unknown> = {
    id: policy.id,
    title: policy.title,
    summary: policy.summary,
    lastUpdated: policy.lastUpdated,
    highlights: policy.highlights.map((h) => stripUndefined(h)),
    fullText: policy.fullText,
  };
  if (policy.eligibilityTable) {
    base.eligibilityTable = {
      columns: policy.eligibilityTable.columns,
      rows: policy.eligibilityTable.rows.map((cells) => ({ cells })),
    };
  }
  return base;
}

function deserializePolicyFromFirestore(raw: Record<string, unknown>): TravelPolicy {
  const base = raw as unknown as TravelPolicy;
  const rawTable = raw.eligibilityTable as
    | { columns?: string[]; rows?: Array<string[] | { cells?: string[] }> }
    | undefined;
  if (!rawTable || !Array.isArray(rawTable.columns) || !Array.isArray(rawTable.rows)) {
    return base;
  }
  return {
    ...base,
    eligibilityTable: {
      columns: rawTable.columns,
      rows: rawTable.rows.map((r) => (Array.isArray(r) ? r : Array.isArray(r?.cells) ? r.cells : [])),
    },
  };
}

function nowTimestamp(): string {
  const d = new Date();
  const hh = String((d.getUTCHours() + 1) % 24).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `2026-12-26 ${hh}:${mm} CET`;
}

function generateTransactionId(prefix: 'RBK' | 'RFD'): string {
  const suffix = crypto.randomBytes(4).toString('hex').toUpperCase();
  const stamp = Date.now().toString(36).toUpperCase().slice(-5);
  return `TXN-${prefix}-${stamp}-${suffix}`;
}

let seededVerified = false;
let seedingPromise: Promise<void> | null = null;

export async function ensureDatabaseSeeded(): Promise<void> {
  if (seededVerified) return;
  if (seedingPromise) {
    await seedingPromise;
    return;
  }

  seedingPromise = (async () => {
    try {
      const db = getAdminDb();
      const metaRef = db.collection(META_COL).doc(META_DOC_ID);
      const metaSnap = await runWithIamRetry(() => metaRef.get());
      if (metaSnap.exists && metaSnap.data()?.seedVersion === SEED_VERSION) {
        seededVerified = true;
        return;
      }

      const batch = db.batch();
      for (const f of getAllFlights()) {
        batch.set(db.collection(FLIGHTS_COL).doc(f.flightNumber), stripUndefined(f), { merge: true });
      }
      for (const b of getAllBookings()) {
        batch.set(db.collection(BOOKINGS_COL).doc(b.reference), stripUndefined(b), { merge: true });
      }
      for (const p of getAllPassengers()) {
        batch.set(db.collection(PASSENGERS_COL).doc(p.passengerId), stripUndefined(p), { merge: true });
      }
      for (const a of getAllAlternativeFlights()) {
        batch.set(db.collection(ALT_FLIGHTS_COL).doc(a.altId), stripUndefined(a), { merge: true });
      }
      for (const pol of TRAVEL_POLICIES) {
        batch.set(db.collection(POLICIES_COL).doc(pol.id), serializePolicyForFirestore(pol));
      }
      batch.set(metaRef, {
        initialized: true,
        seedVersion: SEED_VERSION,
        updatedAt: new Date().toISOString(),
      });
      await runWithIamRetry(() => batch.commit());
      seededVerified = true;
    } catch (error) {
      wrapAdminError(error);
    } finally {
      seedingPromise = null;
    }
  })();

  await seedingPromise;
}

export async function resetDemoDatabase(): Promise<{
  flights: Flight[];
  alternativeFlights: AlternativeFlightRecord[];
  policies: TravelPolicy[];
}> {
  try {
    const db = getAdminDb();
    const state = resetDemoState();
    const batch = db.batch();
    for (const f of state.flights) {
      batch.set(db.collection(FLIGHTS_COL).doc(f.flightNumber), stripUndefined(f));
    }
    for (const b of state.bookings) {
      batch.set(db.collection(BOOKINGS_COL).doc(b.reference), stripUndefined(b));
    }
    for (const p of state.passengers) {
      batch.set(db.collection(PASSENGERS_COL).doc(p.passengerId), stripUndefined(p));
    }
    for (const a of state.alternativeFlights) {
      batch.set(db.collection(ALT_FLIGHTS_COL).doc(a.altId), stripUndefined(a));
    }
    for (const pol of state.policies) {
      batch.set(db.collection(POLICIES_COL).doc(pol.id), serializePolicyForFirestore(pol));
    }
    batch.set(db.collection(META_COL).doc(META_DOC_ID), {
      initialized: true,
      seedVersion: SEED_VERSION,
      updatedAt: new Date().toISOString(),
    });
    await batch.commit();
    seededVerified = true;
    return {
      flights: state.flights,
      alternativeFlights: state.alternativeFlights,
      policies: state.policies,
    };
  } catch (error) {
    seededVerified = false;
    wrapAdminError(error);
  }
}

export async function getPublicFlights(): Promise<Flight[]> {
  try {
    const db = getAdminDb();
    const snap = await runWithIamRetry(() => db.collection(FLIGHTS_COL).limit(50).get());
    return snap.docs
      .map((d) => d.data() as Flight)
      .sort((a, b) => a.departure.localeCompare(b.departure));
  } catch (error) {
    wrapAdminError(error);
  }
}

export async function getFlightByNumber(flightNumber: string): Promise<Flight | null> {
  const clean = flightNumber.trim().toUpperCase();
  if (!/^[A-Z]{2}[0-9]{2,4}$/.test(clean)) return null;
  try {
    const db = getAdminDb();
    const snap = await runWithIamRetry(() => db.collection(FLIGHTS_COL).doc(clean).get());
    return snap.exists ? (snap.data() as Flight) : null;
  } catch (error) {
    wrapAdminError(error);
  }
}

export async function getPublicAlternativeFlights(): Promise<AlternativeFlightRecord[]> {
  try {
    const db = getAdminDb();
    const snap = await runWithIamRetry(() => db.collection(ALT_FLIGHTS_COL).limit(50).get());
    return snap.docs
      .map((d) => d.data() as AlternativeFlightRecord)
      .sort((a, b) =>
        a.originalFlightNumber.localeCompare(b.originalFlightNumber) || a.priority - b.priority
      );
  } catch (error) {
    wrapAdminError(error);
  }
}

export async function getPublicPolicies(): Promise<TravelPolicy[]> {
  try {
    const db = getAdminDb();
    const snap = await runWithIamRetry(() => db.collection(POLICIES_COL).limit(20).get());
    const order = ['cancellation', 'delays', 'rebooking', 'refunds', 'baggage'];
    return snap.docs
      .map((d) => deserializePolicyFromFirestore(d.data()))
      .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  } catch (error) {
    wrapAdminError(error);
  }
}

export async function getPoliciesByTopicFromDb(topic?: string): Promise<TravelPolicy[]> {
  const all = await getPublicPolicies();
  return getPolicyByTopic(topic, all);
}

export async function getAlternativesForFlightFromDb(
  flightNumber: string
): Promise<Array<Flight & Partial<AlternativeFlightRecord>>> {
  const clean = flightNumber.trim().toUpperCase();
  const [source, allAlts, allFlights] = await Promise.all([
    getFlightByNumber(clean),
    getPublicAlternativeFlights(),
    getPublicFlights(),
  ]);
  if (!source) return [];

  const linked = allAlts
    .filter((a) => a.originalFlightNumber.toUpperCase() === clean)
    .sort((a, b) => a.priority - b.priority);

  if (linked.length > 0) {
    const resolved: Array<Flight & Partial<AlternativeFlightRecord>> = [];
    for (const rec of linked) {
      const target = allFlights.find(
        (f) => f.flightNumber.toUpperCase() === rec.replacementFlightNumber.toUpperCase()
      );
      if (target) {
        resolved.push({
          ...target,
          altId: rec.altId,
          priority: rec.priority,
          isSameAirport: rec.isSameAirport,
          fareWaiverNote: rec.fareWaiverNote,
          reason: rec.reason,
        });
      }
    }
    return resolved;
  }

  return allFlights.filter(
    (f) =>
      f.flightNumber !== source.flightNumber &&
      f.origin === source.origin &&
      f.destination === source.destination &&
      f.status !== 'Cancelled'
  );
}

export async function getTransactionsForBooking(
  bookingReference: string
): Promise<TransactionReceipt[]> {
  try {
    const db = getAdminDb();
    const snap = await runWithIamRetry(() =>
      db
        .collection(TRANSACTIONS_COL)
        .where('bookingReference', '==', normalizePnr(bookingReference))
        .limit(20)
        .get()
    );
    return snap.docs
      .map((d) => d.data() as TransactionReceipt)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    wrapAdminError(error);
  }
}

async function resolveBookingDocId(db: Firestore, rawRef: string): Promise<string | null> {
  const norm = normalizePnr(rawRef);
  if (!norm || !/^[A-Z0-9-]{4,14}$/.test(norm)) return null;

  const direct = await runWithIamRetry(() => db.collection(BOOKINGS_COL).doc(norm).get());
  if (direct.exists) return direct.id;

  // Support entering SB8K4M2 without hyphen for SB-8K4M2
  const compact = norm.replace(/-/g, '');
  if (compact.length >= 5 && compact.startsWith('SB') && !norm.includes('-')) {
    const hyphenated = `${compact.slice(0, 2)}-${compact.slice(2)}`;
    const altSnap = await runWithIamRetry(() => db.collection(BOOKINGS_COL).doc(hyphenated).get());
    if (altSnap.exists) return altSnap.id;
  }
  return null;
}

function extractLastName(fullName: string): string {
  const parts = fullName.trim().toLowerCase().split(/\s+/);
  return parts[parts.length - 1] ?? fullName.trim().toLowerCase();
}

export async function verifyAndLoadBooking(
  rawRef: string,
  rawLastName: string
): Promise<
  | {
      ok: true;
      booking: SafeBookingView;
      passenger?: SafePassengerProfile;
      flight?: Flight;
      transactions: TransactionReceipt[];
    }
  | { ok: false; error: string; statusCode: number }
> {
  const ref = normalizePnr(rawRef);
  const last = rawLastName.trim().toLowerCase();

  if (!ref) {
    return { ok: false, error: 'Booking reference (PNR) is required.', statusCode: 400 };
  }
  if (!last) {
    return {
      ok: false,
      error: `Passenger last name is required alongside booking reference ${ref}.`,
      statusCode: 400,
    };
  }

  try {
    const db = getAdminDb();
    const docId = await resolveBookingDocId(db, ref);
    if (!docId) {
      // Uniform error message avoids revealing which PNRs exist
      return {
        ok: false,
        error: 'Booking verification failed. Check both your booking reference and passenger surname.',
        statusCode: 401,
      };
    }

    const bookingSnap = await runWithIamRetry(() => db.collection(BOOKINGS_COL).doc(docId).get());
    if (!bookingSnap.exists) {
      return {
        ok: false,
        error: 'Booking verification failed. Check both your booking reference and passenger surname.',
        statusCode: 401,
      };
    }
    const booking = bookingSnap.data() as Booking;

    let passenger: Passenger | undefined;
    if (booking.passengerId) {
      const paxSnap = await runWithIamRetry(() => db.collection(PASSENGERS_COL).doc(booking.passengerId!).get());
      if (paxSnap.exists) passenger = paxSnap.data() as Passenger;
    }

    const authoritativeLastName =
      passenger?.lastNameNormalized ??
      booking.lastNameNormalized ??
      extractLastName(booking.passengerName);

    if (!safeEqualNormalizedStrings(authoritativeLastName, last)) {
      return {
        ok: false,
        error: 'Booking verification failed. Check both your booking reference and passenger surname.',
        statusCode: 401,
      };
    }

    const [flight, transactions] = await Promise.all([
      getFlightByNumber(booking.flightNumber),
      getTransactionsForBooking(booking.reference),
    ]);

    return {
      ok: true,
      booking: toSafeBookingView(booking),
      passenger: passenger ? toSafePassengerProfile(passenger) : undefined,
      flight: flight ?? undefined,
      transactions,
    };
  } catch (error) {
    wrapAdminError(error);
  }
}

export async function loadBookingByVerifiedRef(reference: string): Promise<{
  ok: true;
  booking: SafeBookingView;
  passenger?: SafePassengerProfile;
  flight?: Flight;
  transactions: TransactionReceipt[];
} | { ok: false; error: string }> {
  try {
    const db = getAdminDb();
    const docId = await resolveBookingDocId(db, reference);
    if (!docId) return { ok: false, error: 'Booking not found.' };

    const bookingSnap = await db.collection(BOOKINGS_COL).doc(docId).get();
    if (!bookingSnap.exists) return { ok: false, error: 'Booking not found.' };
    const booking = bookingSnap.data() as Booking;

    let passenger: Passenger | undefined;
    if (booking.passengerId) {
      const paxSnap = await db.collection(PASSENGERS_COL).doc(booking.passengerId).get();
      if (paxSnap.exists) passenger = paxSnap.data() as Passenger;
    }
    const [flight, transactions] = await Promise.all([
      getFlightByNumber(booking.flightNumber),
      getTransactionsForBooking(booking.reference),
    ]);

    return {
      ok: true,
      booking: toSafeBookingView(booking),
      passenger: passenger ? toSafePassengerProfile(passenger) : undefined,
      flight: flight ?? undefined,
      transactions,
    };
  } catch (error) {
    wrapAdminError(error);
  }
}

export async function executeRebookTransaction(input: {
  reference: string;
  lastName?: string;
  verifiedRef?: string;
  newFlightNumber: string;
  actor: 'Passenger' | 'AI Support Agent';
}): Promise<
  | { ok: true; receipt: TransactionReceipt; booking: SafeBookingView; flight: Flight }
  | { ok: false; error: string; statusCode: number }
> {
  const targetNum = input.newFlightNumber.trim().toUpperCase();
  if (!/^[A-Z]{2}[0-9]{2,4}$/.test(targetNum)) {
    return { ok: false, error: `Invalid target flight number: ${input.newFlightNumber}.`, statusCode: 400 };
  }

  try {
    const db = getAdminDb();
    const docId = await resolveBookingDocId(db, input.reference);
    if (!docId) {
      return {
        ok: false,
        error: 'Booking verification failed. Check both your booking reference and passenger surname.',
        statusCode: 401,
      };
    }

    const result = await db.runTransaction(async (tx) => {
      const bookingRef = db.collection(BOOKINGS_COL).doc(docId);
      const targetFlightRef = db.collection(FLIGHTS_COL).doc(targetNum);

      const [bookingSnap, targetSnap] = await Promise.all([
        tx.get(bookingRef),
        tx.get(targetFlightRef),
      ]);

      if (!bookingSnap.exists) {
        return { ok: false as const, error: 'Booking not found.', statusCode: 404 };
      }
      const booking = bookingSnap.data() as Booking;

      // Verify ownership via either scoped Bearer token OR matching surname
      const tokenMatches =
        Boolean(input.verifiedRef) &&
        normalizePnr(input.verifiedRef ?? '') === normalizePnr(booking.reference);

      if (!tokenMatches) {
        if (!input.lastName?.trim()) {
          return {
            ok: false as const,
            error: `Verification required: passenger last name is mandatory for ${booking.reference}.`,
            statusCode: 401,
          };
        }
        let paxLast: string | undefined;
        if (booking.passengerId) {
          const paxSnap = await tx.get(db.collection(PASSENGERS_COL).doc(booking.passengerId));
          if (paxSnap.exists) paxLast = (paxSnap.data() as Passenger).lastNameNormalized;
        }
        const recordLast = paxLast ?? booking.lastNameNormalized ?? extractLastName(booking.passengerName);
        if (!safeEqualNormalizedStrings(recordLast, input.lastName)) {
          return {
            ok: false as const,
            error: 'Booking verification failed. Last name does not match this reservation.',
            statusCode: 401,
          };
        }
      }

      if (booking.status === 'Refund Requested') {
        return {
          ok: false as const,
          error: `Booking ${booking.reference} already has a refund requested and cannot be rebooked.`,
          statusCode: 409,
        };
      }
      if (!targetSnap.exists) {
        return { ok: false as const, error: `Flight ${targetNum} was not found.`, statusCode: 404 };
      }
      const targetFlight = targetSnap.data() as Flight;

      if (targetFlight.status === 'Cancelled' || targetFlight.seatsAvailable <= 0) {
        return {
          ok: false as const,
          error: `Flight ${targetFlight.flightNumber} has no available seats for rebooking.`,
          statusCode: 409,
        };
      }
      if (booking.flightNumber === targetFlight.flightNumber) {
        return {
          ok: false as const,
          error: `Booking ${booking.reference} is already booked on ${targetFlight.flightNumber}.`,
          statusCode: 409,
        };
      }

      const prevFlightRef = db.collection(FLIGHTS_COL).doc(booking.flightNumber);
      const prevSnap = await tx.get(prevFlightRef);
      const previousFlightNumber = booking.flightNumber;

      if (prevSnap.exists) {
        const prevFlight = prevSnap.data() as Flight;
        if (prevFlight.status !== 'Cancelled') {
          tx.update(prevFlightRef, { seatsAvailable: prevFlight.seatsAvailable + 1 });
        }
      }

      const newSeatCount = Math.max(0, targetFlight.seatsAvailable - 1);
      tx.update(targetFlightRef, { seatsAvailable: newSeatCount });

      const newSeat =
        targetFlight.cabinClasses.includes('Business') && booking.cabin === 'Business' ? '3A' : '14C';
      const txnId = generateTransactionId('RBK');
      const createdAt = new Date().toISOString();

      const updatedHistory = [
        {
          timestamp: nowTimestamp(),
          title: `Rebooked onto ${targetFlight.flightNumber}`,
          detail: `Receipt ${txnId}: moved from ${previousFlightNumber} to ${targetFlight.flightNumber} (${targetFlight.originCode} → ${targetFlight.destinationCode}, ${targetFlight.departure}–${targetFlight.arrival}). Fare difference waived (€0).`,
          actor: input.actor,
        },
        ...(booking.history ?? []),
      ].slice(0, 25);

      const updatedBooking: Booking = {
        ...booking,
        originalFlightNumber: booking.originalFlightNumber ?? previousFlightNumber,
        flightNumber: targetFlight.flightNumber,
        status: 'Rebooked',
        seat: newSeat,
        history: updatedHistory,
      };

      const receipt: TransactionReceipt = {
        transactionId: txnId,
        type: 'rebook',
        bookingReference: booking.reference,
        previousFlightNumber,
        newFlightNumber: targetFlight.flightNumber,
        seat: newSeat,
        fareDifferenceEur: 0,
        status: 'committed',
        actor: input.actor,
        reason: `Rebooked ${previousFlightNumber} → ${targetFlight.flightNumber} (${targetFlight.departure}–${targetFlight.arrival})`,
        createdAt,
      };

      tx.update(bookingRef, {
        originalFlightNumber: updatedBooking.originalFlightNumber,
        flightNumber: updatedBooking.flightNumber,
        status: updatedBooking.status,
        seat: updatedBooking.seat,
        history: updatedBooking.history,
      });
      tx.set(db.collection(TRANSACTIONS_COL).doc(txnId), stripUndefined(receipt));

      return {
        ok: true as const,
        receipt,
        booking: toSafeBookingView(updatedBooking),
        flight: { ...targetFlight, seatsAvailable: newSeatCount },
      };
    });

    return result;
  } catch (error) {
    wrapAdminError(error);
  }
}

export async function executeRefundTransaction(input: {
  reference: string;
  lastName?: string;
  verifiedRef?: string;
  reason?: string;
  actor: 'Passenger' | 'AI Support Agent';
}): Promise<
  | { ok: true; receipt: TransactionReceipt; booking: SafeBookingView; flight?: Flight }
  | { ok: false; error: string; statusCode: number }
> {
  const cleanReason = (input.reason ?? 'Disruption refund requested').trim().slice(0, 200);

  try {
    const db = getAdminDb();
    const docId = await resolveBookingDocId(db, input.reference);
    if (!docId) {
      return {
        ok: false,
        error: 'Booking verification failed. Check both your booking reference and passenger surname.',
        statusCode: 401,
      };
    }

    const result = await db.runTransaction(async (tx) => {
      const bookingRef = db.collection(BOOKINGS_COL).doc(docId);
      const bookingSnap = await tx.get(bookingRef);
      if (!bookingSnap.exists) {
        return { ok: false as const, error: 'Booking not found.', statusCode: 404 };
      }
      const booking = bookingSnap.data() as Booking;

      const tokenMatches =
        Boolean(input.verifiedRef) &&
        normalizePnr(input.verifiedRef ?? '') === normalizePnr(booking.reference);

      if (!tokenMatches) {
        if (!input.lastName?.trim()) {
          return {
            ok: false as const,
            error: `Verification required: passenger last name is mandatory for ${booking.reference}.`,
            statusCode: 401,
          };
        }
        let paxLast: string | undefined;
        if (booking.passengerId) {
          const paxSnap = await tx.get(db.collection(PASSENGERS_COL).doc(booking.passengerId));
          if (paxSnap.exists) paxLast = (paxSnap.data() as Passenger).lastNameNormalized;
        }
        const recordLast = paxLast ?? booking.lastNameNormalized ?? extractLastName(booking.passengerName);
        if (!safeEqualNormalizedStrings(recordLast, input.lastName)) {
          return {
            ok: false as const,
            error: 'Booking verification failed. Last name does not match this reservation.',
            statusCode: 401,
          };
        }
      }

      if (booking.status === 'Refund Requested') {
        return {
          ok: false as const,
          error: `A refund has already been requested for ${booking.reference}.`,
          statusCode: 409,
        };
      }

      const flightRef = db.collection(FLIGHTS_COL).doc(booking.flightNumber);
      const flightSnap = await tx.get(flightRef);
      const flight = flightSnap.exists ? (flightSnap.data() as Flight) : undefined;

      const eligible =
        flight?.status === 'Cancelled' ||
        (flight?.delayMinutes ?? 0) >= 300 ||
        booking.cabin !== 'Economy Standard';

      if (!eligible) {
        return {
          ok: false as const,
          error:
            'Full online refunds apply to cancelled flights, delays of 5+ hours, Economy Flex, or Business fares.',
          statusCode: 409,
        };
      }

      let updatedFlight: Flight | undefined = flight;
      if (flight && flight.status !== 'Cancelled') {
        const nextSeats = flight.seatsAvailable + 1;
        tx.update(flightRef, { seatsAvailable: nextSeats });
        updatedFlight = { ...flight, seatsAvailable: nextSeats };
      }

      const txnId = generateTransactionId('RFD');
      const createdAt = new Date().toISOString();

      const updatedHistory = [
        {
          timestamp: nowTimestamp(),
          title: 'Full refund requested',
          detail: `Receipt ${txnId}: refund of €${booking.ticketPriceEur.toFixed(2)} queued to original payment method (3–7 business days). Reason: ${cleanReason}.`,
          actor: input.actor,
        },
        ...(booking.history ?? []),
      ].slice(0, 25);

      const updatedBooking: Booking = {
        ...booking,
        status: 'Refund Requested',
        history: updatedHistory,
      };

      const receipt: TransactionReceipt = {
        transactionId: txnId,
        type: 'refund',
        bookingReference: booking.reference,
        previousFlightNumber: booking.flightNumber,
        amountEur: booking.ticketPriceEur,
        fareDifferenceEur: 0,
        status: 'committed',
        actor: input.actor,
        reason: cleanReason,
        createdAt,
      };

      tx.update(bookingRef, {
        status: updatedBooking.status,
        history: updatedBooking.history,
      });
      tx.set(db.collection(TRANSACTIONS_COL).doc(txnId), stripUndefined(receipt));

      return {
        ok: true as const,
        receipt,
        booking: toSafeBookingView(updatedBooking),
        flight: updatedFlight,
      };
    });

    return result;
  } catch (error) {
    wrapAdminError(error);
  }
}

export async function saveAgentTestRunToAdmin(run: AgentTestRun): Promise<void> {
  try {
    const db = getAdminDb();
    await db.collection(TEST_RUNS_COL).doc(run.runId).set({
      runId: run.runId.slice(0, 64),
      createdAt: run.createdAt.slice(0, 40),
      totalChecks: Math.trunc(run.totalChecks),
      passedChecks: Math.trunc(run.passedChecks),
      failedChecks: Math.trunc(run.failedChecks),
      durationMs: Math.max(0, Math.round(run.durationMs)),
      summary: run.summary.slice(0, 400),
      checks: run.checks.slice(0, 20),
    });
  } catch (error) {
    wrapAdminError(error);
  }
}

export async function getRecentTestRunsFromAdmin(): Promise<AgentTestRun[]> {
  try {
    const db = getAdminDb();
    const snap = await runWithIamRetry(() => db.collection(TEST_RUNS_COL).limit(20).get());
    return snap.docs
      .map((d) => d.data() as AgentTestRun)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 6);
  } catch (error) {
    wrapAdminError(error);
  }
}

export async function checkAdminFirestoreHealth(): Promise<{
  ok: boolean;
  durationMs: number;
  detail: string;
}> {
  const start = Date.now();
  try {
    const db = getAdminDb();
    const [flightsSnap, bookingsSnap, paxSnap, altSnap, policySnap, txnSnap] = await Promise.all([
      runWithIamRetry(() => db.collection(FLIGHTS_COL).limit(50).get()),
      runWithIamRetry(() => db.collection(BOOKINGS_COL).limit(50).get()),
      runWithIamRetry(() => db.collection(PASSENGERS_COL).limit(50).get()),
      runWithIamRetry(() => db.collection(ALT_FLIGHTS_COL).limit(50).get()),
      runWithIamRetry(() => db.collection(POLICIES_COL).limit(20).get()),
      runWithIamRetry(() => db.collection(TRANSACTIONS_COL).limit(20).get()),
    ]);
    const durationMs = Date.now() - start;
    const allPresent =
      flightsSnap.size > 0 &&
      bookingsSnap.size > 0 &&
      paxSnap.size > 0 &&
      altSnap.size > 0 &&
      policySnap.size > 0;
    return {
      ok: allPresent,
      durationMs,
      detail: `Admin SDK verified 6 collections: flights (${flightsSnap.size}), bookings (${bookingsSnap.size}), passengers (${paxSnap.size}), alternative_flights (${altSnap.size}), airline_policies (${policySnap.size}), transactions (${txnSnap.size}).`,
    };
  } catch (error) {
    const durationMs = Date.now() - start;
    return {
      ok: false,
      durationMs,
      detail: error instanceof Error ? error.message : 'Admin SDK Firestore check failed.',
    };
  }
}

export async function validateRebookCandidate(input: {
  reference: string;
  lastName?: string;
  verifiedRef?: string;
  newFlightNumber: string;
}): Promise<
  | {
      ok: true;
      bookingReference: string;
      passengerName: string;
      previousFlightNumber: string;
      newFlightNumber: string;
      route: string;
      schedule: string;
      seatsAvailable: number;
      fareDifferenceEur: number;
    }
  | { ok: false; error: string; statusCode: number }
> {
  const targetNum = input.newFlightNumber.trim().toUpperCase();
  if (!/^[A-Z]{2}[0-9]{2,4}$/.test(targetNum)) {
    return { ok: false, error: `Invalid target flight number: ${input.newFlightNumber}.`, statusCode: 400 };
  }

  try {
    const db = getAdminDb();
    const docId = await resolveBookingDocId(db, input.reference);
    if (!docId) {
      return {
        ok: false,
        error: 'Booking verification failed. Check both your booking reference and passenger surname.',
        statusCode: 401,
      };
    }

    const [bookingSnap, targetSnap] = await Promise.all([
      runWithIamRetry(() => db.collection(BOOKINGS_COL).doc(docId).get()),
      runWithIamRetry(() => db.collection(FLIGHTS_COL).doc(targetNum).get()),
    ]);
    if (!bookingSnap.exists) {
      return { ok: false, error: 'Booking not found.', statusCode: 404 };
    }
    const booking = bookingSnap.data() as Booking;

    const tokenMatches =
      Boolean(input.verifiedRef) &&
      normalizePnr(input.verifiedRef ?? '') === normalizePnr(booking.reference);
    if (!tokenMatches) {
      if (!input.lastName?.trim()) {
        return {
          ok: false,
          error: `Verification required: passenger last name is mandatory for ${booking.reference}.`,
          statusCode: 401,
        };
      }
      let paxLast: string | undefined;
      if (booking.passengerId) {
        const paxSnap = await runWithIamRetry(() => db.collection(PASSENGERS_COL).doc(booking.passengerId!).get());
        if (paxSnap.exists) paxLast = (paxSnap.data() as Passenger).lastNameNormalized;
      }
      const recordLast = paxLast ?? booking.lastNameNormalized ?? extractLastName(booking.passengerName);
      if (!safeEqualNormalizedStrings(recordLast, input.lastName)) {
        return {
          ok: false,
          error: 'Booking verification failed. Last name does not match this reservation.',
          statusCode: 401,
        };
      }
    }

    if (booking.status === 'Refund Requested') {
      return {
        ok: false,
        error: `Booking ${booking.reference} already has a refund requested and cannot be rebooked.`,
        statusCode: 409,
      };
    }
    if (!targetSnap.exists) {
      return { ok: false, error: `Flight ${targetNum} was not found.`, statusCode: 404 };
    }
    const targetFlight = targetSnap.data() as Flight;
    if (targetFlight.status === 'Cancelled' || targetFlight.seatsAvailable <= 0) {
      return {
        ok: false,
        error: `Flight ${targetFlight.flightNumber} has no available seats for rebooking.`,
        statusCode: 409,
      };
    }
    if (booking.flightNumber === targetFlight.flightNumber) {
      return {
        ok: false,
        error: `Booking ${booking.reference} is already booked on ${targetFlight.flightNumber}.`,
        statusCode: 409,
      };
    }

    return {
      ok: true,
      bookingReference: booking.reference,
      passengerName: booking.passengerName,
      previousFlightNumber: booking.flightNumber,
      newFlightNumber: targetFlight.flightNumber,
      route: `${targetFlight.originCode} → ${targetFlight.destinationCode}`,
      schedule: `${targetFlight.date} ${targetFlight.departure}–${targetFlight.arrival}`,
      seatsAvailable: targetFlight.seatsAvailable,
      fareDifferenceEur: 0,
    };
  } catch (error) {
    wrapAdminError(error);
  }
}

export async function validateRefundCandidate(input: {
  reference: string;
  lastName?: string;
  verifiedRef?: string;
}): Promise<
  | {
      ok: true;
      bookingReference: string;
      passengerName: string;
      previousFlightNumber: string;
      amountEur: number;
    }
  | { ok: false; error: string; statusCode: number }
> {
  try {
    const db = getAdminDb();
    const docId = await resolveBookingDocId(db, input.reference);
    if (!docId) {
      return {
        ok: false,
        error: 'Booking verification failed. Check both your booking reference and passenger surname.',
        statusCode: 401,
      };
    }

    const bookingSnap = await runWithIamRetry(() => db.collection(BOOKINGS_COL).doc(docId).get());
    if (!bookingSnap.exists) {
      return { ok: false, error: 'Booking not found.', statusCode: 404 };
    }
    const booking = bookingSnap.data() as Booking;

    const tokenMatches =
      Boolean(input.verifiedRef) &&
      normalizePnr(input.verifiedRef ?? '') === normalizePnr(booking.reference);
    if (!tokenMatches) {
      if (!input.lastName?.trim()) {
        return {
          ok: false,
          error: `Verification required: passenger last name is mandatory for ${booking.reference}.`,
          statusCode: 401,
        };
      }
      let paxLast: string | undefined;
      if (booking.passengerId) {
        const paxSnap = await runWithIamRetry(() => db.collection(PASSENGERS_COL).doc(booking.passengerId!).get());
        if (paxSnap.exists) paxLast = (paxSnap.data() as Passenger).lastNameNormalized;
      }
      const recordLast = paxLast ?? booking.lastNameNormalized ?? extractLastName(booking.passengerName);
      if (!safeEqualNormalizedStrings(recordLast, input.lastName)) {
        return {
          ok: false,
          error: 'Booking verification failed. Last name does not match this reservation.',
          statusCode: 401,
        };
      }
    }

    if (booking.status === 'Refund Requested') {
      return {
        ok: false,
        error: `A refund has already been requested for ${booking.reference}.`,
        statusCode: 409,
      };
    }

    const flight = await getFlightByNumber(booking.flightNumber);
    const eligible =
      flight?.status === 'Cancelled' ||
      (flight?.delayMinutes ?? 0) >= 300 ||
      booking.cabin !== 'Economy Standard';

    if (!eligible) {
      return {
        ok: false,
        error:
          'Full online refunds apply to cancelled flights, delays of 5+ hours, Economy Flex, or Business fares.',
        statusCode: 409,
      };
    }

    return {
      ok: true,
      bookingReference: booking.reference,
      passengerName: booking.passengerName,
      previousFlightNumber: booking.flightNumber,
      amountEur: booking.ticketPriceEur,
    };
  } catch (error) {
    wrapAdminError(error);
  }
}
