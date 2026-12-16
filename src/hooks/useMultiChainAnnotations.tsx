import { useEffect, useMemo } from 'react';
import { useAppDispatch, useAppSelector } from '@/store/store';
import { selectPdbSequences } from '@/store/slices/sequence_registry';
import {
    setChainLoading,
    setChainAnnotations,
    setChainError,
    selectChainEntry,
    ChainAnnotationData,
    LigandSite,
    Variant,
    Modification,
    VariantType,
} from '@/store/slices/annotationsSlice';
import {
    useGetPolymerAnnotationsQuery,
    useGetPolymerLigandNeighborhoodsQuery,
} from '@/store/tubxz_api';
import { selectPositionMapping } from '@/store/slices/sequence_registry';
import { makeChainKey } from '@/lib/chain_key';

export interface ChainToFetch {
    rcsbId: string;
    authAsymId: string;
    chainKey: string;
    /** Fetch the chain's ligand sites and nothing else. A tubulin chain's variants and PTMs are
     *  the whole family's literature (about 1.4 MB a chain); a structure with dozens of chains
     *  must not pull that for each one just to list its ligands. */
    ligandsOnly?: boolean;
}

export function useMultiChainAnnotations(
    primaryRcsbId: string | null,
    primaryAuthAsymId: string | null,
    /** Extra chain ids on `primaryRcsbId` whose ligand sites to preload (all polymer chains
     *  in easy mode, so the ligand pills surface immediately). Ligand sites only: a chain
     *  gets its variants and PTMs when it is the primary chain or has a sequence row. */
    preloadChainIds: string[] = [],
) {
    const pdbSequences = useAppSelector(selectPdbSequences);

    const chainsToFetch = useMemo((): ChainToFetch[] => {
        const chains: ChainToFetch[] = [];
        const seen = new Set<string>();

        const add = (rcsb: string, chain: string, ligandsOnly = false) => {
            const key = makeChainKey(rcsb, chain);
            if (seen.has(key)) return;
            seen.add(key);
            chains.push({ rcsbId: rcsb.toUpperCase(), authAsymId: chain, chainKey: key, ligandsOnly });
        };

        // Chains that need everything first, so a preloaded chain that is also one of them
        // is fetched in full.
        if (primaryRcsbId && primaryAuthAsymId) {
            add(primaryRcsbId, primaryAuthAsymId);
        }

        for (const seq of pdbSequences) {
            if (seq.chainRef) add(seq.chainRef.pdbId, seq.chainRef.chainId);
        }

        if (primaryRcsbId) {
            for (const chainId of preloadChainIds) add(primaryRcsbId, chainId, true);
        }

        return chains;
    }, [primaryRcsbId, primaryAuthAsymId, preloadChainIds, pdbSequences]);

    return {
        chainsToFetch,
        primaryChainKey: primaryRcsbId && primaryAuthAsymId
            ? makeChainKey(primaryRcsbId, primaryAuthAsymId)
            : null,
    };
}

export function ChainAnnotationFetcher({ rcsbId, authAsymId, chainKey, ligandsOnly = false }: ChainToFetch) {
    const dispatch = useAppDispatch();

    const existingEntry = useAppSelector(state => selectChainEntry(state, chainKey));
    const positionMapping = useAppSelector(state => selectPositionMapping(state, chainKey));

    // Nothing to do when the chain has what is asked for: anything at all for a ligands-only
    // fetch, the full set otherwise (an entry that holds ligand sites only is then completed).
    const shouldSkip = !!existingEntry?.data && (ligandsOnly || !existingEntry.data.ligandsOnly);

    const variantsQuery = useGetPolymerAnnotationsQuery(
        { rcsbId, authAsymId },
        { skip: shouldSkip || ligandsOnly }
    );

    const ligandsQuery = useGetPolymerLigandNeighborhoodsQuery(
        { rcsbId, authAsymId },
        { skip: shouldSkip }
    );

    useEffect(() => {
        if ((variantsQuery.isLoading || ligandsQuery.isLoading) && !existingEntry?.data) {
            dispatch(setChainLoading(chainKey));
        }
    }, [chainKey, variantsQuery.isLoading, ligandsQuery.isLoading, existingEntry?.data, dispatch]);

    useEffect(() => {
        if (!ligandsQuery.data || shouldSkip) return;
        if (!ligandsOnly && !variantsQuery.data) return;

        const ligandSites: LigandSite[] = (ligandsQuery.data.neighborhoods ?? []).map(n => ({
            id: `${n.ligand_id}_${n.ligand_auth_asym_id}_${n.ligand_auth_seq_id}`,
            ligandAuthSeqId: n.ligand_auth_seq_id,
            ligandId: n.ligand_id,
            ligandName: n.ligand_name ?? n.ligand_id,
            ligandChain: n.ligand_auth_asym_id,
            drugbankId: n.drugbank_id ?? null,
            residueCount: n.residue_count,
            masterIndices: n.residues
                ?.map(r => r.master_index)
                .filter((i): i is number => i != null) ?? [],
            authSeqIds: n.residues?.map(r => r.auth_seq_id) ?? [],
        }));

        const variants: Variant[] = (variantsQuery.data?.variants ?? [])
            .filter(v => v.master_index != null)
            .map(v => ({
                type: (v.type as VariantType) ?? 'substitution',
                masterIndex: v.master_index!,
                authSeqId: positionMapping?.[v.master_index!] ?? null,
                fromResidue: v.wild_type ?? '?',
                toResidue: v.observed ?? '?',
                phenotype: v.phenotype ?? null,
                source: v.source ?? null,
                uniprotId: v.uniprot_id ?? null,
                species: v.species ?? null,
                tubulinType: v.tubulin_type ?? null,
                referenceLink: v.reference_link ?? null,
                keywords: v.keywords ?? null,
                notes: v.notes ?? null,
                utnPosition: v.utn_position ?? null,
            }));

        const modifications: Modification[] = (variantsQuery.data?.modifications ?? []).map(m => ({
            masterIndex: m.master_index,
            aminoAcid: m.amino_acid,
            modificationType: m.modification_type,
            species: m.species ?? null,
            taxId: m.tax_id ?? null,
            speciesFullName: m.species_full_name ?? null,
            tubulinType: m.tubulin_type ?? null,
            phenotype: m.phenotype ?? null,
            databaseLink: m.database_link ?? null,
            utnPosition: m.utn_position ?? null,
        }));

        dispatch(setChainAnnotations({
            chainKey,
            data: {
                ligandSites,
                variants,
                modifications,
                family: variantsQuery.data?.family ?? null,
                taxId: variantsQuery.data?.chain_tax_id ?? null,
                speciesFullName: variantsQuery.data?.chain_species_full_name ?? null,
                ligandsOnly: !variantsQuery.data,
            },
        }));
    }, [chainKey, variantsQuery.data, ligandsQuery.data, positionMapping, shouldSkip, ligandsOnly, dispatch]);

    useEffect(() => {
        const error = variantsQuery.error || ligandsQuery.error;
        if (error && !existingEntry?.data) {
            dispatch(setChainError({
                chainKey,
                error: 'message' in error ? (error as any).message : 'Failed to fetch annotations',
            }));
        }
    }, [chainKey, variantsQuery.error, ligandsQuery.error, existingEntry?.data, dispatch]);

    return null;
}