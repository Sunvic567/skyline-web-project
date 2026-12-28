// Registers SkyBridge Airlines' website operations with the browser agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
import { App } from "./skybridge-page.js";

/**
 * Describes SkyBridge Airlines operations as local-only browser actions.
 *
 * Public reads also exist on the action bridge. Booking verification and atomic
 * rebooking/refund mutations stay strictly local-only.
 */
class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.getFlightsAction());
    actions.register(SiteActions.getAlternativeFlightsAction());
    actions.register(SiteActions.getPoliciesAction());
    actions.register(SiteActions.getCompanyInfoAction());
    actions.register(SiteActions.verifyBookingAction());
    actions.register(SiteActions.rebookBookingAction());
    actions.register(SiteActions.requestRefundAction());
  }

  static getFlightsAction() {
    return {
      name: "get_flights",
      description: "Read live SkyBridge Airlines flight schedules, statuses, gates, terminals, delay minutes, and available seats. Call it before answering about flight status or availability.",
      effect: "read",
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
      execute: SiteActions.getFlights,
    };
  }

  static getFlights(args) {
    return App.page.getFlights(args);
  }

  static getAlternativeFlightsAction() {
    return {
      name: "get_alternative_flights",
      description: "Read priority-ranked replacement flights for a delayed or cancelled SkyBridge Airlines flight. Call it before suggesting or confirming a rebooking.",
      effect: "read",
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
      execute: SiteActions.getAlternativeFlights,
    };
  }

  static getAlternativeFlights(args) {
    return App.page.getAlternativeFlights(args);
  }

  static getPoliciesAction() {
    return {
      name: "get_policies",
      description: "Read official SkyBridge Airlines policies for cancellation, delays, rebooking, refunds, and baggage. Call it before answering policy questions.",
      effect: "read",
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
      execute: SiteActions.getPolicies,
    };
  }

  static getPolicies(args) {
    return App.page.getPolicies(args);
  }

  static getCompanyInfoAction() {
    return {
      name: "get_company_info",
      description: "Read SkyBridge Airlines support phone numbers, email, office hours, headquarters, and hub airports. Call it when the visitor needs direct support or asks for something this assistant cannot do.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {},
      },
      execute: SiteActions.getCompanyInfo,
    };
  }

  static getCompanyInfo() {
    return App.page.getCompanyInfo();
  }

  static verifyBookingAction() {
    return {
      name: "verify_booking",
      description: "Verify a passenger booking using the PNR reference and matching last name. Returns masked booking, passenger, flight, and transaction records while keeping the session token inside the page. Call it before reading a booking, rebooking, or requesting a refund.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["reference", "lastName"],
        properties: {
          reference: {
            type: "string",
            minLength: 3,
            maxLength: 16,
            description: "Booking reference (PNR), such as ABC123 or SB-8K4M2.",
          },
          lastName: {
            type: "string",
            minLength: 1,
            maxLength: 80,
            description: "Passenger last name matching the reservation.",
          },
        },
      },
      execute: SiteActions.verifyBooking,
    };
  }

  static verifyBooking(args) {
    return App.page.verifyBooking(args);
  }

  static rebookBookingAction() {
    return {
      name: "rebook_booking",
      description: "Rebook the verified booking onto a replacement flight with available seats. In the turn you call it, first verify the booking with website_verify_booking and read replacement options with website_get_alternative_flights or website_get_flights. The browser asks the visitor to confirm before anything changes. Returns a committed TXN receipt or ok false with a reason.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["reference", "newFlightNumber"],
        properties: {
          reference: {
            type: "string",
            minLength: 3,
            maxLength: 16,
            description: "The verified booking reference (PNR).",
          },
          newFlightNumber: {
            type: "string",
            minLength: 4,
            maxLength: 8,
            description: "Target replacement flight number from website_get_alternative_flights or website_get_flights.",
          },
        },
      },
      execute: SiteActions.rebookBooking,
    };
  }

  static rebookBooking(args) {
    return App.page.rebookBooking(args);
  }

  static requestRefundAction() {
    return {
      name: "request_refund",
      description: "Submit a full refund request for the verified booking if eligible under SkyBridge Airlines rules. In the turn you call it, first verify the booking with website_verify_booking. The browser asks the visitor to confirm before anything changes. Returns a committed TXN receipt or ok false with a reason.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["reference"],
        properties: {
          reference: {
            type: "string",
            minLength: 3,
            maxLength: 16,
            description: "The verified booking reference (PNR).",
          },
          reason: {
            type: "string",
            minLength: 1,
            maxLength: 240,
            description: "Optional short reason for the refund request.",
          },
        },
      },
      execute: SiteActions.requestRefund,
    };
  }

  static requestRefund(args) {
    return App.page.requestRefund(args);
  }
}

export const registerActions = SiteActions.registerActions;
