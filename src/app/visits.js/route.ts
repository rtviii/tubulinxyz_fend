// Visit counting (Umami), switched on by the deployment and not by the build.
//
// Every page asks for /visits.js (the script tag is in app/layout.tsx). This route answers
// at request time from the container's environment, so one published image serves any
// deployment and counts nothing until it is told to:
//   UMAMI_WEBSITE_ID   the website's id from the Umami dashboard; empty = counting is off
//   UMAMI_SCRIPT_URL   where Umami's tracker is served; default /u/script.js, which the
//                      deploy's nginx passes to the umami container
// With an id the answer is a loader that adds Umami's tracker to the page. The tracker sets
// no cookies, follows client-side navigation on its own, and honours Do Not Track.

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function loader(id: string, src: string): string {
  return `(function () {
  var src = new URL(${JSON.stringify(src)}, location.href);
  var s = document.createElement('script');
  s.defer = true;
  s.src = src.href;
  s.setAttribute('data-website-id', ${JSON.stringify(id)});
  // Hits go next to the script (.../api/send), stated here and not left to the tracker's default.
  s.setAttribute('data-host-url', src.href.replace(/\\/[^\\/]*$/, ''));
  s.setAttribute('data-do-not-track', 'true');
  document.head.appendChild(s);
})();
`;
}

export function GET() {
  const id = (process.env.UMAMI_WEBSITE_ID ?? '').trim();
  const src = (process.env.UMAMI_SCRIPT_URL ?? '').trim() || '/u/script.js';
  const body = UUID.test(id) ? loader(id, src) : '/* visit counting is off */\n';
  return new Response(body, {
    headers: {
      'content-type': 'application/javascript; charset=utf-8',
      'cache-control': 'public, max-age=300',
    },
  });
}
