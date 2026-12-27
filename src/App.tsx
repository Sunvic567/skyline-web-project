import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AgentNetworkSpec,
  AgentTestCheckResult,
  AgentTestRun,
  AlternativeFlightRecord,
  Booking,
  ChatMessage,
  CompanyInfo,
  Flight,
  PageRoute,
  Passenger,
  PolicyTopic,
  StateMutation,
  TravelPolicy,
} from './types.ts';
import {
  checkFirestoreRoundTrip,
  loadCloudState,
  normalizeLastName,
  persistRebookOrRefund,
  saveAgentTestRun,
  seedCloudState,
} from './lib/firestoreStore.ts';
import { SiteHeader } from './components/SiteHeader.tsx';
import { SiteFooter } from './components/SiteFooter.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { FlightStatusPage } from './pages/FlightStatusPage.tsx';
import { ManageBookingPage } from './pages/ManageBookingPage.tsx';
import { AlternativeFlightsPage } from './pages/AlternativeFlightsPage.tsx';
import { PoliciesPage } from './pages/PoliciesPage.tsx';
import { SupportAgentPage } from './pages/SupportAgentPage.tsx';

function formatClock(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function nowCet(): string {
  const d = new Date();
  const hh = String(d.getUTCHours() + 1).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `2026-12-26 ${hh}:${mm} CET`;
}

function createInitialGreeting(): ChatMessage {
  return {
    id: 'msg-welcome',
    role: 'assistant',
    timestamp: formatClock(),
    content:
      'Welcome to **SkyBridge Airlines**. I coordinate our Flight Info, Booking, and Policy specialists — backed by Cloud Firestore.\n\nTry asking about **SB101**, **SB202**, Economy baggage limits, or verify your trip by providing **both** your PNR and last name (for example, **ABC123** and **Smith**). Use the **Verify Agents** tab above to run live tests against all four agents.',
  };
}

function getOrCreateSessionId(): string {
  const key = 'skybridge_support_session_id';
  try {
    const existing = window.localStorage.getItem(key);
    if (existing) return existing;
    const generated = `sb-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    window.localStorage.setItem(key, generated);
    return generated;
  } catch {
    return 'default-session';
  }
}

export default function App() {
  const [route, setRoute] = useState<PageRoute>('home');
  const [company, setCompany] = useState<CompanyInfo | null>(null);
  const [agentNetwork, setAgentNetwork] = useState<AgentNetworkSpec | null>(null);
  const [flights, setFlights] = useState<Flight[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [passengers, setPassengers] = useState<Passenger[]>([]);
  const [alternativeFlights, setAlternativeFlights] = useState<AlternativeFlightRecord[]>([]);
  const [policies, setPolicies] = useState<TravelPolicy[]>([]);
  const [testRuns, setTestRuns] = useState<AgentTestRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [resettingDemo, setResettingDemo] = useState(false);

  // Cross-page navigation context
  const [flightSearchSeed, setFlightSearchSeed] = useState('');
  const [bookingRefSeed, setBookingRefSeed] = useState('ABC123');
  const [altFlightSeed, setAltFlightSeed] = useState('SB204');
  const [altBookingSeed, setAltBookingSeed] = useState('');
  const [policyTopicSeed, setPolicyTopicSeed] = useState<PolicyTopic>('cancellation');

  // Support agent state
  const sessionIdRef = useRef<string>('default-session');
  const [messages, setMessages] = useState<ChatMessage[]>(() => [createInitialGreeting()]);
  const [contextBookingRef, setContextBookingRef] = useState('');
  const [sendingMessage, setSendingMessage] = useState(false);

  const loadInitialData = useCallback(async () => {
    try {
      setLoadError('');
      const [companyRes, networkRes, seedRes] = await Promise.all([
        fetch('/api/company'),
        fetch('/api/agents/network'),
        fetch('/api/seed'),
      ]);
      if (!companyRes.ok || !networkRes.ok || !seedRes.ok) {
        throw new Error('Could not reach SkyBridge Airlines backend.');
      }
      const [companyData, networkData, seedData] = await Promise.all([
        companyRes.json(),
        networkRes.json(),
        seedRes.json(),
      ]);

      setCompany(companyData);
      setAgentNetwork(networkData);

      const seedFlights: Flight[] = seedData.flights ?? [];
      const seedBookings: Booking[] = (seedData.bookings ?? []).map((b: Booking) => ({
        ...b,
        lastNameNormalized: b.lastNameNormalized ?? normalizeLastName(b.passengerName),
      }));
      const seedPassengers: Passenger[] = seedData.passengers ?? [];
      const seedAlternativeFlights: AlternativeFlightRecord[] = seedData.alternativeFlights ?? [];
      const seedPolicies: TravelPolicy[] = seedData.policies ?? [];

      const cloud = await loadCloudState({
        flights: seedFlights,
        bookings: seedBookings,
        passengers: seedPassengers,
        alternativeFlights: seedAlternativeFlights,
        policies: seedPolicies,
      });
      setFlights(cloud.flights);
      setBookings(cloud.bookings);
      setPassengers(cloud.passengers);
      setAlternativeFlights(cloud.alternativeFlights);
      setPolicies(cloud.policies);
      setTestRuns(cloud.testRuns);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load cloud database state.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    sessionIdRef.current = getOrCreateSessionId();
    void loadInitialData();
  }, [loadInitialData]);

  const navigate = useCallback((nextRoute: PageRoute) => {
    setRoute(nextRoute);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleSearchFlight = (query: string) => {
    setFlightSearchSeed(query);
    navigate('status');
  };

  const handleLookupBooking = (reference: string) => {
    setBookingRefSeed(reference);
    setContextBookingRef(reference.toUpperCase());
    navigate('booking');
  };

  const handleInspectAlternatives = (flightNumber: string, bookingRef?: string) => {
    setAltFlightSeed(flightNumber);
    setAltBookingSeed(bookingRef ?? '');
    if (bookingRef) setContextBookingRef(bookingRef);
    navigate('alternatives');
  };

  const handleOpenPolicy = (topic: PolicyTopic) => {
    setPolicyTopicSeed(topic);
    navigate('policies');
  };

  const handleRebook = async (
    reference: string,
    newFlightNumber: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const booking = bookings.find(
      (b) => b.reference.toUpperCase() === reference.trim().toUpperCase()
    );
    if (!booking) return { ok: false, error: `Booking ${reference} not found.` };
    const targetFlight = flights.find(
      (f) => f.flightNumber.toUpperCase() === newFlightNumber.trim().toUpperCase()
    );
    if (!targetFlight) return { ok: false, error: `Flight ${newFlightNumber} not found.` };
    if (targetFlight.status === 'Cancelled' || targetFlight.seatsAvailable <= 0) {
      return { ok: false, error: `Flight ${targetFlight.flightNumber} has no available seats.` };
    }
    if (booking.flightNumber === targetFlight.flightNumber) {
      return { ok: false, error: `${booking.reference} is already booked on ${targetFlight.flightNumber}.` };
    }

    const previousFlight = flights.find((f) => f.flightNumber === booking.flightNumber);
    const updatedFlights: Flight[] = [];
    if (previousFlight && previousFlight.status !== 'Cancelled') {
      updatedFlights.push({
        ...previousFlight,
        seatsAvailable: previousFlight.seatsAvailable + 1,
      });
    }
    updatedFlights.push({
      ...targetFlight,
      seatsAvailable: Math.max(0, targetFlight.seatsAvailable - 1),
    });

    const updatedBooking: Booking = {
      ...booking,
      originalFlightNumber: booking.originalFlightNumber ?? booking.flightNumber,
      flightNumber: targetFlight.flightNumber,
      status: 'Rebooked',
      seat:
        targetFlight.cabinClasses.includes('Business') && booking.cabin === 'Business'
          ? '3A'
          : '14C',
      history: [
        {
          timestamp: nowCet(),
          title: `Rebooked onto ${targetFlight.flightNumber}`,
          detail: `Moved from ${booking.flightNumber} to ${targetFlight.flightNumber} (${targetFlight.originCode} → ${targetFlight.destinationCode}, ${targetFlight.departure}–${targetFlight.arrival}). Fare difference waived.`,
          actor: 'Passenger' as const,
        },
        ...booking.history,
      ].slice(0, 25),
    };

    try {
      await persistRebookOrRefund(updatedBooking, updatedFlights);
      setBookings((prev) =>
        prev.map((b) => (b.reference === updatedBooking.reference ? updatedBooking : b))
      );
      setFlights((prev) =>
        prev.map((f) => updatedFlights.find((uf) => uf.flightNumber === f.flightNumber) ?? f)
      );
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to save rebooking to Cloud Firestore.',
      };
    }
  };

  const handleRequestRefund = async (
    reference: string,
    reason: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const booking = bookings.find(
      (b) => b.reference.toUpperCase() === reference.trim().toUpperCase()
    );
    if (!booking) return { ok: false, error: `Booking ${reference} not found.` };
    if (booking.status === 'Refund Requested') {
      return { ok: false, error: 'A refund has already been requested for this reservation.' };
    }
    const flight = flights.find((f) => f.flightNumber === booking.flightNumber);
    const eligible =
      flight?.status === 'Cancelled' ||
      (flight?.delayMinutes ?? 0) >= 300 ||
      booking.cabin !== 'Economy Standard';
    if (!eligible) {
      return {
        ok: false,
        error:
          'Full online refunds apply to cancelled flights, delays of 5+ hours, Economy Flex, or Business fares.',
      };
    }

    const updatedFlights: Flight[] = [];
    if (flight && flight.status !== 'Cancelled') {
      updatedFlights.push({
        ...flight,
        seatsAvailable: flight.seatsAvailable + 1,
      });
    }

    const updatedBooking: Booking = {
      ...booking,
      status: 'Refund Requested',
      history: [
        {
          timestamp: nowCet(),
          title: 'Full refund requested',
          detail: `Refund of €${booking.ticketPriceEur} queued to original payment method (3–7 business days). Reason: ${reason}.`,
          actor: 'Passenger' as const,
        },
        ...booking.history,
      ].slice(0, 25),
    };

    try {
      await persistRebookOrRefund(updatedBooking, updatedFlights);
      setBookings((prev) =>
        prev.map((b) => (b.reference === updatedBooking.reference ? updatedBooking : b))
      );
      if (updatedFlights.length > 0) {
        setFlights((prev) =>
          prev.map((f) => updatedFlights.find((uf) => uf.flightNumber === f.flightNumber) ?? f)
        );
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to save refund request to Cloud Firestore.',
      };
    }
  };

  const applyServerMutations = async (mutations: StateMutation[]) => {
    for (const mut of mutations) {
      await persistRebookOrRefund(mut.booking, mut.updatedFlights);
    }
  };

  const sendAgentMessage = useCallback(
    async (text: string, overrideBookingRef?: string) => {
      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        content: text,
        timestamp: formatClock(),
      };
      setMessages((prev) => [...prev, userMsg]);
      setSendingMessage(true);

      const bookingRefToSend =
        overrideBookingRef !== undefined ? overrideBookingRef : contextBookingRef;

      try {
        const res = await fetch('/api/support/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: text,
            sessionId: sessionIdRef.current,
            contextBookingRef: bookingRefToSend,
            flightsSnapshot: flights,
            bookingsSnapshot: bookings,
            passengersSnapshot: passengers,
            alternativeFlightsSnapshot: alternativeFlights,
            policiesSnapshot: policies,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error ?? 'Unable to reach SkyBridge AI Assistant.');
        }

        if (Array.isArray(data.mutations) && data.mutations.length > 0) {
          await applyServerMutations(data.mutations);
          if (Array.isArray(data.flights)) setFlights(data.flights);
          if (Array.isArray(data.bookings)) setBookings(data.bookings);
        }

        const botMsg: ChatMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: data.reply,
          timestamp: formatClock(),
          actions: Array.isArray(data.actions) ? data.actions : [],
          agentsUsed: Array.isArray(data.agentsUsed) ? data.agentsUsed : ['airline_assistant'],
        };
        setMessages((prev) => [...prev, botMsg]);
      } catch (err) {
        const errMsg: ChatMessage = {
          id: `e-${Date.now()}`,
          role: 'assistant',
          content:
            err instanceof Error
              ? err.message
              : 'Sorry, I could not complete that request right now.',
          timestamp: formatClock(),
          error: true,
        };
        setMessages((prev) => [...prev, errMsg]);
      } finally {
        setSendingMessage(false);
      }
    },
    [contextBookingRef, flights, bookings, passengers, alternativeFlights, policies]
  );

  const handleAskAgent = (prompt: string, bookingRef?: string) => {
    if (bookingRef) setContextBookingRef(bookingRef);
    navigate('support');
    void sendAgentMessage(prompt, bookingRef);
  };

  const handleResetChat = async () => {
    await fetch('/api/support/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: sessionIdRef.current }),
    }).catch(() => {});
    setMessages([createInitialGreeting()]);
  };

  const handleResetDemo = async () => {
    setResettingDemo(true);
    try {
      const res = await fetch('/api/demo/reset', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        const resetFlights: Flight[] = data.flights ?? [];
        const resetBookings: Booking[] = (data.bookings ?? []).map((b: Booking) => ({
          ...b,
          lastNameNormalized: b.lastNameNormalized ?? normalizeLastName(b.passengerName),
        }));
        const resetPassengers: Passenger[] = data.passengers ?? [];
        const resetAlternatives: AlternativeFlightRecord[] = data.alternativeFlights ?? [];
        const resetPolicies: TravelPolicy[] = data.policies ?? [];

        await seedCloudState(
          {
            flights: resetFlights,
            bookings: resetBookings,
            passengers: resetPassengers,
            alternativeFlights: resetAlternatives,
            policies: resetPolicies,
          },
          { resetExisting: true }
        );
        setFlights(resetFlights);
        setBookings(resetBookings);
        setPassengers(resetPassengers);
        setAlternativeFlights(resetAlternatives);
        setPolicies(resetPolicies);
        setMessages([createInitialGreeting()]);
      }
    } finally {
      setResettingDemo(false);
    }
  };

  const handleRunAgentTest = async (testId: string): Promise<AgentTestCheckResult> => {
    const res = await fetch('/api/agents/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        testId,
        flightsSnapshot: flights,
        bookingsSnapshot: bookings,
        passengersSnapshot: passengers,
        alternativeFlightsSnapshot: alternativeFlights,
        policiesSnapshot: policies,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.result) {
      return {
        id: testId,
        name: testId,
        targetAgent: 'system',
        status: 'failed',
        durationMs: 0,
        agentsUsed: [],
        detail: data.error ?? 'Agent test endpoint failed.',
        responsePreview: '',
        error: data.error,
      };
    }
    return data.result as AgentTestCheckResult;
  };

  const handleSaveTestRun = async (run: AgentTestRun) => {
    await saveAgentTestRun(run);
    setTestRuns((prev) => [run, ...prev].slice(0, 6));
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0B1F3A]">
      <SiteHeader activeRoute={route} onNavigate={navigate} />

      <main className="flex-1">
        {loading ? (
          <div className="max-w-[1200px] mx-auto px-5 md:px-8 py-20 text-center space-y-2">
            <p className="font-display text-lg font-semibold text-[#0B1F3A]">
              Loading SkyBridge Airlines from Cloud Firestore…
            </p>
            <p className="text-sm text-[#64748B]">
              Syncing flights, bookings, passengers, alternative_flights, and airline_policies.
            </p>
          </div>
        ) : loadError ? (
          <div className="max-w-[600px] mx-auto px-5 py-20 text-center space-y-4">
            <p className="font-display text-xl font-bold text-[#0B1F3A]">
              Connection interrupted
            </p>
            <p className="text-sm text-[#475569]">{loadError}</p>
            <button
              type="button"
              onClick={loadInitialData}
              className="px-5 py-2.5 bg-[#0F52BA] text-white text-sm font-medium rounded-lg hover:bg-[#0B4399] transition-colors cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : route === 'home' ? (
          <HomePage
            company={company}
            flights={flights}
            onNavigate={navigate}
            onSearchFlight={handleSearchFlight}
            onLookupBooking={handleLookupBooking}
            onInspectAlternatives={(flightNumber) => handleInspectAlternatives(flightNumber)}
            onOpenPolicy={handleOpenPolicy}
            onAskAgent={handleAskAgent}
          />
        ) : route === 'status' ? (
          <FlightStatusPage
            flights={flights}
            initialSearch={flightSearchSeed}
            onInspectAlternatives={(flightNumber) => handleInspectAlternatives(flightNumber)}
            onAskAgent={(prompt) => handleAskAgent(prompt)}
          />
        ) : route === 'booking' ? (
          <ManageBookingPage
            bookings={bookings}
            flights={flights}
            initialReference={bookingRefSeed}
            onInspectAlternatives={handleInspectAlternatives}
            onRequestRefund={handleRequestRefund}
            onAskAgent={handleAskAgent}
          />
        ) : route === 'alternatives' ? (
          <AlternativeFlightsPage
            flights={flights}
            bookings={bookings}
            alternativeFlights={alternativeFlights}
            initialDisruptedFlight={altFlightSeed}
            initialBookingRef={altBookingSeed}
            onRebook={handleRebook}
            onAskAgent={handleAskAgent}
          />
        ) : route === 'policies' ? (
          <PoliciesPage
            policies={policies}
            initialTopic={policyTopicSeed}
            onAskAgent={(prompt) => handleAskAgent(prompt)}
          />
        ) : (
          <SupportAgentPage
            agentNetwork={agentNetwork}
            bookings={bookings}
            flights={flights}
            passengers={passengers}
            alternativeFlights={alternativeFlights}
            policies={policies}
            messages={messages}
            contextBookingRef={contextBookingRef}
            onChangeContextBookingRef={setContextBookingRef}
            onSendMessage={(text) => sendAgentMessage(text)}
            onResetChat={handleResetChat}
            sending={sendingMessage}
            onOpenBooking={handleLookupBooking}
            onOpenAlternatives={handleInspectAlternatives}
            testRuns={testRuns}
            onRunAgentTest={handleRunAgentTest}
            onSaveTestRun={handleSaveTestRun}
            onCheckFirestore={checkFirestoreRoundTrip}
          />
        )}
      </main>

      <SiteFooter
        company={company}
        onNavigate={navigate}
        onResetDemo={handleResetDemo}
        resetting={resettingDemo}
      />
    </div>
  );
}
