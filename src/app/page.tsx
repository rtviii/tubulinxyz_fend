'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ChevronDown, ArrowUpRight, Mail, X } from 'lucide-react';
import LandingViewer from '@/app/landing/LandingViewer';
import { useExistingInstance } from '@/components/molstar/services/MolstarInstanceManager';
import { LANDING_DEMOS, DEMO_CATEGORY_LABELS, type DemoCategory, type DemoResult } from '@/app/landing/demos';
import { DemoExplanationCard, type DemoExplanation } from '@/app/landing/DemoExplanationCard';
import { Segmented } from '@/components/harbor/controls';
import { buildStructureUrl } from '@/lib/url_state';
import { useLandingAssistant } from '@/app/landing/useLandingAssistant';
import { LandingChatInput, ThinkingShimmer } from '@/app/landing/LandingChatInput';
import { AssistantResultsPanel } from '@/components/assistant/AssistantResultsPanel';

const STRUCTURES = [
  {
    pdbId: '9MLF',
    instanceId: 'landing_9mlf' as const,
    type: 'Heterodimer',
    tab: 'Dimer',
    description:
      'Alpha-beta tubulin dimer from a stathmin complex, straight conformation.',
    citation: '',
    chainFilter: ['A', 'B'],
  },
  {
    pdbId: '6WVM',
    instanceId: 'landing_6wvm' as const,
    type: 'Microtubule lattice',
    tab: 'Lattice',
    description:
      'Tubulin from a 13-protofilament taxol-stabilized microtubule, protofilament-level refinement.',
    citation: 'Cook et al., 2020',
  },
];

// The landing chat's "demo viewer" is always the 9MLF heterodimer (clean
// A=α / B=β). Its identity + chains travel to the backend (so it can ground
// binding residues onto the demo and offer demo-safe actions) and to the
// results panel (the honesty gate for hover-highlighting). Inline residue
// highlighting is scoped to this dimer.
const DEMO_RCSB_ID = '9MLF';
const DEMO_CHAIN_IDS = ['A', 'B'];
const DEMO_PAGE_CONTEXT = {
  demo_rcsb_id: DEMO_RCSB_ID,
  demo_chains: [
    { auth_asym_id: 'A', family: 'tubulin_alpha' },
    { auth_asym_id: 'B', family: 'tubulin_beta' },
  ],
};

// Where the header's Easy / Expert entry points go: the featured heterodimer
// (as the nav pill's GlobalNav did before the rail replaced it).
const EASY_HREF = buildStructureUrl(DEMO_RCSB_ID, { mode: 'structure' });
const EXPERT_HREF = buildStructureUrl(DEMO_RCSB_ID, { mode: 'monomer', chain: 'A' });

// Group demos by category for the Explore dropdown.
const DEMOS_BY_CATEGORY = LANDING_DEMOS.reduce((acc, demo) => {
  (acc[demo.category] ??= []).push(demo);
  return acc;
}, {} as Record<DemoCategory, typeof LANDING_DEMOS>);

const INSTITUTION_LOGOS = [
  { href: 'https://www.psi.ch', src: '/landing/PSI-Logo.png', alt: 'Paul Scherrer Institute' },
  { href: 'https://institut-curie.org', src: '/landing/Logo_Curie.png', alt: 'Institut Curie' },
  { href: 'https://www.birkbeck.ac.uk', src: '/landing/birkbeck_log.png', alt: 'Birkbeck, University of London' },
  { href: 'https://www.utia.cas.cz', src: '/landing/utia_logo.png', alt: 'UTIA, Czech Academy of Sciences' },
];

// The assistant's language models run on e-INFRA CZ (CERIT-SC). Showing this
// acknowledgement is a condition of that access; keep it with the logos.
const LLM_PROVIDER_LOGO = { href: 'https://www.e-infra.cz', src: '/landing/einfracz.svg', alt: 'e-INFRA CZ' };

const TOOL_LOGOS = [
  { href: 'https://www.rcsb.org', src: '/landing/pdb_logo.png', alt: 'RCSB PDB' },
  { href: 'https://www.uniprot.org', src: '/landing/uniprot.png', alt: 'UniProt' },
  { href: 'http://hmmer.org', src: '/landing/logo_hmmer.png', alt: 'HMMER' },
  { href: 'https://molstar.org', src: '/landing/logo_molstar.png', alt: 'Mol*' },
  { href: 'https://neo4j.com', src: '/landing/logo_neo4j.png', alt: 'Neo4j' },
];

// Source of the literature-curated mutations and modifications (variants with source
// "morisette" in the database): Abbaali et al., PLOS ONE 2023, from Naomi Morrissette's lab.
const TUBULIN_DATABASE_PAPER = 'https://doi.org/10.1371/journal.pone.0295279';

const CONTACT_EMAIL = 'rtkushner@gmail.com';

// The people credited in the footer, in order. A name with an address is a mailto link; one
// without is plain text until its address is filled in here.
const CONTRIBUTORS: { name: string; email?: string }[] = [
  { name: 'Artem Kushner', email: CONTACT_EMAIL },
  { name: 'Maxim Igaev', email: 'm.igaev@bbk.ac.uk' },
  { name: 'Michel Steinmetz', email: 'michel.steinmetz@psi.ch' },
  { name: 'Carsten Janke', email: 'Carsten.Janke@curie.fr' },
  { name: 'Filip Šroubek', email: 'sroubekf@utia.cas.cz' },
];

export default function Page() {
  const [spinning, setSpinning] = useState(true);
  const [demoOpen, setDemoOpen] = useState(false);
  const [activeDemo, setActiveDemo] = useState<string | null>(null);
  const [demoExplanation, setDemoExplanation] = useState<DemoExplanation | null>(null);
  const [activeTab, setActiveTab] = useState(0); // 0 = dimer, 1 = lattice
  const demoRef = useRef<HTMLDivElement>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  const assistant = useLandingAssistant();
  const replyOpen = assistant.active;

  // Whether the active demo's annotation card should show for the visible tab.
  const showCard =
    !!demoExplanation &&
    (demoExplanation.target === 'both' ||
      (demoExplanation.target === 'heterodimer' && activeTab === 0) ||
      (demoExplanation.target === 'lattice' && activeTab === 1));

  // Both Molstar demo instances stay mounted; tabs only toggle visibility.
  const heterodimer = useExistingInstance('landing_9mlf');
  const lattice = useExistingInstance('landing_6wvm');

  // Close the Explore dropdown on outside click.
  useEffect(() => {
    if (!demoOpen) return;
    const handler = (e: MouseEvent) => {
      if (demoRef.current && !demoRef.current.contains(e.target as Node)) {
        setDemoOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [demoOpen]);

  // Clean up any active demo on unmount.
  useEffect(() => {
    return () => {
      if (cleanupRef.current) cleanupRef.current();
    };
  }, []);

  const dismissDemo = useCallback(() => {
    if (cleanupRef.current) {
      cleanupRef.current();
      cleanupRef.current = null;
    }
    setActiveDemo(null);
    setDemoExplanation(null);
  }, []);

  const runDemo = useCallback(async (demoId: string) => {
    // Clean up previous demo.
    if (cleanupRef.current) {
      cleanupRef.current();
      cleanupRef.current = null;
      setDemoExplanation(null);
    }

    // Toggle off if the same demo is picked again.
    if (activeDemo === demoId) {
      setActiveDemo(null);
      setDemoOpen(false);
      return;
    }

    const demo = LANDING_DEMOS.find(d => d.id === demoId);
    if (!demo) return;

    const result: DemoResult = await demo.run({ heterodimer, lattice });
    cleanupRef.current = result.cleanup;
    setDemoExplanation(result.explanation);
    setActiveDemo(demoId);
    setDemoOpen(false);

    // Bring the demo's target viewer into view so its explanation card shows.
    const target = result.explanation?.target;
    if (target === 'heterodimer') setActiveTab(0);
    else if (target === 'lattice') setActiveTab(1);
  }, [activeDemo, heterodimer, lattice]);

  // The public face of the Harbor look: the same tokens and faces as the app, but roomy. One
  // page-coloured sheet, a centred column, hairlines instead of fills, and the assistant's prompt
  // line as the one thing asking to be used. Navigation is the rail (app/layout.tsx).
  return (
    <div className="h-full min-h-[620px] flex flex-col bg-hb-page text-hb-ink-2 overflow-hidden">
      {/* ---- Top: wordmark, and the ways in ---- */}
      <header className="shrink-0 flex items-center gap-6 px-8 pt-5 pb-2">
        <Link href="/" className="flex items-baseline leading-none select-none">
          {/* The wordmark: JetBrains Mono, one size, the suffix lighter and paler. */}
          <span className="text-hb-ink-1" style={{ font: '700 21px/1 var(--font-jetbrains-mono), var(--hb-mono)', letterSpacing: '-.02em' }}>tubulin</span>
          <span className="text-hb-ink-4" style={{ font: '500 21px/1 var(--font-jetbrains-mono), var(--hb-mono)', letterSpacing: '-.02em' }}>.xyz</span>
        </Link>
        <nav className="ml-auto flex items-center gap-1.5">
          <Link href="/structures" className="hb-btn inline-flex items-center" title="Browse the tubulin structure catalogue">
            Structures catalogue
          </Link>
          <Link href={EASY_HREF} className="hb-btn inline-flex items-center" title="Open a featured structure in easy mode">
            Easy mode
          </Link>
          <Link href={EXPERT_HREF} className="hb-btn inline-flex items-center" title="Open a featured structure in expert (chain) mode">
            Expert mode
          </Link>
        </nav>
      </header>

      {/* ---- Main: structure stage on top, prompt line below ---- */}
      <main className="flex-1 min-h-0 flex flex-col px-8 pt-[1.5vh]">
        {/* Stage: structure (hero) + assistant reply sliding in beside it.
            Fixed height (not flex-1) so the structure sits high and the prompt
            keeps a gap above the footer. Narrow + centered when idle, widening
            to use the full width once a reply is open. */}
        <div
          className="shrink-0 w-full mx-auto flex items-stretch gap-6 transition-[max-width,height] duration-500 ease-out"
          style={{ maxWidth: replyOpen ? '1400px' : '840px', height: replyOpen ? '72vh' : '54vh' }}
        >
          {/* Reply pane — grows in from the left when active */}
          <div
            className={`relative min-w-0 transition-all duration-500 ease-out overflow-hidden
              ${replyOpen ? 'basis-1/2 opacity-100' : 'basis-0 opacity-0 pointer-events-none'}`}
          >
            {/* The one box on the page: a hairline frame that appears as soon as
                thinking starts (placeholder lines first, then the answer / tables /
                offers). Scrolls internally, with an always-reachable close that
                resets the page. */}
            <div className="h-full rounded-[3px] border border-hb-panel-line overflow-y-auto">
              {assistant.response && (
                <div className="hb-sec-head sticky top-0 z-10 px-4 pt-2.5 pb-2 bg-hb-page">
                  <span className="hb-sec-title">Answer</span>
                  <span className="hb-sec-rule" />
                  <button
                    onClick={assistant.dismiss}
                    title="Close and return to the home view"
                    className="hb-btn hb-btn-sm inline-flex items-center gap-1"
                  >
                    <X size={10} strokeWidth={1.5} /> Close
                  </button>
                </div>
              )}
              <div className={`px-4 pb-4 ${assistant.response ? 'pt-1' : 'pt-4'}`}>
                {assistant.loading && !assistant.response && <ThinkingShimmer />}
                {assistant.response && (
                  <AssistantResultsPanel
                    embedded
                    hideDismiss
                    response={assistant.response}
                    question={assistant.lastQuestion}
                    onDismiss={assistant.dismiss}
                    instance={heterodimer}
                    demo={{ rcsbId: DEMO_RCSB_ID, chainIds: DEMO_CHAIN_IDS }}
                  />
                )}
              </div>
            </div>
          </div>

          {/* Structure pane — feathered, frameless. Bottom-right holds the
              per-demo annotation card stacked above a compact control cluster. */}
          <div className="relative flex-1 min-w-0">
            {STRUCTURES.map((s, idx) => {
              const hidden = activeTab !== idx;
              return (
                <div key={s.pdbId} className={`absolute inset-0 ${hidden ? 'hidden' : ''}`}>
                  <LandingViewer
                    pdbId={s.pdbId}
                    instanceId={s.instanceId}
                    type={s.type}
                    description={s.description}
                    citation={s.citation}
                    spinning={spinning}
                    {...(s.chainFilter ? { chainFilter: s.chainFilter } : {})}
                  />
                </div>
              );
            })}

            {/* Bottom-right: annotation card (when a demo is active) stacked
                above the compact control cluster. */}
            <div className="absolute bottom-3 right-3 z-20 flex flex-col items-end gap-2 max-w-[calc(100%-1.5rem)]">
              {showCard && (
                <DemoExplanationCard
                  explanation={demoExplanation!}
                  onDismiss={dismissDemo}
                  instance={activeTab === 0 ? heterodimer : lattice}
                />
              )}

              <div className="flex items-center gap-1.5">
                {/* Dimer / Lattice switch */}
                <Segmented
                  options={STRUCTURES.map((s, idx) => ({ value: String(idx), label: s.tab, title: s.type }))}
                  value={String(activeTab)}
                  onChange={(v) => setActiveTab(Number(v))}
                />
                <Link
                  href={`/structures/${STRUCTURES[activeTab].pdbId}`}
                  title={`Open ${STRUCTURES[activeTab].pdbId}`}
                  className="hb-icon-btn"
                >
                  <ArrowUpRight size={13} strokeWidth={1.5} />
                </Link>

                {/* Spin / Pause */}
                <button
                  onClick={() => setSpinning(v => !v)}
                  type="button"
                  title={spinning ? 'Pause rotation' : 'Resume rotation'}
                  className="hb-icon-btn"
                >
                  {spinning ? (
                    <svg width="10" height="10" viewBox="0 0 14 14" fill="currentColor">
                      <rect x="3" y="2" width="3" height="10" rx="0.5" />
                      <rect x="8" y="2" width="3" height="10" rx="0.5" />
                    </svg>
                  ) : (
                    <svg width="10" height="10" viewBox="0 0 14 14" fill="currentColor">
                      <path d="M3 1.5v11l9-5.5z" />
                    </svg>
                  )}
                </button>

                {/* Explore demos — opens upward */}
                <div className="relative" ref={demoRef}>
                  <button
                    onClick={() => setDemoOpen(v => !v)}
                    type="button"
                    className="hb-btn hb-btn-sm inline-flex items-center gap-1"
                    style={activeDemo ? { borderColor: 'var(--hb-accent)', background: 'var(--hb-chip-on)' } : undefined}
                  >
                    Demos
                    <ChevronDown size={10} strokeWidth={1.5} className={`transition-transform ${demoOpen ? '' : 'rotate-180'}`} />
                  </button>

                  {demoOpen && (
                    <div className="hb-pop hb-menu absolute bottom-full right-0 mb-1.5 w-60 z-50" style={{ maxHeight: '50vh' }}>
                      {(Object.entries(DEMOS_BY_CATEGORY) as [DemoCategory, typeof LANDING_DEMOS][]).map(
                        ([category, demos]) => (
                          <div key={category}>
                            <div className="hb-label px-[9px] pt-2 pb-1">
                              {DEMO_CATEGORY_LABELS[category]}
                            </div>
                            {demos.map(demo => (
                              <button
                                key={demo.id}
                                onClick={() => runDemo(demo.id)}
                                className="hb-opt"
                                data-cur={activeDemo === demo.id ? '' : undefined}
                              >
                                <span className="min-w-0 overflow-hidden text-ellipsis">{demo.label}</span>
                                {demo.target && (
                                  <span className="n">{demo.target}</span>
                                )}
                              </button>
                            ))}
                          </div>
                        )
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Prompt line — sits below the structure, with room above the footer */}
        <div className="shrink-0 w-full max-w-2xl mx-auto mt-5">
          {!replyOpen && (
            <div className="mb-3 text-center">
              <h2 className="text-hb-ink-1" style={{ font: '600 21px/1.2 var(--hb-cond)', letterSpacing: '.005em' }}>
                Ask the tubulin assistant
              </h2>
              <p className="mt-1 text-[13px] leading-[1.45] text-hb-ink-3">
                Find structures, binding sites, ligands and mutations in plain language.
              </p>
            </div>
          )}
          <LandingChatInput
            text={assistant.text}
            setText={assistant.setText}
            loading={assistant.loading}
            canSend={assistant.canSend}
            note={assistant.note}
            active={assistant.active}
            onSubmit={(t) => assistant.submit(t, DEMO_PAGE_CONTEXT)}
          />
        </div>
      </main>

      {/* ---- Footer: logos · acknowledgement · developer credit ---- */}
      <footer className="shrink-0 border-t border-hb-line">
        <div className="max-w-[1400px] mx-auto px-8 py-2.5 flex items-center justify-between gap-6">
          <div className="flex items-center gap-5">
            {INSTITUTION_LOGOS.map(logo => (
              <a key={logo.src} href={logo.href} target="_blank" rel="noopener noreferrer">
                <Image src={logo.src} alt={logo.alt} width={300} height={80}
                       className="h-7 w-auto grayscale opacity-60 hover:grayscale-0 hover:opacity-100 transition-all" />
              </a>
            ))}
            <div className="w-px h-6 bg-hb-line" />
            {TOOL_LOGOS.map(logo => (
              <a key={logo.src} href={logo.href} target="_blank" rel="noopener noreferrer">
                <Image src={logo.src} alt={logo.alt} width={120} height={40}
                       className="h-5 w-auto grayscale opacity-50 hover:grayscale-0 hover:opacity-100 transition-all" />
              </a>
            ))}
            <div className="w-px h-6 bg-hb-line" />
            <a href={LLM_PROVIDER_LOGO.href} target="_blank" rel="noopener noreferrer"
               title="Language models provided by e-INFRA CZ (CERIT-SC)">
              <Image src={LLM_PROVIDER_LOGO.src} alt={LLM_PROVIDER_LOGO.alt} width={159} height={60}
                     className="h-6 w-auto grayscale opacity-60 hover:grayscale-0 hover:opacity-100 transition-all" />
            </a>
          </div>

          <div className="text-right leading-relaxed">
            <p className="text-[10px] text-hb-ink-3">
              Developed by{' '}
              {CONTRIBUTORS.map((person, i) => (
                <React.Fragment key={person.name}>
                  {i > 0 && (i === CONTRIBUTORS.length - 1 ? ' & ' : ', ')}
                  {person.email ? (
                    <a href={`mailto:${person.email}`} title={person.email}
                       className="hover:text-hb-ink-1 underline-offset-2 hover:underline">
                      {person.name}
                    </a>
                  ) : person.name}
                </React.Fragment>
              ))}
              .
              <a href={`mailto:${CONTACT_EMAIL}`}
                 className="inline-flex items-center gap-0.5 ml-1.5 align-middle hover:text-hb-ink-1"
                 title="Get in touch">
                <Mail size={10} />
                Get in touch
              </a>
            </p>
            <p className="text-[10px] text-hb-ink-3">
              The assistant&apos;s language models are provided by{' '}
              <a href={LLM_PROVIDER_LOGO.href} target="_blank" rel="noopener noreferrer"
                 className="hover:text-hb-ink-1 underline-offset-2 hover:underline">
                e-INFRA CZ
              </a>
              {' '}(CERIT-SC), whom we thank for the access.
            </p>
            <p className="text-[10px] text-hb-ink-3">
              Literature-curated mutations and modifications come from{' '}
              <a href={TUBULIN_DATABASE_PAPER} target="_blank" rel="noopener noreferrer"
                 className="hover:text-hb-ink-1 underline-offset-2 hover:underline">
                The Tubulin Database
              </a>
              {' '}of the Morrissette lab, UC Irvine (Abbaali et al., 2023).
            </p>
            <p className="text-[10px] text-hb-ink-4">
              Built with structural data from the Protein Data Bank. Content licensed under CC BY 4.0.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
