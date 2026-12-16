'use client';

// The house controls: thin React over the hb-* classes in app/globals.css. A control that is only
// a class (a button, a field, a tag, a pip) has no component here; write the element with its
// class. What is here has structure or behaviour of its own.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/** A section head, the Rule ladder: title, a hairline to the far edge, meta. With `onToggle`
 *  the head opens and closes its section, and a caret before the title shows which. */
export function SectionHead({
  title,
  meta,
  children,
  open,
  onToggle,
}: {
  title: React.ReactNode;
  meta?: React.ReactNode;
  /** Controls set after the rule, before the meta. */
  children?: React.ReactNode;
  open?: boolean;
  onToggle?: () => void;
}) {
  return (
    <div
      className="hb-sec-head"
      role={onToggle ? 'button' : undefined}
      aria-expanded={onToggle ? !!open : undefined}
      tabIndex={onToggle ? 0 : undefined}
      onClick={onToggle}
      onKeyDown={onToggle ? e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle(); } } : undefined}
    >
      {onToggle && <span className="hb-sec-caret" data-open={open ? '' : undefined} aria-hidden />}
      <span className="hb-sec-title">{title}</span>
      <span className="hb-sec-rule" />
      {children}
      {meta != null && meta !== '' && <span className="hb-sec-meta">{meta}</span>}
    </div>
  );
}

/** A label and its control on one line; the label column is 74px wide. */
export function Row({
  label,
  top = false,
  children,
  className = '',
}: {
  label?: React.ReactNode;
  /** Align the label with the first line of a control taller than one line. */
  top?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`hb-row ${top ? 'hb-row-top' : ''} ${className}`}>
      <span className="hb-label">{label}</span>
      {children}
    </div>
  );
}

export interface SegOption<T extends string> {
  value: T;
  label: React.ReactNode;
  title?: string;
  disabled?: boolean;
}

/** A segmented strip: one of a few. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  className = '',
  style,
}: {
  options: Array<SegOption<T>>;
  value: T | null | undefined;
  onChange: (value: T) => void;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <div className={`hb-seg ${className}`} style={style}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className="hb-seg-btn"
          data-on={o.value === value ? '' : undefined}
          disabled={o.disabled}
          title={o.title}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A square check with a mono-caps caption. */
export function Check({
  checked,
  onChange,
  children,
  title,
  className = '',
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children?: React.ReactNode;
  title?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      title={title}
      onClick={() => onChange(!checked)}
      className={`hb-check ${className}`}
    >
      {children != null && <span className="hb-label">{children}</span>}
    </button>
  );
}

/** One row of a facet list: check, name, a hairline bar scaled to the largest count, the count. */
export function FacetRow({
  on,
  onClick,
  name,
  sub,
  count,
  max,
  title,
}: {
  on: boolean;
  onClick: () => void;
  name: React.ReactNode;
  sub?: React.ReactNode;
  count: number;
  max: number;
  title?: string;
}) {
  return (
    <button type="button" className="hb-facet" data-on={on ? '' : undefined} onClick={onClick} title={title}>
      <span className="hb-f-name">
        {name}
        {sub != null && sub !== '' && <i>{sub}</i>}
      </span>
      <span className="hb-f-bar">
        <i style={{ width: `${max > 0 ? ((100 * count) / max).toFixed(1) : 0}%` }} />
      </span>
      <span className="hb-f-n">{count.toLocaleString()}</span>
    </button>
  );
}

/** A glyph from public/glyphs, drawn as a mask over the ink. */
const GREEK_RUN = /([\u03b1-\u03c9]+)/;

/** Text for the uppercase voices (labels, tags, buttons, column heads) that may hold a Greek
 *  family letter: CSS uppercasing turns α, β, γ into Α, Β, Γ, which read as Latin A, B and a
 *  Cyrillic letter. This keeps the Greek run as written. */
/** The mark for "working, wait": a strip of cells with a pulse running along it, and what is
 *  being waited for beside it. Use it wherever the page would otherwise say "loading" or
 *  "thinking" in still text. `lg` is the three-row lattice for an empty stage or panel; with
 *  `timer` it also counts the seconds once the wait is long enough to wonder about. */
export function Busy({
  label,
  size = 'sm',
  timer = false,
  className = '',
}: {
  label?: React.ReactNode;
  size?: 'sm' | 'lg';
  timer?: boolean;
  className?: string;
}) {
  const lg = size === 'lg';
  const rows = lg ? 3 : 1;
  const cols = lg ? 11 : 5;
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!timer) return;
    const started = Date.now();
    const id = setInterval(() => setSeconds(Math.round((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(id);
  }, [timer]);

  const cells: React.ReactNode[] = [];
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      // Each row lags the one above, so the pulse crosses the lattice on a slant.
      cells.push(<i key={`${c}.${r}`} style={{ animationDelay: `${(c + r) * 95 - 1250}ms` }} />);
    }
  }
  return (
    <span className={`${lg ? 'hb-busy-wrap hb-busy-wrap-lg' : 'hb-busy-wrap'} ${className}`} role="status">
      <span className={lg ? 'hb-busy hb-busy-lg' : 'hb-busy'} aria-hidden>{cells}</span>
      {(label || (timer && seconds >= 4)) && (
        <span>
          {label}
          {timer && seconds >= 4 && <span className="hb-busy-time"> · {seconds} s</span>}
        </span>
      )}
    </span>
  );
}

export function keepGreek(text: string): React.ReactNode {
  if (!GREEK_RUN.test(text)) return text;
  return text.split(GREEK_RUN).map((part, i) =>
    i % 2 ? <span key={i} style={{ textTransform: 'none' }}>{part}</span> : part);
}

// Whole class names, on purpose: these rules live in Tailwind's components layer, and
// Tailwind drops any class it cannot find spelled out in the source. Built as
// `hb-gr-${name}` they were all dropped, the mask was unset and the glyph was a solid box.
const GLYPH_CLASS = {
  tubulin: 'hb-gr-tubulin',
  dimer: 'hb-gr-dimer',
  mt: 'hb-gr-mt',
  lattice: 'hb-gr-lattice',
} as const;

export function Glyph({
  name,
  size = 22,
  ink,
  className = '',
  title,
}: {
  name: 'tubulin' | 'dimer' | 'mt' | 'lattice';
  size?: number;
  ink?: string;
  className?: string;
  title?: string;
}) {
  return (
    <span
      className={`hb-gr ${GLYPH_CLASS[name]} ${className}`}
      title={title}
      style={{ width: size, height: size, ...(ink ? ({ ['--gr-ink' as string]: ink } as React.CSSProperties) : null) }}
    />
  );
}

/** What floats: a pop-up anchored to an element, portal-rendered so it can leave its card. It
 *  opens under the anchor (above it when there is no room), keeps inside the window, and closes
 *  on a press outside or Esc. A press on the anchor itself is left to the anchor's own handler. */
export function Popover({
  anchor,
  onClose,
  children,
  width,
  matchWidth = false,
  align = 'left',
  className = '',
}: {
  anchor: HTMLElement | null;
  onClose: () => void;
  children: React.ReactNode;
  width?: number;
  /** At least as wide as the anchor. */
  matchWidth?: boolean;
  align?: 'left' | 'right';
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; minWidth?: number } | null>(null);

  useLayoutEffect(() => {
    if (!anchor) return;
    const place = () => {
      const a = anchor.getBoundingClientRect();
      const el = ref.current;
      const w = el?.offsetWidth ?? width ?? a.width;
      const h = el?.offsetHeight ?? 0;
      const margin = 6;
      let left = align === 'right' ? a.right - w : a.left;
      left = Math.max(margin, Math.min(left, window.innerWidth - w - margin));
      let top = a.bottom + 3;
      if (top + h > window.innerHeight - margin && a.top - h - 3 > margin) top = a.top - h - 3;
      setPos({ top, left, minWidth: matchWidth ? a.width : undefined });
    };
    place();
    // Once more after the first paint, when the pop-up's own size is known.
    const raf = requestAnimationFrame(place);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [anchor, width, matchWidth, align]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || anchor?.contains(t)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [anchor, onClose]);

  if (!anchor || typeof document === 'undefined') return null;
  return createPortal(
    <div
      ref={ref}
      className={`hb-pop fixed z-[1000] ${className}`}
      style={{ top: pos?.top ?? 0, left: pos?.left ?? 0, width, minWidth: pos?.minWidth, visibility: pos ? 'visible' : 'hidden' }}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </div>,
    document.body,
  );
}
