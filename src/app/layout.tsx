'use client';

import { useRef } from 'react';
import { Provider } from 'react-redux';
import { makeStore, AppStore } from '@/store/store';
import './globals.css';
import { MolstarInstanceManagerProvider } from '@/components/molstar/services/MolstarInstanceManager';
import { IBM_Plex_Sans, IBM_Plex_Mono, IBM_Plex_Sans_Condensed, JetBrains_Mono } from 'next/font/google';
import { Rail } from '@/components/harbor/Rail';
import { THEME_BOOT } from '@/components/harbor/theme';

const ibmPlexSans = IBM_Plex_Sans({
  subsets: ['latin'],
  weight: ['300', '400', '500', '600', '700'],
  variable: '--font-ibm-plex-sans',
  display: 'swap',
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-ibm-plex-mono',
  display: 'swap',
});

// A card's title (globals.css, --hb-cond).
const ibmPlexCond = IBM_Plex_Sans_Condensed({
  subsets: ['latin'],
  weight: ['600'],
  variable: '--font-ibm-plex-cond',
  display: 'swap',
});

// The wordmark only (app/page.tsx).
const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['500', '700'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const storeRef = useRef<AppStore | null>(null);

  if (!storeRef.current) {
    storeRef.current = makeStore();
  }

  return (
    <html lang="en" className={`${ibmPlexSans.variable} ${ibmPlexMono.variable} ${ibmPlexCond.variable} ${jetbrainsMono.variable}`} suppressHydrationWarning>
      <head>
        {/* The theme, set before first paint. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
        {/* Visit counting; a no-op unless the deployment sets a website id (app/visits.js/route.ts). */}
        <script defer src="/visits.js" />
      </head>
      {/* The shell: the rail, then the desk. A page fills the desk (h-full) and lays its cards
          on it, or scrolls inside it. */}
      <body className="hb-desk flex h-screen overflow-hidden">
        <Provider store={storeRef.current}>
          <MolstarInstanceManagerProvider>
            <Rail />
            <div className="flex-1 min-w-0 min-h-0 overflow-auto">{children}</div>
          </MolstarInstanceManagerProvider>
        </Provider>
      </body>
    </html>
  );
}