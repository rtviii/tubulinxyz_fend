import { emptySplitApi as api } from "./emptyApi";
export const addTagTypes = [
  "Structures",
  "Polymers",
  "Ligands",
  "Partners",
  "MSA Alignment",
  "Annotations",
  "NL Query",
  "Assistant",
  "Health",
] as const;
const injectedRtkApi = api
  .enhanceEndpoints({
    addTagTypes,
  })
  .injectEndpoints({
    endpoints: (build) => ({
      getTaxonomyTree: build.query<
        GetTaxonomyTreeApiResponse,
        GetTaxonomyTreeApiArg
      >({
        query: (queryArg) => ({
          url: `/structures/taxonomy-tree/${queryArg.taxType}`,
        }),
        providesTags: ["Structures"],
      }),
      listStructures: build.query<
        ListStructuresApiResponse,
        ListStructuresApiArg
      >({
        query: (queryArg) => ({
          url: `/structures`,
          params: {
            cursor: queryArg.cursor,
            limit: queryArg.limit,
            search: queryArg.search,
            ids: queryArg.ids,
            resMin: queryArg.resMin,
            resMax: queryArg.resMax,
            yearMin: queryArg.yearMin,
            yearMax: queryArg.yearMax,
            expMethod: queryArg.expMethod,
            polyState: queryArg.polyState,
            sourceTaxa: queryArg.sourceTaxa,
            hostTaxa: queryArg.hostTaxa,
            ligands: queryArg.ligands,
            family: queryArg.family,
            uniprot: queryArg.uniprot,
            isotype: queryArg.isotype,
            hasAnyMap: queryArg.hasAnyMap,
            hasVariants: queryArg.hasVariants,
            variantFamily: queryArg.variantFamily,
            variantType: queryArg.variantType,
            variantPosMin: queryArg.variantPosMin,
            variantPosMax: queryArg.variantPosMax,
            variantWildType: queryArg.variantWildType,
            variantObserved: queryArg.variantObserved,
            variantSource: queryArg.variantSource,
            variantPhenotype: queryArg.variantPhenotype,
          },
        }),
        providesTags: ["Structures"],
      }),
      getStructureFacets: build.query<
        GetStructureFacetsApiResponse,
        GetStructureFacetsApiArg
      >({
        query: () => ({ url: `/structures/facets` }),
        providesTags: ["Structures"],
      }),
      getTaxonomyFlat: build.query<
        GetTaxonomyFlatApiResponse,
        GetTaxonomyFlatApiArg
      >({
        query: (queryArg) => ({
          url: `/structures/taxonomy/${queryArg.taxType}`,
        }),
        providesTags: ["Structures"],
      }),
      listFamilies: build.query<ListFamiliesApiResponse, ListFamiliesApiArg>({
        query: () => ({ url: `/structures/families` }),
        providesTags: ["Structures"],
      }),
      getStructureOrganisms: build.query<
        GetStructureOrganismsApiResponse,
        GetStructureOrganismsApiArg
      >({
        query: () => ({ url: `/structures/organisms` }),
        providesTags: ["Structures"],
      }),
      getStructure: build.query<GetStructureApiResponse, GetStructureApiArg>({
        query: (queryArg) => ({ url: `/structures/${queryArg.rcsbId}` }),
        providesTags: ["Structures"],
      }),
      getStructureProfile: build.query<
        GetStructureProfileApiResponse,
        GetStructureProfileApiArg
      >({
        query: (queryArg) => ({
          url: `/structures/${queryArg.rcsbId}/profile`,
        }),
        providesTags: ["Structures"],
      }),
      getStructureThumbnail: build.query<
        GetStructureThumbnailApiResponse,
        GetStructureThumbnailApiArg
      >({
        query: (queryArg) => ({
          url: `/structures/${queryArg.rcsbId}/thumbnail`,
        }),
        providesTags: ["Structures"],
      }),
      listPolymers: build.query<ListPolymersApiResponse, ListPolymersApiArg>({
        query: (queryArg) => ({
          url: `/polymers`,
          params: {
            cursor: queryArg.cursor,
            limit: queryArg.limit,
            resMin: queryArg.resMin,
            resMax: queryArg.resMax,
            yearMin: queryArg.yearMin,
            yearMax: queryArg.yearMax,
            sourceTaxa: queryArg.sourceTaxa,
            family: queryArg.family,
            uniprot: queryArg.uniprot,
            motif: queryArg.motif,
            seqLenMin: queryArg.seqLenMin,
            seqLenMax: queryArg.seqLenMax,
            hasVariants: queryArg.hasVariants,
            ligands: queryArg.ligands,
            excludeMaps: queryArg.excludeMaps,
            isotype: queryArg.isotype,
            variantType: queryArg.variantType,
            variantPosMin: queryArg.variantPosMin,
            variantPosMax: queryArg.variantPosMax,
          },
        }),
        providesTags: ["Polymers"],
      }),
      listLigands: build.query<ListLigandsApiResponse, ListLigandsApiArg>({
        query: (queryArg) => ({
          url: `/ligands`,
          params: {
            cursor: queryArg.cursor,
            limit: queryArg.limit,
            search: queryArg.search,
            ids: queryArg.ids,
            hasDrugbank: queryArg.hasDrugbank,
            inStructures: queryArg.inStructures,
          },
        }),
        providesTags: ["Ligands"],
      }),
      listLigandOptions: build.query<
        ListLigandOptionsApiResponse,
        ListLigandOptionsApiArg
      >({
        query: (queryArg) => ({
          url: `/ligands/options`,
          params: {
            search: queryArg.search,
            limit: queryArg.limit,
          },
        }),
        providesTags: ["Ligands"],
      }),
      getCanonicalBindingSite: build.query<
        GetCanonicalBindingSiteApiResponse,
        GetCanonicalBindingSiteApiArg
      >({
        query: (queryArg) => ({
          url: `/ligands/canonical-site/${queryArg.chemicalId}/${queryArg.family}`,
          params: {
            kinds: queryArg.kinds,
          },
        }),
        providesTags: ["Ligands"],
      }),
      getPositionContacts: build.query<
        GetPositionContactsApiResponse,
        GetPositionContactsApiArg
      >({
        query: (queryArg) => ({
          url: `/ligands/contacts/${queryArg.family}/${queryArg.masterIndex}`,
          params: {
            chemical_id: queryArg.chemicalId,
            kinds: queryArg.kinds,
          },
        }),
        providesTags: ["Ligands"],
      }),
      getPolymerLigandNeighborhoods: build.query<
        GetPolymerLigandNeighborhoodsApiResponse,
        GetPolymerLigandNeighborhoodsApiArg
      >({
        query: (queryArg) => ({
          url: `/ligands/neighborhoods/${queryArg.rcsbId}/${queryArg.authAsymId}`,
        }),
        providesTags: ["Ligands"],
      }),
      getPartnerCanonicalSite: build.query<
        GetPartnerCanonicalSiteApiResponse,
        GetPartnerCanonicalSiteApiArg
      >({
        query: (queryArg) => ({
          url: `/partners/canonical-site/${queryArg.mapFamily}/${queryArg.tubulinFamily}`,
          params: {
            kinds: queryArg.kinds,
          },
        }),
        providesTags: ["Partners"],
      }),
      alignSequence: build.mutation<
        AlignSequenceApiResponse,
        AlignSequenceApiArg
      >({
        query: (queryArg) => ({
          url: `/msa/sequence`,
          method: "POST",
          body: queryArg.alignmentRequest,
          params: {
            family: queryArg.family,
          },
        }),
        invalidatesTags: ["MSA Alignment"],
      }),
      getMasterProfile: build.query<
        GetMasterProfileApiResponse,
        GetMasterProfileApiArg
      >({
        query: (queryArg) => ({
          url: `/msa/master`,
          params: {
            family: queryArg.family,
          },
        }),
        providesTags: ["MSA Alignment"],
      }),
      getVariantsAtPosition: build.query<
        GetVariantsAtPositionApiResponse,
        GetVariantsAtPositionApiArg
      >({
        query: (queryArg) => ({
          url: `/annotations/variants/${queryArg.family}/${queryArg.position}`,
        }),
        providesTags: ["Annotations"],
      }),
      getVariantsInRange: build.query<
        GetVariantsInRangeApiResponse,
        GetVariantsInRangeApiArg
      >({
        query: (queryArg) => ({
          url: `/annotations/range/${queryArg.family}`,
          params: {
            start: queryArg.start,
            end: queryArg.end,
          },
        }),
        providesTags: ["Annotations"],
      }),
      getPolymerAnnotations: build.query<
        GetPolymerAnnotationsApiResponse,
        GetPolymerAnnotationsApiArg
      >({
        query: (queryArg) => ({
          url: `/annotations/polymer/${queryArg.rcsbId}/${queryArg.authAsymId}`,
        }),
        providesTags: ["Annotations"],
      }),
      getVariantStats: build.query<
        GetVariantStatsApiResponse,
        GetVariantStatsApiArg
      >({
        query: (queryArg) => ({ url: `/annotations/stats/${queryArg.family}` }),
        providesTags: ["Annotations"],
      }),
      getModificationsForFamily: build.query<
        GetModificationsForFamilyApiResponse,
        GetModificationsForFamilyApiArg
      >({
        query: (queryArg) => ({
          url: `/annotations/modifications/${queryArg.family}`,
          params: {
            posMin: queryArg.posMin,
            posMax: queryArg.posMax,
            modType: queryArg.modType,
          },
        }),
        providesTags: ["Annotations"],
      }),
      getModificationsAtPosition: build.query<
        GetModificationsAtPositionApiResponse,
        GetModificationsAtPositionApiArg
      >({
        query: (queryArg) => ({
          url: `/annotations/modifications/${queryArg.family}/${queryArg.position}`,
        }),
        providesTags: ["Annotations"],
      }),
      resolveAnnotationTrack: build.mutation<
        ResolveAnnotationTrackApiResponse,
        ResolveAnnotationTrackApiArg
      >({
        query: (queryArg) => ({
          url: `/annotations/track/resolve`,
          method: "POST",
          body: queryArg.resolveRequest,
        }),
        invalidatesTags: ["Annotations"],
      }),
      nlQueryToFilters: build.mutation<
        NlQueryToFiltersApiResponse,
        NlQueryToFiltersApiArg
      >({
        query: (queryArg) => ({
          url: `/nl_query/filters`,
          method: "POST",
          body: queryArg.nlQueryRequest,
        }),
        invalidatesTags: ["NL Query"],
      }),
      nlQueryToViewerActions: build.mutation<
        NlQueryToViewerActionsApiResponse,
        NlQueryToViewerActionsApiArg
      >({
        query: (queryArg) => ({
          url: `/nl_query/viewer`,
          method: "POST",
          body: queryArg.nlViewerRequest,
        }),
        invalidatesTags: ["NL Query"],
      }),
      nlQueryGlobal: build.mutation<
        NlQueryGlobalApiResponse,
        NlQueryGlobalApiArg
      >({
        query: (queryArg) => ({
          url: `/nl_query/global`,
          method: "POST",
          body: queryArg.nlGlobalRequest,
        }),
        invalidatesTags: ["NL Query"],
      }),
      assistantQuery: build.mutation<
        AssistantQueryApiResponse,
        AssistantQueryApiArg
      >({
        query: (queryArg) => ({
          url: `/assistant/query`,
          method: "POST",
          body: queryArg.assistantQueryRequest,
        }),
        invalidatesTags: ["Assistant"],
      }),
      assistantQueryLog: build.mutation<
        AssistantQueryLogApiResponse,
        AssistantQueryLogApiArg
      >({
        query: (queryArg) => ({
          url: `/assistant/query-log`,
          method: "POST",
          body: queryArg.queryLogBeacon,
        }),
        invalidatesTags: ["Assistant"],
      }),
      healthHealthGet: build.query<
        HealthHealthGetApiResponse,
        HealthHealthGetApiArg
      >({
        query: () => ({ url: `/health` }),
        providesTags: ["Health"],
      }),
      ingestStatusIngestStatusGet: build.query<
        IngestStatusIngestStatusGetApiResponse,
        IngestStatusIngestStatusGetApiArg
      >({
        query: () => ({ url: `/ingest-status` }),
        providesTags: ["Health"],
      }),
      bootstrapStatusBootstrapStatusGet: build.query<
        BootstrapStatusBootstrapStatusGetApiResponse,
        BootstrapStatusBootstrapStatusGetApiArg
      >({
        query: () => ({ url: `/bootstrap-status` }),
        providesTags: ["Health"],
      }),
    }),
    overrideExisting: false,
  });
export { injectedRtkApi as tubxz_api };
export type GetTaxonomyTreeApiResponse =
  /** status 200 Successful Response */ TaxonomyTreeNode[];
export type GetTaxonomyTreeApiArg = {
  taxType: string;
};
export type ListStructuresApiResponse =
  /** status 200 Successful Response */ StructureListResponse;
export type ListStructuresApiArg = {
  cursor?: string | null;
  limit?: number;
  search?: string | null;
  ids?: string[] | null;
  resMin?: number | null;
  resMax?: number | null;
  yearMin?: number | null;
  yearMax?: number | null;
  expMethod?: string[] | null;
  polyState?: string[] | null;
  sourceTaxa?: string[] | null;
  hostTaxa?: string[] | null;
  ligands?: string[] | null;
  family?: string[] | null;
  uniprot?: string[] | null;
  isotype?: string[] | null;
  hasAnyMap?: boolean | null;
  hasVariants?: boolean | null;
  variantFamily?: string | null;
  variantType?: string | null;
  variantPosMin?: number | null;
  variantPosMax?: number | null;
  variantWildType?: string | null;
  variantObserved?: string | null;
  variantSource?: string | null;
  variantPhenotype?: string | null;
};
export type GetStructureFacetsApiResponse =
  /** status 200 Successful Response */ FilterFacets;
export type GetStructureFacetsApiArg = void;
export type GetTaxonomyFlatApiResponse =
  /** status 200 Successful Response */ TaxonomyFlatNode[];
export type GetTaxonomyFlatApiArg = {
  taxType: string;
};
export type ListFamiliesApiResponse =
  /** status 200 Successful Response */ FamilyCount[];
export type ListFamiliesApiArg = void;
export type GetStructureOrganismsApiResponse =
  /** status 200 Successful Response */ {
    [key: string]: string[];
  };
export type GetStructureOrganismsApiArg = void;
export type GetStructureApiResponse =
  /** status 200 Successful Response */ StructureDetail;
export type GetStructureApiArg = {
  rcsbId: string;
};
export type GetStructureProfileApiResponse =
  /** status 200 Successful Response */ TubulinStructure;
export type GetStructureProfileApiArg = {
  rcsbId: string;
};
export type GetStructureThumbnailApiResponse =
  /** status 200 Successful Response */ any;
export type GetStructureThumbnailApiArg = {
  rcsbId: string;
};
export type ListPolymersApiResponse =
  /** status 200 Successful Response */ PolypeptideListResponse;
export type ListPolymersApiArg = {
  cursor?: string | null;
  limit?: number;
  resMin?: number | null;
  resMax?: number | null;
  yearMin?: number | null;
  yearMax?: number | null;
  sourceTaxa?: string | null;
  family?: string[] | null;
  uniprot?: string | null;
  motif?: string | null;
  seqLenMin?: number | null;
  seqLenMax?: number | null;
  hasVariants?: boolean | null;
  ligands?: string | null;
  excludeMaps?: boolean | null;
  isotype?: string[] | null;
  variantType?: string | null;
  variantPosMin?: number | null;
  variantPosMax?: number | null;
};
export type ListLigandsApiResponse =
  /** status 200 Successful Response */ LigandListResponse;
export type ListLigandsApiArg = {
  cursor?: string | null;
  limit?: number;
  search?: string | null;
  ids?: string[] | null;
  hasDrugbank?: boolean | null;
  inStructures?: string[] | null;
};
export type ListLigandOptionsApiResponse =
  /** status 200 Successful Response */ LigandListResponse;
export type ListLigandOptionsApiArg = {
  /** Search by ID or name */
  search?: string | null;
  limit?: number;
};
export type GetCanonicalBindingSiteApiResponse =
  /** status 200 Successful Response */ CanonicalBindingSite;
export type GetCanonicalBindingSiteApiArg = {
  chemicalId: string;
  family: string;
  /** Count only these kinds of contact (default: any). One or more of: hydrogen_bond, weak_hydrogen_bond, ionic, cation_pi, pi_stacking, halogen_bond, hydrophobic, metal_coordination, water_bridge, covalent. */
  kinds?: string[] | null;
};
export type GetPositionContactsApiResponse =
  /** status 200 Successful Response */ PositionContacts;
export type GetPositionContactsApiArg = {
  family: string;
  masterIndex: number;
  /** Only this compound; returned even when it never contacts the position. */
  chemicalId?: string | null;
  /** Count only these kinds of contact (default: any). One or more of: hydrogen_bond, weak_hydrogen_bond, ionic, cation_pi, pi_stacking, halogen_bond, hydrophobic, metal_coordination, water_bridge, covalent. */
  kinds?: string[] | null;
};
export type GetPolymerLigandNeighborhoodsApiResponse =
  /** status 200 Successful Response */ PolymerNeighborhoodsResponse;
export type GetPolymerLigandNeighborhoodsApiArg = {
  rcsbId: string;
  authAsymId: string;
};
export type GetPartnerCanonicalSiteApiResponse =
  /** status 200 Successful Response */ CanonicalPartnerSite;
export type GetPartnerCanonicalSiteApiArg = {
  mapFamily: string;
  tubulinFamily: string;
  /** Count only these kinds of contact (default: any). One or more of: hydrogen_bond, weak_hydrogen_bond, ionic, cation_pi, pi_stacking, halogen_bond, hydrophobic, metal_coordination, water_bridge, covalent. */
  kinds?: string[] | null;
};
export type AlignSequenceApiResponse =
  /** status 200 Successful Response */ AlignmentResponse;
export type AlignSequenceApiArg = {
  /** Which master alignment to align against */
  family: TubulinFamily;
  alignmentRequest: AlignmentRequest;
};
export type GetMasterProfileApiResponse =
  /** status 200 Successful Response */ MasterProfileInfo;
export type GetMasterProfileApiArg = {
  /** Which master alignment to return */
  family: TubulinFamily;
};
export type GetVariantsAtPositionApiResponse =
  /** status 200 Successful Response */ PositionAnnotationsResponse;
export type GetVariantsAtPositionApiArg = {
  family: string;
  position: number;
};
export type GetVariantsInRangeApiResponse =
  /** status 200 Successful Response */ VariantRangeSummary;
export type GetVariantsInRangeApiArg = {
  family: string;
  /** Start position (inclusive) */
  start: number;
  /** End position (inclusive) */
  end: number;
};
export type GetPolymerAnnotationsApiResponse =
  /** status 200 Successful Response */ PolymerAnnotationsResponse;
export type GetPolymerAnnotationsApiArg = {
  rcsbId: string;
  authAsymId: string;
};
export type GetVariantStatsApiResponse =
  /** status 200 Successful Response */ VariantStats;
export type GetVariantStatsApiArg = {
  family: string;
};
export type GetModificationsForFamilyApiResponse =
  /** status 200 Successful Response */ ModificationsResponse;
export type GetModificationsForFamilyApiArg = {
  family: string;
  posMin?: number | null;
  posMax?: number | null;
  modType?: string | null;
};
export type GetModificationsAtPositionApiResponse =
  /** status 200 Successful Response */ ModificationsResponse;
export type GetModificationsAtPositionApiArg = {
  family: string;
  position: number;
};
export type ResolveAnnotationTrackApiResponse =
  /** status 200 Successful Response */ ResolveResponse;
export type ResolveAnnotationTrackApiArg = {
  resolveRequest: ResolveRequest;
};
export type NlQueryToFiltersApiResponse =
  /** status 200 Successful Response */ NlQueryResponse;
export type NlQueryToFiltersApiArg = {
  nlQueryRequest: NlQueryRequest;
};
export type NlQueryToViewerActionsApiResponse =
  /** status 200 Successful Response */ NlViewerResponse;
export type NlQueryToViewerActionsApiArg = {
  nlViewerRequest: NlViewerRequest;
};
export type NlQueryGlobalApiResponse =
  /** status 200 Successful Response */ NlGlobalResponseBody;
export type NlQueryGlobalApiArg = {
  nlGlobalRequest: NlGlobalRequest;
};
export type AssistantQueryApiResponse =
  /** status 200 Successful Response */ AssistantResult;
export type AssistantQueryApiArg = {
  assistantQueryRequest: AssistantQueryRequest;
};
export type AssistantQueryLogApiResponse = unknown;
export type AssistantQueryLogApiArg = {
  queryLogBeacon: QueryLogBeacon;
};
export type HealthHealthGetApiResponse =
  /** status 200 Successful Response */ any;
export type HealthHealthGetApiArg = void;
export type IngestStatusIngestStatusGetApiResponse =
  /** status 200 Successful Response */ any;
export type IngestStatusIngestStatusGetApiArg = void;
export type BootstrapStatusBootstrapStatusGetApiResponse =
  /** status 200 Successful Response */ any;
export type BootstrapStatusBootstrapStatusGetApiArg = void;
export type TaxonomyTreeNode = {
  value: number;
  title: string;
  children?: TaxonomyTreeNode[] | null;
};
export type ValidationError = {
  loc: (string | number)[];
  msg: string;
  type: string;
};
export type HttpValidationError = {
  detail?: ValidationError[];
};
export type StructureSummary = {
  rcsb_id: string;
  resolution?: number | null;
  expMethod?: string | null;
  citation_title?: string | null;
  citation_year?: number | null;
  deposition_date?: string | null;
  src_organism_names?: string[];
  citation_rcsb_authors?: string[];
  pdbx_keywords?: string | null;
  entity_count?: number | null;
  ligand_count?: number | null;
  ligand_ids?: string[];
  polymer_families?: string[];
};
export type StructureListResponse = {
  data: StructureSummary[];
  /** Total matching results before pagination */
  total_count: number;
  /** Cursor for next page */
  next_cursor?: string | null;
  /** Whether more results exist */
  has_more: boolean;
};
export type FacetValue = {
  value: string;
  count: number;
};
export type RangeValue = {
  min?: number | null;
  max?: number | null;
};
export type LigandFacet = {
  chemical_id: string;
  chemical_name?: string | null;
  count: number;
};
export type VariantsByFamily = {
  family: string;
  variant_count: number;
  structure_count: number;
};
export type CommonVariant = {
  family?: string | null;
  position?: number | null;
  wild_type?: string | null;
  observed?: string | null;
  variant_type: string;
  count: number;
};
export type VariantPositionRange = {
  family: string;
  min_position: number;
  max_position: number;
};
export type FilterFacets = {
  total_structures: number;
  exp_methods?: FacetValue[];
  tubulin_families?: FacetValue[];
  isotypes?: FacetValue[];
  year_range: RangeValue;
  resolution_range: RangeValue;
  top_ligands?: LigandFacet[];
  variants_by_family?: VariantsByFamily[];
  common_variants?: CommonVariant[];
  variant_position_ranges?: VariantPositionRange[];
};
export type TaxonomyFlatNode = {
  tax_id: number;
  name: string;
  rank?: string | null;
  structure_count: number;
};
export type FamilyCount = {
  family: string;
  count: number;
};
export type StructureDetail = {
  structure: {
    [key: string]: any;
  };
  polypeptide_entities: {
    [key: string]: any;
  }[];
  ligand_entities: {
    [key: string]: any;
  }[];
  polypeptide_instances: {
    [key: string]: any;
  }[];
  ligand_instances: {
    [key: string]: any;
  }[];
};
export type TubulinFamily =
  | "tubulin_alpha"
  | "tubulin_beta"
  | "tubulin_gamma"
  | "tubulin_delta"
  | "tubulin_epsilon";
export type MapFamily =
  | "map_atat1"
  | "map_camsap1"
  | "map_camsap2"
  | "map_camsap3"
  | "map_ccp_deglutamylase"
  | "map_cfap53"
  | "map_ckap5_chtog"
  | "map_clasp"
  | "map_clip115"
  | "map_clip170"
  | "map_doublecortin"
  | "map_eb_family"
  | "map_fap20_cfap20"
  | "map_gcp2_3"
  | "map_gcp4"
  | "map_gcp5_6"
  | "map_katanin_p60"
  | "map_kinesin13"
  | "map_map1_heavy"
  | "map_map1s"
  | "map_map2"
  | "map_map4"
  | "map_map7"
  | "map_nme7"
  | "map_nme8"
  | "map_numa"
  | "map_pacrg"
  | "map_prc1"
  | "map_rib72_efhc"
  | "map_spag6"
  | "map_spastin"
  | "map_stathmin"
  | "map_tacc"
  | "map_tau"
  | "map_tpx2"
  | "map_ttll_glutamylase_long"
  | "map_ttll_glutamylase_short"
  | "map_vash_detyrosinase";
export type EntityIndexMapping = {
  label_seq_id_to_master: {
    [key: string]: number | null;
  };
  master_to_label_seq_id: {
    [key: string]: number | null;
  };
};
export type ChainIndexMappingData = {
  auth_seq_id_to_master: {
    [key: string]: number | null;
  };
  master_to_auth_seq_id: {
    [key: string]: number | null;
  };
};
export type VariantType = "substitution" | "insertion" | "deletion";
export type SequenceVariant = {
  type: VariantType;
  source?: string;
  master_index?: number | null;
  observed_index?: number | null;
  wild_type?: string | null;
  observed?: string | null;
  uniprot_id?: string | null;
  phenotype?: string | null;
  reference?: string | null;
  species?: string | null;
  tubulin_type?: string | null;
  family?: string | null;
  reference_link?: string | null;
  keywords?: string | null;
  notes?: string | null;
  utn_position?: number | null;
};
export type PolypeptideEntity = {
  type?: "polymer";
  polymer_type?: "Protein";
  entity_id: string;
  pdbx_description?: string | null;
  pdbx_strand_ids?: string[];
  one_letter_code: string;
  one_letter_code_can: string;
  sequence_length: number;
  src_organism_names?: string[];
  host_organism_names?: string[];
  src_organism_ids?: number[];
  host_organism_ids?: number[];
  family?: TubulinFamily | MapFamily | null;
  uniprot_accessions?: string[];
  isotype?: string | null;
  isotype_method?: string | null;
  isotype_confidence?: number | null;
  entity_index_mapping?: EntityIndexMapping | null;
  chain_index_mappings?: {
    [key: string]: ChainIndexMappingData;
  };
  variants?: SequenceVariant[];
  alignment_stats?: {
    [key: string]: any;
  };
};
export type PolynucleotideEntity = {
  entity_id: string;
  type?: "polymer";
  pdbx_description?: string | null;
  formula_weight?: number | null;
  pdbx_strand_ids?: string[];
  polymer_type: string;
  one_letter_code: string;
  one_letter_code_can: string;
  sequence_length: number;
  src_organism_names?: string[];
  src_organism_ids?: number[];
};
export type DrugbankContainerIdentifiers = {
  drugbank_id: string;
};
export type DrugbankInfo = {
  cas_number?: string | null;
  description?: string | null;
};
export type Drugbank = {
  drugbank_container_identifiers?: DrugbankContainerIdentifiers | null;
  drugbank_info?: DrugbankInfo | null;
};
export type RcsbChemCompTarget = {
  interaction_type?: string | null;
  name?: string | null;
  provenance_source?: string | null;
  reference_database_accession_code?: string | null;
  reference_database_name?: string | null;
};
export type NonpolymerComp = {
  drugbank?: Drugbank | null;
  rcsb_chem_comp_target?: RcsbChemCompTarget[] | null;
};
export type NonpolymerEntity = {
  entity_id: string;
  type?: "non-polymer";
  pdbx_description?: string | null;
  formula_weight?: number | null;
  pdbx_strand_ids?: string[];
  chemical_id: string;
  chemical_name: string;
  nonpolymer_comp?: NonpolymerComp | null;
  SMILES?: string | null;
  SMILES_stereo?: string | null;
  InChI?: string | null;
  InChIKey?: string | null;
  num_instances?: number;
};
export type Polypeptide = {
  parent_rcsb_id: string;
  auth_asym_id: string;
  asym_id: string;
  entity_id: string;
  assembly_id: number;
};
export type Polynucleotide = {
  parent_rcsb_id: string;
  auth_asym_id: string;
  asym_id: string;
  entity_id: string;
  assembly_id: number;
};
export type Nonpolymer = {
  parent_rcsb_id: string;
  auth_asym_id: string;
  asym_id: string;
  entity_id: string;
  assembly_id: number;
  auth_seq_id: number;
};
export type InstanceIdentifier = {
  entity_id: string;
  auth_asym_id: string;
  asym_id?: string | null;
};
export type AssemblyInstancesMap = {
  rcsb_id: string;
  nonpolymer_entity_instances?:
    | {
        [key: string]: InstanceIdentifier;
      }[]
    | null;
  polymer_entity_instances: {
    [key: string]: InstanceIdentifier;
  }[];
};
export type BindingSiteResidue = {
  auth_asym_id: string;
  auth_seq_id: number;
  comp_id: string;
  master_index?: number | null;
  interactions?: string[] | null;
};
export type LigandBindingSite = {
  ligand_comp_id: string;
  ligand_auth_asym_id: string;
  ligand_auth_seq_id: number;
  residues: BindingSiteResidue[];
};
export type PartnerContact = {
  partner_auth_asym_id: string;
  partner_family?: string | null;
  residues?: BindingSiteResidue[];
};
export type TubulinStructure = {
  rcsb_id: string;
  expMethod: string;
  resolution: number;
  deposition_date?: string | null;
  pdbx_keywords?: string | null;
  pdbx_keywords_text?: string | null;
  rcsb_external_ref_id: string[];
  rcsb_external_ref_type: string[];
  rcsb_external_ref_link: string[];
  citation_year?: number | null;
  citation_rcsb_authors?: string[] | null;
  citation_title?: string | null;
  citation_pdbx_doi?: string | null;
  src_organism_ids?: number[];
  src_organism_names?: string[];
  host_organism_ids?: number[];
  host_organism_names?: string[];
  entities: {
    [key: string]: PolypeptideEntity | PolynucleotideEntity | NonpolymerEntity;
  };
  polypeptides: Polypeptide[];
  polynucleotides: Polynucleotide[];
  nonpolymers: Nonpolymer[];
  assembly_map?: AssemblyInstancesMap[] | null;
  ligand_binding_sites?: LigandBindingSite[];
  partner_contacts?: PartnerContact[];
  polymerization_state?:
    | ("monomer" | "dimer" | "oligomer" | "filament" | "unknown")
    | null;
};
export type PolypeptideEntitySummary = {
  parent_rcsb_id: string;
  entity_id: string;
  pdbx_description?: string | null;
  family?: string | null;
  isotype?: string | null;
  isotype_method?: string | null;
  isotype_confidence?: number | null;
  sequence_length?: number | null;
  src_organism_names?: string[];
  uniprot_accessions?: string[];
  variant_count?: number | null;
  pdbx_strand_ids?: string[];
  ligand_ids?: string[];
};
export type PolypeptideListResponse = {
  data: PolypeptideEntitySummary[];
  /** Total matching results before pagination */
  total_count: number;
  /** Cursor for next page */
  next_cursor?: string | null;
  /** Whether more results exist */
  has_more: boolean;
};
export type LigandSummary = {
  chemical_id: string;
  chemical_name?: string | null;
  drugbank_id?: string | null;
  formula_weight?: number | null;
  /** Number of structures containing this ligand */
  structure_count?: number | null;
};
export type LigandListResponse = {
  data: LigandSummary[];
  /** Total matching results before pagination */
  total_count: number;
  /** Cursor for next page */
  next_cursor?: string | null;
  /** Whether more results exist */
  has_more: boolean;
};
export type CanonicalBindingSiteResidue = {
  master_index: number;
  count: number;
  frequency: number;
  interactions?: {
    [key: string]: number;
  };
};
export type CanonicalBindingSite = {
  chemical_id: string;
  chemical_name?: string | null;
  family: string;
  structure_count: number;
  residues: CanonicalBindingSiteResidue[];
};
export type PositionContactEntry = {
  rcsb_id: string;
  auth_asym_id: string;
  auth_seq_id: number;
  comp_id: string;
  interactions: string[];
};
export type CompoundPositionContacts = {
  chemical_id: string;
  chemical_name?: string | null;
  structure_count: number;
  contact_count: number;
  frequency: number;
  interactions?: {
    [key: string]: number;
  };
  entries?: PositionContactEntry[];
};
export type PositionContacts = {
  family: string;
  master_index: number;
  compounds: CompoundPositionContacts[];
};
export type LigandNeighborhood = {
  ligand_id: string;
  ligand_name?: string | null;
  ligand_auth_asym_id: string;
  ligand_auth_seq_id: number;
  residues?: BindingSiteResidue[];
  residue_count: number;
  drugbank_id?: string | null;
};
export type PolymerNeighborhoodsResponse = {
  rcsb_id: string;
  auth_asym_id: string;
  neighborhoods: LigandNeighborhood[];
  total_ligands: number;
  total_residues: number;
};
export type CanonicalPartnerSite = {
  map_family: string;
  tubulin_family: string;
  structure_count: number;
  residues: CanonicalBindingSiteResidue[];
};
export type Annotation = {
  start: number;
  end: number;
  label: string;
  metadata?: {
    [key: string]: any;
  };
};
export type AlignmentResponse = {
  sequence_id: string;
  aligned_sequence: string;
  mapping: number[];
  mapped_annotations: Annotation[];
  statistics: {
    [key: string]: any;
  };
  original_sequence: string;
};
export type AlignmentRequest = {
  /** The observed single-letter amino acid sequence */
  sequence: string;
  /** Unique identifier for the sequence */
  sequence_id?: string | null;
  annotations?:
    | {
        [key: string]: any;
      }[]
    | null;
  /** PDB auth_seq_ids, 1:1 with sequence */
  auth_seq_ids?: number[] | null;
};
export type MasterProfileInfo = {
  profile_path: string;
  profile_exists: boolean;
  num_sequences: number;
  alignment_length: number;
  sequences: {
    [key: string]: any;
  }[];
  full_alignment: string;
  muscle_binary: string;
};
export type VariantAnnotation = {
  type: string;
  master_index?: number | null;
  observed_index?: number | null;
  wild_type?: string | null;
  observed?: string | null;
  source: string;
  uniprot_id?: string | null;
  phenotype?: string | null;
  reference?: string | null;
  rcsb_id?: string | null;
  entity_id?: string | null;
  species?: string | null;
  tubulin_type?: string | null;
  family?: string | null;
  reference_link?: string | null;
  keywords?: string | null;
  notes?: string | null;
  utn_position?: number | null;
};
export type PositionAnnotationsResponse = {
  position: number;
  family: string;
  variants: VariantAnnotation[];
  total_count: number;
};
export type VariantRangeSummary = {
  family: string;
  range: {
    [key: string]: number;
  };
  positions_with_variants: number;
  data: {
    [key: string]: {
      [key: string]: any;
    }[];
  };
};
export type ModificationAnnotation = {
  master_index: number;
  amino_acid: string;
  modification_type: string;
  uniprot_id?: string | null;
  species?: string | null;
  tax_id?: number | null;
  species_full_name?: string | null;
  tubulin_type?: string | null;
  family?: string | null;
  phenotype?: string | null;
  utn_position?: number | null;
  database_source?: string | null;
  database_link?: string | null;
  keywords?: string | null;
  notes?: string | null;
};
export type PolymerAnnotationsResponse = {
  rcsb_id: string;
  auth_asym_id: string;
  entity_id: string;
  family: string | null;
  chain_tax_id?: number | null;
  chain_species_full_name?: string | null;
  variants: VariantAnnotation[];
  modifications?: ModificationAnnotation[];
  total_count: number;
};
export type VariantStats = {
  family: string;
  by_type: {
    [key: string]: number;
  };
  position_range: {
    [key: string]: number | null;
  };
  total_variants: number;
};
export type ModificationsResponse = {
  family: string;
  modifications: ModificationAnnotation[];
  total_count: number;
};
export type ResolvedPosition = {
  master_index: number;
  match_count: number;
  matched_records: {
    [key: string]: any;
  }[];
};
export type ResolveResponse = {
  family: string;
  kind: string;
  matched: number;
  positions: ResolvedPosition[];
};
export type BindingContactFilterSpec = {
  kind?: "binding_contacts";
  family: string;
  /** Ligand chem comp ids (e.g. ['TA1', 'GTP', 'TXL']) */
  chemical_ids: string[];
  /** Restrict to specific PDB ids */
  structure_ids?: string[] | null;
  /** Count only these kinds of contact (default: any): hydrogen_bond, weak_hydrogen_bond, ionic, cation_pi, pi_stacking, halogen_bond, hydrophobic, metal_coordination, water_bridge, covalent. */
  contact_kinds?: string[] | null;
  /** Restrict to an explicit set of master indices. Only contacts at these positions are returned (post-filter on parsed residues_json). */
  positions?: number[] | null;
  /** Drop positions in contact in less than this share of the entries the compounds contact the family in. 0 keeps every position. Not applied when `positions` is given. */
  min_frequency?: number;
};
export type ModificationFilterSpec = {
  kind?: "modifications";
  family: string;
  /** e.g. ['phosphorylation', 'acetylation'] */
  modification_types?: string[] | null;
  uniprot_ids?: string[] | null;
  /** NCBI taxIds; modifications carry tax_id directly */
  species_tax_ids?: number[] | null;
  /** Fallback text match against species abbreviation */
  species_names?: string[] | null;
  position_range?: [number, number] | null;
  /** Restrict to an explicit set of master indices. ANDed with position_range when both set. */
  positions?: number[] | null;
  /** Keep only positions where any variant is also recorded */
  co_occurs_with_variant?: boolean | null;
  /** Morisette database_source column (e.g. 'SwissPalm', 'PhosphoSitePlus') */
  evidence_source?: string[] | null;
  phenotype_contains?: string[] | null;
};
export type VariantFilterSpec = {
  kind?: "variants";
  /** e.g. 'tubulin_alpha', 'tubulin_beta' */
  family: string;
  /** Wild-type AA in set (one-letter codes) */
  wild_type_aas?: string[] | null;
  /** Observed AA in set (one-letter codes) */
  observed_aas?: string[] | null;
  /** Specific (wt, obs) pairs; matches any pair in the list */
  substitution_pairs?: [string, string][] | null;
  /** True: only insertion/deletion records. False: only substitutions. None: any. */
  indel_present?: boolean | null;
  /** Variant provenance; defaults to both. 'literature' maps to morisette internally. */
  sources?: ("structural" | "literature")[] | null;
  /** Restrict to specific UniProt ids (e.g. ['Q13509'] for TUBB3) */
  uniprot_ids?: string[] | null;
  /** Match variant.species text (e.g. 'H. sapiens'). Use species_tax_ids for structural variants. */
  species_names?: string[] | null;
  /** NCBI tax ids; filters structural variants by the parent entity's src_organism_ids (e.g. [9606] for human). When set, literature variants are dropped from the result since they don't carry entity/tax info — use species_names for literature. */
  species_tax_ids?: number[] | null;
  /** Master column [min, max], inclusive */
  position_range?: [number, number] | null;
  /** Restrict to an explicit set of master indices. When set together with position_range, both are ANDed. Useful for site-scoped queries (e.g. residues of a binding site). */
  positions?: number[] | null;
  /** Keep only positions where any of these PTM types is also recorded */
  co_occurs_with_mod_type?: string[] | null;
  /** Phenotype substring search (case-insensitive); OR within array. Only useful when sources includes 'literature'. */
  phenotype_contains?: string[] | null;
};
export type ResolveRequest = {
  spec:
    | ({
        kind: "binding_contacts";
      } & BindingContactFilterSpec)
    | ({
        kind: "modifications";
      } & ModificationFilterSpec)
    | ({
        kind: "variants";
      } & VariantFilterSpec);
};
export type NlQueryResponse = {
  target?: ("structures" | "polymers" | "ligands") | null;
  filters?: {
    [key: string]: any;
  } | null;
  summary?: string;
  clarification?: string | null;
};
export type NlQueryRequest = {
  text: string;
  target?: "structures" | "polymers" | "ligands";
  current_filters?: {
    [key: string]: any;
  } | null;
};
export type ViewerActionEnvelope = {
  type: string;
  args?: {
    [key: string]: any;
  };
};
export type AlignedRef = {
  rcsb_id: string;
  auth_asym_id: string;
};
export type RangeRef = {
  start: number;
  end: number;
};
export type ActionCard = {
  action:
    | "open_catalogue"
    | "open_structure"
    | "open_expert"
    | "inspect_ligand"
    | "view_variants"
    | "clarify";
  /** Short chip text shown to user */
  label: string;
  /** Optional 1-line subtitle under the label */
  description?: string | null;
  /** Server-filled; leave null. */
  id?: string | null;
  /** Id of an entry in queries[] whose filters drive this catalogue view */
  query_ref?: string | null;
  rcsb_id?: string | null;
  focus_chains?: string[] | null;
  focus_ligands?: string[] | null;
  /** auth_asym_id of the monomer-view primary chain */
  primary_chain?: string | null;
  /** Additional chains to load into the MSA alongside the primary */
  aligned?: AlignedRef[] | null;
  focus_range?: RangeRef | null;
  chemical_id?: string | null;
  /** Chain that contacts this ligand in the chosen structure */
  suggested_chain?: string | null;
  family?: string | null;
  position_min?: number | null;
  position_max?: number | null;
  /** substitution | insertion | deletion */
  variant_type?: string | null;
  /** NCBI tax ids to filter the catalogue by (e.g. [5811] for Toxoplasma gondii). Use when you want a catalogue card scoped to an organism without spelling out a full query in queries[]. */
  source_organism_ids?: number[] | null;
  /** NCBI tax id of the primary structure's organism (e.g. 9606 for human). The backend picks the best real structure+chain of `family` from this organism. Set this INSTEAD of guessing rcsb_id, unless the user named a specific PDB id. */
  primary_organism_id?: number | null;
  /** open_expert comparisons: NCBI tax ids of the organism(s) to load aligned alongside the primary. The backend resolves each to a real structure+chain of `family`. Use this for 'compare human vs X' instead of guessing aligned PDB ids. */
  aligned_organism_ids?: number[] | null;
  /** One-sentence clarification when intent is ambiguous */
  question?: string | null;
  /** Viewer actions ({type,args}) auto-applied on the destination page after navigation. */
  arrival_actions?: {
    [key: string]: any;
  }[];
};
export type NlViewerResponse = {
  kind: "viewer_actions" | "clarify" | "nav_card";
  actions?: ViewerActionEnvelope[];
  /** EntityRef list surfaced via the MentionEntities tool. Frontend renders them as interactive pills in the side panel. */
  entities?: {
    [key: string]: any;
  }[];
  /** Set when kind='nav_card': a single ActionCard from the global vocabulary, rendered as a navigation chip in the side panel. */
  card?: ActionCard | null;
  summary?: string;
  clarification?: string | null;
};
export type ViewContextBody = {
  rcsb_id?: string | null;
  chain_ids?: string[];
  ligand_keys?: string[];
  view_mode?: string | null;
  active_monomer_chain?: string | null;
  active_family?: string | null;
};
export type NlViewerRequest = {
  text: string;
  view_context?: ViewContextBody;
};
export type ExpMethod =
  | "X-RAY DIFFRACTION"
  | "ELECTRON MICROSCOPY"
  | "ELECTRON CRYSTALLOGRAPHY"
  | "SOLUTION NMR"
  | "NEUTRON DIFFRACTION"
  | "FIBER DIFFRACTION"
  | "OTHER";
export type PolymerizationState =
  | "monomer"
  | "dimer"
  | "oligomer"
  | "filament"
  | "unknown";
export type VariantTypeFilter = "substitution" | "insertion" | "deletion";
export type StructureFilters = {
  /** rcsb_id cursor for keyset pagination */
  cursor?: string | null;
  limit?: number;
  /** Full-text search */
  search?: string | null;
  /** Filter to specific PDB IDs */
  rcsb_ids?: string[] | null;
  resolution_min?: number | null;
  resolution_max?: number | null;
  year_min?: number | null;
  year_max?: number | null;
  exp_method?: ExpMethod[] | null;
  polymerization_state?: PolymerizationState[] | null;
  sourceTaxa?: number[] | null;
  host_organism_ids?: number[] | null;
  has_ligand_ids?: string[] | null;
  has_polymer_family?: string[] | null;
  has_uniprot?: string[] | null;
  has_isotype?: string[] | null;
  /** True -> only structures that contain at least one MAP (non-tubulin, family STARTS WITH 'map_') polymer entity. */
  has_any_map?: boolean | null;
  /** Has any variants */
  has_variants?: boolean | null;
  /** Family to scope variant filters */
  variant_family?: string | null;
  /** Filter by variant type */
  variant_type?: VariantTypeFilter | null;
  /** Min master alignment position */
  variant_position_min?: number | null;
  /** Max master alignment position */
  variant_position_max?: number | null;
  /** Wild-type residue */
  variant_wild_type?: string | null;
  /** Observed/mutant residue */
  variant_observed?: string | null;
  /** Source: structural or literature */
  variant_source?: string | null;
  /** Phenotype keyword search */
  variant_phenotype?: string | null;
};
export type PolypeptideEntityFilters = {
  /** Compound cursor 'RCSB_ID:ENTITY_ID' */
  cursor?: string | null;
  limit?: number;
  structure_filters?: StructureFilters | null;
  family?: string[] | null;
  isotype?: string[] | null;
  uniprot_accession?: string | null;
  sequence_contains?: string | null;
  sequence_length_min?: number | null;
  sequence_length_max?: number | null;
  /** Filter to entities with/without variants */
  has_variants?: boolean | null;
  /** Filter to polymers whose instances are near these ligands */
  has_ligand_ids?: string[] | null;
  /** Exclude structures that contain non-tubulin (MAP) polymer entities */
  exclude_maps?: boolean | null;
  /** Filter by variant type: substitution, insertion, deletion */
  variant_type?: string | null;
  /** Min master alignment position for variant filter */
  variant_position_min?: number | null;
  /** Max master alignment position for variant filter */
  variant_position_max?: number | null;
};
export type LigandFilters = {
  cursor?: string | null;
  limit?: number;
  /** Search chemical name or ID */
  search?: string | null;
  chemical_ids?: string[] | null;
  has_drugbank?: boolean | null;
  /** Filter to ligands in these PDB IDs */
  in_structures?: string[] | null;
};
export type QuerySpec = {
  /** Stable id, e.g. 'q1' */
  id: string;
  target: "structures" | "polymers" | "ligands";
  filters_structures?: StructureFilters | null;
  filters_polymers?: PolypeptideEntityFilters | null;
  filters_ligands?: LigandFilters | null;
};
export type GlobalNlResponse = {
  /** Optional 1-sentence interpretation/summary; <=180 chars. Leave empty if cards speak for themselves. */
  blurb?: string;
  queries?: QuerySpec[];
  cards?: ActionCard[];
  validation?: {
    [key: string]: {
      [key: string]: any;
    };
  };
};
export type NlGlobalResponseBody = {
  kind: "global" | "clarify";
  response?: GlobalNlResponse | null;
  clarification?: string | null;
};
export type NlGlobalRequest = {
  text: string;
};
export type EntityRef = {
  kind:
    | "structure"
    | "chain"
    | "polymer_entity"
    | "family"
    | "ligand"
    | "variant"
    | "residue_range"
    | "residue_set"
    | "region";
  /** PDB id, uppercase */
  rcsb_id?: string | null;
  /** Chain id, e.g. 'A' */
  auth_asym_id?: string | null;
  /** Polymer entity id, e.g. '1' */
  entity_id?: string | null;
  /** PDB chemical component id, e.g. 'TA1' */
  chemical_id?: string | null;
  /** Ligand instance position (when bound) */
  auth_seq_id?: number | null;
  /** One of the tubulin_families literal values, e.g. 'tubulin_beta'. */
  family?: string | null;
  /** Position in master alignment */
  master_index?: number | null;
  /** Single-letter WT residue */
  wild_type?: string | null;
  /** Single-letter observed residue */
  observed?: string | null;
  /** Range start (inclusive, auth_seq_id) */
  start?: number | null;
  /** Range end (inclusive, auth_seq_id) */
  end?: number | null;
  /** auth_seq_ids of a residue set (e.g. a binding pocket) */
  positions?: number[] | null;
  /** 'binding' | 'modification' | 'variant' */
  category?: string | null;
  /** Human region name, e.g. 'C-terminal tail' (region kind) */
  label?: string | null;
};
export type ViewerActionCall = {
  /** Action type, e.g. 'FocusBindingSite', 'AddAnnotationTrack'. */
  type: string;
  /** Arguments for the action; shape depends on type. */
  args?: {
    [key: string]: any;
  };
};
export type SuggestedAction = {
  /** Short chip text, e.g. 'Show these PTMs on the MSA'. */
  label: string;
  /** The molstar action to run when clicked. */
  action: ViewerActionCall;
};
export type TraceEntry = {
  tool: string;
  args?: {
    [key: string]: any;
  };
  ok?: boolean;
  summary?: string;
};
export type AssistantResult = {
  kind: string;
  answer_markdown?: string | null;
  data?: {
    [key: string]: any;
  } | null;
  summary?: string | null;
  clarification?: string | null;
  reason?: string | null;
  cards?: ActionCard[];
  queries?: QuerySpec[];
  entities?: EntityRef[];
  viewer_actions?: ViewerActionCall[];
  suggested_actions?: SuggestedAction[];
  dropped_actions?: {
    [key: string]: any;
  }[];
  validation?: {
    [key: string]: {
      [key: string]: any;
    };
  };
  trace?: TraceEntry[];
  meta?: {
    [key: string]: any;
  } | null;
};
export type AssistantQueryRequest = {
  text: string;
  page_context?: {
    [key: string]: any;
  } | null;
};
export type QueryLogBeacon = {
  source: string;
  text: string;
  context?: {
    [key: string]: any;
  } | null;
};
export const {
  useGetTaxonomyTreeQuery,
  useListStructuresQuery,
  useGetStructureFacetsQuery,
  useGetTaxonomyFlatQuery,
  useListFamiliesQuery,
  useGetStructureOrganismsQuery,
  useGetStructureQuery,
  useGetStructureProfileQuery,
  useGetStructureThumbnailQuery,
  useListPolymersQuery,
  useListLigandsQuery,
  useListLigandOptionsQuery,
  useGetCanonicalBindingSiteQuery,
  useGetPositionContactsQuery,
  useGetPolymerLigandNeighborhoodsQuery,
  useGetPartnerCanonicalSiteQuery,
  useAlignSequenceMutation,
  useGetMasterProfileQuery,
  useGetVariantsAtPositionQuery,
  useGetVariantsInRangeQuery,
  useGetPolymerAnnotationsQuery,
  useGetVariantStatsQuery,
  useGetModificationsForFamilyQuery,
  useGetModificationsAtPositionQuery,
  useResolveAnnotationTrackMutation,
  useNlQueryToFiltersMutation,
  useNlQueryToViewerActionsMutation,
  useNlQueryGlobalMutation,
  useAssistantQueryMutation,
  useAssistantQueryLogMutation,
  useHealthHealthGetQuery,
  useIngestStatusIngestStatusGetQuery,
  useBootstrapStatusBootstrapStatusGetQuery,
} = injectedRtkApi;
