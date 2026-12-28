import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Lock,
  Play,
  RotateCcw,
  Send,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type {
  AgentAction,
  AgentNetworkSpec,
  AgentTestCheckResult,
  AgentTestRun,
  ChatMessage,
  VerifiedBookingSession,
} from '../types.ts';
import { BookingStatusText, FlightStatusText } from '../components/StatusText.tsx';
import { TransactionReceiptCard } from '../components/TransactionReceiptCard.tsx';
import { PendingConfirmationCard } from '../components/PendingConfirmationCard.tsx';

interface SupportAgentPageProps {
  agentNetwork: AgentNetworkSpec | null;
  verifiedSession: VerifiedBookingSession | null;
  onClearVerifiedSession: () => void;
  messages: ChatMessage[];
  onSendMessage: (text: string) => Promise<void>;
  onResetChat: () => Promise<void>;
  sending: boolean;
  onOpenBooking: (ref?: string) => void;
  onOpenAlternatives: (flightNumber: string) => void;
  testRuns: AgentTestRun[];
  onRunAgentTest: (testId: string) => Promise<AgentTestCheckResult>;
  onSaveTestRun: (run: AgentTestRun) => Promise<void>;
  onConfirmAction: (confirmationId: string) => Promise<void>;
  onCancelAction: (confirmationId: string) => Promise<void>;
  confirmingActionId: string | null;
}

const DEFAULT_PROMPTS = [
  'What is the baggage allowance for Economy class?',
  "Check the status of flight SB202 and let me know the refund policy if it's cancelled.",
  "I'd like to view my booking details. My PNR is ABC123 and my last name is Smith.",
  'Is flight SB101 on time, and what is the carry-on weight limit?',
];

const AGENT_LABELS: Record<AgentAction['agent'], string> = {
  airline_assistant: 'Airline Assistant',
  flight_info_agent: 'Flight Info Agent',
  booking_agent: 'Booking Agent',
  airline_policy_agent: 'Airline Policy Agent',
};

const TEST_DEFINITIONS: Array<{
  id: string;
  name: string;
  targetAgent: string;
  description: string;
}> = [
  {
    id: 'admin_firestore_sync',
    name: 'Admin SDK Authoritative Firestore',
    targetAgent: 'firebase_admin',
    description: 'Verifies server-side Firebase Admin SDK connection to Cloud Firestore.',
  },
  {
    id: 'orchestrator_parallel',
    name: 'Orchestrator Parallel Routing',
    targetAgent: 'airline_assistant',
    description: 'Checks SB202 status + refund rule and verifies both specialists run in parallel.',
  },
  {
    id: 'flight_info',
    name: 'Flight Status & Alternatives',
    targetAgent: 'flight_info_agent',
    description: 'Confirms SB101 status lookup and retrieval of SB208 replacement for SB204.',
  },
  {
    id: 'booking_verify_pass',
    name: 'Booking PNR + Surname Match',
    targetAgent: 'booking_agent',
    description: 'Verifies ABC123 + Smith succeeds while keeping email/phone contact PII masked.',
  },
  {
    id: 'booking_verify_reject',
    name: 'Booking Mismatch Guard',
    targetAgent: 'booking_agent',
    description: 'Verifies ABC123 + mismatched surname is rejected without leaking seat 16A.',
  },
  {
    id: 'snapshot_tamper_guard',
    name: 'Snapshot Tamper Guard',
    targetAgent: 'server_security',
    description: 'Confirms authoritative SB204 status is read from Firestore, ignoring browser payloads.',
  },
  {
    id: 'policy_grounding',
    name: 'Policy Grounding Check',
    targetAgent: 'airline_policy_agent',
    description: 'Confirms 10 kg carry-on, 23 kg checked bag, 24h refund, and 4h delay voucher rules.',
  },
];

function createInitialChecks(): AgentTestCheckResult[] {
  return TEST_DEFINITIONS.map((def) => ({
    id: def.id,
    name: def.name,
    targetAgent: def.targetAgent,
    status: 'idle',
    durationMs: 0,
    agentsUsed: [],
    detail: def.description,
    responsePreview: '',
  }));
}

function renderInlineFormatting(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-semibold text-[#0B1F3A]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function FormattedMessage({ content }: { content: string }) {
  const lines = content.split('\n');
  const blocks: ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (keyPrefix: string) => {
    if (listItems.length > 0) {
      blocks.push(
        <ul key={`${keyPrefix}-ul`} className="list-disc pl-5 space-y-1.5 my-2 text-[#1E293B]">
          {listItems.map((item, i) => (
            <li key={i} className="leading-relaxed">
              {renderInlineFormatting(item)}
            </li>
          ))}
        </ul>
      );
      listItems = [];
    }
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(`empty-${idx}`);
      return;
    }
    if (line.startsWith('- ') || line.startsWith('* ') || line.startsWith('• ')) {
      listItems.push(line.slice(2));
      return;
    }
    if (/^\d+\.\s+/.test(line)) {
      listItems.push(line.replace(/^\d+\.\s+/, ''));
      return;
    }
    flushList(`line-${idx}`);
    blocks.push(
      <p key={`p-${idx}`} className="leading-relaxed my-1.5 first:mt-0 last:mb-0">
        {renderInlineFormatting(line)}
      </p>
    );
  });

  flushList('end');
  return <div className="text-sm md:text-[15px]">{blocks}</div>;
}

function ActionTrace({
  actions,
  agentsUsed,
}: {
  actions: AgentAction[];
  agentsUsed?: string[];
}) {
  const [expanded, setExpanded] = useState(false);
  if (!actions || actions.length === 0) return null;

  const hasMutation = actions.some((a) => a.mutated);
  const specialistCount = (agentsUsed ?? []).filter((a) => a !== 'airline_assistant').length;

  return (
    <div className="mt-3 pt-3 border-t border-[#E2E8F0]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-[#64748B] flex items-center gap-1.5">
          {hasMutation && <CheckCircle2 className="w-3.5 h-3.5 text-[#047857] shrink-0" />}
          <span>
            {specialistCount > 0
              ? `${specialistCount} specialist${specialistCount === 1 ? '' : 's'} consulted`
              : 'Coordinator answered directly'}
            {' · '}
            {actions.length} step{actions.length === 1 ? '' : 's'}
            {hasMutation ? ' · Transaction committed' : ''}
          </span>
        </p>
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="text-xs font-medium text-[#0F52BA] hover:underline underline-offset-2 whitespace-nowrap shrink-0 cursor-pointer"
        >
          {expanded ? 'Hide trace' : 'Show trace'}
        </button>
      </div>

      {expanded && (
        <ul className="mt-2.5 space-y-1.5">
          {actions.map((action) => (
            <li
              key={action.id}
              className="text-xs bg-white border border-[#E2E8F0] rounded-lg px-3 py-2 flex flex-col gap-0.5"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span
                  className={`font-medium ${
                    action.mutated ? 'text-[#047857]' : 'text-[#0B1F3A]'
                  }`}
                >
                  {action.summary}
                </span>
                <span className="font-mono text-[10px] text-[#64748B]">
                  {AGENT_LABELS[action.agent] ?? action.agent}
                </span>
              </div>
              <span className="text-[#64748B] font-mono text-[11px]">{action.detail}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function SupportAgentPage({
  agentNetwork,
  verifiedSession,
  onClearVerifiedSession,
  messages,
  onSendMessage,
  onResetChat,
  sending,
  onOpenBooking,
  onOpenAlternatives,
  testRuns,
  onRunAgentTest,
  onSaveTestRun,
  onConfirmAction,
  onCancelAction,
  confirmingActionId,
}: SupportAgentPageProps) {
  const [activeTab, setActiveTab] = useState<'chat' | 'verify'>('chat');
  const [input, setInput] = useState('');
  const [showNetworkDetails, setShowNetworkDetails] = useState(false);
  const [checks, setChecks] = useState<AgentTestCheckResult[]>(() => createInitialChecks());
  const [runningAll, setRunningAll] = useState(false);
  const [expandedCheckId, setExpandedCheckId] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const activeBooking = verifiedSession?.booking;
  const activeFlight = verifiedSession?.flight;

  const latestAssistant = [...messages]
    .reverse()
    .find((m) => m.role === 'assistant' && m.agentsUsed && m.agentsUsed.length > 0);
  const lastAgentsUsed = new Set(latestAssistant?.agentsUsed ?? []);

  const promptSuggestions = agentNetwork?.sampleQueries?.length
    ? agentNetwork.sampleQueries
    : DEFAULT_PROMPTS;

  useEffect(() => {
    if (activeTab === 'chat') {
      endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages, sending, activeTab]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    setInput('');
    await onSendMessage(trimmed);
  };

  const executeSingleCheck = async (testId: string): Promise<AgentTestCheckResult> => {
    setChecks((prev) =>
      prev.map((c) => (c.id === testId ? { ...c, status: 'running', error: undefined } : c))
    );
    const outcome = await onRunAgentTest(testId);
    setChecks((prev) => prev.map((c) => (c.id === testId ? outcome : c)));
    return outcome;
  };

  const handleRunAllTests = async () => {
    if (runningAll) return;
    setRunningAll(true);
    const runStart = performance.now();

    const instantIds = new Set(['admin_firestore_sync', 'snapshot_tamper_guard']);
    const instantDefs = TEST_DEFINITIONS.filter((def) => instantIds.has(def.id));
    const agentDefs = TEST_DEFINITIONS.filter((def) => !instantIds.has(def.id));

    const collected: AgentTestCheckResult[] = await Promise.all(
      instantDefs.map((def) => executeSingleCheck(def.id))
    );
    for (const def of agentDefs) {
      collected.push(await executeSingleCheck(def.id));
    }

    const passedChecks = collected.filter((c) => c.status === 'passed').length;
    const failedChecks = collected.filter((c) => c.status === 'failed').length;
    const durationMs = Math.round(performance.now() - runStart);

    const runRecord: AgentTestRun = {
      runId: `run-${Date.now()}`,
      createdAt: new Date().toISOString(),
      totalChecks: collected.length,
      passedChecks,
      failedChecks,
      durationMs,
      summary: `${passedChecks}/${collected.length} checks passed in ${(durationMs / 1000).toFixed(1)}s`,
      checks: collected.map((c) => ({
        ...c,
        detail: c.detail.slice(0, 200),
        responsePreview: c.responsePreview.slice(0, 160),
      })),
    };

    try {
      await onSaveTestRun(runRecord);
    } catch {
      // Keep completed results visible even if saving run summary fails
    } finally {
      setRunningAll(false);
    }
  };

  const passedCount = checks.filter((c) => c.status === 'passed').length;
  const failedCount = checks.filter((c) => c.status === 'failed').length;

  return (
    <div className="max-w-[1200px] mx-auto px-5 md:px-8 py-8 md:py-10 space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-[#0F52BA]">
            Customer Support · 4-Agent Network · Server-Side Admin SDK
          </p>
          <h1 className="font-display text-3xl md:text-4xl font-bold text-[#0B1F3A] tracking-tight">
            SkyBridge AI Assistant
          </h1>
          <p className="text-sm text-[#475569] max-w-2xl">
            <span className="font-mono text-xs text-[#0B1F3A]">airline_assistant</span> coordinates
            authoritative flight lookups, verified booking transactions with receipts, and official
            policy guidance directly on our backend.
          </p>
        </div>

        <div className="flex items-center gap-3 self-start md:self-auto">
          <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-lg">
            <button
              type="button"
              onClick={() => setActiveTab('chat')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'chat'
                  ? 'bg-white text-[#0B1F3A] shadow-sm'
                  : 'text-[#475569] hover:text-[#0B1F3A]'
              }`}
            >
              Conversation
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('verify')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'verify'
                  ? 'bg-white text-[#0B1F3A] shadow-sm'
                  : 'text-[#475569] hover:text-[#0B1F3A]'
              }`}
            >
              Verify Agents
            </button>
          </div>

          {activeTab === 'chat' && (
            <button
              type="button"
              onClick={onResetChat}
              disabled={sending}
              className="inline-flex items-center gap-2 px-3.5 py-2 bg-white border border-[#CBD5E1] hover:border-[#0B1F3A] text-xs font-medium text-[#0B1F3A] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              New Chat
            </button>
          )}
        </div>
      </div>

      {activeTab === 'verify' ? (
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-display text-xl font-bold text-[#0B1F3A]">
                Live Agent & Security Test Runner
              </h2>
              <p className="text-sm text-[#475569]">
                Runs end-to-end checks against Admin SDK Firestore access, PNR + surname verification,
                snapshot tamper protection, and all four agents.
              </p>
              {(passedCount > 0 || failedCount > 0) && (
                <p className="text-xs font-mono tabular-nums text-[#334155] pt-1">
                  {passedCount} passed · {failedCount} failed · {checks.length} total
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={handleRunAllTests}
              disabled={runningAll}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#0F52BA] hover:bg-[#0B4399] text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              <Play className="w-4 h-4" />
              {runningAll ? 'Running live checks…' : 'Run All Tests'}
            </button>
          </div>

          <div className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs font-medium text-[#64748B]">
                    <th className="py-3.5 px-5 whitespace-nowrap">Check</th>
                    <th className="py-3.5 px-5 whitespace-nowrap">Target</th>
                    <th className="py-3.5 px-5 whitespace-nowrap">Status</th>
                    <th className="py-3.5 px-5 whitespace-nowrap">Time</th>
                    <th className="py-3.5 px-5 text-right whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] text-sm">
                  {checks.map((check) => {
                    const isOpen = expandedCheckId === check.id;
                    const statusColor =
                      check.status === 'passed'
                        ? 'text-[#047857]'
                        : check.status === 'failed'
                        ? 'text-[#B91C1C]'
                        : check.status === 'running'
                        ? 'text-[#0F52BA]'
                        : 'text-[#64748B]';
                    const statusLabel =
                      check.status === 'passed'
                        ? 'Passed'
                        : check.status === 'failed'
                        ? 'Failed'
                        : check.status === 'running'
                        ? 'Running'
                        : 'Idle';
                    return (
                      <tr
                        key={check.id}
                        className="hover:bg-[#F8FAFC] transition-colors align-top"
                      >
                        <td className="py-4 px-5">
                          <button
                            type="button"
                            onClick={() => setExpandedCheckId(isOpen ? null : check.id)}
                            className="text-left cursor-pointer"
                          >
                            <p className="font-medium text-[#0B1F3A]">{check.name}</p>
                            <p className="text-xs text-[#64748B] mt-0.5">{check.detail}</p>
                          </button>
                          {check.error && (
                            <p className="text-xs text-[#B91C1C] mt-1">{check.error}</p>
                          )}
                          {isOpen && check.responsePreview && (
                            <p className="mt-2 text-xs text-[#334155] bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg p-3 leading-relaxed">
                              {check.responsePreview}
                            </p>
                          )}
                        </td>
                        <td className="py-4 px-5 font-mono text-xs text-[#334155] whitespace-nowrap">
                          {check.targetAgent}
                        </td>
                        <td className={`py-4 px-5 font-medium whitespace-nowrap ${statusColor}`}>
                          <span className="inline-flex items-center gap-1.5">
                            {check.status === 'passed' && <CheckCircle2 className="w-4 h-4" />}
                            {check.status === 'failed' && <XCircle className="w-4 h-4" />}
                            {statusLabel}
                          </span>
                        </td>
                        <td className="py-4 px-5 font-mono tabular-nums text-xs text-[#475569] whitespace-nowrap">
                          {check.durationMs > 0 ? `${check.durationMs} ms` : '—'}
                        </td>
                        <td className="py-4 px-5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            disabled={runningAll || check.status === 'running'}
                            onClick={() => void executeSingleCheck(check.id)}
                            className="text-xs font-medium text-[#0F52BA] hover:underline underline-offset-2 cursor-pointer disabled:opacity-50"
                          >
                            {check.status === 'running' ? 'Testing…' : 'Run check'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-[#0B1F3A]">
              Recent Saved Verification Runs
            </h3>
            {testRuns.length === 0 ? (
              <p className="text-sm text-[#64748B]">
                No verification runs recorded yet. Click Run All Tests to save the first diagnostic
                summary.
              </p>
            ) : (
              <ul className="divide-y divide-[#F1F5F9]">
                {testRuns.map((run) => (
                  <li
                    key={run.runId}
                    className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                  >
                    <div>
                      <p className="font-medium text-[#0B1F3A]">{run.summary}</p>
                      <p className="font-mono tabular-nums text-xs text-[#64748B]">
                        {new Date(run.createdAt).toLocaleString()} · {run.runId}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-medium whitespace-nowrap ${
                        run.failedChecks === 0 ? 'text-[#047857]' : 'text-[#B91C1C]'
                      }`}
                    >
                      {run.failedChecks === 0 ? 'All Passed' : `${run.failedChecks} Failed`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-8 bg-white border border-[#E2E8F0] rounded-2xl flex flex-col min-h-[540px] max-h-[72vh]">
            <div className="flex-1 overflow-y-auto p-5 md:p-6 space-y-5">
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    <div className="flex items-center gap-2 text-[11px] text-[#64748B] mb-1.5 px-1">
                      <span className="font-medium text-[#475569]">
                        {isUser ? 'You' : 'airline_assistant'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{msg.timestamp}</span>
                    </div>

                    <div
                      className={`max-w-[90%] md:max-w-[82%] rounded-2xl px-4 py-3.5 md:px-5 md:py-4 ${
                        isUser
                          ? 'bg-[#0B1F3A] text-white text-sm md:text-[15px] leading-relaxed'
                          : msg.error
                          ? 'bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-sm'
                          : 'bg-[#F8FAFC] border border-[#E2E8F0] text-[#1E293B]'
                      }`}
                    >
                      {isUser ? (
                        <p className="whitespace-pre-wrap">{msg.content}</p>
                      ) : (
                        <>
                          <FormattedMessage content={msg.content} />
                          {msg.pendingConfirmations && msg.pendingConfirmations.length > 0 && (
                            <div className="mt-3 space-y-2.5">
                              {msg.pendingConfirmations.map((confirmation) => (
                                <PendingConfirmationCard
                                  key={confirmation.confirmationId}
                                  confirmation={confirmation}
                                  verifiedForRef={Boolean(
                                    verifiedSession?.token &&
                                      verifiedSession.booking.reference.toUpperCase() ===
                                        confirmation.bookingReference.toUpperCase()
                                  )}
                                  busy={confirmingActionId === confirmation.confirmationId}
                                  onConfirm={(id) => void onConfirmAction(id)}
                                  onDecline={(id) => void onCancelAction(id)}
                                  onVerifyBooking={(ref) => onOpenBooking(ref)}
                                />
                              ))}
                            </div>
                          )}
                          {msg.receipts && msg.receipts.length > 0 && (
                            <div className="mt-3 space-y-2.5">
                              {msg.receipts.map((receipt) => (
                                <TransactionReceiptCard
                                  key={receipt.transactionId}
                                  receipt={receipt}
                                  compact
                                />
                              ))}
                            </div>
                          )}
                          {msg.actions && (
                            <ActionTrace actions={msg.actions} agentsUsed={msg.agentsUsed} />
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}

              {sending && (
                <div className="flex flex-col items-start">
                  <span className="text-[11px] text-[#64748B] mb-1.5 px-1">
                    airline_assistant
                  </span>
                  <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl px-5 py-3.5 text-sm text-[#475569]">
                    Querying authoritative records & coordinating specialists…
                  </div>
                </div>
              )}

              <div ref={endRef} />
            </div>

            <div className="border-t border-[#E2E8F0] p-4 md:p-5 bg-white rounded-b-2xl space-y-3">
              {messages.length <= 2 && (
                <div className="flex flex-wrap gap-2">
                  {promptSuggestions.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={sending}
                      onClick={() => onSendMessage(prompt)}
                      className="text-left text-xs text-[#334155] bg-[#F8FAFC] hover:bg-[#F1F5F9] border border-[#E2E8F0] hover:border-[#CBD5E1] px-3 py-2 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              )}

              <form onSubmit={handleSubmit} className="flex items-center gap-3">
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Ask about SB101, SB202, PNR ABC123 + Smith, or Economy baggage…"
                  aria-label="Message SkyBridge Support Agent"
                  disabled={sending}
                  className="flex-1 h-11 px-4 bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-sm text-[#0B1F3A] placeholder:text-[#64748B] focus:outline-none focus:border-[#0F52BA] focus:ring-2 focus:ring-[#0F52BA]/15 disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={sending || !input.trim()}
                  className="h-11 px-5 bg-[#0F52BA] hover:bg-[#0B4399] text-white text-sm font-medium rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Send
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          </section>

          <aside className="lg:col-span-4 space-y-4">
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-4">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                  Agent Network
                </h2>
                <button
                  type="button"
                  onClick={() => setShowNetworkDetails((prev) => !prev)}
                  className="text-xs font-medium text-[#0F52BA] hover:underline underline-offset-2 whitespace-nowrap cursor-pointer"
                >
                  {showNetworkDetails ? 'Compact' : 'Inspect roles'}
                </button>
              </div>

              <div className="space-y-2 text-xs">
                <div
                  className={`border rounded-xl p-3 transition-colors ${
                    lastAgentsUsed.has('airline_assistant')
                      ? 'border-[#0F52BA]/50 bg-[#F8FAFC]'
                      : 'border-[#E2E8F0] bg-white'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-mono font-semibold text-[#0B1F3A]">
                      airline_assistant
                    </span>
                    <span className="text-[#0F52BA] font-medium">Coordinator</span>
                  </div>
                  {showNetworkDetails && (
                    <p className="text-[#475569] mt-1 leading-relaxed">
                      Requires verified booking token or PNR + surname before calling booking_agent;
                      reads authoritative backend data only.
                    </p>
                  )}
                </div>

                <div className="pl-4 space-y-2 border-l border-[#E2E8F0] ml-3">
                  {(agentNetwork?.agents ?? [])
                    .filter((a) => a.id !== 'airline_assistant')
                    .map((agent) => {
                      const active = lastAgentsUsed.has(agent.id);
                      return (
                        <div
                          key={agent.id}
                          className={`border rounded-xl p-3 transition-colors ${
                            active
                              ? 'border-[#0F52BA]/50 bg-[#F8FAFC]'
                              : 'border-[#E2E8F0] bg-white'
                          }`}
                        >
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="font-mono font-semibold text-[#0B1F3A]">
                              {agent.id}
                            </span>
                            {active && (
                              <span className="text-[#047857] font-medium">Used</span>
                            )}
                          </div>
                          <p className="text-[#64748B] mt-0.5">{agent.role}</p>
                          {showNetworkDetails && (
                            <div className="mt-1.5 space-y-1">
                              <p className="text-[#475569] leading-relaxed">{agent.description}</p>
                              <p className="font-mono text-[10px] text-[#64748B]">
                                Tools: {agent.tools.join(', ')}
                              </p>
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              </div>
            </div>

            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                  Verified Trip Session
                </h2>
                {activeBooking ? (
                  <ShieldCheck className="w-4 h-4 text-[#047857] shrink-0" aria-hidden="true" />
                ) : (
                  <Lock className="w-4 h-4 text-[#64748B] shrink-0" aria-hidden="true" />
                )}
              </div>

              {activeBooking && activeFlight ? (
                <div className="space-y-3 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-medium text-[#0B1F3A]">{activeBooking.passengerName}</p>
                      <p className="font-mono tabular-nums text-xs text-[#64748B]">
                        {activeBooking.reference} · {activeBooking.cabin}
                      </p>
                    </div>
                    <BookingStatusText status={activeBooking.status} />
                  </div>

                  <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono tabular-nums font-semibold text-[#0B1F3A]">
                        {activeFlight.flightNumber}
                      </span>
                      <FlightStatusText
                        status={activeFlight.status}
                        delayMinutes={activeFlight.delayMinutes}
                      />
                    </div>
                    <p className="text-xs text-[#334155]">
                      {activeFlight.origin} ({activeFlight.originCode}) → {activeFlight.destination}{' '}
                      ({activeFlight.destinationCode})
                    </p>
                  </div>

                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenBooking(activeBooking.reference)}
                      className="w-full py-2 px-3 text-xs font-medium text-[#0B1F3A] bg-white border border-[#CBD5E1] hover:border-[#0F52BA] rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      Open Reservation Details
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    {(activeFlight.status === 'Cancelled' ||
                      activeFlight.status === 'Delayed') && (
                      <button
                        type="button"
                        onClick={() => onOpenAlternatives(activeFlight.flightNumber)}
                        className="w-full py-2 px-3 text-xs font-medium text-[#0F52BA] bg-[#F8FAFC] hover:bg-[#F1F5F9] rounded-lg transition-colors cursor-pointer"
                      >
                        Compare Alternative Flights
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onClearVerifiedSession}
                      className="w-full py-2 px-3 text-xs font-medium text-[#475569] hover:text-[#0B1F3A] bg-[#F8FAFC] hover:bg-[#F1F5F9] rounded-lg transition-colors cursor-pointer"
                    >
                      Lock Trip Session
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-[#475569] leading-relaxed">
                    Booking records are protected on the server. Provide your PNR and last name in
                    chat, or verify your booking first in Manage Booking.
                  </p>
                  <button
                    type="button"
                    onClick={() => onOpenBooking()}
                    className="w-full py-2 px-3 text-xs font-medium text-[#0B1F3A] bg-white border border-[#CBD5E1] hover:border-[#0F52BA] rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    Verify in Manage Booking
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
