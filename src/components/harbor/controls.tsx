'use client';

// The house controls: thin React over the hb-* classes in app/globals.css. A control that is only
// a class (a button, a field, a tag, a pip) has no component here; write the element with its
// class. What is here has structure or behaviour of its own.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/** A section head, the Rule ladder: title, a hairline to the far edge, meta. */
export function SectionHead({
  title,
  meta,
  children,
}: {
  title: React.ReactNode;
  meta?: React.ReactNode;
  /** Controls set after the rule, before the meta. */
  children?: React.ReactNode;
}) {
  return (
    <div className="hb-sec-head">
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
      className={`hb-gr hb-gr-${name} ${className}`}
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
