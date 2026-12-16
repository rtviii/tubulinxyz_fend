"use client";

// The catalogue's filters card: Structures, Classification, Annotations. House controls over the
// hb-* classes; the filter keys (UiFilters) are what the URL, the query and the assistant share.

import { useEffect, useMemo, useRef, useState } from "react";
import { FacetRow, keepGreek, Popover, Row, SectionHead, Segmented } from "@/components/harbor/controls";
import { MultiPicker, TreePicker, type PickOption, type TreeNode } from "@/components/harbor/Picker";
import { IconFilter } from "@/components/harbor/icons";
import {
    COMMON_LIGANDS, FamilyPip, formatChemName, formatFamilyLabel, isTubulinFamily, methodLabel,
} from "@/components/structures/labels";

export type UiFilters = {
    search?: string;
    ids: string[];
    expMethod: string[];
    polyState: string[];
    family: string[];
    isotype: string[];
    ligands: string[];
    uniprot: string[];

    // True -> only structures containing at least one MAP (any map_* family).
    hasAnyMap?: boolean;

    resMin?: number;
    resMax?: number;
    yearMin?: number;
    yearMax?: number;

    sourceTaxa: number[];
    hostTaxa: number[];

    hasVariants?: boolean;
    variantFamily?: string;
    variantType?: string;
    variantPosMin?: number;
    variantPosMax?: number;
    variantWildType?: string;
    variantObserved?: string;
    variantSource?: string;
};

export type StructureFiltersPanelProps = {
    filters: UiFilters;
    facets?: any;
    sourceTaxTree?: TreeNode[];
    hostTaxTree?: TreeNode[];
    totalCount: number;
    /** How many filters are on (the applied-filters strip's length). */
    appliedCount: number;
    searchText: string;
    onSearchTextChange: (v: string) => void;
    updateFilter: <K extends keyof UiFilters>(key: K, value: UiFilters[K]) => void;
    onClear: () => void;
};

type Counted = { value: string; count: number };

// Which family an isotype belongs to, by its gene-name prefix.
const ISOTYPE_FAMILY: Record<string, string> = {
    TUBA: "tubulin_alpha",
    TUBB: "tubulin_beta",
    TUBG: "tubulin_gamma",
    TUBD: "tubulin_delta",
    TUBE: "tubulin_epsilon",
};
const isotypeFamily = (iso: string) => {
    const prefix = Object.keys(ISOTYPE_FAMILY).find((p) => iso.startsWith(p));
    return prefix ? ISOTYPE_FAMILY[prefix] : null;
};

const SHOWN_MAPS = 9;
const SHOWN_LIGANDS = 6;

const toggleInArray = (arr: string[], value: string) =>
    arr.includes(value) ? arr.filter((x) => x !== value) : [...arr, value];

/** A number field that keeps what is typed ("2." on the way to "2.5") and reports the number. */
function NumField({
    value, onChange, placeholder, width = 48,
}: {
    value: number | undefined; onChange: (v: number | undefined) => void; placeholder?: string; width?: number;
}) {
    const [text, setText] = useState(value != null ? String(value) : "");
    useEffect(() => {
        // Follow a change made elsewhere (Clear, the assistant, the URL), not our own typing.
        setText((cur) => ((cur.trim() === "" ? undefined : Number(cur)) === value ? cur : value != null ? String(value) : ""));
    }, [value]);
    return (
        <input
            className="hb-field hb-field-num"
            style={{ width }}
            inputMode="decimal"
            placeholder={placeholder}
            value={text}
            onChange={(e) => {
                const t = e.target.value;
                setText(t);
                const n = Number(t);
                onChange(t.trim() === "" || Number.isNaN(n) ? undefined : n);
            }}
        />
    );
}

/** What the two kinds of annotation are, in a pop-up off the section head. */
function AnnotationInfo() {
    const ref = useRef<HTMLButtonElement>(null);
    const [open, setOpen] = useState(false);
    return (
        <>
            <button
                ref={ref}
                type="button"
                className="hb-icon-btn"
                style={{ width: 16, height: 16, font: "500 9px var(--hb-mono)" }}
                onClick={() => setOpen((o) => !o)}
                title="What these annotations are"
            >
                ?
            </button>
            {open && (
                <Popover anchor={ref.current} onClose={() => setOpen(false)} width={288} align="right" className="px-[11px] pt-2 pb-2.5 flex flex-col gap-2">
                    <SectionHead title="Annotations" />
                    <p className="m-0 text-[10.5px] leading-[1.45]">
                        <b className="font-semibold text-hb-ink-1">Structural annotations</b> are sequence variants found by aligning
                        each chain against its family consensus (<a href="/msa/tubulin_alpha" className="hb-link">{"α"}</a>,{" "}
                        <a href="/msa/tubulin_beta" className="hb-link">{"β"}</a>). They are real sequence differences seen in
                        resolved PDB structures, and they are what these filters search.
                    </p>
                    <p className="m-0 text-[10.5px] leading-[1.45]">
                        <b className="font-semibold text-hb-ink-1">Literature annotations</b> are curated mutations and PTMs from
                        published studies (<a href="https://doi.org/10.1083/jcb.202311021" target="_blank" rel="noopener noreferrer" className="hb-link">Galvin et al., 2024</a>).
                        They belong to tubulin families, not to single structures, and show in the chain viewer.
                    </p>
                </Popover>
            )}
        </>
    );
}

export function StructureFiltersPanel({
    filters,
    facets,
    sourceTaxTree,
    hostTaxTree,
    totalCount,
    appliedCount,
    searchText,
    onSearchTextChange,
    updateFilter,
    onClear,
}: StructureFiltersPanelProps) {

    // ── Derived data ──

    const methodItems: Counted[] = useMemo(() => facets?.exp_methods ?? [], [facets]);
    const familyItems: Counted[] = useMemo(
        () => (facets?.tubulin_families ?? []).filter((f: Counted) => isTubulinFamily(f.value)),
        [facets]
    );
    const mapItems: Counted[] = useMemo(
        () => (facets?.tubulin_families ?? []).filter((f: Counted) => !isTubulinFamily(f.value)),
        [facets]
    );
    const ligandItems: Array<{ chemical_id: string; chemical_name?: string | null; count: number }> = useMemo(
        () => facets?.top_ligands ?? [],
        [facets]
    );

    // With tubulin families chosen, only their isotypes are offered.
    const isotypeItems: Counted[] = useMemo(() => {
        const all: Counted[] = facets?.isotypes ?? [];
        const chosen = filters.family.filter(isTubulinFamily);
        if (chosen.length === 0) return all;
        return all.filter((iso) => {
            const fam = isotypeFamily(iso.value);
            return fam === null || chosen.includes(fam);
        });
    }, [facets, filters.family]);

    // Ligands and MAPs share one searchable picker; a value says which it is ("lig:TA1", "map:map_eb_family").
    const pickOptions: PickOption[] = useMemo(() => [
        ...mapItems.map((f) => ({
            value: `map:${f.value}`,
            label: formatFamilyLabel(f.value),
            count: f.count,
            lead: <FamilyPip family={f.value} />,
        })),
        ...ligandItems.map((l) => ({
            value: `lig:${l.chemical_id}`,
            label: l.chemical_name ? `${l.chemical_id}  ${formatChemName(l.chemical_name)}` : l.chemical_id,
            tag: l.chemical_id,
            count: l.count,
        })),
    ], [mapItems, ligandItems]);

    const pickValue = useMemo(() => [
        ...filters.family.filter((f) => f.startsWith("map_")).map((f) => `map:${f}`),
        ...filters.ligands.map((l) => `lig:${l}`),
    ], [filters.family, filters.ligands]);

    const handlePickChange = (values: string[]) => {
        const maps = values.filter((v) => v.startsWith("map:")).map((v) => v.slice(4));
        const ligs = values.filter((v) => v.startsWith("lig:")).map((v) => v.slice(4));
        updateFilter("family", [...filters.family.filter((f) => !f.startsWith("map_")), ...maps]);
        updateFilter("ligands", ligs);
    };

    const topLigands = useMemo(
        () => ligandItems.filter((l) => !COMMON_LIGANDS.has(l.chemical_id)).slice(0, SHOWN_LIGANDS),
        [ligandItems]
    );

    const variantFamilyOptions: Array<{ value: string; label: string }> = useMemo(
        () => (facets?.variants_by_family ?? []).map((v: any) => ({
            value: v.family,
            label: `${formatFamilyLabel(v.family)} (${v.structure_count})`,
        })),
        [facets]
    );

    const positionRange = useMemo(() => {
        const fam = filters.variantFamily ?? (filters.family.length === 1 ? filters.family[0] : null);
        if (!fam) return null;
        return facets?.variant_position_ranges?.find((r: any) => r.family === fam) ?? null;
    }, [facets, filters.variantFamily, filters.family]);

    /** Toggle a tubulin family and drop the isotypes that no longer belong to a chosen family. */
    const handleFamilyToggle = (family: string) => {
        const next = toggleInArray(filters.family, family);
        updateFilter("family", next);
        const chosen = next.filter(isTubulinFamily);
        if (chosen.length > 0 && filters.isotype.length > 0) {
            const valid = filters.isotype.filter((iso) => {
                const fam = isotypeFamily(iso);
                return fam === null || chosen.includes(fam);
            });
            if (valid.length !== filters.isotype.length) updateFilter("isotype", valid);
        }
    };

    const maxOf = (items: Array<{ count: number }>) => items.reduce((m, i) => Math.max(m, i.count), 0);
    const isotypeGroups = [
        { mark: "α", items: isotypeItems.filter((i) => i.value.startsWith("TUBA")) },
        { mark: "β", items: isotypeItems.filter((i) => i.value.startsWith("TUBB")) },
        { mark: "", items: isotypeItems.filter((i) => !i.value.startsWith("TUBA") && !i.value.startsWith("TUBB")) },
    ].filter((g) => g.items.length > 0);

    return (
        <aside className="hb-card">
            <div className="hb-view-head">
                <IconFilter size={14} />
                <span className="hb-view-title">Filters</span>
                {appliedCount > 0 && <span className="hb-view-meta">{appliedCount} on</span>}
                <div className="flex-1" />
                <button type="button" className="hb-btn hb-btn-sm" onClick={onClear}>Clear</button>
            </div>
            <div className="hb-scroll" style={{ padding: "10px 12px 14px" }}>

                {/* ── Structures ── */}
                <div className="hb-sec">
                    <SectionHead title="Structures" meta={totalCount.toLocaleString()} />
                    <Row label="Search">
                        <input
                            className="hb-field flex-1"
                            placeholder="PDB ID, title, keywords"
                            value={searchText}
                            onChange={(e) => onSearchTextChange(e.target.value)}
                        />
                    </Row>
                    <Row label="Year">
                        <NumField value={filters.yearMin} onChange={(v) => updateFilter("yearMin", v)} placeholder="from" />
                        <span className="hb-dash">{"–"}</span>
                        <NumField value={filters.yearMax} onChange={(v) => updateFilter("yearMax", v)} placeholder="to" />
                    </Row>
                    <Row label="Resolution">
                        <NumField value={filters.resMin} onChange={(v) => updateFilter("resMin", v)} placeholder="min" />
                        <span className="hb-dash">{"–"}</span>
                        <NumField value={filters.resMax} onChange={(v) => updateFilter("resMax", v)} placeholder="max" />
                        <span className="hb-unit">{"Å"}</span>
                    </Row>
                    {methodItems.length > 0 && (
                        <Row label="Method" top>
                            <div className="flex-1 min-w-0">
                                {methodItems.map((m) => (
                                    <FacetRow
                                        key={m.value}
                                        on={filters.expMethod.includes(m.value)}
                                        onClick={() => updateFilter("expMethod", toggleInArray(filters.expMethod, m.value))}
                                        name={methodLabel(m.value)}
                                        count={m.count}
                                        max={maxOf(methodItems)}
                                        title={m.value}
                                    />
                                ))}
                            </div>
                        </Row>
                    )}
                    <Row label="Source" top>
                        <TreePicker
                            className="flex-1"
                            tree={sourceTaxTree}
                            value={filters.sourceTaxa}
                            onChange={(v) => updateFilter("sourceTaxa", v)}
                            placeholder="All species"
                        />
                    </Row>
                    <Row label="Host" top>
                        <TreePicker
                            className="flex-1"
                            tree={hostTaxTree}
                            value={filters.hostTaxa}
                            onChange={(v) => updateFilter("hostTaxa", v)}
                            placeholder="All hosts"
                        />
                    </Row>
                </div>

                {/* ── Classification ── */}
                <div className="hb-sec">
                    <SectionHead title="Classification" />
                    {familyItems.length > 0 && (
                        <Row label="Family" top>
                            <div className="flex-1 min-w-0">
                                {familyItems.map((f) => (
                                    <FacetRow
                                        key={f.value}
                                        on={filters.family.includes(f.value)}
                                        onClick={() => handleFamilyToggle(f.value)}
                                        name={<><FamilyPip family={f.value} />{keepGreek(formatFamilyLabel(f.value))}</>}
                                        count={f.count}
                                        max={maxOf(familyItems)}
                                    />
                                ))}
                            </div>
                        </Row>
                    )}
                    <Row label="MAPs" top>
                        <div className="hb-wrap flex-1 pt-[2px]">
                            {/* Structures with at least one MAP of any family; picking a family below asks for that one. */}
                            <button
                                type="button"
                                className="hb-tag hb-tag-pick"
                                data-on={filters.hasAnyMap ? "" : undefined}
                                onClick={() => updateFilter("hasAnyMap", filters.hasAnyMap ? undefined : true)}
                                title="Structures containing any microtubule-associated protein"
                            >
                                any MAP
                            </button>
                            {mapItems.slice(0, SHOWN_MAPS).map((f) => (
                                <button
                                    key={f.value}
                                    type="button"
                                    className="hb-tag hb-tag-pick"
                                    data-on={filters.family.includes(f.value) ? "" : undefined}
                                    onClick={() => updateFilter("family", toggleInArray(filters.family, f.value))}
                                >
                                    {keepGreek(formatFamilyLabel(f.value))} <span className="n">{f.count}</span>
                                </button>
                            ))}
                        </div>
                    </Row>
                    {isotypeGroups.length > 0 && (
                        <Row label="Isotype" top>
                            <div className="flex-1 min-w-0 flex flex-col gap-[3px] pt-[2px]">
                                {isotypeGroups.map((g) => (
                                    <div key={g.mark || "other"} className="flex items-start gap-1">
                                        {g.mark && <span className="hb-unit w-[7px] flex-shrink-0 leading-[16px]">{g.mark}</span>}
                                        <div className="hb-wrap">
                                            {g.items.map((i) => (
                                                <button
                                                    key={i.value}
                                                    type="button"
                                                    className="hb-tag hb-tag-pick"
                                                    data-on={filters.isotype.includes(i.value) ? "" : undefined}
                                                    onClick={() => updateFilter("isotype", toggleInArray(filters.isotype, i.value))}
                                                >
                                                    {i.value} <span className="n">{i.count}</span>
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </Row>
                    )}
                    <Row label="Ligand" top>
                        <div className="flex-1 min-w-0 flex flex-col gap-[3px]">
                            <MultiPicker
                                options={pickOptions}
                                value={pickValue}
                                onChange={handlePickChange}
                                placeholder="Search ligands or MAPs"
                                searchPlaceholder="Ligand ID, name or MAP"
                            />
                            <div>
                                {topLigands.map((l) => (
                                    <FacetRow
                                        key={l.chemical_id}
                                        on={filters.ligands.includes(l.chemical_id)}
                                        onClick={() => updateFilter("ligands", toggleInArray(filters.ligands, l.chemical_id))}
                                        name={<span style={{ font: "500 10px var(--hb-mono)" }}>{l.chemical_id}</span>}
                                        sub={(l.chemical_name ?? "").toLowerCase()}
                                        count={l.count}
                                        max={maxOf(topLigands)}
                                        title={l.chemical_name ? formatChemName(l.chemical_name) : undefined}
                                    />
                                ))}
                            </div>
                        </div>
                    </Row>
                </div>

                {/* ── Annotations ── */}
                <div className="hb-sec">
                    <SectionHead title="Annotations" meta="variants">
                        <AnnotationInfo />
                    </SectionHead>
                    <Row label="Variants">
                        <Segmented
                            options={[{ value: "any", label: "any" }, { value: "with", label: "with" }, { value: "without", label: "without" }]}
                            value={filters.hasVariants === undefined ? "any" : filters.hasVariants ? "with" : "without"}
                            onChange={(v) => updateFilter("hasVariants", v === "any" ? undefined : v === "with")}
                        />
                    </Row>
                    {/* Which family's variants: asked only when the Family filter does not already say. */}
                    {filters.family.length !== 1 && (
                        <Row label="In family">
                            <select
                                className="hb-field flex-1"
                                value={filters.variantFamily ?? ""}
                                onChange={(e) => updateFilter("variantFamily", e.target.value || undefined)}
                            >
                                <option value="">Any family</option>
                                {variantFamilyOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                            </select>
                        </Row>
                    )}
                    <Row label="Type">
                        <Segmented
                            options={[
                                { value: "any", label: "any" },
                                { value: "substitution", label: "sub", title: "Substitution" },
                                { value: "insertion", label: "ins", title: "Insertion" },
                                { value: "deletion", label: "del", title: "Deletion" },
                            ]}
                            value={filters.variantType ?? "any"}
                            onChange={(v) => updateFilter("variantType", v === "any" ? undefined : v)}
                        />
                    </Row>
                    <Row label="Position">
                        <NumField
                            value={filters.variantPosMin}
                            onChange={(v) => updateFilter("variantPosMin", v)}
                            placeholder={positionRange ? String(positionRange.min_position) : "min"}
                        />
                        <span className="hb-dash">{"–"}</span>
                        <NumField
                            value={filters.variantPosMax}
                            onChange={(v) => updateFilter("variantPosMax", v)}
                            placeholder={positionRange ? String(positionRange.max_position) : "max"}
                        />
                    </Row>
                    {/* A residue change only means something for a substitution. */}
                    {filters.variantType === "substitution" && (
                        <Row label="Residue">
                            <input
                                className="hb-field hb-field-num text-center uppercase"
                                style={{ width: 28 }}
                                placeholder="wt"
                                maxLength={1}
                                value={filters.variantWildType ?? ""}
                                onChange={(e) => updateFilter("variantWildType", e.target.value ? e.target.value.toUpperCase() : undefined)}
                            />
                            <span className="hb-dash">{"→"}</span>
                            <input
                                className="hb-field hb-field-num text-center uppercase"
                                style={{ width: 28 }}
                                placeholder="obs"
                                maxLength={1}
                                value={filters.variantObserved ?? ""}
                                onChange={(e) => updateFilter("variantObserved", e.target.value ? e.target.value.toUpperCase() : undefined)}
                            />
                            <span className="hb-unit">one-letter</span>
                        </Row>
                    )}
                </div>

            </div>
        </aside>
    );
}
