import { useEffect, useRef } from 'react';
import { Play, X } from 'lucide-react';
import { useUi } from '../stores/ui';
import { Button, IconButton } from '../ui/controls';
import { openApp } from './controller';
import poster from './tutorial.webp';

/** The tutorial on YouTube. While this is empty, the card says that the video is on its way. */
export const TUTORIAL: string = '';
export const LINKEDIN = 'https://www.linkedin.com/in/surabhi-muddan-m210107/';

/** The name on the card, laid in tiles like the logo. A letter in the pattern picks the colour of a tile. */
const REN = [
  'iiib.iiiii.i...i',
  'i...i.i....ii..i',
  'iiii..iiim.i.y.i',
  'i..i..i....i..ii',
  'v...i.iiiii.i...i',
];
const TILES: Record<string, string> = {
  i: '#1b2a45',
  b: '#338ced',
  m: '#1fa67f',
  y: '#d9930f',
  v: '#7a5fe0',
};

function Ren() {
  return (
    <svg className="card-ren" viewBox="0 0 170 50" role="img" aria-label="Ren">
      {REN.flatMap((row, y) =>
        [...row].map(
          (c, x) =>
            TILES[c] && (
              <rect key={`${x} ${y}`} x={x * 10} y={y * 10} width="8.6" height="8.6" rx="1" fill={TILES[c]} />
            ),
        ),
      )}
    </svg>
  );
}

function LinkedIn() {
  return (
    <a
      className="card-in"
      href={LINKEDIN}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Surabhi Muddan on LinkedIn, opens in a new tab"
      title="Open my LinkedIn page"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect width="24" height="24" rx="2.6" fill="#0a66c2" />
        <g fill="#fff">
          <circle cx="5.34" cy="5.37" r="2.06" />
          <path d="M3.56 9h3.56v11.45H3.56zM9.35 9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.85 0-2.13 1.45-2.13 2.94v5.67H9.35z" />
        </g>
      </svg>
    </a>
  );
}

/** A business card on the desktop at every visit: the tutorial, a word from the maker, and three ways in. */
export function WelcomeCard() {
  const open = useUi((s) => s.welcome);
  return open ? <Card /> : null;
}

function Card() {
  const ref = useRef<HTMLElement>(null);
  const close = () => useUi.setState({ welcome: false });
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    // Captured, so that one press closes either the launcher or a question above the card, not both.
    const escape = (e: KeyboardEvent) => {
      const { launcher, dialog } = useUi.getState();
      if (e.key === 'Escape' && !launcher && !dialog) close();
    };
    document.addEventListener('keydown', escape, true);
    return () => document.removeEventListener('keydown', escape, true);
  }, []);
  const video = { href: TUTORIAL, target: '_blank', rel: 'noopener noreferrer' };
  const picture = <img src={poster} width="880" height="495" alt="" />;
  return (
    <div className="card-place">
      <aside ref={ref} className="card" aria-label="Welcome" tabIndex={-1}>
        <IconButton label="Close the welcome card" kind="quiet" onClick={close}>
          <X size={17} />
        </IconButton>
        <div className="card-sides">
          <section className="card-maker">
            <Ren />
            <div className="card-words">
              <h2>Namaste, and welcome to this OS simulator.</h2>
              <p>This is dedicated to all the visual, hands-on learners out there—</p>
              <p>the ones who need to see it and build it to truly get it.</p>
              <p>(Myself included. That’s why this exists.)</p>
            </div>
            <footer>
              <p>
                <strong>Surabhi Muddan</strong>
                <br />
                Maker of MOSAIC OS
              </p>
              <LinkedIn />
            </footer>
          </section>
          <section className="card-video">
            {TUTORIAL ? (
              <a className="card-poster" {...video} tabIndex={-1} aria-hidden="true">
                {picture}
                <span>
                  <Play size={26} fill="currentColor" />
                </span>
              </a>
            ) : (
              <div className="card-poster" aria-hidden="true">
                {picture}
              </div>
            )}
            <h2>Not sure where to start?</h2>
            <p>
              This video might be the push you need. The timestamps are in its description, so you can jump
              straight to the part you want.
            </p>
            {TUTORIAL ? (
              <a className="btn primary" {...video}>
                <Play size={15} fill="currentColor" /> Watch the tutorial on YouTube
              </a>
            ) : (
              <p className="card-soon">The video is on its way.</p>
            )}
            <div className="card-ways">
              <Button
                onClick={() => {
                  openApp('editor', { path: '/home/welcome.txt' });
                  useUi.setState({ xray: true });
                }}
              >
                Look beneath
              </Button>
              <Button onClick={() => openApp('guide')}>Start the guided labs</Button>
              <Button kind="quiet" onClick={close}>
                Explore on my own
              </Button>
            </div>
            <small>Everything here is simulated. Nothing touches your real computer.</small>
          </section>
        </div>
      </aside>
    </div>
  );
}
