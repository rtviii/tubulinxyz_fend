/**
 * AddTrackDialog — Variants-only filter builder with live results panel.
 *
 * Scoped to variants because PTMs already have their own UI (PerChainPtmDropdown)
 * and ligand binding contacts are still in development. See
 * notes/annotation_tracks_roadmap.md for the deferred items.
 *
 * Layout: two columns. Filters on the left, live results on the right.
 *   - Phenotype search at top (the primary entry point for literature queries)
 *   - Sources, AAs, UniProts, PTM co-occurrence, species tree, position range
 *   - Label (optional, auto-generated from filter signature if blank)
 *   - Family is implicit — passed in as a prop from the displayed chain
 *
 * Chrome is Harbor Mono (hb-* classes in app/globals.css): one floating panel, a title line,
 * Rule-ladder sections of label / control rows, a table of results, a foot line with the action.
 */
'use client';

import { useEffect, useMemo, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Busy, Check, Row, SectionHead } from '@/components/harbor/controls';
import { MultiPicker, TreePicker } from '@/components/harbor/Picker';
import { useAppDispatch } from '@/store/store';
import {
  addTrack,
  type FilterSpec,
  type Family,
} from '@/store/slices/annotationTracksSlice';
import { useGetTaxonomyTreeQuery } from '@/store/tubxz_api';
import { taxIdsToVariantSpeciesNames } from '@/lib/variant_species_map';

interface AddTrackDialogProps {
  /** Implicit family from the displayed primary chain. */
  family: Family;
  onClose: () => void;
}

// 20 canonical AAs in a 5×4 grid (rows = property-ish clusters but order
// doesn't matter much for v1; just a stable arrangement).
const AAS = ['A', 'V', 'L', 'I', 'M', 'P', 'G', 'C', 'S', 'T',
             'N', 'Q', 'F', 'W', 'Y', 'H', 'K', 'R', 'D', 'E'];

// Known PTM types for the co-occurrence dropdown. Static for v1; replace
// with a backend "facets" endpoint when we add autocomplete elsewhere.
const KNOWN_PTM_TYPES = [
  'phosphorylation', 'acetylation', 'methylation', 'ubiquitination',
  'palmitoylation', 'polyglutamylation', 'glycylation', 'detyrosination',
  'tyrosination', 'glycosylation', 'sumoylation',
];

const PRESET_COLORS = [
  '#F39C12', '#E74C3C', '#8E44AD', '#3498DB', '#1ABC9C',
  '#2ECC71', '#E67E22', '#34495E', '#D35400', '#16A085',
];

const PHENOTYPE_EXAMPLES = [
  'fibrosis of the extraocular',
  'Cortical dysplasia',
  'lissencephaly',
  'microcephaly',
  'Leukodystrophy',
  'pathogenic',
  'DOID',
];

const RESULT_COLUMNS = [52, 70, 34, 52, 0, 76, 110]; // 0: takes what is left

// ---------------------------------------------------------------------------
// Small primitives
// ---------------------------------------------------------------------------

/** The twenty residues as a grid of picks: used for both wild-type and observed AAs. */
function AaPillGrid({
  selected,
  onChange,
}: {
  selected: Set<string>;
  onChange: (next: Set<string>) => void;
}) {
  return (
    <div className="grid grid-cols-10 gap-[2px] flex-1 min-w-0">
      {AAS.map(aa => {
        const isOn = selected.has(aa);
        return (
          <button
            key={aa}
            type="button"
            onClick={() => {
              const next = new Set(selected);
              if (isOn) next.delete(aa);
              else next.add(aa);
              onChange(next);
            }}
            className="hb-tag hb-tag-pick justify-center"
            style={{ padding: 0, lineHeight: '16px', fontSize: 9.5 }}
            data-on={isOn ? '' : undefined}
          >
            {aa}
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main dialog
// ---------------------------------------------------------------------------

export function AddTrackDialog({ family, onClose }: AddTrackDialogProps) {
  const dispatch = useAppDispatch();
  const { data: sourceTaxTree } = useGetTaxonomyTreeQuery({ taxType: 'source' });

  // ── Filter state ──
  const [phenotype, setPhenotype] = useState('');
  const [sourceStructural, setSourceStructural] = useState(true);
  const [sourceLiterature, setSourceLiterature] = useState(true);
  const [wildTypeAas, setWildTypeAas] = useState<Set<string>>(new Set());
  const [observedAas, setObservedAas] = useState<Set<string>>(new Set());
  const [uniprotIds, setUniprotIds] = useState<string[]>([]);
  const [coOccursPtms, setCoOccursPtms] = useState<string[]>([]);
  const [selectedTaxIds, setSelectedTaxIds] = useState<number[]>([]);
  const [positionRange, setPositionRange] = useState<[number, number]>([1, 451]);
  const [positionRangeEnabled, setPositionRangeEnabled] = useState(false);

  // ── Common state ──
  const [labelOverride, setLabelOverride] = useState('');
  const [color, setColor] = useState<string>(PRESET_COLORS[0]);

  // ── Derived: species text names from selected taxIds ──
  const speciesNames = useMemo(
    () => taxIdsToVariantSpeciesNames(selectedTaxIds),
    [selectedTaxIds],
  );

  // ── Build the FilterSpec ──
  const filterSpec = useMemo<FilterSpec>(() => {
    const sources: ('structural' | 'literature')[] = [];
    if (sourceStructural) sources.push('structural');
    if (sourceLiterature) sources.push('literature');
    const phenotypeChips = phenotype
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
    return {
      kind: 'variants',
      family,
      ...(sources.length ? { sources } : {}),
      ...(uniprotIds.length ? { uniprot_ids: uniprotIds } : {}),
      ...(wildTypeAas.size ? { wild_type_aas: Array.from(wildTypeAas) } : {}),
      ...(observedAas.size ? { observed_aas: Array.from(observedAas) } : {}),
      ...(speciesNames.length ? { species_names: speciesNames } : {}),
      ...(coOccursPtms.length ? { co_occurs_with_mod_type: coOccursPtms } : {}),
      ...(phenotypeChips.length ? { phenotype_contains: phenotypeChips } : {}),
      ...(positionRangeEnabled ? { position_range: positionRange } : {}),
    };
  }, [
    family, sourceStructural, sourceLiterature, uniprotIds, wildTypeAas,
    observedAas, speciesNames, coOccursPtms, phenotype, positionRange,
    positionRangeEnabled,
  ]);

  // ── Auto-generated label from filter signature (when user leaves blank) ──
  const autoLabel = useMemo(() => {
    const parts: string[] = [];
    if (sourceLiterature && !sourceStructural) parts.push('Lit');
    else if (sourceStructural && !sourceLiterature) parts.push('Struct');
    if (uniprotIds.length) parts.push(uniprotIds.slice(0, 2).join('/'));
    if (wildTypeAas.size) parts.push([...wildTypeAas].join('') + (observedAas.size ? '>' + [...observedAas].join('') : ''));
    if (coOccursPtms.length) parts.push('+' + coOccursPtms[0]);
    const phen = phenotype.split(',').map(s => s.trim()).filter(Boolean);
    if (phen.length) parts.push(`"${phen[0].slice(0, 20)}"`);
    if (parts.length === 0) parts.push('variants');
    return parts.join(' · ');
  }, [
    sourceLiterature, sourceStructural, uniprotIds, wildTypeAas, observedAas,
    coOccursPtms, phenotype,
  ]);

  const effectiveLabel = labelOverride.trim() || autoLabel;

  // ── Live preview: debounced resolve ──
  const [results, setResults] = useState<
    | { kind: 'idle' }
    | { kind: 'loading' }
    | { kind: 'ok'; count: number; positions: Array<{ master_index: number; match_count: number; matched_records: any[] }> }
    | { kind: 'error'; message: string }
  >({ kind: 'idle' });

  useEffect(() => {
    let cancelled = false;
    const handle = setTimeout(() => {
      setResults({ kind: 'loading' });
      fetch('/api/annotations/track/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ spec: filterSpec }),
      })
        .then(async res => {
          if (!res.ok) {
            let detail: string;
            try {
              const body = await res.json();
              detail = body.detail ?? JSON.stringify(body);
            } catch { detail = await res.text(); }
            throw new Error(`(${res.status}) ${detail.slice(0, 200)}`);
          }
          return res.json();
        })
        .then(json => {
          if (cancelled) return;
          setResults({
            kind: 'ok',
            count: json.matched ?? 0,
            positions: json.positions ?? [],
          });
        })
        .catch(err => {
          if (cancelled) return;
          setResults({ kind: 'error', message: String(err?.message ?? err) });
        });
    }, 300);
    return () => { cancelled = true; clearTimeout(handle); };
  }, [filterSpec]);

  // ── Add action ──
  const canAdd = results.kind === 'ok' && results.count > 0;
  const handleAdd = useCallback(() => {
    if (!canAdd) return;
    dispatch(addTrack({
      label: effectiveLabel,
      family,
      filters: filterSpec,
      paint: { kind: 'flat', color },
    }));
    onClose();
  }, [canAdd, effectiveLabel, family, filterSpec, color, dispatch, onClose]);

  // ── ESC to close ──
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const setRangeEnd = (i: 0 | 1, raw: string) => {
    const n = Number(raw);
    if (!Number.isFinite(n)) return;
    setPositionRange(i === 0 ? [n, positionRange[1]] : [positionRange[0], n]);
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0" style={{ background: 'rgba(16, 42, 67, 0.22)' }} onClick={onClose} />
      <div
        className="hb-pop relative flex flex-col"
        style={{
          width: 'min(1100px, calc(100vw - 32px))',
          // A set height, so the panel does not jump as the result count changes.
          // The filter column and the results both scroll inside it.
          height: 'min(720px, calc(100vh - 48px))',
        }}
      >

        {/* Title line */}
        <div className="hb-view-head">
          <span className="hb-view-title">Add a variants track</span>
          <span className="hb-view-meta">
            {family.replace('tubulin_', '')}-tubulin {'·'} variants and positions of interest
          </span>
          <span className="flex-1" />
          <button type="button" onClick={onClose} className="hb-icon-btn" title="Close">
            <X size={13} strokeWidth={1.5} />
          </button>
        </div>

        {/* Two-column body */}
        <div className="flex flex-1 min-h-0">

          {/* LEFT: the filter */}
          <div className="hb-scroll border-r border-hb-line" style={{ flex: '0 0 440px', padding: '10px 12px 14px' }}>

            {/* Phenotype search: the way in for literature queries. The examples are phrases as
                Morissette's data has them (spelled out, not acronyms like "CFEOM"). */}
            <div className="hb-sec">
              <SectionHead title="Phenotype" meta="substring; commas = or" />
              <input
                value={phenotype}
                onChange={e => setPhenotype(e.target.value)}
                placeholder='a phrase from the data, e.g. "fibrosis of the extraocular"'
                className="hb-field w-full"
              />
              <Row label="Try" top>
                <div className="hb-wrap">
                  {PHENOTYPE_EXAMPLES.map(phrase => (
                    <button
                      key={phrase}
                      type="button"
                      // Replaces what is typed; to OR it with other phrases, edit the field.
                      onClick={() => setPhenotype(phrase)}
                      className="hb-tag hb-tag-pick normal-case"
                      data-on={phenotype === phrase ? '' : undefined}
                      title={`Set the phenotype search to: ${phrase}`}
                    >
                      {phrase}
                    </button>
                  ))}
                </div>
              </Row>
            </div>

            <div className="hb-sec">
              <SectionHead title="Records" />
              <Row label="Sources">
                <Check
                  checked={sourceStructural}
                  onChange={setSourceStructural}
                  title="Substitutions detected from the multiple-sequence alignment of structural data"
                >
                  structural
                </Check>
                <Check
                  checked={sourceLiterature}
                  onChange={setSourceLiterature}
                  title="Literature-curated variants from Morrissette's Tubulin Database (carries phenotype text)"
                  className="ml-2"
                >
                  literature
                </Check>
              </Row>
              <Row label="Wild-type" top>
                <AaPillGrid selected={wildTypeAas} onChange={setWildTypeAas} />
              </Row>
              <Row label="Observed" top>
                <AaPillGrid selected={observedAas} onChange={setObservedAas} />
              </Row>
              <Row label="UniProt" top>
                <MultiPicker
                  className="flex-1"
                  freeEntry
                  value={uniprotIds}
                  onChange={setUniprotIds}
                  placeholder="Any accession"
                  searchPlaceholder="Q13509"
                />
              </Row>
              <Row label="With PTM" top>
                <MultiPicker
                  className="flex-1"
                  value={coOccursPtms}
                  onChange={setCoOccursPtms}
                  placeholder="Any, or none"
                  searchPlaceholder="acetylation, phosphorylation"
                  options={KNOWN_PTM_TYPES.map(t => ({ label: t, value: t }))}
                />
              </Row>
              <Row label="Species" top>
                <TreePicker
                  className="flex-1"
                  tree={sourceTaxTree}
                  value={selectedTaxIds}
                  onChange={setSelectedTaxIds}
                  placeholder="All species"
                />
              </Row>
              {selectedTaxIds.length > 0 && speciesNames.length === 0 && (
                <div className="hb-note" style={{ color: 'var(--hb-bad-ink)' }}>
                  the chosen taxa map to no variant species text (see roadmap: variant tax_id re-ingestion)
                </div>
              )}
              <Row label="Position">
                <Check checked={positionRangeEnabled} onChange={setPositionRangeEnabled}>restrict</Check>
                {positionRangeEnabled && (
                  <>
                    <input
                      type="number"
                      min={1}
                      max={451}
                      value={positionRange[0]}
                      onChange={e => setRangeEnd(0, e.target.value)}
                      className="hb-field hb-field-num ml-2"
                      style={{ width: 52 }}
                    />
                    <span className="hb-dash">{'–'}</span>
                    <input
                      type="number"
                      min={1}
                      max={451}
                      value={positionRange[1]}
                      onChange={e => setRangeEnd(1, e.target.value)}
                      className="hb-field hb-field-num"
                      style={{ width: 52 }}
                    />
                    <span className="hb-unit">master columns</span>
                  </>
                )}
              </Row>
            </div>

            <div className="hb-sec">
              <SectionHead title="Track" />
              <Row label="Name">
                <input
                  value={labelOverride}
                  onChange={e => setLabelOverride(e.target.value)}
                  placeholder={autoLabel}
                  title={`Left empty, the track is named: ${autoLabel}`}
                  className="hb-field flex-1"
                />
              </Row>
              <Row label="Colour">
                <div className="flex items-center gap-[3px]">
                  {PRESET_COLORS.map(c => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setColor(c)}
                      className="w-[15px] h-[15px] rounded-[1px] border p-0"
                      style={{
                        backgroundColor: c,
                        borderColor: color === c ? 'var(--hb-ink-1)' : 'var(--hb-field-line)',
                        boxShadow: color === c ? 'inset 0 0 0 1.5px var(--hb-page)' : undefined,
                      }}
                      title={c}
                    />
                  ))}
                </div>
              </Row>
            </div>
          </div>

          {/* RIGHT: what the filter finds, live */}
          <div className="flex-1 flex flex-col min-h-0 min-w-0">
            <div className="hb-applied" style={{ flexWrap: 'nowrap' }}>
              {results.kind === 'idle' && <span className="hb-note">waiting</span>}
              {results.kind === 'loading' && <Busy label="resolving" />}
              {results.kind === 'ok' && (
                <span className="hb-label">
                  <span className="hb-val">{results.count.toLocaleString()}</span> master column{results.count === 1 ? '' : 's'} match
                </span>
              )}
              {results.kind === 'error' && (
                <span className="hb-note overflow-hidden text-ellipsis" style={{ color: 'var(--hb-bad-ink)' }} title={results.message}>
                  error: {results.message.slice(0, 80)}
                </span>
              )}
              <span className="flex-1" />
              {results.kind === 'ok' && results.count > 200 && <span className="hb-label" style={{ color: 'var(--hb-ink-4)' }}>first 200 shown</span>}
            </div>

            <div className="hb-scroll">
              <table className="hb-tt" title="Each row is one matching master alignment column">
                <colgroup>
                  {RESULT_COLUMNS.map((w, i) => <col key={i} style={w ? { width: w } : undefined} />)}
                </colgroup>
                <thead>
                  <tr>
                    <th title="Master alignment column (1-based)">Position</th>
                    <th title="Wild-type to observed amino acid">Mutation</th>
                    <th className="n" title="Number of records contributing to this column">N</th>
                    <th title="Provenance of the contributing record(s)">Source</th>
                    <th>Phenotype / notes</th>
                    <th>UniProt</th>
                    <th>Species</th>
                  </tr>
                </thead>
                <tbody>
                  {results.kind === 'ok' && results.positions.slice(0, 200).map(p => {
                    const rec = p.matched_records[0] ?? {};
                    const wt = rec.wild_type ?? '?';
                    const obs = rec.observed ?? '?';
                    const isLit = rec.source === 'morisette';
                    const isPositionOnly = wt === obs && wt !== '?';
                    const phen = rec.phenotype as string | null;
                    const uni = rec.uniprot_id as string | null;
                    const sp = rec.species as string | null;
                    const dash = <span className="dim">{'—'}</span>;
                    return (
                      <tr
                        key={p.master_index}
                        style={{ cursor: 'default' }}
                        title={`Master column ${p.master_index} · ${p.match_count} contributing record${p.match_count === 1 ? '' : 's'}${isPositionOnly ? ' · position-only annotation (wild-type = observed)' : ''}`}
                      >
                        <td className="id">{p.master_index}</td>
                        <td>
                          {isPositionOnly ? (
                            <span
                              className="inline-flex items-center gap-1"
                              title="Position-only annotation: residue identity at this column is recorded without a substitution. Common for correlation notes in Morrissette's data."
                            >
                              {wt}
                              <span className="hb-tag">pos</span>
                            </span>
                          ) : (
                            <>{wt}&#8594;{obs}</>
                          )}
                        </td>
                        <td className="n">{p.match_count}</td>
                        <td>
                          <span className="hb-tag" title={isLit ? 'Literature-curated (Morrissette)' : 'Structural (MSA-derived)'}>
                            {isLit ? 'lit' : 'struct'}
                          </span>
                        </td>
                        <td className="w" style={{ color: 'var(--hb-ink-2)' }} title={phen ?? undefined}>{phen ?? dash}</td>
                        <td title={uni ?? undefined}>{uni ?? dash}</td>
                        <td className="o" title={sp ?? undefined}>{sp ?? dash}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {results.kind === 'ok' && results.positions.length === 0 && (
                <div className="hb-note px-3 py-3">no master columns match; loosen the filter</div>
              )}
            </div>
          </div>
        </div>

        {/* Foot line */}
        <div className="hb-foot-line" style={{ minHeight: 34 }}>
          <span className="hb-label">will be named</span>
          <span className="hb-val overflow-hidden text-ellipsis whitespace-nowrap min-w-0">{effectiveLabel}</span>
          <span className="flex-1" />
          <button type="button" onClick={onClose} className="hb-btn">Cancel</button>
          <button
            type="button"
            onClick={handleAdd}
            disabled={!canAdd}
            className="hb-btn hb-btn-accent"
            title={canAdd ? `Add "${effectiveLabel}"` : 'Nothing matches yet: adjust the filter'}
          >
            Add track
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
