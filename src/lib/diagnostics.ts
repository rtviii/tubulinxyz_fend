// What the feedback box attaches to a message so it can be made sense of: where the person
// was, what they last asked the assistant, and the errors and warnings the page logged before
// they opened the box. Everything stays in memory in the browser; nothing is sent anywhere
// until the person sends the mail themselves, and the box shows them the text first.

type Entry = { at: number; level: 'error' | 'warn'; text: string };

const KEEP = 25;
const entries: Entry[] = [];
let lastQuestion: { source: string; text: string } | null = null;
let installed = false;

function safeJson(v: unknown): string {
  try { return JSON.stringify(v) ?? String(v); } catch { return String(v); }
}

function say(args: unknown[]): string {
  return args
    .map(a => (a instanceof Error ? `${a.name}: ${a.message}` : typeof a === 'string' ? a : safeJson(a)))
    .join(' ')
    .replace(/\s+/g, ' ')
    .slice(0, 240);
}

function push(level: Entry['level'], text: string) {
  entries.push({ at: Date.now(), level, text });
  if (entries.length > KEEP) entries.shift();
}

/** Start keeping the page's errors and warnings. Safe to call more than once. */
export function installDiagnostics() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  for (const level of ['error', 'warn'] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      push(level, say(args));
      original(...args);
    };
  }
  window.addEventListener('error', e => push('error', `uncaught: ${e.message} (${(e.filename || '').split('/').pop()}:${e.lineno})`));
  window.addEventListener('unhandledrejection', e => push('error', `unhandled rejection: ${say([e.reason])}`));
}

/** The assistant question most recently submitted (called by logQuery). */
export function noteQuestion(source: string, text: string) {
  lastQuestion = { source, text: text.slice(0, 300) };
}

/** A plain-text block for the mail body. `extra` is page state the caller knows about. */
export function collectDiagnostics(
  extra: Record<string, string | number | boolean | null | undefined> = {},
  maxChars = 1300,
): string {
  const now = Date.now();
  const lines: string[] = [
    `page: ${window.location.pathname}${window.location.search}`,
    `time: ${new Date(now).toISOString()}`,
    `window: ${window.innerWidth}x${window.innerHeight}, theme ${document.documentElement.dataset.theme ?? 'light'}`,
    `browser: ${navigator.userAgent}`,
  ];
  for (const [k, v] of Object.entries(extra)) {
    if (v !== null && v !== undefined && v !== '') lines.push(`${k}: ${v}`);
  }
  if (lastQuestion) lines.push(`last question (${lastQuestion.source}): ${lastQuestion.text}`);
  if (entries.length === 0) {
    lines.push('errors and warnings: none logged');
  } else {
    lines.push(`errors and warnings (newest first, ${entries.length} kept):`);
    for (const e of [...entries].reverse()) {
      lines.push(`  ${e.level} ${Math.round((now - e.at) / 1000)}s ago: ${e.text}`);
    }
  }
  let out = lines.join('\n');
  if (out.length > maxChars) out = `${out.slice(0, maxChars)}\n  (cut)`;
  return out;
}
