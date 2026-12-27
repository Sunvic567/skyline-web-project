import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase.ts';
import type {
  AgentTestRun,
  AlternativeFlightRecord,
  Booking,
  Flight,
  Passenger,
  TravelPolicy,
} from '../types.ts';

const FLIGHTS_COL = 'flights';
const BOOKINGS_COL = 'bookings';
const PASSENGERS_COL = 'passengers';
const ALT_FLIGHTS_COL = 'alternative_flights';
const POLICIES_COL = 'airline_policies';
const TEST_RUNS_COL = 'agentTestRuns';
const META_COL = 'demoMeta';
const META_DOC_ID = 'skybridge';
const SEED_VERSION = '2026-12-26-v2';

function stripUndefined<T extends object>(obj: T): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      clean[key] = value;
    }
  }
  return clean;
}

export function normalizeLastName(passengerName: string): string {
  const parts = passengerName.trim().toLowerCase().split(/\s+/);
  return (parts[parts.length - 1] ?? passengerName.trim().toLowerCase()).slice(0, 64);
}

function sanitizeFlight(flight: Flight): Record<string, unknown> {
  return stripUndefined({
    flightNumber: flight.flightNumber.slice(0, 10),
    origin: flight.origin.slice(0, 64),
    originCode: flight.originCode.slice(0, 3),
    destination: flight.destination.slice(0, 64),
    destinationCode: flight.destinationCode.slice(0, 3),
    date: flight.date.slice(0, 10),
    departure: flight.departure.slice(0, 5),
    arrival: flight.arrival.slice(0, 5),
    estimatedDeparture: flight.estimatedDeparture?.slice(0, 5),
    estimatedArrival: flight.estimatedArrival?.slice(0, 5),
    delayMinutes: flight.delayMinutes,
    duration: flight.duration.slice(0, 24),
    status: flight.status,
    statusReason: flight.statusReason?.slice(0, 300),
    aircraft: flight.aircraft.slice(0, 64),
    terminal: flight.terminal.slice(0, 40),
    gate: flight.gate?.slice(0, 12),
    alternativeFlight: flight.alternativeFlight?.slice(0, 10),
    alternativeFlightNumbers: flight.alternativeFlightNumbers?.slice(0, 8),
    seatsAvailable: Math.max(0, Math.min(400, Math.trunc(flight.seatsAvailable))),
    cabinClasses: flight.cabinClasses.slice(0, 6),
    distanceKm: flight.distanceKm,
  });
}

function sanitizeBooking(booking: Booking): Record<string, unknown> {
  return stripUndefined({
    reference: booking.reference.slice(0, 12),
    passengerId: booking.passengerId?.slice(0, 64),
    passengerName: booking.passengerName.slice(0, 100),
    lastNameNormalized: (
      booking.lastNameNormalized ?? normalizeLastName(booking.passengerName)
    ).slice(0, 64),
    flightNumber: booking.flightNumber.slice(0, 10),
    originalFlightNumber: booking.originalFlightNumber?.slice(0, 10),
    travelDate: booking.travelDate.slice(0, 10),
    status: booking.status,
    cabin: booking.cabin,
    seat: booking.seat.slice(0, 6),
    baggage: booking.baggage.slice(0, 160),
    email: booking.email?.slice(0, 120),
    phone: booking.phone?.slice(0, 40),
    ticketPriceEur: booking.ticketPriceEur,
    loyaltyTier: booking.loyaltyTier?.slice(0, 40),
    history: booking.history.slice(0, 25),
  });
}

function sanitizePassenger(pax: Passenger): Record<string, unknown> {
  return {
    passengerId: pax.passengerId.slice(0, 64),
    fullName: pax.fullName.slice(0, 100),
    lastNameNormalized: pax.lastNameNormalized.slice(0, 64),
    email: pax.email.slice(0, 120),
    phone: pax.phone.slice(0, 40),
    loyaltyTier: pax.loyaltyTier.slice(0, 40),
    preferredLanguage: pax.preferredLanguage.slice(0, 16),
    homeAirport: pax.homeAirport.slice(0, 3),
  };
}

function sanitizeAlternativeFlight(alt: AlternativeFlightRecord): Record<string, unknown> {
  return {
    altId: alt.altId.slice(0, 64),
    originalFlightNumber: alt.originalFlightNumber.slice(0, 10),
    replacementFlightNumber: alt.replacementFlightNumber.slice(0, 10),
    priority: Math.max(1, Math.min(20, Math.trunc(alt.priority))),
    isSameAirport: Boolean(alt.isSameAirport),
    fareWaiverNote: alt.fareWaiverNote.slice(0, 160),
    reason: alt.reason.slice(0, 240),
  };
}

// Firestore rejects nested arrays (string[][]); serialize table rows as { cells: string[] }.
function serializePolicyForFirestore(policy: TravelPolicy): Record<string, unknown> {
  const base: Record<string, unknown> = {
    id: policy.id,
    title: policy.title.slice(0, 100),
    summary: policy.summary.slice(0, 400),
    lastUpdated: policy.lastUpdated.slice(0, 64),
    highlights: policy.highlights.slice(0, 12).map((h) => stripUndefined(h)),
    fullText: policy.fullText.slice(0, 20),
  };

  if (policy.eligibilityTable) {
    base.eligibilityTable = {
      columns: policy.eligibilityTable.columns.slice(0, 8),
      rows: policy.eligibilityTable.rows.slice(0, 20).map((row) => ({ cells: row })),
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

export interface CloudSeedBundle {
  flights: Flight[];
  bookings: Booking[];
  passengers: Passenger[];
  alternativeFlights: AlternativeFlightRecord[];
  policies: TravelPolicy[];
}

export interface LoadedCloudState extends CloudSeedBundle {
  testRuns: AgentTestRun[];
  seeded: boolean;
}

export async function loadCloudState(seed: CloudSeedBundle): Promise<LoadedCloudState> {
  let seeded = false;
  const metaRef = doc(db, META_COL, META_DOC_ID);
  let seedVersion: string | null = null;
  try {
    const metaSnap = await getDoc(metaRef);
    seedVersion = metaSnap.exists() ? String(metaSnap.data().seedVersion ?? '') : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `${META_COL}/${META_DOC_ID}`);
  }

  if (seedVersion !== SEED_VERSION) {
    await seedCloudState(seed, { resetExisting: false });
    seeded = true;
  }

  const [flights, bookings, passengers, alternativeFlights, policies, testRuns] =
    await Promise.all([
      fetchFlightsFromCloud(),
      fetchBookingsFromCloud(),
      fetchPassengersFromCloud(),
      fetchAlternativeFlightsFromCloud(),
      fetchPoliciesFromCloud(),
      fetchRecentTestRuns(),
    ]);

  // Safety check in case any of the 3 new collections was cleared independently
  if (passengers.length === 0 || alternativeFlights.length === 0 || policies.length === 0) {
    await seedCloudState(seed, { resetExisting: false });
    seeded = true;
    const [p2, a2, pol2] = await Promise.all([
      fetchPassengersFromCloud(),
      fetchAlternativeFlightsFromCloud(),
      fetchPoliciesFromCloud(),
    ]);
    return {
      flights,
      bookings,
      passengers: p2,
      alternativeFlights: a2,
      policies: pol2,
      testRuns,
      seeded,
    };
  }

  return { flights, bookings, passengers, alternativeFlights, policies, testRuns, seeded };
}

export async function fetchFlightsFromCloud(): Promise<Flight[]> {
  try {
    const q = query(
      collection(db, FLIGHTS_COL),
      where('flightNumber', '!=', ''),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Flight);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, FLIGHTS_COL);
  }
}

export async function fetchBookingsFromCloud(): Promise<Booking[]> {
  try {
    const q = query(
      collection(db, BOOKINGS_COL),
      where('reference', '!=', ''),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Booking);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, BOOKINGS_COL);
  }
}

export async function fetchPassengersFromCloud(): Promise<Passenger[]> {
  try {
    const q = query(
      collection(db, PASSENGERS_COL),
      where('passengerId', '!=', ''),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Passenger)
      .sort((a, b) => a.passengerId.localeCompare(b.passengerId));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, PASSENGERS_COL);
  }
}

export async function fetchAlternativeFlightsFromCloud(): Promise<AlternativeFlightRecord[]> {
  try {
    const q = query(
      collection(db, ALT_FLIGHTS_COL),
      where('altId', '!=', ''),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as AlternativeFlightRecord)
      .sort((a, b) =>
        a.originalFlightNumber.localeCompare(b.originalFlightNumber) || a.priority - b.priority
      );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, ALT_FLIGHTS_COL);
  }
}

export async function fetchPoliciesFromCloud(): Promise<TravelPolicy[]> {
  try {
    const q = query(
      collection(db, POLICIES_COL),
      where('id', '!=', ''),
      limit(20)
    );
    const snap = await getDocs(q);
    const order = ['cancellation', 'delays', 'rebooking', 'refunds', 'baggage'];
    return snap.docs
      .map((d) => deserializePolicyFromFirestore(d.data()))
      .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, POLICIES_COL);
  }
}

export async function fetchRecentTestRuns(): Promise<AgentTestRun[]> {
  try {
    const q = query(
      collection(db, TEST_RUNS_COL),
      where('runId', '!=', ''),
      orderBy('createdAt', 'desc'),
      limit(6)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AgentTestRun);
  } catch {
    try {
      const q = query(
        collection(db, TEST_RUNS_COL),
        where('runId', '!=', ''),
        limit(10)
      );
      const snap = await getDocs(q);
      const runs = snap.docs.map((d) => d.data() as AgentTestRun);
      return runs
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 6);
    } catch (innerError) {
      handleFirestoreError(innerError, OperationType.LIST, TEST_RUNS_COL);
    }
  }
}

export async function seedCloudState(
  seed: CloudSeedBundle,
  options: { resetExisting?: boolean } = { resetExisting: true }
): Promise<void> {
  const resetExisting = options.resetExisting !== false;

  try {
    // Check existing doc IDs so immutable collections only create missing docs
    const [existingFlights, existingBookings, existingPax, existingAlts, existingPolicies] =
      await Promise.all([
        fetchFlightsFromCloud().catch(() => [] as Flight[]),
        fetchBookingsFromCloud().catch(() => [] as Booking[]),
        fetchPassengersFromCloud().catch(() => [] as Passenger[]),
        fetchAlternativeFlightsFromCloud().catch(() => [] as AlternativeFlightRecord[]),
        fetchPoliciesFromCloud().catch(() => [] as TravelPolicy[]),
      ]);

    const flightIds = new Set(existingFlights.map((f) => f.flightNumber));
    const bookingMap = new Map(existingBookings.map((b) => [b.reference, b]));
    const paxIds = new Set(existingPax.map((p) => p.passengerId));
    const altIds = new Set(existingAlts.map((a) => a.altId));
    const policyIds = new Set(existingPolicies.map((p) => p.id));

    const batch = writeBatch(db);
    const bookingsNeedingPaxLink: Array<{ reference: string; passengerId: string }> = [];

    for (const f of seed.flights) {
      const ref = doc(db, FLIGHTS_COL, f.flightNumber);
      if (!flightIds.has(f.flightNumber)) {
        batch.set(ref, sanitizeFlight(f));
      } else if (resetExisting) {
        batch.update(
          ref,
          stripUndefined({
            status: f.status,
            statusReason: f.statusReason?.slice(0, 300),
            estimatedDeparture: f.estimatedDeparture?.slice(0, 5),
            estimatedArrival: f.estimatedArrival?.slice(0, 5),
            delayMinutes: f.delayMinutes,
            seatsAvailable: Math.max(0, Math.min(400, Math.trunc(f.seatsAvailable))),
            gate: f.gate?.slice(0, 12),
            alternativeFlight: f.alternativeFlight?.slice(0, 10),
            alternativeFlightNumbers: f.alternativeFlightNumbers?.slice(0, 8),
          })
        );
      }
    }

    for (const b of seed.bookings) {
      const ref = doc(db, BOOKINGS_COL, b.reference);
      const existing = bookingMap.get(b.reference);
      if (!existing) {
        batch.set(ref, sanitizeBooking(b));
      } else {
        if (b.passengerId && existing.passengerId !== b.passengerId) {
          bookingsNeedingPaxLink.push({ reference: b.reference, passengerId: b.passengerId });
        }
        if (resetExisting) {
          batch.update(ref, {
            flightNumber: b.flightNumber.slice(0, 10),
            originalFlightNumber: (b.originalFlightNumber ?? b.flightNumber).slice(0, 10),
            status: b.status,
            seat: b.seat.slice(0, 6),
            history: b.history.slice(0, 25),
          });
        }
      }
    }

    for (const p of seed.passengers) {
      if (!paxIds.has(p.passengerId)) {
        batch.set(doc(db, PASSENGERS_COL, p.passengerId), sanitizePassenger(p));
      }
    }

    for (const alt of seed.alternativeFlights) {
      if (!altIds.has(alt.altId)) {
        batch.set(doc(db, ALT_FLIGHTS_COL, alt.altId), sanitizeAlternativeFlight(alt));
      }
    }

    for (const pol of seed.policies) {
      if (!policyIds.has(pol.id)) {
        batch.set(doc(db, POLICIES_COL, pol.id), serializePolicyForFirestore(pol));
      }
    }

    batch.set(doc(db, META_COL, META_DOC_ID), {
      initialized: true,
      seedVersion: SEED_VERSION,
      updatedAt: new Date().toISOString(),
    });

    await batch.commit();

    // Update passengerId links separately so each booking update matches the single-key rule
    for (const link of bookingsNeedingPaxLink) {
      await updateDoc(doc(db, BOOKINGS_COL, link.reference), {
        passengerId: link.passengerId.slice(0, 64),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'batch_seed');
  }
}

export async function persistRebookOrRefund(
  booking: Booking,
  updatedFlights: Flight[]
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, BOOKINGS_COL, booking.reference), {
      flightNumber: booking.flightNumber.slice(0, 10),
      originalFlightNumber: (booking.originalFlightNumber ?? booking.flightNumber).slice(0, 10),
      status: booking.status,
      seat: booking.seat.slice(0, 6),
      history: booking.history.slice(0, 25),
    });
    for (const flight of updatedFlights) {
      batch.update(doc(db, FLIGHTS_COL, flight.flightNumber), {
        seatsAvailable: Math.max(0, Math.min(400, Math.trunc(flight.seatsAvailable))),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${BOOKINGS_COL}/${booking.reference}`);
  }
}

export async function saveAgentTestRun(run: AgentTestRun): Promise<void> {
  const path = `${TEST_RUNS_COL}/${run.runId}`;
  try {
    await setDoc(doc(db, TEST_RUNS_COL, run.runId), {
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
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function checkFirestoreRoundTrip(): Promise<{
  ok: boolean;
  durationMs: number;
  detail: string;
}> {
  const start = performance.now();
  try {
    const [flights, bookings, passengers, alternatives, policies] = await Promise.all([
      fetchFlightsFromCloud(),
      fetchBookingsFromCloud(),
      fetchPassengersFromCloud(),
      fetchAlternativeFlightsFromCloud(),
      fetchPoliciesFromCloud(),
    ]);
    const durationMs = Math.round(performance.now() - start);
    const allPopulated =
      flights.length > 0 &&
      bookings.length > 0 &&
      passengers.length > 0 &&
      alternatives.length > 0 &&
      policies.length > 0;

    return {
      ok: allPopulated,
      durationMs,
      detail: `Verified 5 Firestore collections: flights (${flights.length}), bookings (${bookings.length}), passengers (${passengers.length}), alternative_flights (${alternatives.length}), airline_policies (${policies.length}).`,
    };
  } catch (error) {
    const durationMs = Math.round(performance.now() - start);
    return {
      ok: false,
      durationMs,
      detail: error instanceof Error ? error.message : 'Firestore connectivity check failed.',
    };
  }
}
