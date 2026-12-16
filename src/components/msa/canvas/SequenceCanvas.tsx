'use client';

// The alignment, drawn on canvas. Replaces <nightingale-navigation> + <nightingale-msa>
// (ResizableMSAContainer) behind the same props and the same imperative handle, so the panel
// above it and the Mol* sync around it are unchanged.
//
// Layout: a head that stays put (the window slider over the position ruler) and, under it, ONE
// vertical scroller holding the label gutter and the grid canvas side by side. The two share row
// heights and scroll together natively, so labels cannot drift from their rows. The row the
// pointer is on in the grid is marked in the gutter too (data-hov), so the hover band runs
// across both.
//
// State that changes per pointer move (the view window, hover, pin, selection, cell colours)
// lives in refs and is drawn in one requestAnimationFrame; React renders only on layout changes.
//
// Pointer: drag pans, ctrl/cmd + wheel zooms about the cursor, a sideways wheel pans, a click
// reports the residue and whether Shift was held (a drag does not), dragging the ruler selects a
// range and reports it on release, double-clicking the selection zooms to it, Esc clears it. The
// overview's window drags and resizes.

import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { MSALabels } from '../MSALabels';
import type { MsaSequence } from '@/store/slices/sequence_registry';
import { computeConservation, inkOn, isGap, paintCell, type SeqTokens } from './schemes';

export interface SequenceCanvasProps {
  sequences: MsaSequence[];
  conservationSequences?: MsaSequence[];
  maxLength: number;
  colorScheme?: string;
  rowHeight?: number;
  showLabels?: boolean;
  onResidueHover?: (seqId: string, position: number) => void;
  onResidueLeave?: () => void;
  /** `additive`: Shift was held, so the residue joins the selection instead of replacing it. */
  onResidueClick?: (seqId: string, position: number, additive: boolean) => void;
  /** The ruler's range once its drag ends; 0-based columns, inclusive. */
  onRangeSelect?: (start: number, end: number) => void;
  /** The ruler's range was dropped (a click on the ruler, or Esc). */
  onRangeClear?: () => void;
  onDisplayRangeChange?: (start: number, end: number) => void;
  onContextMenu?: (e: React.MouseEvent) => void;

  visibleChainKeys?: Set<string>;
  onToggleChainVisibility?: (chainKey: string) => void;
  onSoloChain?: (chainKey: string) => void;

  expandedSequences?: Set<string>;
  onToggleExpand?: (seqId: string) => void;
  onAddAlignment?: () => void;

  primaryPdbId?: string | null;
  primaryChainId?: string | null;
  onRemoveAlignedChain?: (chainKey: string) => void;

  /** Whether the reference sequences are shown; the gutter's Reference head toggles it. */
  showMasters?: boolean;
  onShowMastersChange?: (checked: boolean) => void;
}

/** Columns are 0-based except where a method says 1-based (the two nightingale took that way). */
export interface SequenceCanvasHandle {
  redraw: () => void;
  /** 1-based, inclusive. */
  jumpToRange: (start: number, end: number) => void;
  setColorScheme: (scheme: string) => void;
  /** A column band over every row; 1-based, inclusive. */
  setHighlight: (start: number, end: number) => void;
  setCellHighlight: (row: number, column: number) => void;
  setCrosshairHighlight: (row: number, column: number) => void;
  clearHighlight: () => void;
  /** The pinned residue: stays until cleared. */
  setSelectionHighlight: (row: number, column: number) => void;
  /** Every selected residue; the last one is the pin (it carries the column line and the flag). */
  setSelectionCells: (cells: Array<{ row: number; column: number }>) => void;
  clearSelectionHighlight: () => void;
  /** Drop the ruler's range without reporting it. */
  clearRangeSelection: () => void;
  applyPositionColors: (colors: Record<number, string>) => void;
  /** `{ "row-column": colour }`; a colour may be a hex or a `var(--token)`. */
  applyCellColors: (colors: Record<string, string>) => void;
  clearPositionColors: () => void;
}

const MINI_H = 16; // the window slider; it used to be 30 with a per-column variability bar plot
const RULER_H = 20;
const HEAD_H = MINI_H + RULER_H;
const HANDLE_W = 4;
const MAX_CELL = 18; // the closest zoom: a residue cell this wide
const LETTERS_FROM = 7.5; // cells narrower than this are drawn without their letter
const DEFAULT_ROW_H = 18;
const GUTTER_W = 214; // the label gutter, until the user drags its edge

// A head is a group's title row (a named spacer): blank in the grid but for its rule.
type RowKind = 'seq' | 'track' | 'spacer' | 'head';
const isBlank = (kind: RowKind | undefined) => kind === undefined || kind === 'spacer' || kind === 'head';

interface View {
  a: number; // first visible column (fractional)
  b: number; // one past the last
  hl: { c0: number; c1: number; row: number | null } | null;
  pin: { row: number; col: number } | null;
  picks: Array<{ row: number; col: number }>; // the other selected residues
  sel: { a: number; b: number } | null;
  hoverRow: number;
  cells: Map<number, Map<number, string>>;
  cols: Map<number, string>;
  scheme: string;
  range: [number, number];
}

function tickStep(pxPerColumn: number): number {
  for (const s of [1, 2, 5, 10, 20, 50, 100, 200, 500]) if (s * pxPerColumn >= 46) return s;
  return 1000;
}

export const SequenceCanvas = forwardRef<SequenceCanvasHandle, SequenceCanvasProps>(function SequenceCanvas(props, ref) {
  const {
    sequences,
    conservationSequences,
    maxLength,
    colorScheme = 'custom-position',
    rowHeight = DEFAULT_ROW_H,
    showLabels = true,
    onContextMenu,
    visibleChainKeys,
    onToggleChainVisibility,
    onSoloChain,
    expandedSequences,
    onToggleExpand,
    onAddAlignment,
    primaryPdbId,
    primaryChainId,
    onRemoveAlignedChain,
    showMasters,
    onShowMastersChange,
  } = props;

  const outerRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLCanvasElement>(null);
  const gridRef = useRef<HTMLCanvasElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const windowRef = useRef<HTMLSpanElement>(null);

  const [availableWidth, setAvailableWidth] = useState(0);
  const [userLabelWidth, setUserLabelWidth] = useState<number | null>(null);
  const effectiveLabelWidth = userLabelWidth ?? GUTTER_W;
  const gutterW = showLabels ? effectiveLabelWidth + HANDLE_W : 0;
  const trackW = Math.max(0, Math.floor(availableWidth - gutterW));
  const gridH = sequences.length * rowHeight;

  const rowKinds = useMemo<RowKind[]>(
    () => sequences.map((s) => (s.originType === 'spacer' ? (s.name ? 'head' : 'spacer') : /[A-Za-z]/.test(s.sequence) ? 'seq' : 'track')),
    [sequences],
  );
  const conservation = useMemo(() => {
    const source = conservationSequences?.length ? conservationSequences : sequences.filter((_, i) => rowKinds[i] === 'seq');
    return computeConservation(source);
  }, [conservationSequences, sequences, rowKinds]);

  // What draw() and the pointer handlers read: always the latest, never a stale closure.
  const live = useRef({ props, sequences, rowKinds, conservation, trackW, rowHeight, gridH, maxLength });
  live.current = { props, sequences, rowKinds, conservation, trackW, rowHeight, gridH, maxLength };

  const view = useRef<View>({
    a: 0, b: maxLength, hl: null, pin: null, picks: [], sel: null, hoverRow: -1,
    cells: new Map(), cols: new Map(), scheme: colorScheme, range: [1, maxLength],
  }).current;

  // ── Drawing ───────────────────────────────────────────────────────────────
  const raf = useRef(0);

  const draw = useCallback(() => {
    raf.current = 0;
    const head = headRef.current;
    const grid = gridRef.current;
    const { sequences: seqs, rowKinds: kinds, conservation: cons, trackW: W, rowHeight: rowH, gridH: H, maxLength: N } = live.current;
    if (!head || !grid || W <= 0 || N <= 0) return;

    const cs = getComputedStyle(grid);
    const tok = (name: string) => cs.getPropertyValue(name).trim();
    const resolve = (color: string) => (color.startsWith('var(') ? tok(color.slice(4, color.indexOf(')')).split(',')[0].trim()) : color);
    const K = {
      page: tok('--hb-page') || '#ffffff', line: tok('--hb-line'), rule: tok('--hb-head-rule'), hover: tok('--hb-hover'),
      accent: tok('--hb-accent') || '#4a8fd4', ink3: tok('--hb-ink-3'), ink4: tok('--hb-ink-4'), gap: tok('--hb-seq-gap'),
    };
    const T: SeqTokens = {
      band: tok('--hb-seq-band'), ink: tok('--hb-seq-ink'), amb: tok('--hb-seq-amb'),
      sub1: tok('--hb-seq-sub-1'), sub2: tok('--hb-seq-sub-2'), sub3: tok('--hb-seq-sub-3'),
    };
    const monoFace = tok('--font-ibm-plex-mono') || 'ui-monospace, monospace';
    const mono = (weight: number, px: number) => `${weight} ${px}px ${monoFace}`;

    const dpr = window.devicePixelRatio || 1;
    const snap = (v: number) => Math.round(v * dpr) / dpr;
    const fit = (cv: HTMLCanvasElement, w: number, h: number) => {
      const pw = Math.round(w * dpr);
      const ph = Math.round(h * dpr);
      if (cv.width !== pw || cv.height !== ph) {
        cv.width = pw;
        cv.height = ph;
      }
      const cx = cv.getContext('2d')!;
      cx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cx.clearRect(0, 0, w, h);
      cx.textAlign = 'center';
      cx.textBaseline = 'middle';
      return cx;
    };

    const span = view.b - view.a;
    const cw = W / span;
    const X = (c: number) => snap((c - view.a) * cw);
    const c0 = Math.max(0, Math.floor(view.a));
    const c1 = Math.min(N, Math.ceil(view.b));
    const letters = cw >= LETTERS_FROM;
    const fontPx = Math.min(10.5, cw * 0.92);
    const inset = cw >= 4 ? 0.5 : 0; // a hair between cells once they are wide enough to tell apart

    // ── The grid ──
    const g = fit(grid, W, Math.max(H, 1));
    if (view.hoverRow >= 0 && !isBlank(kinds[view.hoverRow])) {
      g.fillStyle = K.hover;
      g.fillRect(0, view.hoverRow * rowH, W, rowH);
    }
    for (let r = 0; r < seqs.length; r++) {
      const kind = kinds[r];
      if (kind === 'spacer') continue;
      const y = r * rowH;
      if (kind === 'head') {
        // The gutter's section rule, carried on to the far edge.
        g.fillStyle = K.rule;
        g.fillRect(0, y + Math.floor(rowH / 2), W, 1);
        continue;
      }
      const over = view.cells.get(r);
      if (kind === 'track') {
        // A track: its marks stand on a hairline. The line is kept off the row's centre, which the
        // export page samples to rebuild the grid as vectors (exportCapture.captureMsaVectorSvg).
        g.fillStyle = K.line;
        g.fillRect(0, y + rowH - 3, W, 1);
        if (over) {
          for (const [c, color] of over) {
            if (c < c0 || c >= c1) continue;
            const x = X(c);
            g.fillStyle = resolve(color);
            g.fillRect(x, y + 3, Math.max(X(c + 1) - x - inset, 2), rowH - 6);
          }
        }
        continue;
      }
      const seq = seqs[r].sequence;
      const top = y + 1.5;
      const hh = rowH - 3;
      for (let c = c0; c < c1; c++) {
        const ch = seq[c];
        const x = X(c);
        const w = Math.max(X(c + 1) - x, 0.5);
        const forced = over?.get(c) ?? view.cols.get(c);
        if (isGap(ch)) {
          if (forced) {
            g.fillStyle = resolve(forced);
            g.fillRect(x, top, w - inset, hh);
          } else if (cw >= 3) {
            g.fillStyle = K.gap;
            g.fillRect(x + w * 0.25, y + Math.floor(rowH / 2), w * 0.5, 1);
          }
          continue;
        }
        const p = forced ? { fill: resolve(forced), alpha: 1, ink: null, strong: true } : paintCell(view.scheme, ch, c, cons, T);
        if (p.fill) {
          g.globalAlpha = p.alpha;
          g.fillStyle = p.fill;
          g.fillRect(x, top, w - (letters ? inset : 0), hh);
          g.globalAlpha = 1;
        }
        if (letters) {
          g.font = mono(p.strong ? 600 : 400, fontPx);
          g.fillStyle = p.ink ?? (p.fill ? inkOn(p.fill, p.alpha, K.page) : T.ink);
          g.fillText(ch, x + w / 2, y + rowH / 2 + 0.5);
        }
      }
    }

    // ── The head: the window slider over the whole alignment, then the ruler ──
    const h = fit(head, W, HEAD_H);
    const MX = (c: number) => snap((c / N) * W);
    const miniStep = tickStep(W / N);
    h.font = mono(400, 8);
    for (let p = miniStep; p <= N; p += miniStep) {
      const x = MX(p - 0.5);
      h.fillStyle = K.line;
      h.fillRect(x, MINI_H - 4, 1, 3);
      h.fillStyle = K.ink4;
      h.fillText(String(p), x, 6);
    }
    h.fillStyle = K.line;
    h.fillRect(0, MINI_H - 1, W, 1);
    h.fillStyle = K.accent;
    if (view.sel) {
      const sa = Math.min(view.sel.a, view.sel.b);
      const sb = Math.max(view.sel.a, view.sel.b) + 1;
      h.fillRect(MX(sa), MINI_H - 3, Math.max(MX(sb) - MX(sa), 2), 3);
    }
    if (view.pin) h.fillRect(MX(view.pin.col + 0.5), 1, 1, MINI_H - 2);
    if (view.hl) {
      h.globalAlpha = 0.6;
      h.fillRect(MX(view.hl.c0 + 0.5), 1, 1, MINI_H - 2);
      h.globalAlpha = 1;
    }
    const wx0 = MX(view.a);
    const wx1 = MX(view.b);
    h.globalAlpha = 0.12;
    h.fillRect(wx0, 1, wx1 - wx0, MINI_H - 3);
    h.globalAlpha = 1;
    h.strokeStyle = K.accent;
    h.lineWidth = 1;
    h.strokeRect(wx0 + 0.5, 1.5, Math.max(wx1 - wx0 - 1, 2), MINI_H - 4);
    h.fillRect(wx0, 4, 2, MINI_H - 9);
    h.fillRect(wx1 - 2, 4, 2, MINI_H - 9);

    const ry = MINI_H;
    const step = tickStep(cw);
    const minor = step >= 10 ? step / 5 : step >= 5 ? 1 : 0;
    const every = minor || step;
    h.font = mono(400, 9);
    for (let p = Math.ceil((c0 + 1) / every) * every; p <= c1; p += every) {
      const x = X(p - 0.5);
      const major = p % step === 0;
      h.fillStyle = major ? K.ink4 : K.line;
      h.fillRect(x, ry + RULER_H - (major ? 5 : 3), 1, major ? 5 : 3);
      if (major) {
        h.fillStyle = K.ink3;
        h.fillText(String(p), x, ry + 7);
      }
    }
    const flag = (col: number, filled: boolean) => {
      if (col < c0 || col >= c1) return;
      const x = X(col);
      const w = Math.max(X(col + 1) - x, 1);
      h.font = mono(500, 9);
      const label = String(col + 1);
      const tw = h.measureText(label).width + 8;
      const fx = Math.max(0, Math.min(W - tw, x + w / 2 - tw / 2));
      h.fillStyle = filled ? K.accent : K.page;
      h.fillRect(fx, ry + 1, tw, 13);
      if (!filled) {
        h.strokeStyle = K.accent;
        h.strokeRect(fx + 0.5, ry + 1.5, tw - 1, 12);
      }
      h.fillStyle = filled ? '#ffffff' : K.accent;
      h.fillText(label, fx + tw / 2, ry + 8);
    };

    // ── Overlays: the selection, the pin, the hovered column ──
    if (view.sel) {
      const sa = Math.min(view.sel.a, view.sel.b);
      const sb = Math.max(view.sel.a, view.sel.b) + 1;
      const x0 = X(sa);
      const x1 = X(sb);
      g.fillStyle = K.accent;
      g.globalAlpha = 0.1;
      g.fillRect(x0, 0, x1 - x0, H);
      g.globalAlpha = 1;
      g.fillRect(x0, 0, 1, H);
      g.fillRect(x1 - 1, 0, 1, H);
      h.fillStyle = K.accent;
      h.fillRect(x0, ry + RULER_H - 2, x1 - x0, 2);
    }
    for (const pick of view.picks) {
      if (pick.col < c0 || pick.col >= c1) continue;
      const x = X(pick.col);
      const w = Math.max(X(pick.col + 1) - x, 1);
      g.fillStyle = K.accent;
      g.globalAlpha = 0.18;
      g.fillRect(x, pick.row * rowH, w, rowH);
      g.globalAlpha = 1;
      g.strokeStyle = K.accent;
      g.lineWidth = 1;
      g.strokeRect(x + 0.5, pick.row * rowH + 0.5, Math.max(w - 1, 1), rowH - 1);
    }
    if (view.pin && view.pin.col >= c0 && view.pin.col < c1) {
      const x = X(view.pin.col);
      const w = Math.max(X(view.pin.col + 1) - x, 1);
      g.fillStyle = K.accent;
      g.globalAlpha = 0.45;
      g.fillRect(snap(x + w / 2), 0, 1, H);
      g.globalAlpha = 1;
      g.strokeStyle = K.accent;
      g.lineWidth = 1.5;
      g.strokeRect(x + 0.75, view.pin.row * rowH + 0.75, Math.max(w - 1.5, 1.5), rowH - 1.5);
    }
    if (view.hl) {
      const hc0 = Math.max(view.hl.c0, c0);
      const hc1 = Math.min(view.hl.c1 + 1, c1);
      if (hc1 > hc0) {
        const x = X(hc0);
        const w = Math.max(X(hc1) - x, 1);
        g.fillStyle = K.accent;
        g.globalAlpha = 0.13;
        g.fillRect(x, 0, w, H);
        if (cw >= 5) {
          g.globalAlpha = 0.55;
          g.fillRect(x, 0, 1, H);
          g.fillRect(x + w - 1, 0, 1, H);
        }
        if (view.hl.row !== null) {
          g.globalAlpha = 0.28;
          g.fillRect(x, view.hl.row * rowH, w, rowH);
        }
        g.globalAlpha = 1;
      }
    }
    if (view.pin) flag(view.pin.col, true);
    if (view.hl && view.hl.c0 === view.hl.c1 && view.hl.c0 !== view.pin?.col) flag(view.hl.c0, false);
  }, [view]);

  const requestDraw = useCallback(() => {
    if (!raf.current) raf.current = requestAnimationFrame(draw);
  }, [draw]);

  // ── The view window ───────────────────────────────────────────────────────
  const minSpan = useCallback(() => {
    const { trackW: W, maxLength: N } = live.current;
    return Math.min(N, Math.max(1, (W || 800) / MAX_CELL));
  }, []);

  const setView = useCallback((a: number, b: number) => {
    const N = live.current.maxLength;
    const span = Math.min(N, Math.max(minSpan(), b - a));
    a = Math.max(0, Math.min(N - span, a));
    view.a = a;
    view.b = a + span;
    const start = Math.floor(view.a) + 1;
    const end = Math.min(N, Math.ceil(view.b));
    if (windowRef.current) windowRef.current.textContent = `${start}–${end}`;
    if (start !== view.range[0] || end !== view.range[1]) {
      view.range = [start, end];
      live.current.props.onDisplayRangeChange?.(start, end);
    }
    requestDraw();
  }, [view, minSpan, requestDraw]);

  /** As setView, but a range narrower than the closest zoom is centred in the window. */
  const goTo = useCallback((a: number, b: number) => {
    const m = minSpan();
    if (b - a < m) {
      a -= (m - (b - a)) / 2;
      b = a + m;
    }
    setView(a, b);
  }, [minSpan, setView]);

  // ── The handle ────────────────────────────────────────────────────────────
  useImperativeHandle(ref, () => ({
    redraw: requestDraw,
    jumpToRange: (start, end) => goTo(start - 1, end),
    setColorScheme: (scheme) => {
      view.scheme = scheme;
      requestDraw();
    },
    setHighlight: (start, end) => {
      view.hl = { c0: start - 1, c1: end - 1, row: null };
      requestDraw();
    },
    setCellHighlight: (row, column) => {
      view.hl = { c0: column, c1: column, row };
      requestDraw();
    },
    setCrosshairHighlight: (row, column) => {
      view.hl = { c0: column, c1: column, row };
      requestDraw();
    },
    clearHighlight: () => {
      view.hl = null;
      requestDraw();
    },
    setSelectionHighlight: (row, column) => {
      view.pin = { row, col: column };
      view.picks = [];
      requestDraw();
    },
    setSelectionCells: (cells) => {
      const last = cells[cells.length - 1];
      view.pin = last ? { row: last.row, col: last.column } : null;
      view.picks = cells.slice(0, -1).map((c) => ({ row: c.row, col: c.column }));
      requestDraw();
    },
    clearSelectionHighlight: () => {
      view.pin = null;
      view.picks = [];
      requestDraw();
    },
    clearRangeSelection: () => {
      view.sel = null;
      requestDraw();
    },
    applyCellColors: (colors) => {
      const cells = new Map<number, Map<number, string>>();
      for (const key in colors) {
        const dash = key.indexOf('-');
        const row = Number(key.slice(0, dash));
        const col = Number(key.slice(dash + 1));
        let r = cells.get(row);
        if (!r) cells.set(row, (r = new Map()));
        r.set(col, colors[key]);
      }
      view.cells = cells;
      view.cols = new Map();
      requestDraw();
    },
    applyPositionColors: (colors) => {
      view.cols = new Map(Object.entries(colors).map(([c, color]) => [Number(c), color]));
      view.cells = new Map();
      requestDraw();
    },
    clearPositionColors: () => {
      view.cells = new Map();
      view.cols = new Map();
      requestDraw();
    },
  }), [view, goTo, requestDraw]);

  // ── What makes it draw again ──────────────────────────────────────────────
  useEffect(() => {
    view.scheme = colorScheme;
    requestDraw();
  }, [colorScheme, view, requestDraw]);

  const lastLength = useRef(maxLength);
  useEffect(() => {
    // New rows, a new width or a new length: keep the window within the new bounds; a window that
    // showed everything still does.
    const wasFull = view.a <= 0 && view.b >= lastLength.current;
    lastLength.current = maxLength;
    if (wasFull) setView(0, maxLength);
    else setView(view.a, view.b);
  }, [sequences, conservation, trackW, rowHeight, maxLength, view, setView]);

  useEffect(() => {
    const el = outerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width > 0) setAvailableWidth(width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    // The theme and the face are read at draw time: draw again when either arrives.
    const themed = new MutationObserver(requestDraw);
    themed.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
    document.fonts?.ready.then(requestDraw);
    return () => {
      themed.disconnect();
      if (raf.current) cancelAnimationFrame(raf.current);
      raf.current = 0;
    };
  }, [requestDraw]);

  // ── Pointer: the grid ─────────────────────────────────────────────────────
  const columnAt = useCallback((clientX: number, el: HTMLElement) => {
    const box = el.getBoundingClientRect();
    const x = clientX - box.left;
    const col = Math.floor(view.a + (x / box.width) * (view.b - view.a));
    return { x, width: box.width, col: Math.max(0, Math.min(live.current.maxLength - 1, col)) };
  }, [view]);

  const hovered = useRef<{ row: number; col: number } | null>(null);
  const dragging = useRef(false);

  /** Mark the gutter's label of the row the pointer is on in the grid (-1: none). */
  const markGutterRow = useCallback((row: number) => {
    const gutter = gutterRef.current;
    if (!gutter) return;
    gutter.querySelector('[data-hov]')?.removeAttribute('data-hov');
    if (row >= 0) gutter.querySelector(`[data-r="${row}"]`)?.setAttribute('data-hov', '');
  }, []);

  const leave = useCallback(() => {
    if (!hovered.current && view.hoverRow < 0 && !view.hl) return;
    hovered.current = null;
    view.hoverRow = -1;
    view.hl = null;
    markGutterRow(-1);
    requestDraw();
    live.current.props.onResidueLeave?.();
  }, [view, requestDraw, markGutterRow]);

  const onGridMove = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    if (dragging.current) return;
    const { sequences: seqs, rowKinds: kinds, rowHeight: rowH } = live.current;
    const { col } = columnAt(e.clientX, e.currentTarget);
    const row = Math.floor((e.clientY - e.currentTarget.getBoundingClientRect().top) / rowH);
    if (row < 0 || row >= seqs.length || isBlank(kinds[row])) return leave();
    if (hovered.current?.row === row && hovered.current.col === col) return;
    if (hovered.current?.row !== row) markGutterRow(row);
    hovered.current = { row, col };
    view.hoverRow = row;
    view.hl = { c0: col, c1: col, row: kinds[row] === 'seq' ? row : null };
    requestDraw();
    live.current.props.onResidueHover?.(seqs[row].id, col);
  }, [view, columnAt, leave, requestDraw, markGutterRow]);

  const onGridDown = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    const start = { x: e.clientX, a: view.a, b: view.b };
    const at = columnAt(e.clientX, el);
    const row = Math.floor((e.clientY - el.getBoundingClientRect().top) / live.current.rowHeight);
    let moved = false;
    const onMove = (ev: MouseEvent) => {
      if (!moved && Math.abs(ev.clientX - start.x) <= 3) return;
      moved = true;
      dragging.current = true;
      el.style.cursor = 'grabbing';
      const d = ((ev.clientX - start.x) / at.width) * (start.b - start.a);
      setView(start.a - d, start.b - d);
    };
    const onUp = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      dragging.current = false;
      el.style.cursor = '';
      if (moved) return; // a drag is not a click
      const { sequences: seqs, rowKinds: kinds } = live.current;
      if (row >= 0 && row < seqs.length && !isBlank(kinds[row])) live.current.props.onResidueClick?.(seqs[row].id, at.col, ev.shiftKey);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, [view, columnAt, setView]);

  const ready = availableWidth > 0 && sequences.length > 0;
  useEffect(() => {
    // Native listeners: React's wheel handler is passive and cannot stop the page from zooming.
    if (!ready) return;
    const els = [gridRef.current, headRef.current].filter(Boolean) as HTMLCanvasElement[];
    const onWheel = (e: WheelEvent) => {
      const el = e.currentTarget as HTMLCanvasElement;
      const span = view.b - view.a;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const { x, width } = columnAt(e.clientX, el);
        const fx = x / width;
        const anchor = view.a + fx * span;
        const next = Math.min(live.current.maxLength, Math.max(minSpan(), span * Math.exp(e.deltaY * 0.01)));
        setView(anchor - fx * next, anchor - fx * next + next);
      } else if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) {
        e.preventDefault();
        const d = ((e.shiftKey ? e.deltaY : e.deltaX) / el.clientWidth) * span;
        setView(view.a + d, view.b + d);
      }
    };
    els.forEach((el) => el.addEventListener('wheel', onWheel, { passive: false }));
    return () => els.forEach((el) => el.removeEventListener('wheel', onWheel));
  }, [ready, view, columnAt, minSpan, setView]);

  // ── Pointer: the head (overview above, ruler below) ───────────────────────
  const headZone = (e: { clientY: number; currentTarget: HTMLElement }) =>
    e.clientY - e.currentTarget.getBoundingClientRect().top < MINI_H ? 'mini' : 'ruler';
  const miniColumn = (clientX: number, el: HTMLElement) => {
    const box = el.getBoundingClientRect();
    return ((clientX - box.left) / box.width) * live.current.maxLength;
  };

  const onHeadMove = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    if (dragging.current) return;
    const el = e.currentTarget;
    if (headZone(e) === 'ruler') {
      el.style.cursor = 'col-resize';
      const { col } = columnAt(e.clientX, el);
      if (view.hl?.c0 !== col || view.hl.c1 !== col || view.hl.row !== null) {
        view.hl = { c0: col, c1: col, row: null };
        requestDraw();
      }
      return;
    }
    const c = miniColumn(e.clientX, el);
    const edge = (live.current.maxLength / el.clientWidth) * 5;
    el.style.cursor = Math.abs(c - view.a) < edge || Math.abs(c - view.b) < edge ? 'ew-resize' : c > view.a && c < view.b ? 'grab' : 'pointer';
  }, [view, columnAt, requestDraw]);

  const onHeadDown = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    dragging.current = true;
    let onMove: (ev: MouseEvent) => void;
    let moved = false;
    const zone = headZone(e);
    if (zone === 'ruler') {
      const first = columnAt(e.clientX, el).col;
      const startX = e.clientX;
      onMove = (ev) => {
        if (!moved && Math.abs(ev.clientX - startX) <= 3) return;
        moved = true;
        view.sel = { a: first, b: columnAt(ev.clientX, el).col };
        view.hl = { c0: view.sel.b, c1: view.sel.b, row: null };
        requestDraw();
      };
    } else {
      const c = miniColumn(e.clientX, el);
      const edge = (live.current.maxLength / el.clientWidth) * 5;
      const span = view.b - view.a;
      const kind = Math.abs(c - view.a) < edge ? 'left' : Math.abs(c - view.b) < edge ? 'right' : 'move';
      if (kind === 'move' && (c < view.a || c > view.b)) setView(c - span / 2, c + span / 2);
      const start = { c, a: view.a, b: view.b };
      moved = true;
      onMove = (ev) => {
        const d = miniColumn(ev.clientX, el) - start.c;
        if (kind === 'move') setView(start.a + d, start.b + d);
        else if (kind === 'left') setView(Math.min(start.a + d, start.b - minSpan()), start.b);
        else setView(start.a, Math.max(start.b + d, start.a + minSpan()));
      };
    }
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      dragging.current = false;
      if (!moved && view.sel) {
        view.sel = null; // a plain click on the ruler drops the selection
        requestDraw();
        live.current.props.onRangeClear?.();
      } else if (moved && view.sel && zone === 'ruler') {
        live.current.props.onRangeSelect?.(Math.min(view.sel.a, view.sel.b), Math.max(view.sel.a, view.sel.b));
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, [view, columnAt, minSpan, setView, requestDraw]);

  const onHeadDoubleClick = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    if (headZone(e) === 'mini' || !view.sel) return goTo(0, live.current.maxLength);
    goTo(Math.min(view.sel.a, view.sel.b), Math.max(view.sel.a, view.sel.b) + 1);
  }, [view, goTo]);

  const onHeadLeave = useCallback(() => {
    if (dragging.current || !view.hl || view.hl.row !== null) return;
    view.hl = null;
    requestDraw();
  }, [view, requestDraw]);

  const inside = useRef(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !inside.current || !view.sel) return;
      view.sel = null;
      requestDraw();
      live.current.props.onRangeClear?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, requestDraw]);

  // ── The label gutter's width ──────────────────────────────────────────────
  const onLabelDragStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const start = { x: e.clientX, w: effectiveLabelWidth };
    const onMove = (ev: MouseEvent) => setUserLabelWidth(Math.max(90, Math.min(availableWidth * 0.5, start.w + ev.clientX - start.x)));
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }, [effectiveLabelWidth, availableWidth]);

  if (!ready) {
    return (
      <div ref={outerRef} className="w-full h-full flex items-center justify-center">
        <span className="font-mono text-[10px] text-hb-ink-3">
          {sequences.length === 0 ? 'waiting for sequences' : 'measuring'}
        </span>
      </div>
    );
  }

  return (
    <div
      ref={outerRef}
      className="w-full h-full flex flex-col min-h-0"
      onContextMenu={onContextMenu}
      onMouseEnter={() => { inside.current = true; }}
      onMouseLeave={() => { inside.current = false; }}
    >
      <div className="flex flex-shrink-0 border-b border-hb-line" style={{ height: HEAD_H }}>
        {showLabels && (
          <div className="flex-shrink-0 flex flex-col justify-between pl-3 pr-2 py-[3px]" style={{ width: gutterW }}>
            <div className="flex items-center justify-between">
              <span className="font-mono text-[9px] uppercase tracking-[.07em] text-hb-label-ink">Window</span>
              <span ref={windowRef} className="font-mono text-[9.5px] tabular-nums text-hb-ink-3" />
            </div>
            <div className="flex items-center justify-between">
              <span className="font-mono text-[9px] uppercase tracking-[.07em] text-hb-label-ink">Position</span>
              <span className="font-mono text-[9px] text-hb-ink-4">master</span>
            </div>
          </div>
        )}
        <canvas
          ref={headRef}
          data-msa-head
          style={{ width: trackW, height: HEAD_H, display: 'block' }}
          onMouseMove={onHeadMove}
          onMouseDown={onHeadDown}
          onMouseLeave={onHeadLeave}
          onDoubleClick={onHeadDoubleClick}
        />
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden">
        <div className="flex">
          {showLabels && (
            <>
              <div ref={gutterRef} className="flex-shrink-0" style={{ width: effectiveLabelWidth }}>
                <MSALabels
                  sequences={sequences}
                  rowHeight={rowHeight}
                  scrollTop={0}
                  showMasters={showMasters}
                  onShowMastersChange={onShowMastersChange}
                  visibleChainKeys={visibleChainKeys}
                  onToggleChainVisibility={onToggleChainVisibility}
                  onSoloChain={onSoloChain}
                  expandedSequences={expandedSequences}
                  onToggleExpand={onToggleExpand}
                  onAddAlignment={onAddAlignment}
                  primaryPdbId={primaryPdbId}
                  primaryChainId={primaryChainId}
                  onRemoveAlignedChain={onRemoveAlignedChain}
                />
              </div>
              <div
                className="flex-shrink-0 cursor-col-resize border-l border-hb-line bg-transparent hover:bg-hb-field-hover active:bg-hb-accent transition-colors"
                style={{ width: HANDLE_W }}
                onMouseDown={onLabelDragStart}
              />
            </>
          )}
          <canvas
            ref={gridRef}
            data-msa-grid
            style={{ width: trackW, height: gridH, display: 'block', cursor: 'crosshair', flexShrink: 0 }}
            onMouseMove={onGridMove}
            onMouseDown={onGridDown}
            onMouseLeave={leave}
          />
        </div>
      </div>
    </div>
  );
});
