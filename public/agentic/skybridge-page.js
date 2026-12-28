// Shared SkyBridge Airlines page API wrapper for the Agentic Web companion bundle.
// Keeps the booking verification Bearer token strictly in memory (never exposed to the LLM
// or written to localStorage/sessionStorage).

function normalizePnr(value) {
  return String(value || "").trim().toUpperCase().replace(/[^A-Z0-9-]/g, "");
}

function normalizeFlight(value) {
  return String(value || "").trim().toUpperCase();
}

function apiUrl(base, path) {
  return new URL(path, base.endsWith("/") ? base : `${base}/`).href;
}

class SkyBridgePage {
  constructor() {
    this.apiBase = typeof window !== "undefined" ? window.location.origin : "http://localhost:8080";
    this.token = null;
    this.verifiedBooking = null;
    this.verifiedPassenger = null;
    this.verifiedFlight = null;
    this.verifiedTransactions = [];
    this.flightsCache = [];
    this.alternativesCache = [];
  }

  setApiBase(url) {
    this.apiBase = String(url || "").trim() || "http://localhost:8080";
  }

  resetState() {
    this.token = null;
    this.verifiedBooking = null;
    this.verifiedPassenger = null;
    this.verifiedFlight = null;
    this.verifiedTransactions = [];
    this.flightsCache = [];
    this.alternativesCache = [];
  }

  async getFlights(args = {}) {
    const response = await fetch(apiUrl(this.apiBase, "/api/flights"));
    if (!response.ok) {
      return { ok: false, reason: `Could not read flight schedule (HTTP ${response.status}).` };
    }
    const payload = await response.json();
    const all = Array.isArray(payload.flights) ? payload.flights : [];
    this.flightsCache = all;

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

    return {
      ok: true,
      count: flights.length,
      flights,
    };
  }

  async getAlternativeFlights(args = {}) {
    const [altRes, flightsRes] = await Promise.all([
      fetch(apiUrl(this.apiBase, "/api/alternative-flights")),
      this.flightsCache.length > 0
        ? Promise.resolve(null)
        : fetch(apiUrl(this.apiBase, "/api/flights")),
    ]);

    if (!altRes.ok) {
      return { ok: false, reason: `Could not read alternative flights (HTTP ${altRes.status}).` };
    }
    const altPayload = await altRes.json();
    const allAlts = Array.isArray(altPayload.alternativeFlights) ? altPayload.alternativeFlights : [];
    this.alternativesCache = allAlts;

    if (flightsRes && flightsRes.ok) {
      const flightPayload = await flightsRes.json();
      if (Array.isArray(flightPayload.flights)) {
        this.flightsCache = flightPayload.flights;
      }
    }

    const filterNum = normalizeFlight(args.flightNumber);
    const records = filterNum
      ? allAlts.filter((a) => normalizeFlight(a.originalFlightNumber) === filterNum)
      : allAlts;

    const alternatives = records
      .slice()
      .sort((a, b) => Number(a.priority || 0) - Number(b.priority || 0))
      .map((rec) => {
        const target = this.flightsCache.find(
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

  async getPolicies(args = {}) {
    const response = await fetch(apiUrl(this.apiBase, "/api/policies"));
    if (!response.ok) {
      return { ok: false, reason: `Could not read airline policies (HTTP ${response.status}).` };
    }
    const payload = await response.json();
    const all = Array.isArray(payload.policies) ? payload.policies : [];
    const topic = String(args.topic || "").trim().toLowerCase();
    const policies = topic
      ? all.filter((p) => String(p.id || "").toLowerCase() === topic || String(p.title || "").toLowerCase().includes(topic))
      : all;

    return {
      ok: true,
      count: policies.length,
      policies,
    };
  }

  async getCompanyInfo() {
    const response = await fetch(apiUrl(this.apiBase, "/api/company"));
    if (!response.ok) {
      return { ok: false, reason: `Could not read company information (HTTP ${response.status}).` };
    }
    const info = await response.json();
    return {
      ok: true,
      company: info,
    };
  }

  async verifyBooking(args = {}) {
    const reference = normalizePnr(args.reference);
    const lastName = String(args.lastName || "").trim();
    if (!reference || !lastName) {
      return {
        ok: false,
        reason: "Both booking reference (PNR) and passenger last name are required.",
      };
    }

    const response = await fetch(apiUrl(this.apiBase, "/api/bookings/verify"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reference, lastName }),
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        ok: false,
        reason: payload.error || `Booking verification failed (HTTP ${response.status}).`,
      };
    }

    // Store the verification token only in memory; never return it to the LLM.
    this.token = typeof payload.token === "string" ? payload.token : null;
    this.verifiedBooking = payload.booking || null;
    this.verifiedPassenger = payload.passenger || null;
    this.verifiedFlight = payload.flight || null;
    this.verifiedTransactions = Array.isArray(payload.transactions) ? payload.transactions : [];

    return {
      ok: true,
      booking: this.verifiedBooking,
      passenger: this.verifiedPassenger,
      flight: this.verifiedFlight,
      transactions: this.verifiedTransactions,
    };
  }

  checkRebook(args = {}) {
    const reference = normalizePnr(args.reference);
    const newFlightNumber = normalizeFlight(args.newFlightNumber);

    if (!this.token || !this.verifiedBooking) {
      return {
        ok: false,
        reason: "Verify a booking first with website_verify_booking using the PNR and passenger last name.",
      };
    }
    if (!reference || normalizePnr(this.verifiedBooking.reference) !== reference) {
      return {
        ok: false,
        reason: `Active verified booking is ${this.verifiedBooking.reference}. Verify ${reference || "the requested PNR"} before rebooking.`,
      };
    }
    if (this.verifiedBooking.status === "Refund Requested") {
      return {
        ok: false,
        reason: `Booking ${this.verifiedBooking.reference} already has a refund requested and cannot be rebooked.`,
      };
    }
    if (!/^[A-Z]{2}[0-9]{2,4}$/.test(newFlightNumber)) {
      return {
        ok: false,
        reason: `Invalid target flight number: ${args.newFlightNumber || ""}.`,
      };
    }
    if (normalizeFlight(this.verifiedBooking.flightNumber) === newFlightNumber) {
      return {
        ok: false,
        reason: `Booking ${this.verifiedBooking.reference} is already booked on ${newFlightNumber}.`,
      };
    }

    const target = this.flightsCache.find(
      (f) => normalizeFlight(f.flightNumber) === newFlightNumber
    );
    if (target) {
      if (target.status === "Cancelled" || Number(target.seatsAvailable) <= 0) {
        return {
          ok: false,
          reason: `Flight ${target.flightNumber} has no available seats for rebooking.`,
        };
      }
    }

    return {
      ok: true,
      reference: this.verifiedBooking.reference,
      passengerName: this.verifiedBooking.passengerName,
      currentFlight: this.verifiedBooking.flightNumber,
      newFlightNumber,
      route: target ? `${target.originCode} → ${target.destinationCode}` : "Check flight schedule",
      departure: target ? `${target.date} ${target.departure}–${target.arrival}` : "Per selected flight",
      seatsAvailable: target ? String(target.seatsAvailable) : "Checked on submit",
      fareDifference: "€0 (disruption waiver)",
    };
  }

  async rebookBooking(args = {}) {
    const check = this.checkRebook(args);
    if (!check.ok) {
      return { ok: false, reason: check.reason };
    }

    const response = await fetch(apiUrl(this.apiBase, "/api/bookings/rebook"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.token}`,
      },
      body: JSON.stringify({
        reference: check.reference,
        newFlightNumber: check.newFlightNumber,
      }),
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        ok: false,
        reason: payload.error || `Rebooking failed (HTTP ${response.status}).`,
      };
    }

    if (payload.booking) this.verifiedBooking = payload.booking;
    if (payload.flight) this.verifiedFlight = payload.flight;
    if (Array.isArray(payload.flights)) this.flightsCache = payload.flights;
    if (Array.isArray(payload.transactions)) this.verifiedTransactions = payload.transactions;

    return {
      ok: true,
      receipt: payload.receipt,
      booking: payload.booking,
      flight: payload.flight,
    };
  }

  checkRefund(args = {}) {
    const reference = normalizePnr(args.reference);
    const reason = String(args.reason || "Disruption refund requested via assistant").trim();

    if (!this.token || !this.verifiedBooking) {
      return {
        ok: false,
        reason: "Verify a booking first with website_verify_booking using the PNR and passenger last name.",
      };
    }
    if (!reference || normalizePnr(this.verifiedBooking.reference) !== reference) {
      return {
        ok: false,
        reason: `Active verified booking is ${this.verifiedBooking.reference}. Verify ${reference || "the requested PNR"} before requesting a refund.`,
      };
    }
    if (this.verifiedBooking.status === "Refund Requested") {
      return {
        ok: false,
        reason: `A refund has already been requested for ${this.verifiedBooking.reference}.`,
      };
    }

    const flight =
      this.verifiedFlight &&
      normalizeFlight(this.verifiedFlight.flightNumber) === normalizeFlight(this.verifiedBooking.flightNumber)
        ? this.verifiedFlight
        : this.flightsCache.find(
            (f) => normalizeFlight(f.flightNumber) === normalizeFlight(this.verifiedBooking.flightNumber)
          );

    const eligible =
      flight?.status === "Cancelled" ||
      Number(flight?.delayMinutes || 0) >= 300 ||
      this.verifiedBooking.cabin !== "Economy Standard";

    if (!eligible) {
      return {
        ok: false,
        reason: "Full online refunds apply to cancelled flights, delays of 5+ hours, Economy Flex, or Business fares.",
      };
    }

    return {
      ok: true,
      reference: this.verifiedBooking.reference,
      passengerName: this.verifiedBooking.passengerName,
      flightNumber: this.verifiedBooking.flightNumber,
      cabin: this.verifiedBooking.cabin,
      refundAmount: `€${Number(this.verifiedBooking.ticketPriceEur || 0).toFixed(2)}`,
      reason,
    };
  }

  async requestRefund(args = {}) {
    const check = this.checkRefund(args);
    if (!check.ok) {
      return { ok: false, reason: check.reason };
    }

    const response = await fetch(apiUrl(this.apiBase, "/api/bookings/refund"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.token}`,
      },
      body: JSON.stringify({
        reference: check.reference,
        reason: check.reason,
      }),
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        ok: false,
        reason: payload.error || `Refund request failed (HTTP ${response.status}).`,
      };
    }

    if (payload.booking) this.verifiedBooking = payload.booking;
    if (payload.flight) this.verifiedFlight = payload.flight;
    if (Array.isArray(payload.flights)) this.flightsCache = payload.flights;
    if (Array.isArray(payload.transactions)) this.verifiedTransactions = payload.transactions;

    return {
      ok: true,
      receipt: payload.receipt,
      booking: payload.booking,
    };
  }
}

export class App {
  static page = new SkyBridgePage();
}
