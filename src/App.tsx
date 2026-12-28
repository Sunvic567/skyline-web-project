import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AgentNetworkSpec,
  AgentTestCheckResult,
  AgentTestRun,
  AlternativeFlightRecord,
  ChatMessage,
  CompanyInfo,
  Flight,
  PageRoute,
  PolicyTopic,
  TransactionReceipt,
  TravelPolicy,
  VerifiedBookingSession,
} from './types.ts';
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

function createInitialGreeting(): ChatMessage {
  return {
    id: 'msg-welcome',
    role: 'assistant',
    timestamp: formatClock(),
    content:
      'Welcome to **SkyBridge Airlines**. I coordinate our Flight Info, Booking, and Policy specialists directly against authoritative Cloud Firestore records via our server.\n\nTry asking about **SB101**, **SB202**, Economy baggage limits, or verify your booking by sharing **both** your PNR and last name (for example, **ABC123** and **Smith**). Use the **Verify Agents** tab above to run live checks.',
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
  const [alternativeFlights, setAlternativeFlights] = useState<AlternativeFlightRecord[]>([]);
  const [policies, setPolicies] = useState<TravelPolicy[]>([]);
  const [testRuns, setTestRuns] = useState<AgentTestRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [confirmingActionId, setConfirmingActionId] = useState<string | null>(null);

  // Server-verified booking session stored strictly in React memory (never localStorage)
  const [verifiedSession, setVerifiedSession] = useState<VerifiedBookingSession | null>(null);

  // Cross-page navigation context
  const [flightSearchSeed, setFlightSearchSeed] = useState('');
  const [bookingRefSeed, setBookingRefSeed] = useState('');
  const [altFlightSeed, setAltFlightSeed] = useState('SB204');
  const [policyTopicSeed, setPolicyTopicSeed] = useState<PolicyTopic>('cancellation');

  // Support agent state
  const sessionIdRef = useRef<string>('default-session');
  const [messages, setMessages] = useState<ChatMessage[]>(() => [createInitialGreeting()]);
  const [sendingMessage, setSendingMessage] = useState(false);

  const loadInitialData = useCallback(async () => {
    try {
      setLoadError('');
      setLoading(true);
      const [companyRes, networkRes, flightsRes, altsRes, policiesRes, testRunsRes] =
        await Promise.all([
          fetch('/api/company'),
          fetch('/api/agents/network'),
          fetch('/api/flights'),
          fetch('/api/alternative-flights'),
          fetch('/api/policies'),
          fetch('/api/agents/test-runs'),
        ]);

      const checkError = async (res: Response) => {
        if (res.ok) return null;
        try {
          const payload = await res.json();
          return payload?.error ?? `Request failed (${res.status}).`;
        } catch {
          return `Request failed (${res.status}).`;
        }
      };

      const errors = (
        await Promise.all([
          checkError(companyRes),
          checkError(networkRes),
          checkError(flightsRes),
          checkError(altsRes),
          checkError(policiesRes),
        ])
      ).filter((e): e is string => Boolean(e));

      if (errors.length > 0) {
        throw new Error(errors[0]);
      }

      const [companyData, networkData, flightsData, altsData, policiesData] = await Promise.all([
        companyRes.json(),
        networkRes.json(),
        flightsRes.json(),
        altsRes.json(),
        policiesRes.json(),
      ]);

      setCompany(companyData);
      setAgentNetwork(networkData);
      setFlights(Array.isArray(flightsData.flights) ? flightsData.flights : []);
      setAlternativeFlights(
        Array.isArray(altsData.alternativeFlights) ? altsData.alternativeFlights : []
      );
      setPolicies(Array.isArray(policiesData.policies) ? policiesData.policies : []);

      if (testRunsRes.ok) {
        const testRunsData = await testRunsRes.json();
        setTestRuns(Array.isArray(testRunsData.testRuns) ? testRunsData.testRuns : []);
      }
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to reach SkyBridge Airlines server.'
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

  const handleLookupBooking = (reference?: string) => {
    if (reference) setBookingRefSeed(reference.toUpperCase());
    navigate('booking');
  };

  const handleInspectAlternatives = (flightNumber: string) => {
    setAltFlightSeed(flightNumber);
    navigate('alternatives');
  };

  const handleOpenPolicy = (topic: PolicyTopic) => {
    setPolicyTopicSeed(topic);
    navigate('policies');
  };

  const handleVerifyBooking = async (
    reference: string,
    lastName: string
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      const res = await fetch('/api/bookings/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reference, lastName }),
      });
      const data = await res.json();
      if (!res.ok) {
        return {
          ok: false,
          error: data.error ?? 'Could not verify booking details.',
        };
      }
      setVerifiedSession({
        token: data.token,
        expiresAt: data.expiresAt,
        booking: data.booking,
        passenger: data.passenger,
        flight: data.flight,
        transactions: Array.isArray(data.transactions) ? data.transactions : [],
      });
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Network error verifying reservation.',
      };
    }
  };

  const handleClearVerifiedSession = () => {
    setVerifiedSession(null);
  };

  const handleRebook = async (
    newFlightNumber: string
  ): Promise<{ ok: boolean; receipt?: TransactionReceipt; error?: string }> => {
    if (!verifiedSession) {
      return { ok: false, error: 'Verify your booking reference and surname first.' };
    }
    try {
      const res = await fetch('/api/bookings/rebook', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${verifiedSession.token}`,
        },
        body: JSON.stringify({
          reference: verifiedSession.booking.reference,
          newFlightNumber,
        }),
      });
      const data = await res.json();
      if (res.status === 401) {
        setVerifiedSession(null);
        return { ok: false, error: data.error ?? 'Verification expired. Please verify again.' };
      }
      if (!res.ok) {
        return { ok: false, error: data.error ?? 'Unable to complete rebooking.' };
      }
      if (Array.isArray(data.flights)) setFlights(data.flights);
      setVerifiedSession((prev) =>
        prev
          ? {
              ...prev,
              booking: data.booking ?? prev.booking,
              flight: data.flight ?? prev.flight,
              transactions: Array.isArray(data.transactions)
                ? data.transactions
                : data.receipt
                ? [data.receipt, ...prev.transactions]
                : prev.transactions,
            }
          : null
      );
      return { ok: true, receipt: data.receipt };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to reach rebooking service.',
      };
    }
  };

  const handleRequestRefund = async (
    reason: string
  ): Promise<{ ok: boolean; receipt?: TransactionReceipt; error?: string }> => {
    if (!verifiedSession) {
      return { ok: false, error: 'Verify your booking reference and surname first.' };
    }
    try {
      const res = await fetch('/api/bookings/refund', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${verifiedSession.token}`,
        },
        body: JSON.stringify({
          reference: verifiedSession.booking.reference,
          reason,
        }),
      });
      const data = await res.json();
      if (res.status === 401) {
        setVerifiedSession(null);
        return { ok: false, error: data.error ?? 'Verification expired. Please verify again.' };
      }
      if (!res.ok) {
        return { ok: false, error: data.error ?? 'Unable to submit refund request.' };
      }
      if (Array.isArray(data.flights)) setFlights(data.flights);
      setVerifiedSession((prev) =>
        prev
          ? {
              ...prev,
              booking: data.booking ?? prev.booking,
              flight: data.flight ?? prev.flight,
              transactions: Array.isArray(data.transactions)
                ? data.transactions
                : data.receipt
                ? [data.receipt, ...prev.transactions]
                : prev.transactions,
            }
          : null
      );
      return { ok: true, receipt: data.receipt };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to reach refund service.',
      };
    }
  };

  const sendAgentMessage = useCallback(
    async (text: string) => {
      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        content: text,
        timestamp: formatClock(),
      };
      setMessages((prev) => [...prev, userMsg]);
      setSendingMessage(true);

      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (verifiedSession?.token) {
          headers.Authorization = `Bearer ${verifiedSession.token}`;
        }

        const res = await fetch('/api/support/chat', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            message: text,
            sessionId: sessionIdRef.current,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error ?? 'Unable to reach SkyBridge AI Assistant.');
        }

        if (Array.isArray(data.flights)) {
          setFlights(data.flights);
        }
        if (data.booking && verifiedSession) {
          setVerifiedSession((prev) =>
            prev
              ? {
                  ...prev,
                  booking: data.booking,
                  flight: data.flight ?? prev.flight,
                  transactions: Array.isArray(data.transactions)
                    ? data.transactions
                    : prev.transactions,
                }
              : null
          );
        }

        const botMsg: ChatMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: data.reply,
          timestamp: formatClock(),
          actions: Array.isArray(data.actions) ? data.actions : [],
          agentsUsed: Array.isArray(data.agentsUsed) ? data.agentsUsed : ['airline_assistant'],
          receipts: Array.isArray(data.receipts) ? data.receipts : [],
          pendingConfirmations: Array.isArray(data.pendingConfirmations)
            ? data.pendingConfirmations
            : [],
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
    [verifiedSession]
  );

  const handleAskAgent = (prompt: string) => {
    navigate('support');
    void sendAgentMessage(prompt);
  };

  const handleResetChat = async () => {
    await fetch('/api/support/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: sessionIdRef.current }),
    }).catch(() => {});
    setMessages([createInitialGreeting()]);
  };

  const handleConfirmPendingAction = async (confirmationId: string) => {
    if (!verifiedSession?.token) return;
    setConfirmingActionId(confirmationId);
    try {
      const res = await fetch('/api/bookings/confirm-action', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${verifiedSession.token}`,
        },
        body: JSON.stringify({ confirmationId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data.error ?? 'Could not confirm the transaction.';
        setMessages((prev) => [
          ...prev.map((m) =>
            m.pendingConfirmations
              ? {
                  ...m,
                  pendingConfirmations: m.pendingConfirmations.map((c) =>
                    c.confirmationId === confirmationId && (res.status === 404 || res.status === 410)
                      ? { ...c, status: 'expired' as const }
                      : c
                  ),
                }
              : m
          ),
          {
            id: `e-${Date.now()}`,
            role: 'assistant',
            content: msg,
            timestamp: formatClock(),
            error: true,
          },
        ]);
        return;
      }

      if (Array.isArray(data.flights)) setFlights(data.flights);
      if (data.booking) {
        setVerifiedSession((prev) =>
          prev
            ? {
                ...prev,
                booking: data.booking,
                flight: data.flight ?? prev.flight,
                transactions: Array.isArray(data.transactions)
                  ? data.transactions
                  : prev.transactions,
              }
            : null
        );
      }

      setMessages((prev) => [
        ...prev.map((m) =>
          m.pendingConfirmations
            ? {
                ...m,
                pendingConfirmations: m.pendingConfirmations.map((c) =>
                  c.confirmationId === confirmationId ? { ...c, status: 'confirmed' as const } : c
                ),
              }
            : m
        ),
        {
          id: `c-${Date.now()}`,
          role: 'assistant',
          content: data.receipt
            ? `Confirmed and committed. Transaction receipt: **${data.receipt.transactionId}**.`
            : 'Transaction confirmed and committed.',
          timestamp: formatClock(),
          agentsUsed: ['booking_agent'],
          receipts: data.receipt ? [data.receipt] : [],
        },
      ]);
    } finally {
      setConfirmingActionId(null);
    }
  };

  const handleCancelPendingAction = async (confirmationId: string) => {
    if (verifiedSession?.token) {
      await fetch('/api/bookings/cancel-action', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${verifiedSession.token}`,
        },
        body: JSON.stringify({ confirmationId }),
      }).catch(() => {});
    }
    setMessages((prev) =>
      prev.map((m) =>
        m.pendingConfirmations
          ? {
              ...m,
              pendingConfirmations: m.pendingConfirmations.map((c) =>
                c.confirmationId === confirmationId ? { ...c, status: 'declined' as const } : c
              ),
            }
          : m
      )
    );
  };

  const handleRunAgentTest = async (testId: string): Promise<AgentTestCheckResult> => {
    try {
      const res = await fetch('/api/agents/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ testId }),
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
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error during test check.';
      return {
        id: testId,
        name: testId,
        targetAgent: 'system',
        status: 'failed',
        durationMs: 0,
        agentsUsed: [],
        detail: msg,
        responsePreview: '',
        error: msg,
      };
    }
  };

  const handleSaveTestRun = async (run: AgentTestRun) => {
    const res = await fetch('/api/agents/test-runs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ run }),
    });
    if (res.ok) {
      setTestRuns((prev) => [run, ...prev].slice(0, 6));
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0B1F3A]">
      <SiteHeader activeRoute={route} onNavigate={navigate} />

      <main className="flex-1">
        {loading ? (
          <div className="max-w-[1200px] mx-auto px-5 md:px-8 py-20 text-center space-y-2">
            <p className="font-display text-lg font-semibold text-[#0B1F3A]">
              Loading SkyBridge Airlines…
            </p>
            <p className="text-sm text-[#64748B]">
              Fetching authoritative schedules, replacement options, and travel policies.
            </p>
          </div>
        ) : loadError ? (
          <div className="max-w-[680px] mx-auto px-5 py-20 text-center space-y-4">
            <p className="font-display text-xl font-bold text-[#0B1F3A]">
              Server database access required
            </p>
            <p className="text-sm text-[#475569] leading-relaxed">{loadError}</p>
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
            onInspectAlternatives={handleInspectAlternatives}
            onOpenPolicy={handleOpenPolicy}
            onAskAgent={handleAskAgent}
          />
        ) : route === 'status' ? (
          <FlightStatusPage
            flights={flights}
            initialSearch={flightSearchSeed}
            onInspectAlternatives={handleInspectAlternatives}
            onAskAgent={handleAskAgent}
          />
        ) : route === 'booking' ? (
          <ManageBookingPage
            verifiedSession={verifiedSession}
            initialReference={bookingRefSeed}
            onVerifyBooking={handleVerifyBooking}
            onClearVerifiedSession={handleClearVerifiedSession}
            onInspectAlternatives={handleInspectAlternatives}
            onRequestRefund={handleRequestRefund}
            onAskAgent={handleAskAgent}
          />
        ) : route === 'alternatives' ? (
          <AlternativeFlightsPage
            flights={flights}
            alternativeFlights={alternativeFlights}
            verifiedSession={verifiedSession}
            initialDisruptedFlight={altFlightSeed}
            onVerifyBooking={handleVerifyBooking}
            onClearVerifiedSession={handleClearVerifiedSession}
            onRebook={handleRebook}
            onAskAgent={handleAskAgent}
          />
        ) : route === 'policies' ? (
          <PoliciesPage
            policies={policies}
            initialTopic={policyTopicSeed}
            onAskAgent={handleAskAgent}
          />
        ) : (
          <SupportAgentPage
            agentNetwork={agentNetwork}
            verifiedSession={verifiedSession}
            onClearVerifiedSession={handleClearVerifiedSession}
            messages={messages}
            onSendMessage={sendAgentMessage}
            onResetChat={handleResetChat}
            sending={sendingMessage}
            onOpenBooking={handleLookupBooking}
            onOpenAlternatives={handleInspectAlternatives}
            testRuns={testRuns}
            onRunAgentTest={handleRunAgentTest}
            onSaveTestRun={handleSaveTestRun}
            onConfirmAction={handleConfirmPendingAction}
            onCancelAction={handleCancelPendingAction}
            confirmingActionId={confirmingActionId}
          />
        )}
      </main>

      <SiteFooter company={company} onNavigate={navigate} />
    </div>
  );
}
