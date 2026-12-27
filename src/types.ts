export type FlightStatusType = 'On Time' | 'Boarding' | 'Delayed' | 'Cancelled';

export type BookingStatusType =
  | 'Confirmed'
  | 'Disruption Affected'
  | 'Rebooked'
  | 'Refund Requested';

export interface AirportInfo {
  code: string;
  city: string;
  country: string;
  name: string;
  terminal: string;
  role: 'Primary Hub' | 'Focus City' | 'Destination';
}

export interface CompanyInfo {
  name: string;
  iata: string;
  founded: number;
  headquarters: string;
  tagline: string;
  about: string;
  fleetSummary: string;
  contact: {
    phone: string;
    emergencyLine: string;
    email: string;
    hours: string;
    address: string;
  };
  airports: AirportInfo[];
}

export interface Flight {
  flightNumber: string;
  origin: string;
  originCode: string;
  destination: string;
  destinationCode: string;
  date: string;
  departure: string;
  arrival: string;
  estimatedDeparture?: string;
  estimatedArrival?: string;
  delayMinutes?: number;
  duration: string;
  status: FlightStatusType;
  statusReason?: string;
  aircraft: string;
  terminal: string;
  gate?: string;
  alternativeFlight?: string;
  alternativeFlightNumbers?: string[];
  seatsAvailable: number;
  cabinClasses: string[];
  distanceKm: number;
}

export interface Passenger {
  passengerId: string;
  fullName: string;
  lastNameNormalized: string;
  email: string;
  phone: string;
  loyaltyTier: string;
  preferredLanguage: string;
  homeAirport: string;
}

export interface AlternativeFlightRecord {
  altId: string;
  originalFlightNumber: string;
  replacementFlightNumber: string;
  priority: number;
  isSameAirport: boolean;
  fareWaiverNote: string;
  reason: string;
}

export interface BookingHistoryEvent {
  timestamp: string;
  title: string;
  detail: string;
  actor: 'System' | 'Passenger' | 'AI Support Agent';
}

export interface Booking {
  reference: string;
  passengerId?: string;
  passengerName: string;
  lastNameNormalized?: string;
  flightNumber: string;
  originalFlightNumber?: string;
  travelDate: string;
  status: BookingStatusType;
  cabin: 'Economy Standard' | 'Economy Flex' | 'Business';
  seat: string;
  baggage: string;
  email: string;
  phone: string;
  ticketPriceEur: number;
  loyaltyTier?: string;
  history: BookingHistoryEvent[];
}

export type PolicyTopic =
  | 'cancellation'
  | 'delays'
  | 'rebooking'
  | 'refunds'
  | 'baggage';

export interface PolicyRule {
  label: string;
  detail: string;
  threshold?: string;
}

export interface TravelPolicy {
  id: PolicyTopic;
  title: string;
  summary: string;
  lastUpdated: string;
  highlights: PolicyRule[];
  fullText: string[];
  eligibilityTable?: {
    columns: string[];
    rows: string[][];
  };
}

export interface AgentAction {
  id: string;
  agent: 'airline_assistant' | 'flight_info_agent' | 'booking_agent' | 'airline_policy_agent';
  toolName: string;
  summary: string;
  detail: string;
  mutated?: boolean;
  bookingReference?: string;
  flightNumber?: string;
}

export interface AgentNodeSpec {
  id: 'airline_assistant' | 'flight_info_agent' | 'booking_agent' | 'airline_policy_agent';
  title: string;
  role: string;
  description: string;
  connectedTo: string[];
  tools: string[];
  dataScope: string;
}

export interface AgentNetworkSpec {
  name: string;
  sourceFile: string;
  entryAgent: string;
  agents: AgentNodeSpec[];
  sampleQueries: string[];
}

export interface StateMutation {
  type: 'rebook' | 'refund';
  bookingReference: string;
  booking: Booking;
  updatedFlights: Flight[];
}

export interface AgentTestCheckResult {
  id: string;
  name: string;
  targetAgent: string;
  status: 'idle' | 'running' | 'passed' | 'failed';
  durationMs: number;
  agentsUsed: string[];
  detail: string;
  responsePreview: string;
  error?: string;
}

export interface AgentTestRun {
  runId: string;
  createdAt: string;
  totalChecks: number;
  passedChecks: number;
  failedChecks: number;
  durationMs: number;
  summary: string;
  checks: AgentTestCheckResult[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  actions?: AgentAction[];
  agentsUsed?: string[];
  error?: boolean;
}

export type PageRoute =
  | 'home'
  | 'status'
  | 'booking'
  | 'alternatives'
  | 'policies'
  | 'support';
