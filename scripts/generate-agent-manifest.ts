import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function readJson<T>(relPath: string): T {
  const fullPath = path.join(ROOT, relPath);
  return JSON.parse(fs.readFileSync(fullPath, 'utf8')) as T;
}

function readText(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function parseHoconMeta(hoconText: string) {
  const dateMatch = hoconText.match(/"date_created"\s*:\s*"([^"]+)"/);
  const maxExecMatch = hoconText.match(/"max_execution_seconds"\s*:\s*(\d+)/);
  const sampleBlockMatch = hoconText.match(/"sample_queries"\s*:\s*\[([\s\S]*?)\]/);
  const sampleQueries: string[] = [];
  if (sampleBlockMatch) {
    const strMatches = sampleBlockMatch[1].matchAll(/"((?:[^"\\]|\\.)*)"/g);
    for (const m of strMatches) {
      sampleQueries.push(m[1].replace(/\\"/g, '"'));
    }
  }
  return {
    dateCreated: dateMatch?.[1] ?? null,
    maxExecutionSeconds: maxExecMatch ? Number(maxExecMatch[1]) : 600,
    sampleQueries,
  };
}

function inferCollectionAccess(rulesText: string, collectionName: string): string {
  const blockRegex = new RegExp(`match\\s+/${collectionName}/\\{[^}]+\\}\\s*\\{([\\s\\S]*?)\\}`, 'm');
  const match = rulesText.match(blockRegex);
  if (!match) return 'server_only_admin_sdk';
  const block = match[1];
  if (/allow\s+read\s*,\s*write\s*:\s*if\s+false/.test(block)) {
    return 'server_only_admin_sdk';
  }
  if (/allow\s+get\s*:/.test(block) && /allow\s+write\s*:\s*if\s+false/.test(block)) {
    return 'public_read_only_admin_write';
  }
  return 'restricted';
}

function main() {
  const metadata = readJson<{
    name: string;
    description: string;
    majorCapabilities?: string[];
  }>('metadata.json');

  const blueprint = readJson<{
    firestore: Record<string, { description?: string; schema?: { $ref?: string } }>;
  }>('firebase-blueprint.json');

  const firebaseCfg = readJson<{
    projectId: string;
    firestoreDatabaseId?: string;
  }>('firebase-applet-config.json');

  const rulesText = readText('firestore.rules');
  const hoconRelPath = 'public/assets/aistudio/skybridge_airlines_network_76efbd4d.hocon';
  const hoconMeta = parseHoconMeta(readText(hoconRelPath));

  const collections = Object.entries(blueprint.firestore).map(([pattern, info]) => {
    const name = pattern.split('/').filter(Boolean)[0] ?? pattern;
    return {
      name,
      path: pattern,
      description: info.description ?? '',
      accessMode: inferCollectionAccess(rulesText, name),
      serverSdk: 'firebase-admin/firestore',
    };
  });

  const manifest = {
    schemaVersion: '1.0.0',
    generatedAt: new Date().toISOString(),
    name: 'skybridge_airlines_network',
    displayName: metadata.name,
    description: metadata.description,
    entryAgent: 'airline_assistant',
    runtime: {
      framework: 'express-vite-react',
      model: 'gemini-3.5-flash-lite',
      thinkingLevel: 'minimal',
      timeoutMs: 25000,
      maxExecutionSeconds: hoconMeta.maxExecutionSeconds,
      chatEndpoint: '/api/support/chat',
      networkEndpoint: '/api/agents/network',
      testEndpoint: '/api/agents/test',
    },
    database: {
      provider: 'cloud-firestore',
      projectId: firebaseCfg.projectId,
      databaseId: firebaseCfg.firestoreDatabaseId ?? '(default)',
      serverAccess: 'firebase-admin-adc',
      collections,
    },
    sourceFiles: {
      hoconDefinition: hoconRelPath,
      serverRuntime: 'server.ts',
      adminDatabase: 'src/server/adminDb.ts',
      verificationToken: 'src/server/authToken.ts',
      firestoreBlueprint: 'firebase-blueprint.json',
      firestoreRules: 'firestore.rules',
    },
    metadata: {
      dateCreated: hoconMeta.dateCreated,
      sampleQueries: hoconMeta.sampleQueries,
      capabilities: metadata.majorCapabilities ?? [],
    },
    security: {
      zeroTrustBrowserSnapshots: true,
      customerDataAccess: 'server-verified-pnr-and-surname',
      verificationToken: {
        scheme: 'HMAC-SHA256 Bearer',
        ttlHours: 2,
        storage: 'client-in-memory-only',
        constantTimeComparison: true,
      },
      piiMasking: ['email', 'phone'],
      transactionalWrites: {
        mode: 'firestore-runTransaction',
        receiptsCollection: 'transactions',
        receiptPrefix: 'TXN-',
      },
    },
    endpoints: [
      { method: 'GET', path: '/api/company', auth: 'public' },
      { method: 'GET', path: '/api/agents/network', auth: 'public' },
      { method: 'GET', path: '/api/flights', auth: 'public' },
      { method: 'GET', path: '/api/alternative-flights', auth: 'public' },
      { method: 'GET', path: '/api/policies', auth: 'public' },
      { method: 'GET', path: '/api/agents/test-runs', auth: 'public' },
      { method: 'POST', path: '/api/agents/test-runs', auth: 'public' },
      { method: 'POST', path: '/api/bookings/verify', auth: 'pnr-plus-surname' },
      { method: 'GET', path: '/api/bookings/me', auth: 'bearer-token' },
      { method: 'POST', path: '/api/bookings/rebook', auth: 'bearer-token' },
      { method: 'POST', path: '/api/bookings/refund', auth: 'bearer-token' },
      { method: 'POST', path: '/api/support/chat', auth: 'optional-bearer-token' },
      { method: 'POST', path: '/api/agents/test', auth: 'public' },
      { method: 'POST', path: '/api/demo/reset', auth: 'public' },
    ],
    agents: [
      {
        id: 'airline_assistant',
        title: 'Airline Assistant',
        role: 'Front-Door Orchestrator',
        description:
          'Primary passenger coordinator. Routes requests to specialist agents in parallel, rejects untrusted browser snapshots, and gates booking operations on server-verified PNR + surname or Bearer token.',
        connectedTo: ['flight_info_agent', 'booking_agent', 'airline_policy_agent'],
        dataScope: 'Multi-agent routing, verification gating, and receipt synthesis',
        tools: [
          {
            name: 'flight_info_agent',
            type: 'agent_delegate',
            description: 'Specialist for live flight status, schedules, gates, seats, and replacement flights.',
            parameters: {
              type: 'object',
              properties: { inquiry: { type: 'string' } },
              required: ['inquiry'],
            },
          },
          {
            name: 'booking_agent',
            type: 'agent_delegate',
            description: 'Manages strictly verified booking retrieval, atomic rebooking transactions, and refund transactions with receipts.',
            parameters: {
              type: 'object',
              properties: { inquiry: { type: 'string' } },
              required: ['inquiry'],
            },
          },
          {
            name: 'airline_policy_agent',
            type: 'agent_delegate',
            description: 'Expert on baggage allowances, 24-hour refunds, delay meal vouchers, and overnight hotel care.',
            parameters: {
              type: 'object',
              properties: { inquiry: { type: 'string' } },
              required: ['inquiry'],
            },
          },
        ],
      },
      {
        id: 'flight_info_agent',
        title: 'Flight Info Agent',
        role: 'Authoritative Schedule Specialist',
        description:
          'Queries Cloud Firestore directly via the Firebase Admin SDK for live flight status, gates, seat counts, and priority-ranked replacement flights.',
        connectedTo: [],
        dataScope: 'Server-side Admin SDK: flights & alternative_flights',
        tools: [
          {
            name: 'lookup_flight',
            type: 'function',
            description: 'Look up authoritative status, schedule, gate, terminal, disruption reason, and available seats for a flight number.',
            parameters: {
              type: 'object',
              properties: { flight_number: { type: 'string' } },
              required: ['flight_number'],
            },
          },
          {
            name: 'search_flights',
            type: 'function',
            description: 'Search flights from Cloud Firestore by origin city/code, destination city/code, or status.',
            parameters: {
              type: 'object',
              properties: {
                origin: { type: 'string' },
                destination: { type: 'string' },
                status: { type: 'string' },
              },
            },
          },
          {
            name: 'get_alternative_flights',
            type: 'function',
            description: 'Find priority-ranked replacement flights from Firestore for a cancelled or delayed flight.',
            parameters: {
              type: 'object',
              properties: { flight_number: { type: 'string' } },
              required: ['flight_number'],
            },
          },
        ],
      },
      {
        id: 'booking_agent',
        title: 'Booking Agent',
        role: 'Verified Transactions Specialist',
        description:
          'Requires server-verified PNR + matching surname (or valid Bearer token) before reading bookings/passengers. Executes rebookings and refunds inside atomic Firestore transactions and returns committed TXN receipts.',
        connectedTo: [],
        dataScope: 'Server-side Admin SDK: bookings, passengers (masked), & transactions',
        tools: [
          {
            name: 'lookup_booking',
            type: 'function',
            description: 'Verify and retrieve a booking from Firestore using booking_reference (PNR) and matching last_name (or an active verified server token).',
            parameters: {
              type: 'object',
              properties: {
                booking_reference: { type: 'string' },
                last_name: { type: 'string' },
              },
              required: ['booking_reference'],
            },
          },
          {
            name: 'rebook_booking',
            type: 'function',
            description: 'Execute an atomic Firestore rebooking transaction and return a committed TXN receipt.',
            parameters: {
              type: 'object',
              properties: {
                booking_reference: { type: 'string' },
                last_name: { type: 'string' },
                new_flight_number: { type: 'string' },
              },
              required: ['booking_reference', 'new_flight_number'],
            },
          },
          {
            name: 'request_refund',
            type: 'function',
            description: 'Execute an atomic Firestore refund transaction and return a committed TXN receipt.',
            parameters: {
              type: 'object',
              properties: {
                booking_reference: { type: 'string' },
                last_name: { type: 'string' },
                reason: { type: 'string' },
              },
              required: ['booking_reference'],
            },
          },
        ],
      },
      {
        id: 'airline_policy_agent',
        title: 'Airline Policy Agent',
        role: 'Official Policies Specialist',
        description:
          'Reads authoritative SkyBridge cancellation, delay, rebooking, refund, and baggage policies directly from Cloud Firestore via the Admin SDK.',
        connectedTo: [],
        dataScope: 'Server-side Admin SDK: airline_policies',
        tools: [
          {
            name: 'get_travel_policy',
            type: 'function',
            description: 'Retrieve official SkyBridge Airlines policies from Firestore for cancellation, delays, rebooking, refunds, or baggage.',
            parameters: {
              type: 'object',
              properties: { topic: { type: 'string' } },
              required: ['topic'],
            },
          },
        ],
      },
    ],
  };

  const outPath = path.join(ROOT, 'public', 'agent-manifest.json');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(
    `Generated ${path.relative(ROOT, outPath)} (${manifest.agents.length} agents, ${manifest.database.collections.length} collections, ${manifest.endpoints.length} endpoints)`
  );
}

main();
