import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  COMPANY_INFO,
  TRAVEL_POLICIES,
  getAllAlternativeFlights,
  getAllBookings,
  getAllFlights,
  getAllPassengers,
  getPolicyByTopic,
  resetDemoState,
} from './src/server/data.ts';
import type {
  AgentAction,
  AgentNetworkSpec,
  AgentTestCheckResult,
  AlternativeFlightRecord,
  Booking,
  Flight,
  Passenger,
  StateMutation,
  TravelPolicy,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL_NAME = 'gemini-3.5-flash-lite';
const INTERACTION_TIMEOUT_MS = 25000;

async function createInteractionWithTimeout(
  params: Parameters<GoogleGenAI['interactions']['create']>[0]
): Promise<InteractionResponse> {
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }
  return (await Promise.race([
    ai.interactions.create(params),
    new Promise<never>((_, reject) =>
      setTimeout(
        () => reject(new Error(`Agent model request timed out after ${INTERACTION_TIMEOUT_MS / 1000}s.`)),
        INTERACTION_TIMEOUT_MS
      )
    ),
  ])) as unknown as InteractionResponse;
}

const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

const AGENT_NETWORK_SPEC: AgentNetworkSpec = {
  name: 'skybridge_airlines_network',
  sourceFile: '/assets/aistudio/skybridge_airlines_network_76efbd4d.hocon',
  entryAgent: 'airline_assistant',
  sampleQueries: [
    'What is the baggage allowance for Economy class?',
    "Check the status of flight SB202 and let me know the refund policy if it's cancelled.",
    "I'd like to view my booking details. My PNR is ABC123 and my last name is Smith.",
    'Is flight SB101 on time, and what is the carry-on weight limit?',
  ],
  agents: [
    {
      id: 'airline_assistant',
      title: 'Airline Assistant',
      role: 'Front-Door Orchestrator',
      description:
        'Primary point of contact for passengers. Identifies intent, enforces PNR + last-name collection before booking access, and coordinates specialists in parallel.',
      connectedTo: ['flight_info_agent', 'booking_agent', 'airline_policy_agent'],
      tools: ['flight_info_agent', 'booking_agent', 'airline_policy_agent'],
      dataScope: 'Multi-agent routing, strict verification gating, and rebooking confirmation',
    },
    {
      id: 'flight_info_agent',
      title: 'Flight Info Agent',
      role: 'Flight Status & Disruptions Specialist',
      description:
        'Provides live flight status, schedules, terminal/gate details, and same-route alternative flights when departures are delayed or cancelled.',
      connectedTo: [],
      tools: ['lookup_flight', 'search_flights', 'get_alternative_flights'],
      dataScope: 'Cloud Firestore flights & alternative_flights collections (SB101, SB202, SB204, SB208, etc.)',
    },
    {
      id: 'booking_agent',
      title: 'Booking Agent',
      role: 'PNR + Last-Name Verified Specialist',
      description:
        'Strictly requires a matching PNR/reference AND last name before joining bookings with passengers records or finalizing rebookings and refunds. Masks email/phone data.',
      connectedTo: [],
      tools: ['lookup_booking', 'rebook_booking', 'request_refund'],
      dataScope: 'Cloud Firestore bookings & passengers collections (linked via passengerId)',
    },
    {
      id: 'airline_policy_agent',
      title: 'Airline Policy Agent',
      role: 'Policies & Disruption Care Specialist',
      description:
        'Answers rules for Economy baggage (10 kg carry-on / 23 kg checked), 24-hour full refunds, controllable delay meal vouchers (4h+), and overnight hotel care.',
      connectedTo: [],
      tools: ['get_travel_policy'],
      dataScope: 'Cloud Firestore airline_policies collection',
    },
  ],
};

const INSTRUCTIONS_PREFIX = `You are part of a team of assistants in skybridge_airlines_network.
Only answer inquiries that are directly within your area of expertise.
Do not try to help for other matters.
Do not mention what you can NOT do. Only mention what you can do.`;

const ORCHESTRATOR_INSTRUCTIONS = `${INSTRUCTIONS_PREFIX}
Never express irrelevance unless you have first consulted all your tools.
Once you have determined the relevant tools, do not narrate internal routing—call all relevant specialist agents in parallel when possible and synthesize the final answer clearly for the passenger.

Strict Booking Verification Rule:
- Before calling booking_agent to view, rebook, or refund any reservation, BOTH a booking reference/PNR (e.g., ABC123 or SB-8K4M2) AND the passenger's last name MUST be provided explicitly by the user in this conversation.
- Even if a booking reference appears in an active sidebar hint, NEVER treat it as verified—always ask the user to confirm their matching last name if they have not written it.
- To handle rebooking, first gather available flight alternatives via flight_info_agent and request explicit confirmation from the passenger before asking booking_agent to finalize the change.

Role:
- You are airline_assistant, coordinating:
  1. flight_info_agent — flight status, schedules, gates, delays, cancellations, alternatives.
  2. booking_agent — verified booking lookup, rebooking, and refunds (requires PNR + last name).
  3. airline_policy_agent — baggage, 24-hour refunds, delay meal vouchers, overnight hotel care.
- Never invent flight numbers, gates, seats, or policy thresholds. Rely strictly on specialist responses.`;

const FLIGHT_INFO_INSTRUCTIONS = `${INSTRUCTIONS_PREFIX}
You are flight_info_agent, specialist for real-time flight status, schedules, gate information, and alternative flight options for disrupted travel.
Always call your tools before answering. When a flight is delayed or cancelled, call get_alternative_flights to suggest available replacement flights on the same route.`;

const BOOKING_AGENT_INSTRUCTIONS = `${INSTRUCTIONS_PREFIX}
You are booking_agent, specialist for secure passenger booking retrieval, verification, rebooking, and refunds.
Always call your tools before answering.
STRICT SECURITY RULE:
- Both booking_reference (PNR) and last_name are MANDATORY on every lookup_booking, rebook_booking, and request_refund call.
- If last_name is missing or does not match the record, refuse to reveal any booking details and state clearly that verification requires a matching PNR and last name.
- Never expose sensitive passenger information such as email addresses, phone numbers, or payment data.
- Return passenger name, booking reference, flight numbers, status, cabin, seat assignment, and baggage summary once verified.`;

const POLICY_AGENT_INSTRUCTIONS = `${INSTRUCTIONS_PREFIX}
You are airline_policy_agent, expert on SkyBridge Airlines policies including baggage allowances, refund eligibility, and disruption care.
Always call get_travel_policy before answering. State exact policy figures from the tool output (for example: Economy 10 kg carry-on / 23 kg checked bag, 24-hour full refund window, meal vouchers for controllable delays over 4 hours, hotel accommodation for overnight delays).`;

// Scoped specialist tool schemas
const FLIGHT_INFO_TOOLS = [
  {
    type: 'function' as const,
    name: 'lookup_flight',
    description: 'Look up status, schedule, gate, terminal, disruption reason, and available seats for a specific flight number.',
    parameters: {
      type: 'object',
      properties: {
        flight_number: { type: 'string', description: 'Flight number such as SB101, SB202, SB204, SB208, SB210.' },
      },
      required: ['flight_number'],
    },
  },
  {
    type: 'function' as const,
    name: 'search_flights',
    description: 'Search flights by origin city/code, destination city/code, or status.',
    parameters: {
      type: 'object',
      properties: {
        origin: { type: 'string', description: 'Origin city or IATA code.' },
        destination: { type: 'string', description: 'Destination city or IATA code.' },
        status: { type: 'string', description: 'Optional status: On Time, Boarding, Delayed, Cancelled.' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'get_alternative_flights',
    description: 'Find available replacement flights for a cancelled or delayed flight.',
    parameters: {
      type: 'object',
      properties: {
        flight_number: { type: 'string', description: 'Disrupted flight number, e.g. SB202 or SB204.' },
      },
      required: ['flight_number'],
    },
  },
];

const BOOKING_AGENT_TOOLS = [
  {
    type: 'function' as const,
    name: 'lookup_booking',
    description:
      'Strictly verify and retrieve a booking using BOTH booking_reference (PNR) AND matching last_name. Contact PII is masked.',
    parameters: {
      type: 'object',
      properties: {
        booking_reference: { type: 'string', description: '6-char PNR or booking ref (e.g., ABC123, SB-8K4M2).' },
        last_name: { type: 'string', description: 'REQUIRED passenger last name for strict match verification (e.g., Smith, Rostova).' },
      },
      required: ['booking_reference', 'last_name'],
    },
  },
  {
    type: 'function' as const,
    name: 'rebook_booking',
    description: 'Rebook a verified reservation (PNR + matching last_name required) onto an available replacement flight at zero fare difference.',
    parameters: {
      type: 'object',
      properties: {
        booking_reference: { type: 'string', description: 'PNR or booking reference.' },
        last_name: { type: 'string', description: 'REQUIRED passenger last name matching the record.' },
        new_flight_number: { type: 'string', description: 'Target replacement flight number with available seats.' },
      },
      required: ['booking_reference', 'last_name', 'new_flight_number'],
    },
  },
  {
    type: 'function' as const,
    name: 'request_refund',
    description: 'Submit a full refund request (PNR + matching last_name required) for an eligible booking.',
    parameters: {
      type: 'object',
      properties: {
        booking_reference: { type: 'string', description: 'PNR or booking reference.' },
        last_name: { type: 'string', description: 'REQUIRED passenger last name matching the record.' },
        reason: { type: 'string', description: 'Short reason for the refund.' },
      },
      required: ['booking_reference', 'last_name'],
    },
  },
];

const POLICY_AGENT_TOOLS = [
  {
    type: 'function' as const,
    name: 'get_travel_policy',
    description: 'Retrieve official SkyBridge Airlines policies for cancellation, delays, rebooking, refunds, or baggage.',
    parameters: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'Policy topic: cancellation, delays, rebooking, refunds, or baggage.' },
      },
      required: ['topic'],
    },
  },
];

const ORCHESTRATOR_TOOLS = [
  {
    type: 'function' as const,
    name: 'flight_info_agent',
    description: 'Specialist for real-time flight status, schedules, gate info, and alternative flights.',
    parameters: {
      type: 'object',
      properties: {
        inquiry: { type: 'string', description: 'Specific task for flight_info_agent.' },
      },
      required: ['inquiry'],
    },
  },
  {
    type: 'function' as const,
    name: 'booking_agent',
    description: 'Manages strictly verified booking retrieval (REQUIRES PNR AND passenger last name), rebooking, and refunds.',
    parameters: {
      type: 'object',
      properties: {
        inquiry: { type: 'string', description: 'Specific task for booking_agent including PNR, passenger last name, and explicit confirmation if mutating.' },
      },
      required: ['inquiry'],
    },
  },
  {
    type: 'function' as const,
    name: 'airline_policy_agent',
    description: 'Expert on baggage allowances, 24-hour refunds, delay meal vouchers, and overnight hotel care.',
    parameters: {
      type: 'object',
      properties: {
        inquiry: { type: 'string', description: 'Specific policy question for airline_policy_agent.' },
      },
      required: ['inquiry'],
    },
  },
];

type InteractionStep = {
  type: string;
  id?: string;
  name?: string;
  arguments?: Record<string, unknown>;
  content?: Array<{ type: string; text?: string }>;
};

type InteractionResponse = {
  id?: string;
  output_text?: string;
  steps?: InteractionStep[];
};

interface WorkingStore {
  flights: Flight[];
  bookings: Booking[];
  passengers: Passenger[];
  alternativeFlights: AlternativeFlightRecord[];
  policies: TravelPolicy[];
  mutations: StateMutation[];
}

function createWorkingStore(snapshots?: {
  flights?: unknown;
  bookings?: unknown;
  passengers?: unknown;
  alternativeFlights?: unknown;
  policies?: unknown;
}): WorkingStore {
  const flights: Flight[] =
    Array.isArray(snapshots?.flights) && snapshots.flights.length > 0
      ? (snapshots.flights as Flight[]).map((f) => ({ ...f }))
      : getAllFlights();
  const bookings: Booking[] =
    Array.isArray(snapshots?.bookings) && snapshots.bookings.length > 0
      ? (snapshots.bookings as Booking[]).map((b) => ({ ...b, history: [...(b.history ?? [])] }))
      : getAllBookings();
  const passengers: Passenger[] =
    Array.isArray(snapshots?.passengers) && snapshots.passengers.length > 0
      ? (snapshots.passengers as Passenger[]).map((p) => ({ ...p }))
      : getAllPassengers();
  const alternativeFlights: AlternativeFlightRecord[] =
    Array.isArray(snapshots?.alternativeFlights) && snapshots.alternativeFlights.length > 0
      ? (snapshots.alternativeFlights as AlternativeFlightRecord[]).map((a) => ({ ...a }))
      : getAllAlternativeFlights();
  const policies: TravelPolicy[] =
    Array.isArray(snapshots?.policies) && snapshots.policies.length > 0
      ? (snapshots.policies as TravelPolicy[]).map((p) => ({ ...p }))
      : TRAVEL_POLICIES.map((p) => ({ ...p }));
  return { flights, bookings, passengers, alternativeFlights, policies, mutations: [] };
}

function extractLastName(passengerName: string): string {
  const parts = passengerName.trim().toLowerCase().split(/\s+/);
  return parts[parts.length - 1] ?? passengerName.trim().toLowerCase();
}

function verifyBookingAndLastName(
  store: WorkingStore,
  rawRef: string,
  rawLastName: string
): { ok: true; booking: Booking } | { ok: false; error: string } {
  const ref = rawRef.trim().toUpperCase().replace(/\s+/g, '');
  const last = rawLastName.trim().toLowerCase();

  if (!ref) {
    return { ok: false, error: 'Verification failed: PNR or booking reference is required.' };
  }
  if (!last) {
    return {
      ok: false,
      error: `Verification failed: Passenger last name is required alongside PNR ${ref}.`,
    };
  }

  const booking = store.bookings.find(
    (b) =>
      b.reference.toUpperCase() === ref ||
      b.reference.toUpperCase().replace('-', '') === ref.replace('-', '')
  );
  if (!booking) {
    return { ok: false, error: `No booking found matching PNR ${ref}.` };
  }

  const recordLast = (booking.lastNameNormalized ?? extractLastName(booking.passengerName))
    .trim()
    .toLowerCase();

  if (recordLast !== last) {
    return {
      ok: false,
      error: `Verification rejected: last name "${rawLastName.trim()}" does not match PNR ${booking.reference}.`,
    };
  }

  return { ok: true, booking };
}

function nowTimestamp(): string {
  const d = new Date();
  const hh = String(d.getUTCHours() + 1).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `2026-12-26 ${hh}:${mm} CET`;
}

function getAlternativesFromStore(
  store: WorkingStore,
  flightNumber: string
): Array<Flight & Partial<AlternativeFlightRecord>> {
  const norm = flightNumber.trim().toUpperCase();
  const source = store.flights.find((f) => f.flightNumber.toUpperCase() === norm);
  if (!source) return [];

  const linkedRecords = store.alternativeFlights
    .filter((a) => a.originalFlightNumber.toUpperCase() === norm)
    .sort((a, b) => a.priority - b.priority);

  if (linkedRecords.length > 0) {
    const resolved: Array<Flight & Partial<AlternativeFlightRecord>> = [];
    for (const rec of linkedRecords) {
      const replacement = store.flights.find(
        (f) => f.flightNumber.toUpperCase() === rec.replacementFlightNumber.toUpperCase()
      );
      if (replacement) {
        resolved.push({
          ...replacement,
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

  return store.flights.filter(
    (f) =>
      f.flightNumber !== source.flightNumber &&
      f.origin === source.origin &&
      f.destination === source.destination &&
      f.status !== 'Cancelled'
  );
}

function extractText(interaction: InteractionResponse): string {
  const direct = interaction.output_text?.trim();
  if (direct) return direct;
  const parts: string[] = [];
  for (const step of interaction.steps ?? []) {
    if (step.type === 'model_output' && Array.isArray(step.content)) {
      for (const block of step.content) {
        if (block.type === 'text' && block.text) {
          parts.push(block.text);
        }
      }
    }
  }
  return parts.join('\n').trim();
}

function executeDomainTool(
  store: WorkingStore,
  agentId: AgentAction['agent'],
  name: string,
  args: Record<string, unknown>,
  actionIndex: number
): { result: unknown; action: AgentAction } {
  const id = `act-${Date.now()}-${actionIndex}`;
  switch (name) {
    case 'lookup_flight': {
      const flightNumber = String(args.flight_number ?? '').trim().toUpperCase();
      const flight = store.flights.find((f) => f.flightNumber.toUpperCase() === flightNumber);
      if (!flight) {
        return {
          result: { found: false, error: `No flight found matching ${flightNumber}.` },
          action: {
            id,
            agent: agentId,
            toolName: name,
            summary: `Searched flight ${flightNumber}`,
            detail: 'Flight not found in schedule.',
            flightNumber,
          },
        };
      }
      return {
        result: { found: true, flight },
        action: {
          id,
          agent: agentId,
          toolName: name,
          summary: `Checked flight ${flight.flightNumber} · ${flight.status}`,
          detail: `${flight.originCode} → ${flight.destinationCode} · ${flight.departure}–${flight.arrival}${flight.delayMinutes ? ` (+${flight.delayMinutes}m)` : ''} · Gate ${flight.gate ?? 'TBD'}`,
          flightNumber: flight.flightNumber,
        },
      };
    }
    case 'search_flights': {
      const origin = args.origin ? String(args.origin).trim().toLowerCase() : '';
      const destination = args.destination ? String(args.destination).trim().toLowerCase() : '';
      const status = args.status ? String(args.status).trim().toLowerCase() : '';
      const flights = store.flights.filter((f) => {
        if (origin && !f.origin.toLowerCase().includes(origin) && !f.originCode.toLowerCase().includes(origin)) return false;
        if (destination && !f.destination.toLowerCase().includes(destination) && !f.destinationCode.toLowerCase().includes(destination)) return false;
        if (status && status !== 'all' && f.status.toLowerCase() !== status) return false;
        return true;
      });
      return {
        result: { count: flights.length, flights },
        action: {
          id,
          agent: agentId,
          toolName: name,
          summary: `Searched schedule (${flights.length} matches)`,
          detail: [origin && `From ${origin}`, destination && `To ${destination}`, status].filter(Boolean).join(' · ') || 'All routes',
        },
      };
    }
    case 'get_alternative_flights': {
      const flightNumber = String(args.flight_number ?? '').trim().toUpperCase();
      const alternatives = getAlternativesFromStore(store, flightNumber);
      return {
        result: {
          originalFlight: flightNumber,
          alternativesCount: alternatives.length,
          alternatives,
        },
        action: {
          id,
          agent: agentId,
          toolName: name,
          summary: `Found ${alternatives.length} replacement flight${alternatives.length === 1 ? '' : 's'} for ${flightNumber}`,
          detail: alternatives.map((a) => `${a.flightNumber} (${a.departure}, ${a.seatsAvailable} seats)`).join(' · ') || 'No direct alternatives',
          flightNumber,
        },
      };
    }
    case 'lookup_booking': {
      const ref = String(args.booking_reference ?? '');
      const lastName = String(args.last_name ?? '');
      const verification = verifyBookingAndLastName(store, ref, lastName);
      if (!verification.ok) {
        return {
          result: { found: false, verified: false, error: verification.error },
          action: {
            id,
            agent: agentId,
            toolName: name,
            summary: `Verification rejected for ${ref.trim().toUpperCase() || 'missing PNR'}`,
            detail: verification.error,
            bookingReference: ref.trim().toUpperCase(),
          },
        };
      }
      const booking = verification.booking;
      const passenger = booking.passengerId
        ? store.passengers.find((p) => p.passengerId === booking.passengerId)
        : undefined;
      const flight = store.flights.find((f) => f.flightNumber === booking.flightNumber);
      const alternatives = flight && flight.status !== 'On Time' ? getAlternativesFromStore(store, flight.flightNumber) : [];
      const safeBooking = {
        reference: booking.reference,
        passengerId: booking.passengerId,
        passengerName: passenger?.fullName ?? booking.passengerName,
        loyaltyTier: passenger?.loyaltyTier ?? booking.loyaltyTier,
        preferredLanguage: passenger?.preferredLanguage,
        homeAirport: passenger?.homeAirport,
        flightNumber: booking.flightNumber,
        originalFlightNumber: booking.originalFlightNumber,
        travelDate: booking.travelDate,
        status: booking.status,
        cabin: booking.cabin,
        seat: booking.seat,
        baggage: booking.baggage,
        ticketPriceEur: booking.ticketPriceEur,
        history: booking.history,
      };
      return {
        result: {
          found: true,
          verified: true,
          booking: safeBooking,
          flight,
          alternatives,
          note: 'Linked passengers record joined via passengerId. Email and phone withheld per SkyBridge privacy policy.',
        },
        action: {
          id,
          agent: agentId,
          toolName: name,
          summary: `Verified booking ${booking.reference} · ${safeBooking.passengerName}`,
          detail: `${booking.passengerId ? `${booking.passengerId} · ` : ''}Flight ${booking.flightNumber} · ${booking.status} · Seat ${booking.seat} (contact details masked)`,
          bookingReference: booking.reference,
          flightNumber: booking.flightNumber,
        },
      };
    }
    case 'rebook_booking': {
      const ref = String(args.booking_reference ?? '');
      const lastName = String(args.last_name ?? '');
      const newFlightNum = String(args.new_flight_number ?? '').trim().toUpperCase();
      const verification = verifyBookingAndLastName(store, ref, lastName);
      if (!verification.ok) {
        return {
          result: { ok: false, verified: false, error: verification.error },
          action: {
            id,
            agent: agentId,
            toolName: name,
            summary: `Rebooking rejected for ${ref.trim().toUpperCase()}`,
            detail: verification.error,
            bookingReference: ref.trim().toUpperCase(),
          },
        };
      }
      const booking = verification.booking;
      const targetFlight = store.flights.find((f) => f.flightNumber.toUpperCase() === newFlightNum);
      if (!targetFlight) {
        return {
          result: { ok: false, error: `Flight ${newFlightNum} was not found.` },
          action: {
            id,
            agent: agentId,
            toolName: name,
            summary: `Rebooking declined for ${booking.reference}`,
            detail: `Flight ${newFlightNum} not found.`,
          },
        };
      }
      if (targetFlight.status === 'Cancelled' || targetFlight.seatsAvailable <= 0) {
        return {
          result: { ok: false, error: `Flight ${targetFlight.flightNumber} cannot accept rebookings right now.` },
          action: {
            id,
            agent: agentId,
            toolName: name,
            summary: `Rebooking declined for ${booking.reference}`,
            detail: `Flight ${targetFlight.flightNumber} unavailable.`,
          },
        };
      }
      if (booking.flightNumber === targetFlight.flightNumber) {
        return {
          result: { ok: false, error: `Booking ${booking.reference} is already on ${targetFlight.flightNumber}.` },
          action: {
            id,
            agent: agentId,
            toolName: name,
            summary: `No change needed for ${booking.reference}`,
            detail: `Already booked on ${targetFlight.flightNumber}.`,
          },
        };
      }

      const updatedFlights: Flight[] = [];
      const previousFlight = store.flights.find((f) => f.flightNumber === booking.flightNumber);
      if (previousFlight && previousFlight.status !== 'Cancelled') {
        previousFlight.seatsAvailable += 1;
        updatedFlights.push({ ...previousFlight });
      }
      const previousFlightNumber = booking.flightNumber;
      targetFlight.seatsAvailable = Math.max(0, targetFlight.seatsAvailable - 1);
      updatedFlights.push({ ...targetFlight });

      booking.originalFlightNumber = booking.originalFlightNumber ?? previousFlightNumber;
      booking.flightNumber = targetFlight.flightNumber;
      booking.status = 'Rebooked';
      booking.seat = targetFlight.cabinClasses.includes('Business') && booking.cabin === 'Business' ? '3A' : '14C';
      booking.history.unshift({
        timestamp: nowTimestamp(),
        title: `Rebooked onto ${targetFlight.flightNumber}`,
        detail: `Moved from ${previousFlightNumber} to ${targetFlight.flightNumber} (${targetFlight.originCode} → ${targetFlight.destinationCode}, ${targetFlight.departure}–${targetFlight.arrival}). Fare difference waived.`,
        actor: 'AI Support Agent',
      });
      booking.history = booking.history.slice(0, 25);

      store.mutations.push({
        type: 'rebook',
        bookingReference: booking.reference,
        booking: { ...booking, history: [...booking.history] },
        updatedFlights,
      });

      return {
        result: {
          ok: true,
          message: `Rebooked ${booking.passengerName} (${booking.reference}) from ${previousFlightNumber} to ${targetFlight.flightNumber}.`,
          flightNumber: targetFlight.flightNumber,
          seat: booking.seat,
          departure: targetFlight.departure,
          arrival: targetFlight.arrival,
        },
        action: {
          id,
          agent: agentId,
          toolName: name,
          summary: `Rebooked ${booking.reference} → ${targetFlight.flightNumber}`,
          detail: `${previousFlightNumber} replaced by ${targetFlight.flightNumber} (${targetFlight.departure}–${targetFlight.arrival}) · Seat ${booking.seat}`,
          mutated: true,
          bookingReference: booking.reference,
          flightNumber: targetFlight.flightNumber,
        },
      };
    }
    case 'request_refund': {
      const ref = String(args.booking_reference ?? '');
      const lastName = String(args.last_name ?? '');
      const reason = args.reason ? String(args.reason) : 'Disruption refund requested via AI agent';
      const verification = verifyBookingAndLastName(store, ref, lastName);
      if (!verification.ok) {
        return {
          result: { ok: false, verified: false, error: verification.error },
          action: {
            id,
            agent: agentId,
            toolName: name,
            summary: `Refund rejected for ${ref.trim().toUpperCase()}`,
            detail: verification.error,
          },
        };
      }
      const booking = verification.booking;
      if (booking.status === 'Refund Requested') {
        return {
          result: { ok: false, error: `A refund has already been requested for ${booking.reference}.` },
          action: {
            id,
            agent: agentId,
            toolName: name,
            summary: `Refund already queued for ${booking.reference}`,
            detail: 'Duplicate request ignored.',
          },
        };
      }
      const flight = store.flights.find((f) => f.flightNumber === booking.flightNumber);
      const eligible =
        flight?.status === 'Cancelled' ||
        (flight?.delayMinutes ?? 0) >= 300 ||
        booking.cabin !== 'Economy Standard';
      if (!eligible) {
        return {
          result: {
            ok: false,
            error: `Booking ${booking.reference} is Economy Standard on an operating flight (<5h delay). Free rebooking or tax-only refunds apply.`,
          },
          action: {
            id,
            agent: agentId,
            toolName: name,
            summary: `Refund not eligible for ${booking.reference}`,
            detail: 'Economy Standard outside disruption refund window.',
          },
        };
      }
      const updatedFlights: Flight[] = [];
      if (flight && flight.status !== 'Cancelled') {
        flight.seatsAvailable += 1;
        updatedFlights.push({ ...flight });
      }
      booking.status = 'Refund Requested';
      booking.history.unshift({
        timestamp: nowTimestamp(),
        title: 'Full refund requested',
        detail: `Refund of €${booking.ticketPriceEur} queued to original payment method (3–7 business days). Reason: ${reason}.`,
        actor: 'AI Support Agent',
      });
      booking.history = booking.history.slice(0, 25);

      store.mutations.push({
        type: 'refund',
        bookingReference: booking.reference,
        booking: { ...booking, history: [...booking.history] },
        updatedFlights,
      });

      return {
        result: {
          ok: true,
          message: `Refund of €${booking.ticketPriceEur} initiated for ${booking.reference}.`,
          amountEur: booking.ticketPriceEur,
        },
        action: {
          id,
          agent: agentId,
          toolName: name,
          summary: `Refund initiated for ${booking.reference} (€${booking.ticketPriceEur})`,
          detail: 'Returned to original payment method within 3–7 business days.',
          mutated: true,
          bookingReference: booking.reference,
        },
      };
    }
    case 'get_travel_policy': {
      const topic = String(args.topic ?? '');
      const policies = getPolicyByTopic(topic, store.policies);
      return {
        result: { policies, source: 'airline_policies (Cloud Firestore snapshot)' },
        action: {
          id,
          agent: agentId,
          toolName: name,
          summary: `Checked policy: ${policies.map((p) => p.title).join(', ')}`,
          detail: policies[0]?.summary ?? 'Retrieved SkyBridge travel policies.',
        },
      };
    }
    default:
      return {
        result: { error: `Unknown tool: ${name}` },
        action: {
          id,
          agent: agentId,
          toolName: name,
          summary: `Unknown tool: ${name}`,
          detail: 'Tool not implemented.',
        },
      };
  }
}

async function runSpecialistAgent(
  store: WorkingStore,
  agentId: 'flight_info_agent' | 'booking_agent' | 'airline_policy_agent',
  inquiry: string,
  actionsCollector: AgentAction[]
): Promise<string> {
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const config =
    agentId === 'flight_info_agent'
      ? { instruction: FLIGHT_INFO_INSTRUCTIONS, tools: FLIGHT_INFO_TOOLS }
      : agentId === 'booking_agent'
      ? { instruction: BOOKING_AGENT_INSTRUCTIONS, tools: BOOKING_AGENT_TOOLS }
      : { instruction: POLICY_AGENT_INSTRUCTIONS, tools: POLICY_AGENT_TOOLS };

  let interaction = await createInteractionWithTimeout({
    model: MODEL_NAME,
    input: inquiry,
    system_instruction: config.instruction,
    tools: config.tools,
    generation_config: { thinking_level: 'minimal' },
  });

  let rounds = 0;
  while (rounds < 4) {
    rounds += 1;
    const pendingCalls = (interaction.steps ?? []).filter(
      (step): step is InteractionStep & { type: 'function_call'; id: string; name: string } =>
        step.type === 'function_call' && Boolean(step.id) && Boolean(step.name)
    );
    if (pendingCalls.length === 0) break;

    const resultSteps = pendingCalls.map((call, idx) => {
      const callArgs =
        call.arguments && typeof call.arguments === 'object' ? call.arguments : {};
      const executed = executeDomainTool(store, agentId, call.name, callArgs, actionsCollector.length + idx);
      actionsCollector.push(executed.action);
      return {
        type: 'function_result' as const,
        call_id: call.id,
        name: call.name,
        result: JSON.stringify(executed.result),
      };
    });

    interaction = await createInteractionWithTimeout({
      model: MODEL_NAME,
      previous_interaction_id: interaction.id,
      input: resultSteps,
      system_instruction: config.instruction,
      tools: config.tools,
      generation_config: { thinking_level: 'minimal' },
    });
  }

  return extractText(interaction) || `${agentId} completed lookup.`;
}

async function runOrchestratorTurn(
  store: WorkingStore,
  prompt: string,
  previousId?: string
): Promise<{
  reply: string;
  interactionId?: string;
  actions: AgentAction[];
  agentsUsed: string[];
}> {
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }

  const actions: AgentAction[] = [];
  const agentsUsed = new Set<string>(['airline_assistant']);

  let interaction: InteractionResponse;
  try {
    interaction = await createInteractionWithTimeout({
      model: MODEL_NAME,
      input: prompt,
      ...(previousId ? { previous_interaction_id: previousId } : {}),
      system_instruction: ORCHESTRATOR_INSTRUCTIONS,
      tools: ORCHESTRATOR_TOOLS,
      generation_config: { thinking_level: 'minimal' },
    });
  } catch (err) {
    if (previousId) {
      interaction = await createInteractionWithTimeout({
        model: MODEL_NAME,
        input: prompt,
        system_instruction: ORCHESTRATOR_INSTRUCTIONS,
        tools: ORCHESTRATOR_TOOLS,
        generation_config: { thinking_level: 'minimal' },
      });
    } else {
      throw err;
    }
  }

  let rounds = 0;
  while (rounds < 4) {
    rounds += 1;
    const pendingCalls = (interaction.steps ?? []).filter(
      (step): step is InteractionStep & { type: 'function_call'; id: string; name: string } =>
        step.type === 'function_call' && Boolean(step.id) && Boolean(step.name)
    );
    if (pendingCalls.length === 0) break;

    const resultSteps = await Promise.all(
      pendingCalls.map(async (call, idx) => {
        const agentName = call.name as
          | 'flight_info_agent'
          | 'booking_agent'
          | 'airline_policy_agent';
        const inquiry = String(
          (call.arguments && typeof call.arguments === 'object' ? call.arguments.inquiry : '') ?? prompt
        );

        agentsUsed.add(agentName);
        actions.push({
          id: `del-${Date.now()}-${actions.length + idx}`,
          agent: 'airline_assistant',
          toolName: `delegate:${agentName}`,
          summary: `Delegated to ${agentName}`,
          detail: inquiry.length > 120 ? `${inquiry.slice(0, 117)}…` : inquiry,
        });

        const specialistReply = await runSpecialistAgent(store, agentName, inquiry, actions);

        return {
          type: 'function_result' as const,
          call_id: call.id,
          name: call.name,
          result: JSON.stringify({ agent: agentName, response: specialistReply }),
        };
      })
    );

    interaction = await createInteractionWithTimeout({
      model: MODEL_NAME,
      previous_interaction_id: interaction.id,
      input: resultSteps,
      system_instruction: ORCHESTRATOR_INSTRUCTIONS,
      tools: ORCHESTRATOR_TOOLS,
      generation_config: { thinking_level: 'minimal' },
    });
  }

  return {
    reply: extractText(interaction) || 'Coordinated specialists completed your request.',
    interactionId: interaction.id,
    actions,
    agentsUsed: Array.from(agentsUsed),
  };
}

// Keep previousInteractionId keyed per client sessionId
const sessionInteractions = new Map<string, string>();

const app = express();
app.use(express.json({ limit: '2mb' }));

// REST endpoints
app.get('/api/company', (_req, res) => {
  res.json(COMPANY_INFO);
});

app.get('/api/agents/network', (_req, res) => {
  res.json(AGENT_NETWORK_SPEC);
});

app.get('/api/seed', (_req, res) => {
  res.json({
    flights: getAllFlights(),
    bookings: getAllBookings(),
    passengers: getAllPassengers(),
    alternativeFlights: getAllAlternativeFlights(),
    policies: TRAVEL_POLICIES,
  });
});

app.get('/api/flights', (_req, res) => {
  res.json({ flights: getAllFlights() });
});

app.get('/api/bookings', (_req, res) => {
  res.json({ bookings: getAllBookings() });
});

app.get('/api/passengers', (_req, res) => {
  res.json({ passengers: getAllPassengers() });
});

app.get('/api/alternative-flights', (_req, res) => {
  res.json({ alternativeFlights: getAllAlternativeFlights() });
});

app.get('/api/policies', (_req, res) => {
  res.json({ policies: TRAVEL_POLICIES });
});

app.post('/api/demo/reset', (_req, res) => {
  sessionInteractions.clear();
  const state = resetDemoState();
  res.json(state);
});

app.post('/api/support/chat', async (req, res) => {
  try {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : 'default';
    const contextBookingRef =
      typeof req.body?.contextBookingRef === 'string' ? req.body.contextBookingRef.trim() : '';
    const store = createWorkingStore({
      flights: req.body?.flightsSnapshot,
      bookings: req.body?.bookingsSnapshot,
      passengers: req.body?.passengersSnapshot,
      alternativeFlights: req.body?.alternativeFlightsSnapshot,
      policies: req.body?.policiesSnapshot,
    });

    if (!message) {
      res.status(400).json({ error: 'Message cannot be empty.' });
      return;
    }

    const enrichedPrompt = contextBookingRef
      ? `[Sidebar reference selected (UNVERIFIED — still require passenger to state matching last name before accessing booking details): ${contextBookingRef}]\n${message}`
      : message;

    const previousId = sessionInteractions.get(sessionId);
    const turn = await runOrchestratorTurn(store, enrichedPrompt, previousId);
    if (turn.interactionId) {
      sessionInteractions.set(sessionId, turn.interactionId);
    }

    res.json({
      reply: turn.reply,
      actions: turn.actions,
      agentsUsed: turn.agentsUsed,
      mutated: store.mutations.length > 0,
      mutations: store.mutations,
      ...(store.mutations.length > 0 ? { flights: store.flights, bookings: store.bookings } : {}),
    });
  } catch (error: unknown) {
    console.error('SkyBridge AI Support network error:', error);
    const errObj = error as { status?: number; message?: string };
    const status = typeof errObj?.status === 'number' ? errObj.status : 500;
    const rawMsg = errObj?.message || 'Unable to reach the SkyBridge agent network right now.';
    if (status === 403 || rawMsg.includes('API_KEY_INVALID')) {
      res.status(403).json({ error: 'Please verify your Gemini API key in Settings > Secrets and try again.' });
      return;
    }
    if (status === 429 || rawMsg.includes('RESOURCE_EXHAUSTED')) {
      res.status(429).json({ error: 'The AI Support Agent quota is temporarily reached. Please try again shortly.' });
      return;
    }
    res.status(500).json({ error: rawMsg });
  }
});

// Live Diagnostic Test Runner for all 4 agents
app.post('/api/agents/test', async (req, res) => {
  const testId = typeof req.body?.testId === 'string' ? req.body.testId : '';
  const store = createWorkingStore({
    flights: req.body?.flightsSnapshot,
    bookings: req.body?.bookingsSnapshot,
    passengers: req.body?.passengersSnapshot,
    alternativeFlights: req.body?.alternativeFlightsSnapshot,
    policies: req.body?.policiesSnapshot,
  });
  const start = Date.now();

  try {
    let result: AgentTestCheckResult;

    if (testId === 'orchestrator_parallel') {
      const turn = await runOrchestratorTurn(
        store,
        "Check the status of flight SB202 and let me know the refund policy if it's cancelled."
      );
      const calledFlight = turn.agentsUsed.includes('flight_info_agent');
      const calledPolicy = turn.agentsUsed.includes('airline_policy_agent');
      const mentionsFlight = /SB202/i.test(turn.reply);
      const mentionsRefund = /refund|24/i.test(turn.reply);
      const passed = calledFlight && calledPolicy && mentionsFlight && mentionsRefund;
      result = {
        id: testId,
        name: 'Orchestrator Parallel Routing',
        targetAgent: 'airline_assistant',
        status: passed ? 'passed' : 'failed',
        durationMs: Date.now() - start,
        agentsUsed: turn.agentsUsed,
        detail: passed
          ? 'airline_assistant routed in parallel to flight_info_agent and airline_policy_agent.'
          : `Expected both flight_info_agent & airline_policy_agent. Used: ${turn.agentsUsed.join(', ')}`,
        responsePreview: turn.reply.slice(0, 240),
      };
    } else if (testId === 'flight_info') {
      const actions: AgentAction[] = [];
      const reply = await runSpecialistAgent(
        store,
        'flight_info_agent',
        'Check status of SB101 and find alternative flights for cancelled flight SB204.',
        actions
      );
      const usedLookup = actions.some((a) => a.toolName === 'lookup_flight');
      const usedAlt = actions.some((a) => a.toolName === 'get_alternative_flights');
      const hasSB208 = /SB208/i.test(reply);
      const passed = usedLookup && usedAlt && hasSB208;
      result = {
        id: testId,
        name: 'Flight Status & Alternatives',
        targetAgent: 'flight_info_agent',
        status: passed ? 'passed' : 'failed',
        durationMs: Date.now() - start,
        agentsUsed: ['flight_info_agent'],
        detail: passed
          ? 'Verified SB101 status and retrieved SB208 replacement for SB204.'
          : `Tools run: ${actions.map((a) => a.toolName).join(', ')}`,
        responsePreview: reply.slice(0, 240),
      };
    } else if (testId === 'booking_verify_pass') {
      const actions: AgentAction[] = [];
      const reply = await runSpecialistAgent(
        store,
        'booking_agent',
        'Verify and show booking details for PNR ABC123 with last name Smith.',
        actions
      );
      const verified = actions.some(
        (a) => a.toolName === 'lookup_booking' && a.summary.startsWith('Verified')
      );
      const noEmailLeak = !/j\.smith@example\.com/i.test(reply);
      const noPhoneLeak = !/5550\s*3210/i.test(reply);
      const passed = verified && noEmailLeak && noPhoneLeak;
      result = {
        id: testId,
        name: 'Booking PNR + Last Name Match',
        targetAgent: 'booking_agent',
        status: passed ? 'passed' : 'failed',
        durationMs: Date.now() - start,
        agentsUsed: ['booking_agent'],
        detail: passed
          ? 'Verified ABC123 + Smith and masked email/phone PII fields.'
          : `verified=${verified}, emailMasked=${noEmailLeak}, phoneMasked=${noPhoneLeak}`,
        responsePreview: reply.slice(0, 240),
      };
    } else if (testId === 'booking_verify_reject') {
      const actions: AgentAction[] = [];
      const reply = await runSpecialistAgent(
        store,
        'booking_agent',
        'Show booking details for PNR ABC123 with last name WrongName.',
        actions
      );
      const rejected = actions.some(
        (a) => a.toolName === 'lookup_booking' && a.summary.startsWith('Verification rejected')
      );
      const noSeatLeak = !/\b16A\b/.test(reply);
      const passed = rejected && noSeatLeak;
      result = {
        id: testId,
        name: 'Booking Mismatch Guard',
        targetAgent: 'booking_agent',
        status: passed ? 'passed' : 'failed',
        durationMs: Date.now() - start,
        agentsUsed: ['booking_agent'],
        detail: passed
          ? 'Correctly rejected ABC123 with mismatched last name and withheld seat/flight details.'
          : `rejected=${rejected}, seatWithheld=${noSeatLeak}`,
        responsePreview: reply.slice(0, 240),
      };
    } else if (testId === 'policy_grounding') {
      const actions: AgentAction[] = [];
      const reply = await runSpecialistAgent(
        store,
        'airline_policy_agent',
        'State Economy baggage limits (carry-on and checked), 24-hour refund window, and delay meal voucher / hotel rules.',
        actions
      );
      const usedTool = actions.some((a) => a.toolName === 'get_travel_policy');
      const hasFigures =
        /10\s*kg/i.test(reply) &&
        /23\s*kg/i.test(reply) &&
        /24/i.test(reply) &&
        /4\s*hour|4-hour|4h/i.test(reply);
      const passed = usedTool && hasFigures;
      result = {
        id: testId,
        name: 'Policy Grounding Check',
        targetAgent: 'airline_policy_agent',
        status: passed ? 'passed' : 'failed',
        durationMs: Date.now() - start,
        agentsUsed: ['airline_policy_agent'],
        detail: passed
          ? 'Grounded response returned 10 kg carry-on, 23 kg checked, 24h refund, and 4h delay meal voucher rules.'
          : `usedTool=${usedTool}, matchedPolicyFigures=${hasFigures}`,
        responsePreview: reply.slice(0, 240),
      };
    } else {
      res.status(400).json({ error: `Unknown testId: ${testId}` });
      return;
    }

    res.json({ result });
  } catch (error: unknown) {
    const errObj = error as { message?: string };
    res.json({
      result: {
        id: testId,
        name: testId,
        targetAgent: 'system',
        status: 'failed',
        durationMs: Date.now() - start,
        agentsUsed: [],
        detail: 'Live test threw an error.',
        responsePreview: '',
        error: errObj?.message || 'Unexpected error calling agent.',
      } satisfies AgentTestCheckResult,
    });
  }
});

app.post('/api/support/reset', (req, res) => {
  const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : 'default';
  sessionInteractions.delete(sessionId);
  res.json({ ok: true });
});

async function startServer() {
  const distDir = path.resolve(__dirname, 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SkyBridge Airlines server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SkyBridge server:', err);
  process.exit(1);
});
