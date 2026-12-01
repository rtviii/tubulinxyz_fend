'use client';

// The app's navigation: a 40px rail down the left edge of every page. It replaces the floating
// pill (FloatingNav, GlobalNav, AppPill's nav links).

import { useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { buildStructureUrl } from '@/lib/url_state';
import { Glyph, Popover, SectionHead } from './controls';
import { IconCube, IconExport, IconGrid, IconHome, IconMail, IconTheme } from './icons';
import { useTheme } from './theme';

// The structure the rail's viewer button opens from anywhere but a structure page: the tubulin
// heterodimer shown on the landing page. It must exist in the catalogue.
const FEATURED_HREF = buildStructureUrl('9MLF', { mode: 'structure' });

const FEEDBACK_EMAIL = 'feedback@tube.xyz';

export function Rail() {
  const pathname = usePathname();
  const [theme, toggleTheme] = useTheme();
  const feedbackRef = useRef<HTMLButtonElement>(null);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackText, setFeedbackText] = useState('');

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
      <Link href="/structures" className="hb-rail-btn" data-on={on(pathname === '/structures')} title="Structures: browse the catalogue">
        <IconGrid />
      </Link>
      {onStructure ? (
        <span className="hb-rail-btn" data-on="" title="Structure viewer" style={{ cursor: 'default' }}>
          <IconCube />
        </span>
      ) : (
        <Link href={FEATURED_HREF} className="hb-rail-btn" title="Structure viewer: open the featured structure">
          <IconCube />
        </Link>
      )}
      <div className="hb-rail-sep" />
      <Link href="/export" className="hb-rail-btn" data-on={on(pathname === '/export')} title="Export a figure">
        <IconExport />
      </Link>
      <div className="flex-1" />
      <button type="button" className="hb-rail-btn" onClick={toggleTheme} title={`Theme: ${theme}. Switch to ${theme === 'dark' ? 'light' : 'dark'}`}>
        <IconTheme />
      </button>
      <button
        ref={feedbackRef}
        type="button"
        className="hb-rail-btn"
        data-on={on(feedbackOpen)}
        onClick={() => setFeedbackOpen((o) => !o)}
        title="Send feedback"
      >
        <IconMail />
      </button>
      {feedbackOpen && (
        <Popover anchor={feedbackRef.current} onClose={() => setFeedbackOpen(false)} width={288} className="px-[11px] pt-2 pb-2.5 flex flex-col gap-2">
          <SectionHead title="Feedback" />
          <textarea
            autoFocus
            value={feedbackText}
            onChange={(e) => setFeedbackText(e.target.value)}
            placeholder="Bug reports, feature requests, questions"
            rows={4}
            className="hb-field w-full resize-none"
            style={{ height: 'auto', padding: '4px 6px', lineHeight: 1.4 }}
          />
          <div className="flex justify-end">
            <a
              className="hb-btn hb-btn-sm inline-flex items-center"
              href={`mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent('tube.xyz feedback')}&body=${encodeURIComponent(feedbackText)}`}
              onClick={() => { setFeedbackOpen(false); setFeedbackText(''); }}
            >
              Open in mail client
            </a>
          </div>
        </Popover>
      )}
    </nav>
  );
}
