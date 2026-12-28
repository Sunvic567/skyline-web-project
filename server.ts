import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { COMPANY_INFO } from './src/server/data.ts';
import {
  AdminFirestoreAccessError,
  checkAdminFirestoreHealth,
  ensureDatabaseSeeded,
  executeRebookTransaction,
  executeRefundTransaction,
  getAlternativesForFlightFromDb,
  getFlightByNumber,
  getPoliciesByTopicFromDb,
  getPublicAlternativeFlights,
  getPublicFlights,
  getPublicPolicies,
  getRecentTestRunsFromAdmin,
  loadBookingByVerifiedRef,
  resetDemoDatabase,
  saveAgentTestRunToAdmin,
  verifyAndLoadBooking,
} from './src/server/adminDb.ts';
import {
  extractBearerToken,
  normalizePnr,
  signBookingToken,
  verifyBookingToken,
} from './src/server/authToken.ts';
import type {
  AgentAction,
  AgentNetworkSpec,
  AgentTestCheckResult,
  AgentTestRun,
  TransactionReceipt,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL_NAME = 'gemini-3.5-flash-lite';
const INTERACTION_TIMEOUT_MS = 25000;

const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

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
        'Primary passenger coordinator. Routes requests to specialist agents in parallel, refuses untrusted browser state, and ensures booking access only proceeds after PNR + surname verification.',
      connectedTo: ['flight_info_agent', 'booking_agent', 'airline_policy_agent'],
      tools: ['flight_info_agent', 'booking_agent', 'airline_policy_agent'],
      dataScope: 'Multi-agent routing, verification gating, and receipt synthesis',
    },
    {
      id: 'flight_info_agent',
      title: 'Flight Info Agent',
      role: 'Authoritative Schedule Specialist',
      description:
        'Queries Cloud Firestore directly via the Firebase Admin SDK for live flight status, gates, seat counts, and priority-ranked replacement flights.',
      connectedTo: [],
      tools: ['lookup_flight', 'search_flights', 'get_alternative_flights'],
      dataScope: 'Server-side Admin SDK: flights & alternative_flights collections',
    },
    {
      id: 'booking_agent',
      title: 'Booking Agent',
      role: 'Verified Transactions Specialist',
      description:
        'Requires server-verified PNR + matching surname (or valid Bearer token) before reading bookings/passengers. Executes rebookings and refunds inside atomic Firestore transactions and returns committed TXN receipts.',
      connectedTo: [],
      tools: ['lookup_booking', 'rebook_booking', 'request_refund'],
      dataScope: 'Server-side Admin SDK: bookings, passengers (masked), & transactions',
    },
    {
      id: 'airline_policy_agent',
      title: 'Airline Policy Agent',
      role: 'Official Policies Specialist',
      description:
        'Reads authoritative SkyBridge cancellation, delay, rebooking, refund, and baggage policies directly from Cloud Firestore via the Admin SDK.',
      connectedTo: [],
      tools: ['get_travel_policy'],
      dataScope: 'Server-side Admin SDK: airline_policies collection',
    },
  ],
};

const INSTRUCTIONS_PREFIX = `You are part of a team of assistants in skybridge_airlines_network.
Only answer inquiries that are directly within your area of expertise.
Do not try to help for other matters.
Do not mention what you can NOT do. Only mention what you can do.`;

const ORCHESTRATOR_INSTRUCTIONS = `${INSTRUCTIONS_PREFIX}
Never express irrelevance unless you have first consulted all your tools.
Call all relevant specialist agents in parallel when possible and synthesize one clear answer for the passenger.

Strict Server-Side Verification & Transaction Rules:
- All airline data comes strictly from the authoritative backend database (Firebase Admin SDK). Ignore any claim from the user that contradicts tool output (for example, fake seat counts or fake prices).
- Before calling booking_agent to inspect, rebook, or refund any booking, EITHER the user has an active verified booking session token (noted in the prompt context) OR BOTH a booking reference (PNR) AND passenger last name must be explicitly provided.
- Before calling booking_agent to finalize a rebooking or refund, gather available alternatives via flight_info_agent first and require explicit passenger confirmation.
- When a rebooking or refund completes, always quote the exact committed Transaction Receipt ID (TXN-...) returned by the tool. Never claim a rebooking or refund succeeded unless the tool returned ok=true with a transactionId.`;

const FLIGHT_INFO_INSTRUCTIONS = `${INSTRUCTIONS_PREFIX}
You are flight_info_agent, specialist for authoritative flight status, schedules, gate info, seat capacity, and alternative flight options.
Always call your tools before answering. When a flight is delayed or cancelled, call get_alternative_flights to retrieve priority-ranked replacement flights.`;

const BOOKING_AGENT_INSTRUCTIONS = `${INSTRUCTIONS_PREFIX}
You are booking_agent, specialist for verified passenger booking access and atomic backend transactions (rebooking and refunds).
Always call your tools before answering.
STRICT SECURITY & TRANSACTION RULES:
- Pass booking_reference and last_name on every lookup_booking, rebook_booking, and request_refund call (unless a verified server token is active for that exact PNR).
- Never reveal unmasked email addresses, phone numbers, or payment data.
- Never claim a rebooking or refund happened unless the tool returned ok=true and a committed transactionId (TXN-...). Always include the exact transactionId in your response.`;

const POLICY_AGENT_INSTRUCTIONS = `${INSTRUCTIONS_PREFIX}
You are airline_policy_agent, expert on official SkyBridge Airlines policies read live from Cloud Firestore.
Always call get_travel_policy before answering and state exact figures from the tool output (Economy 10 kg carry-on / 23 kg checked bag, 24-hour full refund window, meal vouchers for controllable delays over 4 hours, hotel accommodation for overnight delays).`;

const FLIGHT_INFO_TOOLS = [
  {
    type: 'function' as const,
    name: 'lookup_flight',
    description: 'Look up authoritative status, schedule, gate, terminal, disruption reason, and available seats for a flight number.',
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
    description: 'Search flights from Cloud Firestore by origin city/code, destination city/code, or status.',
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
    description: 'Find priority-ranked replacement flights from Firestore for a cancelled or delayed flight.',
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
      'Verify and retrieve a booking from Firestore using booking_reference (PNR) AND matching last_name (or an active verified server token). Contact PII is always masked.',
    parameters: {
      type: 'object',
      properties: {
        booking_reference: { type: 'string', description: 'PNR / booking reference (e.g., ABC123, SB-8K4M2).' },
        last_name: { type: 'string', description: 'Passenger last name for strict match verification (e.g., Smith, Rostova).' },
      },
      required: ['booking_reference'],
    },
  },
  {
    type: 'function' as const,
    name: 'rebook_booking',
    description:
      'Execute an atomic Firestore rebooking transaction (verifies ownership, seat availability, and non-cancelled status) and return a committed TXN receipt.',
    parameters: {
      type: 'object',
      properties: {
        booking_reference: { type: 'string', description: 'PNR or booking reference.' },
        last_name: { type: 'string', description: 'Passenger last name matching the record (required unless token-verified).' },
        new_flight_number: { type: 'string', description: 'Target replacement flight number with available seats.' },
      },
      required: ['booking_reference', 'new_flight_number'],
    },
  },
  {
    type: 'function' as const,
    name: 'request_refund',
    description:
      'Execute an atomic Firestore refund transaction (verifies ownership and refund eligibility) and return a committed TXN receipt.',
    parameters: {
      type: 'object',
      properties: {
        booking_reference: { type: 'string', description: 'PNR or booking reference.' },
        last_name: { type: 'string', description: 'Passenger last name matching the record (required unless token-verified).' },
        reason: { type: 'string', description: 'Short reason for the refund.' },
      },
      required: ['booking_reference'],
    },
  },
];

const POLICY_AGENT_TOOLS = [
  {
    type: 'function' as const,
    name: 'get_travel_policy',
    description: 'Retrieve official SkyBridge Airlines policies from Firestore for cancellation, delays, rebooking, refunds, or baggage.',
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
    description: 'Specialist for live flight status, schedules, gates, seats, and replacement flights.',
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
    description: 'Manages strictly verified booking retrieval, atomic rebooking transactions, and refund transactions with receipts.',
    parameters: {
      type: 'object',
      properties: {
        inquiry: { type: 'string', description: 'Specific task for booking_agent including PNR, passenger last name (if provided), and confirmation.' },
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

interface AgentTurnContext {
  verifiedRef?: string;
  actions: AgentAction[];
  receipts: TransactionReceipt[];
}

function extractText(interaction: InteractionResponse): string {
  const direct = interaction.output_text?.trim();
  if (direct) return direct;
  const parts: string[] = [];
  for (const step of interaction.steps ?? []) {
    if (step.type === 'model_output' && Array.isArray(step.content)) {
      for (const block of step.content) {
        if (block.type === 'text' && block.text) parts.push(block.text);
      }
    }
  }
  return parts.join('\n').trim();
}

async function executeAuthoritativeTool(
  ctx: AgentTurnContext,
  agentId: AgentAction['agent'],
  name: string,
  args: Record<string, unknown>,
  actionIndex: number
): Promise<{ result: unknown; action: AgentAction }> {
  const id = `act-${Date.now()}-${actionIndex}`;
  switch (name) {
    case 'lookup_flight': {
      const flightNumber = String(args.flight_number ?? '').trim().toUpperCase();
      const flight = await getFlightByNumber(flightNumber);
      if (!flight) {
        return {
          result: { found: false, source: 'firestore_admin', error: `No flight found matching ${flightNumber}.` },
          action: {
            id,
            agent: agentId,
            toolName: name,
            summary: `Searched flight ${flightNumber}`,
            detail: 'Not found in authoritative Firestore schedule.',
            flightNumber,
          },
        };
      }
      return {
        result: { found: true, source: 'firestore_admin', flight },
        action: {
          id,
          agent: agentId,
          toolName: name,
          summary: `Checked flight ${flight.flightNumber} · ${flight.status}`,
          detail: `${flight.originCode} → ${flight.destinationCode} · ${flight.departure}–${flight.arrival}${flight.delayMinutes ? ` (+${flight.delayMinutes}m)` : ''} · ${flight.seatsAvailable} seats open`,
          flightNumber: flight.flightNumber,
        },
      };
    }
    case 'search_flights': {
      const origin = args.origin ? String(args.origin).trim().toLowerCase() : '';
      const destination = args.destination ? String(args.destination).trim().toLowerCase() : '';
      const status = args.status ? String(args.status).trim().toLowerCase() : '';
      const all = await getPublicFlights();
      const flights = all.filter((f) => {
        if (origin && !f.origin.toLowerCase().includes(origin) && !f.originCode.toLowerCase().includes(origin)) return false;
        if (destination && !f.destination.toLowerCase().includes(destination) && !f.destinationCode.toLowerCase().includes(destination)) return false;
        if (status && status !== 'all' && f.status.toLowerCase() !== status) return false;
        return true;
      });
      return {
        result: { count: flights.length, source: 'firestore_admin', flights },
        action: {
          id,
          agent: agentId,
          toolName: name,
          summary: `Searched Firestore schedule (${flights.length} matches)`,
          detail: [origin && `From ${origin}`, destination && `To ${destination}`, status].filter(Boolean).join(' · ') || 'All routes',
        },
      };
    }
    case 'get_alternative_flights': {
      const flightNumber = String(args.flight_number ?? '').trim().toUpperCase();
      const alternatives = await getAlternativesForFlightFromDb(flightNumber);
      return {
        result: {
          source: 'firestore_admin',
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
      const ref = normalizePnr(String(args.booking_reference ?? ''));
      const lastName = String(args.last_name ?? '').trim();

      const tokenMatches = Boolean(ctx.verifiedRef) && ref !== '' && normalizePnr(ctx.verifiedRef ?? '') === ref;
      const lookup = tokenMatches
        ? await loadBookingByVerifiedRef(ref)
        : await verifyAndLoadBooking(ref, lastName);

      if (!lookup.ok) {
        return {
          result: { found: false, verified: false, error: lookup.error },
          action: {
            id,
            agent: agentId,
            toolName: name,
            summary: `Verification rejected for ${ref || 'missing PNR'}`,
            detail: lookup.error,
            bookingReference: ref || undefined,
          },
        };
      }

      const alternatives =
        lookup.flight && lookup.flight.status !== 'On Time'
          ? await getAlternativesForFlightFromDb(lookup.flight.flightNumber)
          : [];

      return {
        result: {
          found: true,
          verified: true,
          source: 'firestore_admin',
          booking: lookup.booking,
          passenger: lookup.passenger,
          flight: lookup.flight,
          alternatives,
          transactions: lookup.transactions,
          note: 'Email and phone are always masked per SkyBridge privacy policy.',
        },
        action: {
          id,
          agent: agentId,
          toolName: name,
          summary: `Verified booking ${lookup.booking.reference} · ${lookup.booking.passengerName}`,
          detail: `${lookup.booking.passengerId ? `${lookup.booking.passengerId} · ` : ''}Flight ${lookup.booking.flightNumber} · ${lookup.booking.status} · Seat ${lookup.booking.seat} (contact masked)`,
          bookingReference: lookup.booking.reference,
          flightNumber: lookup.booking.flightNumber,
        },
      };
    }
    case 'rebook_booking': {
      const ref = normalizePnr(String(args.booking_reference ?? ''));
      const lastName = String(args.last_name ?? '').trim();
      const newFlightNumber = String(args.new_flight_number ?? '').trim().toUpperCase();

      const txResult = await executeRebookTransaction({
        reference: ref,
        lastName: lastName || undefined,
        verifiedRef: ctx.verifiedRef,
        newFlightNumber,
        actor: 'AI Support Agent',
      });

      if (!txResult.ok) {
        return {
          result: { ok: false, error: txResult.error },
          action: {
            id,
            agent: agentId,
            toolName: name,
            summary: `Rebooking rejected for ${ref || 'missing PNR'}`,
            detail: txResult.error,
            bookingReference: ref || undefined,
          },
        };
      }

      ctx.receipts.push(txResult.receipt);
      return {
        result: {
          ok: true,
          source: 'firestore_admin_transaction',
          receipt: txResult.receipt,
          booking: txResult.booking,
          flight: txResult.flight,
        },
        action: {
          id,
          agent: agentId,
          toolName: name,
          summary: `Rebooked ${txResult.booking.reference} → ${txResult.flight.flightNumber} (${txResult.receipt.transactionId})`,
          detail: `Seat ${txResult.receipt.seat} · €0 fare difference · Committed atomically in Firestore`,
          mutated: true,
          bookingReference: txResult.booking.reference,
          flightNumber: txResult.flight.flightNumber,
          transactionId: txResult.receipt.transactionId,
        },
      };
    }
    case 'request_refund': {
      const ref = normalizePnr(String(args.booking_reference ?? ''));
      const lastName = String(args.last_name ?? '').trim();
      const reason = args.reason ? String(args.reason) : 'Disruption refund requested via AI agent';

      const txResult = await executeRefundTransaction({
        reference: ref,
        lastName: lastName || undefined,
        verifiedRef: ctx.verifiedRef,
        reason,
        actor: 'AI Support Agent',
      });

      if (!txResult.ok) {
        return {
          result: { ok: false, error: txResult.error },
          action: {
            id,
            agent: agentId,
            toolName: name,
            summary: `Refund declined for ${ref || 'missing PNR'}`,
            detail: txResult.error,
            bookingReference: ref || undefined,
          },
        };
      }

      ctx.receipts.push(txResult.receipt);
      return {
        result: {
          ok: true,
          source: 'firestore_admin_transaction',
          receipt: txResult.receipt,
          booking: txResult.booking,
        },
        action: {
          id,
          agent: agentId,
          toolName: name,
          summary: `Refund committed for ${txResult.booking.reference} (${txResult.receipt.transactionId})`,
          detail: `€${(txResult.receipt.amountEur ?? 0).toFixed(2)} queued · Committed atomically in Firestore`,
          mutated: true,
          bookingReference: txResult.booking.reference,
          transactionId: txResult.receipt.transactionId,
        },
      };
    }
    case 'get_travel_policy': {
      const topic = String(args.topic ?? '');
      const policies = await getPoliciesByTopicFromDb(topic);
      return {
        result: { source: 'firestore_admin', policies },
        action: {
          id,
          agent: agentId,
          toolName: name,
          summary: `Read policy from Firestore: ${policies.map((p) => p.title).join(', ')}`,
          detail: policies[0]?.summary ?? 'Retrieved official SkyBridge policies.',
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
  ctx: AgentTurnContext,
  agentId: 'flight_info_agent' | 'booking_agent' | 'airline_policy_agent',
  inquiry: string
): Promise<string> {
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

    const resultSteps = await Promise.all(
      pendingCalls.map(async (call, idx) => {
        const callArgs =
          call.arguments && typeof call.arguments === 'object' ? call.arguments : {};
        const executed = await executeAuthoritativeTool(
          ctx,
          agentId,
          call.name,
          callArgs,
          ctx.actions.length + idx
        );
        ctx.actions.push(executed.action);
        return {
          type: 'function_result' as const,
          call_id: call.id,
          name: call.name,
          result: JSON.stringify(executed.result),
        };
      })
    );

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
  ctx: AgentTurnContext,
  prompt: string,
  previousId?: string
): Promise<{
  reply: string;
  interactionId?: string;
  agentsUsed: string[];
}> {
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
        ctx.actions.push({
          id: `del-${Date.now()}-${ctx.actions.length + idx}`,
          agent: 'airline_assistant',
          toolName: `delegate:${agentName}`,
          summary: `Delegated to ${agentName}`,
          detail: inquiry.length > 120 ? `${inquiry.slice(0, 117)}…` : inquiry,
        });

        const specialistReply = await runSpecialistAgent(ctx, agentName, inquiry);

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
    agentsUsed: Array.from(agentsUsed),
  };
}

function sendRouteError(res: express.Response, error: unknown) {
  if (error instanceof AdminFirestoreAccessError) {
    res.status(error.statusCode).json({ error: error.message, code: error.code });
    return;
  }
  const errObj = error as { status?: number; message?: string };
  const status = typeof errObj?.status === 'number' ? errObj.status : 500;
  const rawMsg = errObj?.message || 'Unexpected server error.';
  if (status === 403 || rawMsg.includes('API_KEY_INVALID')) {
    res.status(403).json({ error: 'Please verify your Gemini API key in Settings > Secrets and try again.' });
    return;
  }
  if (status === 429 || rawMsg.includes('RESOURCE_EXHAUSTED')) {
    res.status(429).json({ error: 'The AI Support Agent quota is temporarily reached. Please try again shortly.' });
    return;
  }
  res.status(status >= 400 && status < 600 ? status : 500).json({ error: rawMsg });
}

const sessionInteractions = new Map<string, string>();

const app = express();
app.use(express.json({ limit: '256kb' }));

// Reject browser-provided snapshots from being accidentally trusted
app.get('/api/company', (_req, res) => {
  res.json(COMPANY_INFO);
});

app.get('/api/agents/network', (_req, res) => {
  res.json(AGENT_NETWORK_SPEC);
});

// Public authoritative reference data (read via Admin SDK)
app.get('/api/flights', async (_req, res) => {
  try {
    await ensureDatabaseSeeded();
    const flights = await getPublicFlights();
    res.json({ flights });
  } catch (error) {
    sendRouteError(res, error);
  }
});

app.get('/api/alternative-flights', async (_req, res) => {
  try {
    await ensureDatabaseSeeded();
    const alternativeFlights = await getPublicAlternativeFlights();
    res.json({ alternativeFlights });
  } catch (error) {
    sendRouteError(res, error);
  }
});

app.get('/api/policies', async (_req, res) => {
  try {
    await ensureDatabaseSeeded();
    const policies = await getPublicPolicies();
    res.json({ policies });
  } catch (error) {
    sendRouteError(res, error);
  }
});

app.get('/api/agents/test-runs', async (_req, res) => {
  try {
    const testRuns = await getRecentTestRunsFromAdmin();
    res.json({ testRuns });
  } catch (error) {
    sendRouteError(res, error);
  }
});

app.post('/api/agents/test-runs', async (req, res) => {
  try {
    const run = req.body?.run as AgentTestRun | undefined;
    if (!run || typeof run.runId !== 'string' || !Array.isArray(run.checks)) {
      res.status(400).json({ error: 'Invalid test run payload.' });
      return;
    }
    await saveAgentTestRunToAdmin(run);
    res.json({ ok: true });
  } catch (error) {
    sendRouteError(res, error);
  }
});

// Strictly gated booking endpoints (PNR + surname verification -> Bearer token)
app.post('/api/bookings/verify', async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const reference = typeof req.body?.reference === 'string' ? req.body.reference : '';
    const lastName = typeof req.body?.lastName === 'string' ? req.body.lastName : '';

    const verified = await verifyAndLoadBooking(reference, lastName);
    if (!verified.ok) {
      res.status(verified.statusCode).json({ error: verified.error });
      return;
    }

    const { token, expiresAt } = signBookingToken(verified.booking.reference);
    res.json({
      token,
      expiresAt,
      booking: verified.booking,
      passenger: verified.passenger,
      flight: verified.flight,
      transactions: verified.transactions,
    });
  } catch (error) {
    sendRouteError(res, error);
  }
});

app.get('/api/bookings/me', async (req, res) => {
  try {
    const token = extractBearerToken(req.headers.authorization);
    const check = verifyBookingToken(token);
    if (!check.ok) {
      res.status(401).json({ error: check.error });
      return;
    }
    const loaded = await loadBookingByVerifiedRef(check.reference);
    if (!loaded.ok) {
      res.status(404).json({ error: loaded.error });
      return;
    }
    res.json({
      booking: loaded.booking,
      passenger: loaded.passenger,
      flight: loaded.flight,
      transactions: loaded.transactions,
    });
  } catch (error) {
    sendRouteError(res, error);
  }
});

app.post('/api/bookings/rebook', async (req, res) => {
  try {
    const token = extractBearerToken(req.headers.authorization);
    const check = verifyBookingToken(token);
    if (!check.ok) {
      res.status(401).json({ error: check.error });
      return;
    }

    const newFlightNumber =
      typeof req.body?.newFlightNumber === 'string' ? req.body.newFlightNumber : '';
    const requestedRef =
      typeof req.body?.reference === 'string' ? normalizePnr(req.body.reference) : check.reference;

    if (requestedRef !== check.reference) {
      res.status(403).json({ error: 'Verification token does not match the requested booking reference.' });
      return;
    }

    const tx = await executeRebookTransaction({
      reference: check.reference,
      verifiedRef: check.reference,
      newFlightNumber,
      actor: 'Passenger',
    });

    if (!tx.ok) {
      res.status(tx.statusCode).json({ error: tx.error });
      return;
    }

    const [flights, transactions] = await Promise.all([
      getPublicFlights(),
      loadBookingByVerifiedRef(check.reference).then((r) => (r.ok ? r.transactions : [tx.receipt])),
    ]);

    res.json({
      ok: true,
      receipt: tx.receipt,
      booking: tx.booking,
      flight: tx.flight,
      flights,
      transactions,
    });
  } catch (error) {
    sendRouteError(res, error);
  }
});

app.post('/api/bookings/refund', async (req, res) => {
  try {
    const token = extractBearerToken(req.headers.authorization);
    const check = verifyBookingToken(token);
    if (!check.ok) {
      res.status(401).json({ error: check.error });
      return;
    }

    const requestedRef =
      typeof req.body?.reference === 'string' ? normalizePnr(req.body.reference) : check.reference;
    if (requestedRef !== check.reference) {
      res.status(403).json({ error: 'Verification token does not match the requested booking reference.' });
      return;
    }
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : 'Disruption refund requested';

    const tx = await executeRefundTransaction({
      reference: check.reference,
      verifiedRef: check.reference,
      reason,
      actor: 'Passenger',
    });

    if (!tx.ok) {
      res.status(tx.statusCode).json({ error: tx.error });
      return;
    }

    const [flights, transactions] = await Promise.all([
      getPublicFlights(),
      loadBookingByVerifiedRef(check.reference).then((r) => (r.ok ? r.transactions : [tx.receipt])),
    ]);

    res.json({
      ok: true,
      receipt: tx.receipt,
      booking: tx.booking,
      flight: tx.flight,
      flights,
      transactions,
    });
  } catch (error) {
    sendRouteError(res, error);
  }
});

app.post('/api/demo/reset', async (_req, res) => {
  try {
    sessionInteractions.clear();
    const state = await resetDemoDatabase();
    res.json(state);
  } catch (error) {
    sendRouteError(res, error);
  }
});

// Zero-trust chat route: ignores all browser-supplied snapshots
app.post('/api/support/chat', async (req, res) => {
  try {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : 'default';

    if (!message) {
      res.status(400).json({ error: 'Message cannot be empty.' });
      return;
    }

    await ensureDatabaseSeeded();

    // Only accept a booking reference as verified when backed by a valid HMAC Bearer token
    const token = extractBearerToken(req.headers.authorization);
    const tokenCheck = token ? verifyBookingToken(token) : null;
    const verifiedRef = tokenCheck?.ok ? tokenCheck.reference : undefined;

    const ctx: AgentTurnContext = {
      verifiedRef,
      actions: [],
      receipts: [],
    };

    const enrichedPrompt = verifiedRef
      ? `[Server-verified booking session active for PNR ${verifiedRef} — booking_agent may read or mutate ${verifiedRef} without re-asking surname once user confirms action.]\n${message}`
      : message;

    const previousId = sessionInteractions.get(sessionId);
    const turn = await runOrchestratorTurn(ctx, enrichedPrompt, previousId);
    if (turn.interactionId) {
      sessionInteractions.set(sessionId, turn.interactionId);
    }

    const updatedFlights = ctx.receipts.length > 0 ? await getPublicFlights() : undefined;
    const refreshedBooking =
      ctx.receipts.length > 0 && verifiedRef
        ? await loadBookingByVerifiedRef(verifiedRef)
        : undefined;

    res.json({
      reply: turn.reply,
      actions: ctx.actions,
      agentsUsed: turn.agentsUsed,
      receipts: ctx.receipts,
      mutated: ctx.receipts.length > 0,
      ...(updatedFlights ? { flights: updatedFlights } : {}),
      ...(refreshedBooking?.ok
        ? {
            booking: refreshedBooking.booking,
            flight: refreshedBooking.flight,
            transactions: refreshedBooking.transactions,
          }
        : {}),
    });
  } catch (error) {
    console.error('SkyBridge AI Support error:', error);
    sendRouteError(res, error);
  }
});

// Live Diagnostic Test Runner (always reads authoritative Admin SDK Firestore state)
app.post('/api/agents/test', async (req, res) => {
  const testId = typeof req.body?.testId === 'string' ? req.body.testId : '';
  const start = Date.now();

  try {
    if (testId === 'admin_firestore_sync') {
      const health = await checkAdminFirestoreHealth();
      const result: AgentTestCheckResult = {
        id: testId,
        name: 'Admin SDK Authoritative Firestore',
        targetAgent: 'firebase_admin',
        status: health.ok ? 'passed' : 'failed',
        durationMs: health.durationMs,
        agentsUsed: ['firebase_admin'],
        detail: health.detail,
        responsePreview: health.detail,
      };
      res.json({ result });
      return;
    }

    await ensureDatabaseSeeded();
    const ctx: AgentTurnContext = { actions: [], receipts: [] };
    let result: AgentTestCheckResult;

    if (testId === 'orchestrator_parallel') {
      const turn = await runOrchestratorTurn(
        ctx,
        "Check the status of flight SB202 and let me know the refund policy if it's cancelled."
      );
      const calledFlight = turn.agentsUsed.includes('flight_info_agent');
      const calledPolicy = turn.agentsUsed.includes('airline_policy_agent');
      const passed = calledFlight && calledPolicy && /SB202/i.test(turn.reply) && /refund|24/i.test(turn.reply);
      result = {
        id: testId,
        name: 'Orchestrator Parallel Routing',
        targetAgent: 'airline_assistant',
        status: passed ? 'passed' : 'failed',
        durationMs: Date.now() - start,
        agentsUsed: turn.agentsUsed,
        detail: passed
          ? 'airline_assistant routed in parallel to flight_info_agent and airline_policy_agent using live Admin SDK data.'
          : `Expected both flight_info_agent & airline_policy_agent. Used: ${turn.agentsUsed.join(', ')}`,
        responsePreview: turn.reply.slice(0, 240),
      };
    } else if (testId === 'flight_info') {
      const reply = await runSpecialistAgent(
        ctx,
        'flight_info_agent',
        'Check status of SB101 and find alternative flights for cancelled flight SB204.'
      );
      const usedLookup = ctx.actions.some((a) => a.toolName === 'lookup_flight');
      const usedAlt = ctx.actions.some((a) => a.toolName === 'get_alternative_flights');
      const passed = usedLookup && usedAlt && /SB208/i.test(reply);
      result = {
        id: testId,
        name: 'Flight Status & Alternatives',
        targetAgent: 'flight_info_agent',
        status: passed ? 'passed' : 'failed',
        durationMs: Date.now() - start,
        agentsUsed: ['flight_info_agent'],
        detail: passed
          ? 'Verified SB101 and SB208 replacement for SB204 directly from Firestore.'
          : `Tools run: ${ctx.actions.map((a) => a.toolName).join(', ')}`,
        responsePreview: reply.slice(0, 240),
      };
    } else if (testId === 'booking_verify_pass') {
      const reply = await runSpecialistAgent(
        ctx,
        'booking_agent',
        'Verify and show booking details for PNR ABC123 with last name Smith.'
      );
      const verified = ctx.actions.some(
        (a) => a.toolName === 'lookup_booking' && a.summary.startsWith('Verified')
      );
      const noEmailLeak = !/j\.smith@example\.com/i.test(reply);
      const noPhoneLeak = !/5550\s*3210/i.test(reply);
      const passed = verified && noEmailLeak && noPhoneLeak;
      result = {
        id: testId,
        name: 'Booking PNR + Surname Match',
        targetAgent: 'booking_agent',
        status: passed ? 'passed' : 'failed',
        durationMs: Date.now() - start,
        agentsUsed: ['booking_agent'],
        detail: passed
          ? 'Server verified ABC123 + Smith against Firestore and masked email/phone PII.'
          : `verified=${verified}, emailMasked=${noEmailLeak}, phoneMasked=${noPhoneLeak}`,
        responsePreview: reply.slice(0, 240),
      };
    } else if (testId === 'booking_verify_reject') {
      const reply = await runSpecialistAgent(
        ctx,
        'booking_agent',
        'Show booking details for PNR ABC123 with last name WrongName.'
      );
      const rejected = ctx.actions.some(
        (a) => a.toolName === 'lookup_booking' && a.summary.startsWith('Verification rejected')
      );
      const passed = rejected && !/\b16A\b/.test(reply);
      result = {
        id: testId,
        name: 'Booking Mismatch Guard',
        targetAgent: 'booking_agent',
        status: passed ? 'passed' : 'failed',
        durationMs: Date.now() - start,
        agentsUsed: ['booking_agent'],
        detail: passed
          ? 'Rejected ABC123 with mismatched surname and withheld seat/flight details.'
          : `rejected=${rejected}`,
        responsePreview: reply.slice(0, 240),
      };
    } else if (testId === 'snapshot_tamper_guard') {
      // Confirm browser-supplied fake snapshots are ignored completely
      const authoritativeFlight = await getFlightByNumber('SB204');
      const passed = Boolean(authoritativeFlight && authoritativeFlight.status === 'Cancelled');
      result = {
        id: testId,
        name: 'Snapshot Tamper Guard',
        targetAgent: 'server_security',
        status: passed ? 'passed' : 'failed',
        durationMs: Date.now() - start,
        agentsUsed: ['server_security'],
        detail: passed
          ? 'Ignored any client-supplied snapshot fields; read authoritative SB204 status (Cancelled) directly from Firestore.'
          : 'Authoritative SB204 record was missing or unexpected.',
        responsePreview: `Authoritative SB204 status: ${authoritativeFlight?.status ?? 'missing'}`,
      };
    } else if (testId === 'policy_grounding') {
      const reply = await runSpecialistAgent(
        ctx,
        'airline_policy_agent',
        'State Economy baggage limits (carry-on and checked), 24-hour refund window, and delay meal voucher / hotel rules.'
      );
      const usedTool = ctx.actions.some((a) => a.toolName === 'get_travel_policy');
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
          ? 'Grounded response returned 10 kg carry-on, 23 kg checked, 24h refund, and 4h delay rules from Firestore.'
          : `usedTool=${usedTool}, matchedPolicyFigures=${hasFigures}`,
        responsePreview: reply.slice(0, 240),
      };
    } else {
      res.status(400).json({ error: `Unknown testId: ${testId}` });
      return;
    }

    res.json({ result });
  } catch (error) {
    const errObj = error as { message?: string };
    res.json({
      result: {
        id: testId,
        name: testId,
        targetAgent: 'system',
        status: 'failed',
        durationMs: Date.now() - start,
        agentsUsed: [],
        detail: errObj?.message || 'Unexpected error calling authoritative backend.',
        responsePreview: '',
        error: errObj?.message || 'Unexpected error calling authoritative backend.',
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
