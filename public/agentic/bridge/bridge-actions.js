// Public, read-only actions shared through SkyBridge Airlines' action bridge.
// Booking verification, passenger records, rebooking, and refunds are intentionally excluded
// from the bridge and stay strictly local-only in site-actions.js.
const API_ROOT = new URL("../", import.meta.url);

function normalizeFlight(value) {
  return String(value || "").trim().toUpperCase();
}

function apiUrl(path) {
  return new URL(path.replace(/^\//, ""), API_ROOT.origin + "/").href;
}

class BridgeActions {
  // Public zero-PII catalog/reference reads confirmed open to calling partner origins.
  static EVERY_SITE = ["*"];

  static registerActions(actions) {
    actions.register(BridgeActions.getFlightsAction());
    actions.register(BridgeActions.getAlternativeFlightsAction());
    actions.register(BridgeActions.getPoliciesAction());
    actions.register(BridgeActions.getCompanyInfoAction());
  }

  static getFlightsAction() {
    return {
      name: "get_flights",
      description: "Read live public SkyBridge Airlines flight schedules, statuses, gates, terminals, delay minutes, and available seats. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          flightNumber: {
            type: "string",
            description: "Optional flight number such as SB101, SB202, or SB204.",
          },
          origin: {
            type: "string",
            description: "Optional origin city or IATA code.",
          },
          destination: {
            type: "string",
            description: "Optional destination city or IATA code.",
          },
          status: {
            type: "string",
            enum: ["On Time", "Boarding", "Delayed", "Cancelled"],
            description: "Optional flight status filter.",
          },
        },
      },
      execute: BridgeActions.getFlights,
    };
  }

  static async getFlights(args = {}) {
    const response = await fetch(apiUrl("/api/flights"));
    if (!response.ok) {
      return { ok: false, reason: `Could not read flight schedule (HTTP ${response.status}).` };
    }
    const payload = await response.json();
    const all = Array.isArray(payload.flights) ? payload.flights : [];
    const flightNumber = normalizeFlight(args.flightNumber);
    const origin = String(args.origin || "").trim().toLowerCase();
    const destination = String(args.destination || "").trim().toLowerCase();
    const status = String(args.status || "").trim().toLowerCase();

    const flights = all.filter((f) => {
      if (flightNumber && normalizeFlight(f.flightNumber) !== flightNumber) return false;
      if (origin && !String(f.origin || "").toLowerCase().includes(origin) && !String(f.originCode || "").toLowerCase().includes(origin)) return false;
      if (destination && !String(f.destination || "").toLowerCase().includes(destination) && !String(f.destinationCode || "").toLowerCase().includes(destination)) return false;
      if (status && status !== "all" && String(f.status || "").toLowerCase() !== status) return false;
      return true;
    });

    return { ok: true, count: flights.length, flights };
  }

  static getAlternativeFlightsAction() {
    return {
      name: "get_alternative_flights",
      description: "Read public priority-ranked replacement flights for a delayed or cancelled SkyBridge Airlines flight. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          flightNumber: {
            type: "string",
            description: "Optional disrupted flight number such as SB202 or SB204.",
          },
        },
      },
      execute: BridgeActions.getAlternativeFlights,
    };
  }

  static async getAlternativeFlights(args = {}) {
    const [altRes, flightsRes] = await Promise.all([
      fetch(apiUrl("/api/alternative-flights")),
      fetch(apiUrl("/api/flights")),
    ]);
    if (!altRes.ok) {
      return { ok: false, reason: `Could not read alternative flights (HTTP ${altRes.status}).` };
    }
    const altPayload = await altRes.json();
    const flightsPayload = flightsRes.ok ? await flightsRes.json() : { flights: [] };
    const allAlts = Array.isArray(altPayload.alternativeFlights) ? altPayload.alternativeFlights : [];
    const allFlights = Array.isArray(flightsPayload.flights) ? flightsPayload.flights : [];
    const filterNum = normalizeFlight(args.flightNumber);
    const records = filterNum
      ? allAlts.filter((a) => normalizeFlight(a.originalFlightNumber) === filterNum)
      : allAlts;

    const alternatives = records
      .slice()
      .sort((a, b) => Number(a.priority || 0) - Number(b.priority || 0))
      .map((rec) => {
        const target = allFlights.find(
          (f) => normalizeFlight(f.flightNumber) === normalizeFlight(rec.replacementFlightNumber)
        );
        return target ? { ...target, ...rec } : rec;
      });

    return {
      ok: true,
      originalFlight: filterNum || "all",
      count: alternatives.length,
      alternatives,
    };
  }

  static getPoliciesAction() {
    return {
      name: "get_policies",
      description: "Read official public SkyBridge Airlines policies for cancellation, delays, rebooking, refunds, and baggage. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          topic: {
            type: "string",
            enum: ["cancellation", "delays", "rebooking", "refunds", "baggage"],
            description: "Optional policy topic filter.",
          },
        },
      },
      execute: BridgeActions.getPolicies,
    };
  }

  static async getPolicies(args = {}) {
    const response = await fetch(apiUrl("/api/policies"));
    if (!response.ok) {
      return { ok: false, reason: `Could not read airline policies (HTTP ${response.status}).` };
    }
    const payload = await response.json();
    const all = Array.isArray(payload.policies) ? payload.policies : [];
    const topic = String(args.topic || "").trim().toLowerCase();
    const policies = topic
      ? all.filter((p) => String(p.id || "").toLowerCase() === topic || String(p.title || "").toLowerCase().includes(topic))
      : all;

    return { ok: true, count: policies.length, policies };
  }

  static getCompanyInfoAction() {
    return {
      name: "get_company_info",
      description: "Read public SkyBridge Airlines support phone numbers, email, office hours, headquarters, and hub airports. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {},
      },
      execute: BridgeActions.getCompanyInfo,
    };
  }

  static async getCompanyInfo() {
    const response = await fetch(apiUrl("/api/company"));
    if (!response.ok) {
      return { ok: false, reason: `Could not read company information (HTTP ${response.status}).` };
    }
    return { ok: true, company: await response.json() };
  }
}

export const registerActions = BridgeActions.registerActions;
