import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { PolicyTopic, TravelPolicy } from '../types.ts';

interface PoliciesPageProps {
  policies: TravelPolicy[];
  initialTopic?: PolicyTopic;
  onAskAgent: (prompt: string) => void;
}

export function PoliciesPage({
  policies,
  initialTopic = 'cancellation',
  onAskAgent,
}: PoliciesPageProps) {
  const [activeTopic, setActiveTopic] = useState<PolicyTopic>(initialTopic);

  useEffect(() => {
    setActiveTopic(initialTopic);
  }, [initialTopic]);

  const current = policies.find((p) => p.id === activeTopic) ?? policies[0];

  return (
    <div className="max-w-[1200px] mx-auto px-5 md:px-8 py-10 md:py-12 space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-2">
          <p className="text-xs font-medium text-[#0F52BA]">Passenger Rights & Conditions of Carriage</p>
          <h1 className="font-display text-3xl md:text-4xl font-bold text-[#0B1F3A] tracking-tight">
            Travel Policies
          </h1>
          <p className="text-sm md:text-base text-[#475569] max-w-2xl">
            Plain-language rules covering flight cancellations, delays, free rebooking waivers,
            refund eligibility, and baggage transfers.
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            onAskAgent(
              `Explain SkyBridge Airlines' ${current?.title.toLowerCase() ?? 'disruption'} policy and how it applies to a disrupted flight today.`
            )
          }
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#0F52BA] hover:bg-[#0B4399] text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start md:self-auto"
        >
          Check policy with AI Agent
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      {/* Topic Selector */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F1F5F9] rounded-xl w-fit">
        {policies.map((policy) => {
          const active = policy.id === activeTopic;
          return (
            <button
              key={policy.id}
              type="button"
              onClick={() => setActiveTopic(policy.id)}
              className={`px-4 py-2 text-xs md:text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-white text-[#0B1F3A] shadow-sm'
                  : 'text-[#475569] hover:text-[#0B1F3A]'
              }`}
            >
              {policy.title}
            </button>
          );
        })}
      </div>

      {current && (
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 md:p-10 space-y-8">
          <div className="space-y-2 pb-6 border-b border-[#E2E8F0]">
            <p className="text-xs text-[#64748B]">{current.lastUpdated}</p>
            <h2 className="font-display text-2xl md:text-3xl font-bold text-[#0B1F3A]">
              {current.title}
            </h2>
            <p className="text-base text-[#334155] leading-relaxed max-w-3xl">
              {current.summary}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-6">
            {current.highlights.map((item) => (
              <div key={item.label} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="font-display text-sm font-semibold text-[#0B1F3A]">
                    {item.label}
                  </h3>
                  {item.threshold && (
                    <span className="font-mono tabular-nums text-xs text-[#0F52BA]">
                      {item.threshold}
                    </span>
                  )}
                </div>
                <p className="text-sm text-[#475569] leading-relaxed">{item.detail}</p>
              </div>
            ))}
          </div>

          <div className="space-y-4 pt-4 border-t border-[#E2E8F0]">
            {current.fullText.map((paragraph, idx) => (
              <p key={idx} className="text-sm md:text-[15px] text-[#334155] leading-relaxed max-w-[70ch]">
                {paragraph}
              </p>
            ))}
          </div>

          {current.eligibilityTable && (
            <div className="pt-2">
              <h3 className="font-display text-base font-semibold text-[#0B1F3A] mb-3">
                Eligibility & Entitlement Matrix
              </h3>
              <div className="overflow-x-auto border border-[#E2E8F0] rounded-xl">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs font-medium text-[#64748B]">
                      {current.eligibilityTable.columns.map((col) => (
                        <th key={col} className="py-3 px-4 whitespace-nowrap">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] text-sm">
                    {current.eligibilityTable.rows.map((row, idx) => (
                      <tr key={idx}>
                        {row.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className={`py-3.5 px-4 ${
                              cIdx === 0
                                ? 'font-medium text-[#0B1F3A] whitespace-nowrap'
                                : 'text-[#334155]'
                            }`}
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
