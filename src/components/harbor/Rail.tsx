'use client';

// The app's navigation: a 40px rail down the left edge of every page. It replaces the floating
// pill (FloatingNav, GlobalNav, AppPill's nav links).

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { buildStructureUrl } from '@/lib/url_state';
import { useAppDispatch, useAppSelector, useAppStore } from '@/store/store';
import { selectSidePanelOpen, setSidePanelOpen } from '@/store/slices/chainFocusSlice';
import { collectDiagnostics, installDiagnostics } from '@/lib/diagnostics';
import { Check, Glyph, Popover, SectionHead } from './controls';
import { IconCube, IconExport, IconGrid, IconHome, IconMail, IconSidePanel, IconTheme } from './icons';
import { useTheme } from './theme';

// The structure the rail's viewer button opens from anywhere but a structure page: the tubulin
// heterodimer shown on the landing page. It must exist in the catalogue.
const FEATURED_HREF = buildStructureUrl('9MLF', { mode: 'structure' });

// Where feedback goes. NEXT_PUBLIC_FEEDBACK_EMAIL is inlined when the app is built, so it has to
// be set at build time: .env.local for `yarn dev` / `yarn build`, the FEEDBACK_EMAIL repository
// variable for the published image (publish.yml passes it to the Dockerfile as a build argument).
// The deploy's .env cannot set it. The address is not kept in the repository. Without it the box
// still works, with Copy only.
const FEEDBACK_EMAIL = process.env.NEXT_PUBLIC_FEEDBACK_EMAIL ?? '';
const FEEDBACK_SUBJECT = 'tubulin.xyz feedback';

export function Rail() {
  const pathname = usePathname();
  const [theme, toggleTheme] = useTheme();
  const feedbackRef = useRef<HTMLButtonElement>(null);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackText, setFeedbackText] = useState('');
  // What the app knew when the box was opened: the page, the last question, the errors logged.
  // Taken at that moment, shown in the box, and sent only if the person leaves it ticked.
  const [diagnostics, setDiagnostics] = useState('');
  const [attach, setAttach] = useState(true);
  const [copied, setCopied] = useState(false);
  const store = useAppStore();
  const dispatch = useAppDispatch();
  const sidePanelOpen = useAppSelector(selectSidePanelOpen);
  useEffect(() => { installDiagnostics(); }, []);

  const openFeedback = () => {
    if (feedbackOpen) { setFeedbackOpen(false); return; }
    const viewer = store.getState().molstarInstances.instances.structure;
    setDiagnostics(collectDiagnostics({
      'viewer mode': viewer?.viewMode,
      'components loaded': viewer ? Object.keys(viewer.components ?? {}).length : undefined,
    }));
    setCopied(false);
    setFeedbackOpen(true);
  };
  const report = attach && diagnostics
    ? `${feedbackText}\n\n--- what the app saw (delete anything you would rather not send) ---\n${diagnostics}`
    : feedbackText;

  const onStructure = /^\/structures\/[^/]+$/.test(pathname);
  const on = (active: boolean) => (active ? '' : undefined);

  return (
    <nav className="hb-rail">
      <Link href="/" title="tubulin.xyz" className="mt-0.5 mb-2.5 flex">
        <Glyph name="tubulin" size={22} ink="var(--hb-ink-1)" />
      </Link>
      <Link href="/" className="hb-rail-btn" data-on={on(pathname === '/')} title="Home">
        <IconHome />
      </Link>
      <Link href="/structures" className="hb-rail-btn" data-on={on(pathname === '/structures')} title="Structures">
        <IconGrid />
      </Link>
      {onStructure ? (
        <span className="hb-rail-btn" data-on="" title="Structure viewer" style={{ cursor: 'default' }}>
          <IconCube />
        </span>
      ) : (
        <Link href={FEATURED_HREF} className="hb-rail-btn" title="Structure viewer">
          <IconCube />
        </Link>
      )}
      {onStructure && (
        <button
          type="button"
          className="hb-rail-btn"
          data-on={on(sidePanelOpen)}
          onClick={() => dispatch(setSidePanelOpen(!sidePanelOpen))}
          title={sidePanelOpen ? 'Hide the side panel' : 'Show the side panel'}
        >
          <IconSidePanel />
        </button>
      )}
      <div className="hb-rail-sep" />
      <Link href="/export" className="hb-rail-btn" data-on={on(pathname === '/export')} title="Export a figure">
        <IconExport />
      </Link>
      <div className="flex-1" />
      <button type="button" className="hb-rail-btn" onClick={toggleTheme} title={theme === 'dark' ? 'Light theme' : 'Dark theme'}>
        <IconTheme />
      </button>
      <button
        ref={feedbackRef}
        type="button"
        className="hb-rail-btn"
        data-on={on(feedbackOpen)}
        onClick={openFeedback}
        title="Send feedback"
      >
        <IconMail />
      </button>
      {feedbackOpen && (
        <Popover anchor={feedbackRef.current} onClose={() => setFeedbackOpen(false)} width={340} className="px-[11px] pt-2 pb-2.5 flex flex-col gap-2">
          <SectionHead title="Feedback" meta={FEEDBACK_EMAIL || undefined} />
          <textarea
            autoFocus
            value={feedbackText}
            onChange={(e) => setFeedbackText(e.target.value)}
            placeholder="Your message"
            rows={4}
            className="hb-field w-full resize-none"
            style={{ height: 'auto', padding: '4px 6px', lineHeight: 1.4 }}
          />
          <Check checked={attach} onChange={setAttach}>
            Attach diagnostics
          </Check>
          {attach && (
            <pre className="max-h-[120px] overflow-auto border-l border-hb-line pl-2 font-mono text-[9.5px] leading-[1.45] text-hb-ink-3 whitespace-pre-wrap break-words">
              {diagnostics}
            </pre>
          )}
          <div className="flex items-center justify-end gap-1.5">
            <span className="flex-1" />
            <button
              type="button"
              className="hb-btn hb-btn-sm"
              onClick={() => { navigator.clipboard.writeText(report).then(() => setCopied(true)).catch(() => {}); }}
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
            {FEEDBACK_EMAIL && (
              <a
                className="hb-btn hb-btn-sm hb-btn-accent inline-flex items-center"
                href={`mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(FEEDBACK_SUBJECT)}&body=${encodeURIComponent(report)}`}
                onClick={() => { setFeedbackOpen(false); setFeedbackText(''); }}
              >
                Open in mail
              </a>
            )}
          </div>
        </Popover>
      )}
    </nav>
  );
}
