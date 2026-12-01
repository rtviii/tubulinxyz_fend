'use client';

// A roomy "here's what I can do for you" offer: a short title + optional
// subtitle, then a VISIBLE list of the concrete steps that will run, then one
// primary call-to-action. Replaces the cramped CardChip on the landing page,
// where a single opaque chip hid the fact that one click is really a chain
// ("open expert mode → align bovine → focus the taxol site"). Multiple offers
// stack vertically. The whole card is the click target (steps are descriptive,
// not interactive), dimmed + non-clickable when `disabled`.
//
// Harbor form: an offer draws no box of its own. Offers in a list are told
// apart by a hairline above each (the host adds none); hover moves the title
// and the call-to-action to the accent ink.

import type { ReactNode } from 'react';
import { ArrowRight, type LucideIcon } from 'lucide-react';
import { API_BASE_URL } from '@/config';

export interface PlanStep {
  icon: LucideIcon;
  label: string;
  detail?: string;
  tone?: string; // kept for callers that set it; the icon is drawn in the muted ink regardless
}

export interface ActionPlanCardProps {
  title: string;
  subtitle?: string;
  steps: PlanStep[];
  cta: string;
  disabled?: boolean;
  reason?: string;
  onRun: () => void;
  // Structure thumbnail shown at a real, legible size (not the old 20px corner).
  thumbnailRcsbId?: string;
  // Small uppercase tag, e.g. { label: 'Expert mode' }. `tone` is accepted and ignored:
  // tags are neutral capsules now.
  tag?: { label: string; tone?: string; Icon?: LucideIcon };
  // Optional extra content under the steps (e.g. a live catalogue count).
  extra?: ReactNode;
}

export function ActionPlanCard({
  title,
  subtitle,
  steps,
  cta,
  disabled = false,
  reason,
  onRun,
  thumbnailRcsbId,
  tag,
  extra,
}: ActionPlanCardProps) {
  const multi = steps.length > 1;

  return (
    <button
      type="button"
      onClick={onRun}
      disabled={disabled}
      title={disabled ? reason : undefined}
      className={`
        group w-full text-left bg-transparent border-t border-hb-line py-3 first:border-t-0 first:pt-0
        ${disabled ? 'opacity-55 cursor-not-allowed' : 'cursor-pointer'}
      `}
    >
      <div className="flex gap-3">
        {thumbnailRcsbId && (
          <div className="hb-plate flex-shrink-0 w-[84px] self-start">
            <img
              src={`${API_BASE_URL}/structures/${thumbnailRcsbId}/thumbnail`}
              alt={thumbnailRcsbId}
              onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
            />
          </div>
        )}

        <div className="flex-1 min-w-0">
          {/* Header: tag + title + subtitle (no clamp — wraps freely) */}
          {(tag || thumbnailRcsbId || (disabled && reason)) && (
            <div className="flex items-center gap-1.5 mb-1">
              {tag && (
                <span className="hb-tag">
                  {tag.Icon && <tag.Icon size={9} strokeWidth={1.5} />}
                  {tag.label}
                </span>
              )}
              {thumbnailRcsbId && <span className="hb-pdb" style={{ fontSize: 10 }}>{thumbnailRcsbId}</span>}
              {disabled && reason && (
                <span className="hb-unit italic truncate" title={reason}>{reason}</span>
              )}
            </div>
          )}
          <div className={`text-[13px] font-semibold text-hb-ink-1 leading-snug transition-colors ${disabled ? '' : 'group-hover:text-hb-head-accent'}`}>{title}</div>
          {subtitle && <div className="text-[11.5px] text-hb-ink-3 leading-snug mt-0.5">{subtitle}</div>}

          {/* Steps — the visible chain */}
          {steps.length > 0 && (
            <ul className="mt-2 space-y-1">
              {steps.map((s, i) => (
                <li key={i} className="flex items-start gap-2 text-[11.5px] text-hb-ink-2">
                  <span className="flex-shrink-0 flex items-center gap-1.5 mt-[2px] text-hb-ink-4">
                    {multi && (
                      <span className="font-mono text-[9px] tabular-nums w-[9px] text-right">{i + 1}</span>
                    )}
                    <s.icon size={12} strokeWidth={1.5} />
                  </span>
                  <span className="min-w-0">
                    <span>{s.label}</span>
                    {s.detail && <span className="text-hb-ink-4 font-mono text-[10.5px]"> {s.detail}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {extra && <div className="mt-2">{extra}</div>}

          {/* The call to action: a mono-caps line, not a button of its own (the offer is the button). */}
          {!disabled && (
            <div className="mt-2 flex items-center gap-1 hb-label transition-colors group-hover:text-hb-head-accent" style={{ fontWeight: 500 }}>
              {cta}
              <ArrowRight size={11} strokeWidth={1.5} />
            </div>
          )}
        </div>
      </div>
    </button>
  );
}
