// The kinds of typed contact the database stores between a ligand (or a partner protein) and a
// residue, and the stored contacts of one ligand instance read from an entry's profile.
// A ligand binds a residue when the residue makes at least one of these with it.

import type { StructureProfile } from '@/lib/profile_utils';

/** Reading order: the specific kinds first, hydrophobic and the permissive ones last. */
export const CONTACT_KINDS = [
  'covalent',
  'hydrogen_bond',
  'ionic',
  'metal_coordination',
  'cation_pi',
  'pi_stacking',
  'halogen_bond',
  'hydrophobic',
  'water_bridge',
  'weak_hydrogen_bond',
] as const;

const LABEL: Record<string, string> = {
  covalent: 'covalent',
  hydrogen_bond: 'hydrogen bond',
  ionic: 'ionic',
  metal_coordination: 'metal',
  cation_pi: 'cation-pi',
  pi_stacking: 'pi stacking',
  halogen_bond: 'halogen bond',
  hydrophobic: 'hydrophobic',
  water_bridge: 'water bridge',
  weak_hydrogen_bond: 'weak hydrogen bond',
};

const SHORT: Record<string, string> = {
  covalent: 'covalent',
  hydrogen_bond: 'H-bond',
  ionic: 'ionic',
  metal_coordination: 'metal',
  cation_pi: 'cat-pi',
  pi_stacking: 'pi stack',
  halogen_bond: 'halogen',
  hydrophobic: 'hydrophobic',
  water_bridge: 'water',
  weak_hydrogen_bond: 'wk H-bond',
};

export const contactKindLabel = (kind: string): string => LABEL[kind] ?? kind.replace(/_/g, ' ');
export const contactKindShort = (kind: string): string => SHORT[kind] ?? kind.replace(/_/g, ' ');

const rank = (kind: string): number => {
  const i = (CONTACT_KINDS as readonly string[]).indexOf(kind);
  return i === -1 ? CONTACT_KINDS.length : i;
};
export const byContactKind = (a: string, b: string): number => rank(a) - rank(b);

/** One residue in typed contact with a ligand instance. */
export interface StoredContact {
  chainId: string;
  authSeqId: number;
  compId: string;
  masterIndex: number | null;
  /** The kinds of contact it makes, in reading order. */
  kinds: string[];
}

/** The residues that make a typed contact with one ligand instance, as stored in the entry's
 *  profile (the same records the API's sites, tracks and filters are built from). */
export function storedLigandContacts(
  profile: StructureProfile | null | undefined,
  compId: string,
  chainId: string,
  authSeqId: number,
): StoredContact[] {
  const site = profile?.ligand_binding_sites?.find(
    s => s.ligand_comp_id === compId && s.ligand_auth_asym_id === chainId && s.ligand_auth_seq_id === authSeqId,
  );
  if (!site) return [];
  return site.residues
    .filter(r => (r.interactions?.length ?? 0) > 0)
    .map(r => ({
      chainId: r.auth_asym_id,
      authSeqId: r.auth_seq_id,
      compId: r.comp_id,
      masterIndex: r.master_index ?? null,
      kinds: [...(r.interactions ?? [])].sort(byContactKind),
    }))
    .sort((a, b) => a.chainId.localeCompare(b.chainId) || a.authSeqId - b.authSeqId);
}

/** Per polymer chain, the ligand instances in typed contact with it. `key` is the ligand's
 *  3D component key, `compId_chainId_seqId`. */
export function boundLigandsByChain(
  profile: StructureProfile | null | undefined,
): Record<string, Array<{ key: string; chemId: string }>> {
  const byChain: Record<string, Array<{ key: string; chemId: string }>> = {};
  for (const site of profile?.ligand_binding_sites ?? []) {
    const key = `${site.ligand_comp_id}_${site.ligand_auth_asym_id}_${site.ligand_auth_seq_id}`;
    const chains = new Set(site.residues.filter(r => (r.interactions?.length ?? 0) > 0).map(r => r.auth_asym_id));
    for (const chainId of chains) (byChain[chainId] ??= []).push({ key, chemId: site.ligand_comp_id });
  }
  return byChain;
}
