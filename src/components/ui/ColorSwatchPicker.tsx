'use client';

import { useEffect, useRef, useState } from 'react';
import type { ReactNode, CSSProperties } from 'react';
import { Popover } from '@/components/harbor/controls';

interface ColorSwatchPickerProps {
  color: string;
  isOverridden: boolean;
  onChange: (hex: string) => void;
  onReset?: () => void;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
  title?: string;
  disabled?: boolean;
  /** Stop clicks on the trigger from bubbling to a parent (e.g. row-level toggles). */
  stopPropagation?: boolean;
}

// A spread of hues at one weight, then two neutrals: enough to tell a dozen layers apart.
const PRESETS = [
  '#E74C3C', '#E67E22', '#F39C12', '#D4C060', '#2ECC71', '#16A085', '#1ABC9C', '#3498DB',
  '#4F92E8', '#8E44AD', '#A07CC0', '#D35400', '#E07850', '#C0392B', '#34495E', '#94A3B8',
];

const HEX = /^#?[0-9a-fA-F]{6}$/;
const toInputHex = (c: string) => (HEX.test(c) ? (c.startsWith('#') ? c : `#${c}`).toLowerCase() : '#000000');

/**
 * A swatch that opens the house colour pop-up.
 * - `children` is the visible trigger (the swatch); without it a default swatch is drawn.
 * - `onChange` fires with the new hex once a colour is settled on: a preset click, a typed hex
 *   on Enter or blur, or the system picker closing.
 * - `onReset` adds a Reset button to the pop-up while `isOverridden` is true.
 */
export function ColorSwatchPicker({
  color,
  isOverridden,
  onChange,
  onReset,
  className,
  style,
  children,
  title,
  disabled,
  stopPropagation = true,
}: ColorSwatchPickerProps) {
  const triggerRef = useRef<HTMLSpanElement>(null);
  const nativeRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(color);

  useEffect(() => {
    setTyped(color);
    if (nativeRef.current) nativeRef.current.value = toInputHex(color);
  }, [color, open]);

  // The system picker reports every drag as `input`; only its `change` (the picker closing) is a
  // settled colour. React's onChange is the former, so listen for the latter directly.
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  useEffect(() => {
    const el = nativeRef.current;
    if (!open || !el) return;
    const settle = () => onChangeRef.current(el.value);
    el.addEventListener('change', settle);
    return () => el.removeEventListener('change', settle);
  }, [open]);

  const commitTyped = () => {
    const t = typed.trim();
    if (!HEX.test(t)) return setTyped(color);
    const hex = (t.startsWith('#') ? t : `#${t}`).toLowerCase();
    if (hex !== color.toLowerCase()) onChange(hex);
  };

  const trigger = children ?? (
    <span
      className={className ?? 'hb-sw'}
      style={{ backgroundColor: color, ...style }}
    />
  );

  return (
    <>
      <span
        ref={triggerRef}
        title={title}
        onMouseDown={(e) => { if (stopPropagation) e.stopPropagation(); }}
        onClick={(e) => {
          if (stopPropagation) e.stopPropagation();
          if (!disabled) setOpen((o) => !o);
        }}
        className="inline-flex items-center"
        style={{ cursor: disabled ? 'default' : 'pointer' }}
      >
        {trigger}
      </span>
      {open && (
        <Popover anchor={triggerRef.current} onClose={() => setOpen(false)} className="px-[9px] pt-2 pb-2 flex flex-col gap-2">
          <div className="grid grid-cols-8 gap-[3px]">
            {PRESETS.map((c) => {
              const on = c.toLowerCase() === color.toLowerCase();
              return (
                <button
                  key={c}
                  type="button"
                  title={c}
                  onClick={() => onChange(c.toLowerCase())}
                  className="w-[15px] h-[15px] rounded-[1px] border p-0"
                  style={{
                    backgroundColor: c,
                    borderColor: on ? 'var(--hb-ink-1)' : 'var(--hb-field-line)',
                    boxShadow: on ? 'inset 0 0 0 1.5px var(--hb-page)' : undefined,
                  }}
                />
              );
            })}
          </div>
          <div className="flex items-center gap-1.5">
            <span className="hb-label">Hex</span>
            <input
              className="hb-field hb-field-num"
              style={{ width: 66 }}
              value={typed}
              spellCheck={false}
              onChange={(e) => setTyped(e.target.value)}
              onBlur={commitTyped}
              onKeyDown={(e) => { if (e.key === 'Enter') commitTyped(); }}
            />
            <input
              ref={nativeRef}
              type="color"
              defaultValue={toInputHex(color)}
              title="Any other colour"
              className="w-[19px] h-[19px] p-0 border border-hb-field-line rounded-[2px] bg-transparent cursor-pointer"
            />
            <span className="flex-1" />
            {isOverridden && onReset && (
              <button type="button" className="hb-btn hb-btn-sm" onClick={() => { onReset(); setOpen(false); }}>
                Reset
              </button>
            )}
          </div>
        </Popover>
      )}
    </>
  );
}
