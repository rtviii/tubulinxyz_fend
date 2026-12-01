'use client';

// Presentational landing chat input: the prompt line + example chips. All state
// lives in useLandingAssistant (the page owns it so it can place the reply
// beside the structure). Suggestions show only while idle.
//
// The prompt line is the house one (an accent `~>` and a borderless mono input
// on a hairline), set a size up for the landing page.

import { ArrowUp } from 'lucide-react';
import { ExampleQueries } from '@/components/assistant/ExampleQueries';
import { AssistantModelToggle } from '@/lib/assistantModel';
import type { AssistantNote } from './useLandingAssistant';

const EXAMPLES = [
  'Where does taxol bind?',
  'Compare GTP site in human vs Toxoplasma α-tubulin',
  'Find cryo-EM structures under 3 Å',
  'Show me lissencephaly-associated variants in β-tubulin',
];

const PLACEHOLDER = 'Ask about structures, binding sites, ligands, mutations…';

export function ThinkingDots() {
  return (
    <span className="inline-flex items-center gap-[3px]" aria-label="Thinking">
      {[0, 200, 400].map(delay => (
        <span
          key={delay}
          className="w-[3px] h-[3px] rounded-[1px] bg-current animate-pulse"
          style={{ animationDelay: `${delay}ms`, animationDuration: '1.2s' }}
        />
      ))}
    </span>
  );
}

// Placeholder shown inside the reply container while the assistant is thinking:
// a status line in the assistant's voice over quiet lines that roughly mirror
// the answer that replaces them. (Kept under its old name; it no longer shimmers.)
export function ThinkingShimmer() {
  return (
    <div className="animate-pulse" style={{ animationDuration: '1.6s' }}>
      <div className="hb-note mb-3">thinking</div>
      <div className="space-y-2.5">
        {['92%', '78%', '88%', '55%'].map(w => (
          <div key={w} className="h-[9px] rounded-[1px] bg-hb-cap border border-hb-line" style={{ width: w }} />
        ))}
      </div>
      <div className="mt-5 space-y-2.5">
        {['40%', '66%'].map(w => (
          <div key={w} className="h-[9px] rounded-[1px] bg-hb-cap border border-hb-line" style={{ width: w }} />
        ))}
      </div>
    </div>
  );
}

type Props = {
  text: string;
  setText: (s: string) => void;
  loading: boolean;
  canSend: boolean;
  note: AssistantNote;
  active: boolean;
  onSubmit: (text: string) => void;
};

export function LandingChatInput({ text, setText, loading, canSend, note, active, onSubmit }: Props) {
  return (
    <div className="w-full">
      <form
        onSubmit={e => {
          e.preventDefault();
          onSubmit(text);
        }}
        className="relative flex items-center gap-2.5 border-b border-hb-field-line transition-colors
                   hover:border-hb-field-hover focus-within:border-hb-field-focus"
      >
        <span className="flex-shrink-0 font-mono font-medium text-[15px] text-hb-accent select-none" aria-hidden>~&gt;</span>
        <input
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder={PLACEHOLDER}
          disabled={loading}
          className="flex-1 min-w-0 bg-transparent border-0 outline-none
                     py-2.5 pr-24 font-mono text-[13.5px] text-hb-ink-1 placeholder:text-hb-ink-4
                     disabled:text-hb-ink-3"
        />
        <button
          type="submit"
          disabled={!canSend}
          className="absolute right-2 top-1/2 -translate-y-1/2 grid place-items-center
                     w-8 h-8 rounded-[2px] text-hb-ink-3 transition-colors
                     hover:text-hb-ink-1 hover:bg-hb-hover
                     disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-hb-ink-3"
          title="Ask"
        >
          {loading ? <ThinkingDots /> : <ArrowUp size={16} />}
        </button>
        {/* Renders only when the backend has a second model configured (local dev). */}
        <AssistantModelToggle className="absolute right-12 top-1/2 -translate-y-1/2" />
      </form>

      {note && (
        <div className="mt-2 flex items-baseline gap-2 text-[12px] leading-[1.45] text-hb-ink-2">
          <span className="hb-label" style={{ color: note.kind === 'error' ? 'var(--hb-bad-ink)' : 'var(--hb-head-accent)' }}>
            {note.kind === 'error' ? 'error' : 'note'}
          </span>
          <span>{note.message}</span>
        </div>
      )}

      {/* Suggestions: only while idle. */}
      {!active && (
        <div className="mt-3.5 flex justify-center">
          <ExampleQueries examples={EXAMPLES} onPick={onSubmit} variant="subtle" />
        </div>
      )}
    </div>
  );
}
