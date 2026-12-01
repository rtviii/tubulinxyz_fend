// What a residue cell is painted with, per colour scheme. Pure data and arithmetic: no DOM, safe on the server.
//
// The salience schemes read the theme (a residue as the consensus has it is a pale band, a departure from it is
// ink, darker the further it departs), so they take the alignment's tokens. The classic per-residue tables
// (Clustal, Zappo, ...) keep the colours people know them by, laid on at 0.7 as nightingale drew them.

const A = 'A'.charCodeAt(0);
const ALPHA = 26;

export const CONSENSUS_FLOOR = 0.4;
export const COMMON_THRESHOLD = 0.3;

export type Category = 'gap' | 'consensus' | 'ambiguous' | 'common' | 'conservative' | 'radical';

export interface Conservation {
  length: number;
  /** Frequency of each letter in each column: `freq[col * 26 + letter]`, 0 to 1. */
  freq: Float32Array;
  /** The consensus letter of each column (0 to 25), or -1 when none reaches CONSENSUS_FLOOR. */
  consensus: Int8Array;
  /** The frequency of each column's most common letter. */
  top: Float32Array;
}

export function computeConservation(sequences: Array<{ sequence: string }>): Conservation | null {
  const length = sequences.reduce((m, s) => Math.max(m, s.sequence.length), 0);
  if (sequences.length === 0 || length === 0) return null;
  const freq = new Float32Array(length * ALPHA);
  for (const { sequence } of sequences) {
    for (let c = 0; c < sequence.length; c++) {
      const i = sequence.charCodeAt(c) - A;
      if (i >= 0 && i < ALPHA) freq[c * ALPHA + i]++;
      else if (i >= 32 && i < 32 + ALPHA) freq[c * ALPHA + i - 32]++; // lower case
    }
  }
  const consensus = new Int8Array(length);
  const top = new Float32Array(length);
  for (let c = 0; c < length; c++) {
    let best = -1;
    let max = 0;
    for (let a = 0; a < ALPHA; a++) {
      const f = (freq[c * ALPHA + a] /= sequences.length);
      if (f > max) {
        max = f;
        best = a;
      }
    }
    top[c] = max;
    consensus[c] = max >= CONSENSUS_FLOOR ? best : -1;
  }
  return { length, freq, consensus, top };
}

// 0 aliphatic (AVLIM), 1 aromatic (FWY), 2 small (GP), 3 polar (STNQC), 4 positive (KRH), 5 negative (DE).
const GROUP = new Int8Array(ALPHA).fill(-1);
for (const [letters, g] of [['AVLIM', 0], ['FWY', 1], ['GP', 2], ['STNQC', 3], ['KRH', 4], ['DE', 5]] as const) {
  for (const l of letters) GROUP[l.charCodeAt(0) - A] = g;
}

export const isGap = (ch: string) => ch === '-' || ch === ' ' || ch === '.' || ch === '_' || ch === '' || ch === undefined;

export function categorize(ch: string, col: number, cons: Conservation | null): Category {
  if (!cons || col >= cons.length || isGap(ch)) return 'gap';
  const i = ch.toUpperCase().charCodeAt(0) - A;
  if (i < 0 || i >= ALPHA) return 'gap';
  const consensus = cons.consensus[col];
  if (consensus === -1) return 'ambiguous';
  if (i === consensus) return 'consensus';
  if (cons.freq[col * ALPHA + i] > COMMON_THRESHOLD) return 'common';
  return GROUP[i] >= 0 && GROUP[i] === GROUP[consensus] ? 'conservative' : 'radical';
}

/** The alignment's tokens, read from the theme once per draw (`--hb-seq-*`, globals.css). */
export interface SeqTokens {
  band: string;
  ink: string;
  amb: string;
  sub1: string;
  sub2: string;
  sub3: string;
}

export interface CellPaint {
  /** null: no fill, the letter alone. */
  fill: string | null;
  alpha: number;
  /** The letter's ink; null to pick dark or light by what it sits on. */
  ink: string | null;
  /** A departure from the consensus: its letter is set bold. */
  strong: boolean;
}

// The warm palette of the original "Substitution Salience"; its consensus is the theme's band.
const WARM = { ambiguous: '#cdc4b4', common: '#e8c87a', conservative: '#e09850', radical: '#c8553a' };

const TABLES: Record<string, Record<string, string>> = {
  clustal2: { A: '#80a0f0', R: '#f01505', N: '#00ff00', D: '#c048c0', C: '#f08080', Q: '#00ff00', E: '#c048c0', G: '#f09048', H: '#15a4a4', I: '#80a0f0', L: '#80a0f0', K: '#f01505', M: '#80a0f0', F: '#80a0f0', P: '#ffff00', S: '#00ff00', T: '#00ff00', W: '#80a0f0', Y: '#15a4a4', V: '#80a0f0' },
  zappo: { A: '#ffafaf', R: '#6464ff', N: '#00ff00', D: '#ff0000', C: '#ffff00', Q: '#00ff00', E: '#ff0000', G: '#ff00ff', H: '#6464ff', I: '#ffafaf', L: '#ffafaf', K: '#6464ff', M: '#ffafaf', F: '#ffc800', P: '#ff00ff', S: '#00ff00', T: '#00ff00', W: '#ffc800', Y: '#ffc800', V: '#ffafaf' },
  taylor: { A: '#ccff00', R: '#0000ff', N: '#cc00ff', D: '#ff0000', C: '#ffff00', Q: '#ff00cc', E: '#ff0066', G: '#ff9900', H: '#0066ff', I: '#66ff00', L: '#33ff00', K: '#6600ff', M: '#00ff00', F: '#00ff66', P: '#ffcc00', S: '#ff3300', T: '#ff6600', W: '#00ccff', Y: '#00ffcc', V: '#99ff00' },
  hydro: { A: '#ad0052', B: '#0c00f3', C: '#c2003d', D: '#0c00f3', E: '#0c00f3', F: '#cb0034', G: '#6a0095', H: '#1500ea', I: '#ff0000', K: '#0000ff', L: '#ea0015', M: '#b0004f', N: '#0c00f3', P: '#4600b9', Q: '#0c00f3', R: '#0000ff', S: '#5e00a1', T: '#61009e', V: '#f60009', W: '#5b00a4', X: '#680097', Y: '#4f00b0', Z: '#0c00f3' },
  buried: { A: '#00a35c', R: '#00fc03', N: '#00eb14', D: '#00eb14', C: '#0000ff', Q: '#00f10e', E: '#00f10e', G: '#009d62', H: '#00d52a', I: '#0054ab', L: '#007b84', K: '#00ff00', M: '#009768', F: '#008778', P: '#00e01f', S: '#00d52a', T: '#00db24', W: '#00a857', Y: '#00e619', V: '#005fa0', B: '#00eb14', X: '#00b649', Z: '#00f10e' },
  cinema: { A: '#bbbbbb', B: '#808080', C: '#ffff00', D: '#ff0000', E: '#ff0000', F: '#ff00ff', G: '#a52a2a', H: '#00ffff', I: '#bbbbbb', K: '#00ffff', L: '#bbbbbb', M: '#bbbbbb', N: '#008000', P: '#a52a2a', Q: '#008000', R: '#00ffff', S: '#008000', T: '#008000', V: '#bbbbbb', W: '#ff00ff', X: '#808080', Y: '#ff00ff', Z: '#808080' },
  helix: { A: '#e718e7', R: '#6f906f', N: '#1be41b', D: '#778877', C: '#23dc23', Q: '#926d92', E: '#ff00ff', G: '#00ff00', H: '#758a75', I: '#8a758a', L: '#ae51ae', K: '#a05fa0', M: '#ef10ef', F: '#986798', P: '#00ff00', S: '#36c936', T: '#47b847', W: '#8a758a', Y: '#21de21', V: '#857a85', B: '#49b649', X: '#758a75', Z: '#c936c9' },
  strand: { A: '#5858a7', R: '#6b6b94', N: '#64649b', D: '#2121de', C: '#9d9d62', Q: '#8c8c73', E: '#0000ff', G: '#4949b6', H: '#60609f', I: '#ecec13', L: '#b2b24d', K: '#4747b8', M: '#82827d', F: '#c2c23d', P: '#2323dc', S: '#4949b6', T: '#9d9d62', W: '#c0c03f', Y: '#d3d32c', V: '#ffff00', B: '#4343bc', X: '#797986', Z: '#4747b8' },
};
TABLES.helix_propensity = TABLES.helix;
TABLES.strand_propensity = TABLES.strand;
TABLES.buried_index = TABLES.buried;

const LETTERS_ONLY = (t: SeqTokens): CellPaint => ({ fill: null, alpha: 1, ink: t.ink, strong: false });

/** What to paint a residue with under a scheme. A gap is the caller's to draw. */
export function paintCell(scheme: string, ch: string, col: number, cons: Conservation | null, t: SeqTokens): CellPaint {
  if (scheme === 'salience-mono' || scheme === 'substitution') {
    const cat = categorize(ch, col, cons);
    if (cat === 'consensus' || cat === 'gap') return { fill: t.band, alpha: 1, ink: t.ink, strong: false };
    if (scheme === 'substitution') return { fill: WARM[cat], alpha: 1, ink: null, strong: cat !== 'ambiguous' };
    if (cat === 'ambiguous') return { fill: t.amb, alpha: 1, ink: t.ink, strong: false };
    return { fill: cat === 'common' ? t.sub1 : cat === 'conservative' ? t.sub2 : t.sub3, alpha: 1, ink: null, strong: true };
  }
  if (scheme === 'conservation') {
    const i = ch.toUpperCase().charCodeAt(0) - A;
    const f = cons && i >= 0 && i < ALPHA && col < cons.length ? cons.freq[col * ALPHA + i] : 0;
    const fill = f > 0.8 ? '#6464ff' : f > 0.6 ? '#9da5ff' : f > 0.4 ? '#cccccc' : null;
    return fill ? { fill, alpha: 0.7, ink: null, strong: false } : LETTERS_ONLY(t);
  }
  const fill = TABLES[scheme]?.[ch.toUpperCase()];
  return fill ? { fill, alpha: 0.7, ink: null, strong: false } : LETTERS_ONLY(t);
}

/** The salience legend's swatches, as CSS colours (they follow the theme). */
export function saliencePalette(scheme: string): Record<Category, string> {
  const mono = scheme !== 'substitution';
  return {
    gap: 'transparent',
    consensus: 'var(--hb-seq-band)',
    ambiguous: mono ? 'var(--hb-seq-amb)' : WARM.ambiguous,
    common: mono ? 'var(--hb-seq-sub-1)' : WARM.common,
    conservative: mono ? 'var(--hb-seq-sub-2)' : WARM.conservative,
    radical: mono ? 'var(--hb-seq-sub-3)' : WARM.radical,
  };
}

// ── Dark or light ink on a fill ──────────────────────────────────────────────
const rgbCache = new Map<string, [number, number, number] | null>();
function rgb(color: string): [number, number, number] | null {
  let v = rgbCache.get(color);
  if (v !== undefined) return v;
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})/i.exec(color.trim());
  if (!m) v = null;
  else {
    const h = m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1];
    v = [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  rgbCache.set(color, v);
  return v;
}

/** Ink for a letter on `fill` laid at `alpha` over `page`: near-black on a light result, white on a dark one. */
export function inkOn(fill: string, alpha: number, page: string): string {
  const f = rgb(fill);
  const p = rgb(page) ?? [255, 255, 255];
  if (!f) return '#1e293b';
  const mix = (i: number) => f[i] * alpha + p[i] * (1 - alpha);
  const lum = (0.2126 * mix(0) + 0.7152 * mix(1) + 0.0722 * mix(2)) / 255;
  return lum > 0.56 ? '#1e293b' : '#ffffff';
}
