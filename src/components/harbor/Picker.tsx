'use client';

// The house pickers: a field that holds its chosen values as tags and opens a searchable list
// (MultiPicker) or a searchable tree (TreePicker). They stand where Ant Design's Select and
// TreeSelect stood.

import { useMemo, useRef, useState } from 'react';
import { Busy, keepGreek, Popover } from './controls';

const MAX_SHOWN = 200;

export interface PickOption {
  value: string;
  label: string;
  count?: number;
  /** Set before the label: a pip or a swatch keyed to what the option is drawn with. */
  lead?: React.ReactNode;
  /** What the option's tag in the field reads, when shorter than its label. */
  tag?: string;
}

/** Many of a list. With `freeEntry` the list is optional and Enter adds what was typed. */
export function MultiPicker({
  options = [],
  value,
  onChange,
  placeholder = 'Any',
  searchPlaceholder = 'Search',
  freeEntry = false,
  className = '',
  style,
}: {
  options?: PickOption[];
  value: string[];
  onChange: (value: string[]) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  freeEntry?: boolean;
  className?: string;
  style?: React.CSSProperties;
}) {
  const fieldRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const byValue = useMemo(() => new Map(options.map((o) => [o.value, o])), [options]);
  const chosen = useMemo(() => new Set(value), [value]);
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = q ? options.filter((o) => o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q)) : options;
    return all.slice(0, MAX_SHOWN);
  }, [options, query]);

  const toggle = (v: string) => onChange(chosen.has(v) ? value.filter((x) => x !== v) : [...value, v]);
  const addTyped = () => {
    const typed = query.split(/[,\s]+/).map((t) => t.trim()).filter(Boolean);
    if (typed.length === 0) return;
    onChange([...value, ...typed.filter((t) => !chosen.has(t))]);
    setQuery('');
  };

  return (
    <>
      <div
        ref={fieldRef}
        className={`hb-field hb-field-tags ${className}`}
        style={style}
        tabIndex={0}
        role="button"
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(true); } }}
      >
        {value.length === 0 && <span className="ph">{placeholder}</span>}
        {value.map((v) => {
          const o = byValue.get(v);
          return (
            <span key={v} className="hb-tag" title={o?.label ?? v}>
              {o?.lead}
              {keepGreek(o?.tag ?? o?.label ?? v)}
              <button type="button" className="x" onClick={(e) => { e.stopPropagation(); toggle(v); }} aria-label={`Remove ${o?.label ?? v}`}>
                {'×'}
              </button>
            </span>
          );
        })}
      </div>
      {open && (
        <Popover anchor={fieldRef.current} onClose={() => { setOpen(false); setQuery(''); }} matchWidth className="min-w-[220px] max-w-[360px]">
          <div className="p-1 border-b border-hb-line">
            <input
              autoFocus
              className="hb-field w-full"
              placeholder={freeEntry ? `${searchPlaceholder}, Enter to add` : searchPlaceholder}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                if (freeEntry) addTyped();
                else if (matches.length === 1) toggle(matches[0].value);
              }}
            />
          </div>
          {(matches.length > 0 || !freeEntry) && (
            <div className="hb-menu">
              {matches.map((o) => (
                <button key={o.value} type="button" className="hb-opt" data-on={chosen.has(o.value) ? '' : undefined} onClick={() => toggle(o.value)}>
                  <span className="hb-opt-check" />
                  {o.lead}
                  <span className="min-w-0 overflow-hidden text-ellipsis">{o.label}</span>
                  {o.count != null && <span className="n">{o.count.toLocaleString()}</span>}
                </button>
              ))}
              {matches.length === 0 && <div className="hb-note px-[9px] py-1">nothing matches</div>}
            </div>
          )}
        </Popover>
      )}
    </>
  );
}

export interface TreeNode {
  value: number;
  title: string;
  children?: TreeNode[] | null;
}

interface FlatNode {
  node: TreeNode;
  depth: number;
  parent: number | null;
}

/** Many of a tree (the taxonomy). Choosing a node stands for its whole subtree, so its
 *  descendants read as included and cannot be chosen apart from it. */
export function TreePicker({
  tree,
  value,
  onChange,
  placeholder = 'Any',
  className = '',
  style,
}: {
  tree: TreeNode[] | null | undefined;
  value: number[];
  onChange: (value: number[]) => void;
  placeholder?: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  const fieldRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set());

  const { flat, byId } = useMemo(() => {
    const flat: FlatNode[] = [];
    const byId = new Map<number, FlatNode>();
    const walk = (nodes: TreeNode[], depth: number, parent: number | null) => {
      for (const node of nodes) {
        const f = { node, depth, parent };
        flat.push(f);
        byId.set(node.value, f);
        if (node.children?.length) walk(node.children, depth + 1, node.value);
      }
    };
    walk(tree ?? [], 0, null);
    return { flat, byId };
  }, [tree]);

  const chosen = useMemo(() => new Set(value), [value]);
  // Every ancestor of a chosen node: these read as partly chosen.
  const partial = useMemo(() => {
    const set = new Set<number>();
    for (const v of value) {
      for (let p = byId.get(v)?.parent ?? null; p !== null; p = byId.get(p)?.parent ?? null) set.add(p);
    }
    return set;
  }, [value, byId]);
  const included = (f: FlatNode) => {
    for (let p = f.parent; p !== null; p = byId.get(p)?.parent ?? null) if (chosen.has(p)) return true;
    return false;
  };

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q) {
      // A search shows each match with its line of ancestors, all unfolded.
      const keep = new Set<number>();
      for (const f of flat) {
        if (!f.node.title.toLowerCase().includes(q)) continue;
        keep.add(f.node.value);
        for (let p = f.parent; p !== null; p = byId.get(p)?.parent ?? null) keep.add(p);
      }
      return flat.filter((f) => keep.has(f.node.value)).slice(0, MAX_SHOWN);
    }
    return flat.filter((f) => {
      for (let p = f.parent; p !== null; p = byId.get(p)?.parent ?? null) if (!expanded.has(p)) return false;
      return true;
    });
  }, [flat, byId, query, expanded]);

  const toggle = (f: FlatNode) => {
    const id = f.node.value;
    if (chosen.has(id)) return onChange(value.filter((v) => v !== id));
    if (included(f)) return;
    // The node now stands for its subtree: drop what it subsumes.
    const under = new Set<number>();
    const walk = (nodes: TreeNode[] | null | undefined) => {
      for (const n of nodes ?? []) { under.add(n.value); walk(n.children); }
    };
    walk(f.node.children);
    onChange([...value.filter((v) => !under.has(v)), id]);
  };

  return (
    <>
      <div
        ref={fieldRef}
        className={`hb-field hb-field-tags ${className}`}
        style={style}
        tabIndex={0}
        role="button"
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(true); } }}
      >
        {value.length === 0 && <span className="ph">{placeholder}</span>}
        {value.map((v) => (
          <span key={v} className="hb-tag normal-case" style={{ fontStyle: 'italic' }}>
            {byId.get(v)?.node.title ?? `tax ${v}`}
            <button type="button" className="x" onClick={(e) => { e.stopPropagation(); onChange(value.filter((x) => x !== v)); }} aria-label="Remove">
              {'×'}
            </button>
          </span>
        ))}
      </div>
      {open && (
        <Popover anchor={fieldRef.current} onClose={() => { setOpen(false); setQuery(''); }} matchWidth className="min-w-[260px] max-w-[380px]">
          <div className="p-1 border-b border-hb-line">
            <input autoFocus className="hb-field w-full" placeholder="Search the tree" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <div className="hb-menu" style={{ maxHeight: 340 }}>
            {rows.map((f) => {
              const id = f.node.value;
              const hasChildren = !!f.node.children?.length;
              const isIncluded = included(f);
              const isOpen = !!query.trim() || expanded.has(id);
              return (
                <div
                  key={id}
                  className="hb-opt"
                  role="button"
                  data-on={chosen.has(id) || isIncluded ? '' : undefined}
                  data-half={!chosen.has(id) && !isIncluded && partial.has(id) ? '' : undefined}
                  style={{ paddingLeft: 9 + f.depth * 12, opacity: isIncluded ? 0.55 : 1 }}
                  title={isIncluded ? 'Included by a group chosen above it' : undefined}
                  onClick={() => toggle(f)}
                >
                  <button
                    type="button"
                    className="hb-g-car"
                    data-open={isOpen ? '' : undefined}
                    style={{ visibility: hasChildren ? 'visible' : 'hidden' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setExpanded((prev) => {
                        const next = new Set(prev);
                        if (next.has(id)) next.delete(id); else next.add(id);
                        return next;
                      });
                    }}
                    aria-label={isOpen ? 'Fold' : 'Unfold'}
                  >
                    {'▶'}
                  </button>
                  <span className="hb-opt-check" />
                  <span className="min-w-0 overflow-hidden text-ellipsis" style={{ fontStyle: hasChildren ? 'normal' : 'italic' }}>{f.node.title}</span>
                </div>
              );
            })}
            {rows.length === 0 && (tree?.length
              ? <div className="hb-note px-[9px] py-1">nothing matches</div>
              : <div className="px-[9px] py-1"><Busy label="loading the tree" /></div>)}
          </div>
        </Popover>
      )}
    </>
  );
}
