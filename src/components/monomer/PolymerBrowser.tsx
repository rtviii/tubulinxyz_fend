// src/components/monomer/PolymerBrowser.tsx
import { useMemo, useState, useCallback } from 'react';
import { Plus } from 'lucide-react';
import { usePolymerSearch } from '@/hooks/usePolymerSearch';
import { getHexForFamily, getHexForLigand } from '@/components/molstar/colors/palette';
import { LIGAND_IGNORE_IDS } from '@/components/molstar/colors/palette';
import { makeChainKey } from '@/lib/chain_key';
import type { PolypeptideEntitySummary } from '@/store/tubxz_api';
import { useGetStructureFacetsQuery, useGetTaxonomyTreeQuery } from '@/store/tubxz_api';
import { keepGreek, Row, SectionHead, Segmented } from '@/components/harbor/controls';
import { MultiPicker, TreePicker, type PickOption } from '@/components/harbor/Picker';

// ── Constants ──

const TUBULIN_FAMILIES = [
  'tubulin_alpha', 'tubulin_beta', 'tubulin_gamma', 'tubulin_delta', 'tubulin_epsilon',
] as const;

const FAMILY_SYMBOL: Record<string, string> = {
  tubulin_alpha: '\u03B1', tubulin_beta: '\u03B2', tubulin_gamma: '\u03B3',
  tubulin_delta: '\u03B4', tubulin_epsilon: '\u03B5',
};

const ISOTYPE_FAMILY: Record<string, string> = {
  TUBA: 'tubulin_alpha',
  TUBB: 'tubulin_beta',
  TUBG: 'tubulin_gamma',
  TUBD: 'tubulin_delta',
  TUBE: 'tubulin_epsilon',
};

const VARIANT_TYPES = [
  { value: 'any', label: 'any' },
  { value: 'substitution', label: 'sub' },
  { value: 'insertion', label: 'ins' },
  { value: 'deletion', label: 'del' },
];

function formatFamilyLabel(f: string) {
  const special: Record<string, string> = {
    map_eb_family: 'EB family', map_ckap5_chtog: 'CKAP5/ch-TOG',
    map_ttll_glutamylase_short: 'TTLL glut. (short)',
    map_ttll_glutamylase_long: 'TTLL glut. (long)',
    map_ccp_deglutamylase: 'CCP deglut.',
  };
  if (special[f]) return special[f];
  return f.replace(/^map_/, '').split('_')
    .map(w => (w.length <= 3 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
    .join(' ');
}

// ── Types ──

interface ChainRowData {
  entity: PolypeptideEntitySummary;
  chainId: string;
  chainKey: string;
}

type SortField = 'pdb' | 'chain' | 'family' | 'organism' | 'variants';
type SortDir = 'asc' | 'desc';

interface PolymerBrowserProps {
  defaultFamily?: string;
  alignedChainKeys: Set<string>;
  onSelectChain: (pdbId: string, chainId: string, family?: string) => void;
}

// ── Main Component ──

export function PolymerBrowser({ defaultFamily, alignedChainKeys, onSelectChain }: PolymerBrowserProps) {
  const {
    filters, lockedFamily, updateFilter, toggleFamily,
    resetFilters, results, totalCount, hasMore, loadMore, isFetching, isError,
  } = usePolymerSearch(defaultFamily);

  const { data: facets } = useGetStructureFacetsQuery();
  const { data: sourceTaxTree } = useGetTaxonomyTreeQuery({ taxType: 'source' });

  const [sort, setSort] = useState<{ field: SortField; dir: SortDir }>({ field: 'pdb', dir: 'desc' });

  // ── Derived data ──

  const familyItems = useMemo(
    () => (facets?.tubulin_families ?? [])
      .filter((f: any) => (TUBULIN_FAMILIES as readonly string[]).includes(f.value))
      .map((f: any) => ({ value: f.value, count: f.count as number })),
    [facets]
  );

  const isotopeItems = useMemo(() => {
    const all = (facets?.isotypes ?? []).map((i: any) => ({ value: i.value, count: i.count as number }));
    const selectedFamilies = filters.family.filter(f => (TUBULIN_FAMILIES as readonly string[]).includes(f));
    if (selectedFamilies.length === 0) return all;
    return all.filter(iso => {
      const prefix = Object.keys(ISOTYPE_FAMILY).find(p => iso.value.startsWith(p));
      if (!prefix) return true;
      return selectedFamilies.includes(ISOTYPE_FAMILY[prefix]);
    });
  }, [facets, filters.family]);

  // Ligands and MAPs in one picker; the value's prefix says which filter it feeds.
  const combinedOptions = useMemo((): PickOption[] => {
    const mapOpts = (facets?.tubulin_families ?? [])
      .filter((f: any) => !(TUBULIN_FAMILIES as readonly string[]).includes(f.value))
      .map((f: any) => ({
        value: `map:${f.value}`,
        label: formatFamilyLabel(f.value),
        count: f.count,
        // A MAP is a hollow pip, as in the catalogue.
        lead: <span className="hb-pip" style={{ background: 'transparent', boxShadow: `inset 0 0 0 1px ${getHexForFamily(f.value)}` }} />,
      }));
    const ligOpts = (facets?.top_ligands ?? [])
      .filter((l: any) => !LIGAND_IGNORE_IDS.has(l.chemical_id))
      .map((l: any) => ({
        value: `lig:${l.chemical_id}`,
        label: `${l.chemical_id}  ${(l.chemical_name ?? '').toLowerCase()}`,
        tag: l.chemical_id,
        count: l.count,
        lead: <span className="hb-pip" style={{ background: getHexForLigand(l.chemical_id) }} />,
      }));
    return [...mapOpts, ...ligOpts];
  }, [facets]);

  const combinedValue = useMemo(() => {
    const mapVals = filters.family.filter(f => f.startsWith('map_')).map(f => `map:${f}`);
    const ligVals = filters.ligands.map(l => `lig:${l}`);
    return [...mapVals, ...ligVals];
  }, [filters.family, filters.ligands]);

  const handleCombinedChange = (values: string[]) => {
    const maps = values.filter(v => v.startsWith('map:')).map(v => v.slice(4));
    const ligs = values.filter(v => v.startsWith('lig:')).map(v => v.slice(4));
    const tubulinFams = filters.family.filter(f => !f.startsWith('map_'));
    updateFilter('family', [...tubulinFams, ...maps]);
    updateFilter('ligands', ligs);
  };

  // ── Sorting ──

  const chainRows = useMemo((): ChainRowData[] => {
    const rows: ChainRowData[] = [];
    for (const entity of results) {
      const rawChains = entity.pdbx_strand_ids?.length ? entity.pdbx_strand_ids : ['A'];
      const chains = rawChains.flatMap(s => s.split(',').map(x => x.trim()).filter(Boolean));
      console.debug('[PolymerBrowser] strand ids', entity.parent_rcsb_id, entity.pdbx_strand_ids, '=>', chains);
      for (const chainId of chains) {
        const key = makeChainKey(entity.parent_rcsb_id, chainId);
        if (alignedChainKeys.has(key)) continue;
        rows.push({ entity, chainId, chainKey: key });
      }
    }
    return rows;
  }, [results, alignedChainKeys]);

  const sortedRows = useMemo(() => {
    const sorted = [...chainRows];
    const { field, dir } = sort;
    const mul = dir === 'asc' ? 1 : -1;
    sorted.sort((a, b) => {
      switch (field) {
        case 'pdb': return mul * a.entity.parent_rcsb_id.localeCompare(b.entity.parent_rcsb_id);
        case 'chain': return mul * a.chainId.localeCompare(b.chainId);
        case 'family': return mul * (a.entity.family ?? '').localeCompare(b.entity.family ?? '');
        case 'organism': {
          const orgA = a.entity.src_organism_names?.[0] ?? '';
          const orgB = b.entity.src_organism_names?.[0] ?? '';
          return mul * orgA.localeCompare(orgB);
        }
        case 'variants': return mul * ((a.entity.variant_count ?? 0) - (b.entity.variant_count ?? 0));
        default: return 0;
      }
    });
    return sorted;
  }, [chainRows, sort]);

  const handleSort = useCallback((field: SortField) => {
    setSort(prev =>
      prev.field === field
        ? { field, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
        : { field, dir: 'asc' }
    );
  }, []);

  const handleFamilyToggle = (family: string) => {
    toggleFamily(family);
    const newFamilies = filters.family.includes(family)
      ? filters.family.filter(f => f !== family)
      : [...filters.family, family];
    const selectedTubulin = newFamilies.filter(f => (TUBULIN_FAMILIES as readonly string[]).includes(f));
    if (selectedTubulin.length > 0 && filters.isotype.length > 0) {
      const validIsotypes = filters.isotype.filter(iso => {
        const prefix = Object.keys(ISOTYPE_FAMILY).find(p => iso.startsWith(p));
        if (!prefix) return true;
        return selectedTubulin.includes(ISOTYPE_FAMILY[prefix]);
      });
      if (validIsotypes.length !== filters.isotype.length) {
        updateFilter('isotype', validIsotypes);
      }
    }
  };

  const toggleInArray = (arr: string[], value: string) =>
    arr.includes(value) ? arr.filter(x => x !== value) : [...arr, value];

  const tubulinFamilyChosen = filters.family.filter(f => (TUBULIN_FAMILIES as readonly string[]).includes(f));
  const isoGroups: Array<[string, Array<{ value: string; count: number }>]> = [
    ['α', isotopeItems.filter(i => i.value.startsWith('TUBA'))],
    ['β', isotopeItems.filter(i => i.value.startsWith('TUBB'))],
    ['', isotopeItems.filter(i => !i.value.startsWith('TUBA') && !i.value.startsWith('TUBB'))],
  ];

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* ── Filters ── */}
      <div className="hb-sec flex-shrink-0 px-3 pt-2 pb-2.5 border-b border-hb-line overflow-y-auto" style={{ maxHeight: '50%' }}>
        <SectionHead title="Chains" meta={isFetching ? 'searching' : `${totalCount.toLocaleString()} entities`}>
          <button type="button" className="hb-btn hb-btn-sm" onClick={resetFilters}>Clear</button>
        </SectionHead>

        <Row label="Family" top>
          <div className="hb-wrap">
            {familyItems.map(item => (
              <button
                key={item.value}
                type="button"
                className="hb-tag hb-tag-pick"
                data-on={filters.family.includes(item.value) ? '' : undefined}
                onClick={() => handleFamilyToggle(item.value)}
                disabled={!!lockedFamily}
                style={lockedFamily ? { cursor: 'default', opacity: lockedFamily === item.value ? 1 : 0.4 } : undefined}
                title={lockedFamily ? 'The family is set by the chain being aligned to' : `${item.count} structures`}
              >
                <span className="hb-pip" style={{ background: getHexForFamily(item.value) }} />
                {keepGreek(FAMILY_SYMBOL[item.value] ?? item.value)}
                <span className="n">{item.count}</span>
              </button>
            ))}
          </div>
        </Row>

        {isotopeItems.length > 0 && (
          <Row label="Isotype" top>
            <div className="flex flex-col gap-[3px] min-w-0">
              {isoGroups.filter(([, items]) => items.length > 0).map(([greek, items]) => (
                <div key={greek || 'other'} className="hb-wrap items-center">
                  {greek && tubulinFamilyChosen.length !== 1 && <span className="hb-label w-2">{greek}</span>}
                  {items.map(item => (
                    <button
                      key={item.value}
                      type="button"
                      className="hb-tag hb-tag-pick"
                      data-on={filters.isotype.includes(item.value) ? '' : undefined}
                      onClick={() => updateFilter('isotype', toggleInArray(filters.isotype, item.value))}
                    >
                      {item.value}
                      <span className="n">{item.count}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </Row>
        )}

        <Row label="Binds" top>
          <MultiPicker
            className="flex-1"
            options={combinedOptions}
            value={combinedValue}
            onChange={handleCombinedChange}
            placeholder="Any ligand or MAP"
            searchPlaceholder="Search ligands or MAPs"
          />
        </Row>

        <Row label="Organism" top>
          <TreePicker
            className="flex-1"
            tree={sourceTaxTree}
            value={filters.sourceTaxa}
            onChange={(v) => updateFilter('sourceTaxa', v)}
            placeholder="All species"
          />
        </Row>

        <Row label="UniProt">
          <input
            type="text"
            placeholder="P68363"
            value={filters.uniprot}
            onChange={e => updateFilter('uniprot', e.target.value)}
            className="hb-field hb-field-num"
            style={{ width: 96 }}
          />
        </Row>

        <Row label="Variants">
          <Segmented
            options={VARIANT_TYPES}
            value={filters.variantType ?? 'any'}
            onChange={(v) => updateFilter('variantType', v === 'any' ? null : v)}
          />
          <span className="hb-unit ml-1">at positions</span>
          <input
            type="number"
            placeholder="min"
            value={filters.variantPosMin ?? ''}
            onChange={e => updateFilter('variantPosMin', e.target.value ? parseInt(e.target.value) : null)}
            className="hb-field hb-field-num"
            style={{ width: 48 }}
          />
          <span className="hb-dash">{'–'}</span>
          <input
            type="number"
            placeholder="max"
            value={filters.variantPosMax ?? ''}
            onChange={e => updateFilter('variantPosMax', e.target.value ? parseInt(e.target.value) : null)}
            className="hb-field hb-field-num"
            style={{ width: 48 }}
          />
        </Row>
      </div>

      {/* ── Results ── */}
      <div className="hb-scroll">
        <table className="hb-tt">
          <colgroup>
            <col style={{ width: 62 }} /><col style={{ width: 34 }} /><col style={{ width: 40 }} /><col style={{ width: 78 }} />
            <col /><col style={{ width: 150 }} /><col style={{ width: 44 }} /><col style={{ width: 30 }} />
          </colgroup>
          <thead>
            <tr>
              <SortableHeader field="pdb" label="PDB" sort={sort} onSort={handleSort} />
              <SortableHeader field="chain" label="Ch" sort={sort} onSort={handleSort} />
              <SortableHeader field="family" label="Fam" sort={sort} onSort={handleSort} />
              <th>Isotype</th>
              <SortableHeader field="organism" label="Organism" sort={sort} onSort={handleSort} />
              <th>Ligands</th>
              <SortableHeader field="variants" label="Var" sort={sort} onSort={handleSort} numeric />
              <th />
            </tr>
          </thead>
          <tbody>
            {sortedRows.map(row => (
              <PolymerChainRow
                key={row.chainKey}
                entity={row.entity}
                chainId={row.chainId}
                onSelect={() => onSelectChain(row.entity.parent_rcsb_id, row.chainId, row.entity.family ?? undefined)}
              />
            ))}
          </tbody>
        </table>
        {isError ? (
          <div className="hb-note px-3 py-3" style={{ color: 'var(--hb-bad-ink)' }}>failed to load</div>
        ) : sortedRows.length === 0 && !isFetching ? (
          <div className="hb-note px-3 py-3">no chains match these filters</div>
        ) : null}
        {isFetching && <div className="hb-note px-3 py-2">searching</div>}
        {hasMore && !isFetching && (
          <div className="flex justify-center py-2">
            <button type="button" onClick={loadMore} className="hb-btn hb-btn-sm">Load more</button>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Sortable header ──

function SortableHeader({
  field, label, sort, onSort, numeric = false,
}: {
  field: SortField; label: string;
  sort: { field: SortField; dir: SortDir }; onSort: (field: SortField) => void; numeric?: boolean;
}) {
  const active = sort.field === field;
  return (
    <th
      className={numeric ? 'n' : undefined}
      onClick={() => onSort(field)}
      style={{ cursor: 'pointer', userSelect: 'none', color: active ? 'var(--hb-ink-1)' : undefined }}
      title={`Sort by ${label}`}
    >
      {label}{active ? (sort.dir === 'asc' ? ' ▴' : ' ▾') : ''}
    </th>
  );
}

// ── Result row ──

function PolymerChainRow({ entity, chainId, onSelect }: {
  entity: PolypeptideEntitySummary; chainId: string; onSelect: () => void;
}) {
  const familyLabel = entity.family
    ? (FAMILY_SYMBOL[entity.family] ?? entity.family.replace('tubulin_', '').replace('map_', ''))
    : '?';
  const organism = entity.src_organism_names?.[0];
  const shortOrganism = organism ? organism.split(' ').slice(0, 2).join(' ') : '';
  const ligands = (entity.ligand_ids ?? []).filter(l => !LIGAND_IGNORE_IDS.has(l));
  const variants = entity.variant_count ?? 0;

  return (
    <tr className="group" style={{ cursor: 'default' }}>
      <td className="id">{entity.parent_rcsb_id}</td>
      <td>{chainId}</td>
      <td title={entity.family ?? undefined}>
        <span className="inline-flex items-center gap-1">
          <span className="hb-pip" style={{ background: getHexForFamily(entity.family) }} />
          {familyLabel}
        </span>
      </td>
      <td title={entity.isotype ?? undefined}>{entity.isotype ?? <span className="dim">{'—'}</span>}</td>
      <td className="o" title={organism ?? undefined}>{shortOrganism}</td>
      <td>
        <span className="hb-wrap flex-nowrap">
          {ligands.slice(0, 3).map(lig => (
            <span key={lig} className="hb-tag" title={lig}>
              <span className="hb-pip" style={{ background: getHexForLigand(lig) }} />
              {lig}
            </span>
          ))}
          {ligands.length > 3 && <span className="hb-tag" title={ligands.slice(3).join(', ')}><span className="n">+{ligands.length - 3}</span></span>}
        </span>
      </td>
      <td className="n">{variants > 0 ? variants : <span className="dim">0</span>}</td>
      <td>
        <button
          type="button"
          onClick={onSelect}
          className="hb-icon-btn opacity-0 group-hover:opacity-100 focus:opacity-100"
          style={{ width: 17, height: 17 }}
          title={`Align ${entity.parent_rcsb_id}:${chainId}`}
        >
          <Plus size={11} strokeWidth={1.5} />
        </button>
      </td>
    </tr>
  );
}
