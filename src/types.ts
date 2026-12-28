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

export interface SafePassengerProfile {
  passengerId: string;
  fullName: string;
  loyaltyTier: string;
  preferredLanguage: string;
  homeAirport: string;
  emailMasked: string;
  phoneMasked: string;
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

export interface SafeBookingView {
  reference: string;
  passengerId?: string;
  passengerName: string;
  flightNumber: string;
  originalFlightNumber?: string;
  travelDate: string;
  status: BookingStatusType;
  cabin: 'Economy Standard' | 'Economy Flex' | 'Business';
  seat: string;
  baggage: string;
  emailMasked: string;
  phoneMasked: string;
  ticketPriceEur: number;
  loyaltyTier?: string;
  history: BookingHistoryEvent[];
}

export interface TransactionReceipt {
  transactionId: string;
  type: 'rebook' | 'refund';
  bookingReference: string;
  previousFlightNumber?: string;
  newFlightNumber?: string;
  seat?: string;
  amountEur?: number;
  fareDifferenceEur: number;
  status: 'committed';
  actor: 'Passenger' | 'AI Support Agent';
  reason?: string;
  createdAt: string;
}

export interface VerifiedBookingSession {
  token: string;
  expiresAt: string;
  booking: SafeBookingView;
  passenger?: SafePassengerProfile;
  flight?: Flight;
  transactions: TransactionReceipt[];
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
  transactionId?: string;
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

export interface PendingTransactionConfirmation {
  confirmationId: string;
  type: 'rebook' | 'refund';
  bookingReference: string;
  passengerName: string;
  previousFlightNumber: string;
  newFlightNumber?: string;
  route?: string;
  schedule?: string;
  seatsAvailable?: number;
  amountEur?: number;
  fareDifferenceEur: number;
  reason?: string;
  expiresAt: string;
  status: 'pending' | 'confirmed' | 'declined' | 'expired';
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  actions?: AgentAction[];
  agentsUsed?: string[];
  receipts?: TransactionReceipt[];
  pendingConfirmations?: PendingTransactionConfirmation[];
  error?: boolean;
}

export type PageRoute =
  | 'home'
  | 'status'
  | 'booking'
  | 'alternatives'
  | 'policies'
  | 'support';
