'use client';

// Which model the assistant runs on. The backend can have a second model
// profile configured (ASSISTANT_ALT_* in its environment, a local comparison
// setup); GET /assistant/models reports it. When it does, <AssistantModelToggle>
// renders and requests carry `profile: "alt"` while the toggle is on. Without
// the second profile (the deployed site) the toggle renders nothing.

import { useSyncExternalStore } from 'react';
import { API_BASE_URL } from '@/config';

type ModelsInfo = { default: { label: string }; alt: { label: string; model: string } | null };

const STORAGE_KEY = 'tubxz.assistant.alt';

let info: ModelsInfo | null = null;
let useAlt = false;
let started = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());

function start() {
  if (started || typeof window === 'undefined') return;
  started = true;
  useAlt = window.localStorage.getItem(STORAGE_KEY) === '1';
  fetch(`${API_BASE_URL}/assistant/models`)
    .then(r => (r.ok ? r.json() : null))
    .then((d: ModelsInfo | null) => {
      info = d;
      emit();
    })
    .catch(() => {});
}

function subscribe(l: () => void) {
  start();
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** Run diagnostics the backend attaches to every assistant result. */
export type AssistantRunMeta = { model?: string; served_model?: string; total_ms?: number } | null;

/**
 * "answered by <model> in <n> s" under an answer. Like the toggle, it renders
 * only when the backend has a second model configured (local dev).
 */
export function AssistantModelBadge({ meta, className = '' }: { meta?: AssistantRunMeta; className?: string }) {
  const alt = useSyncExternalStore(subscribe, () => info?.alt ?? null, () => null);
  if (!alt || !meta?.model) return null;
  const secs = typeof meta.total_ms === 'number' ? ` in ${(meta.total_ms / 1000).toFixed(1)} s` : '';
  return (
    <span className={`hb-unit ${className}`} title="Model that answered this question">
      {meta.model}{secs}
    </span>
  );
}

/** Spread into the body of a POST /assistant/query. */
export function assistantProfileField(): { profile?: 'alt' } {
  return useAlt && info?.alt ? { profile: 'alt' } : {};
}

export function AssistantModelToggle({ className = '' }: { className?: string }) {
  const alt = useSyncExternalStore(subscribe, () => info?.alt ?? null, () => null);
  const on = useSyncExternalStore(subscribe, () => useAlt, () => false);
  const base = useSyncExternalStore(subscribe, () => info?.default.label ?? '', () => '');
  if (!alt) return null;
  return (
    <button
      type="button"
      onClick={() => {
        useAlt = !useAlt;
        window.localStorage.setItem(STORAGE_KEY, useAlt ? '1' : '0');
        emit();
      }}
      title={`Assistant model: ${on ? alt.model : base}. Click to switch to ${on ? base : alt.label}.`}
      data-on={on ? '' : undefined}
      className={`hb-tag hb-tag-pick ${className}`}
    >
      {on ? alt.label : base}
    </button>
  );
}
