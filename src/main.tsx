import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { RunPage } from './RunPage.tsx';
import { Home, type Page } from './Home.tsx';
import { DartsPage } from './DartsPage.tsx';
import { HealthPage } from './HealthPage.tsx';
import { TrainerPage } from './TrainerPage.tsx';

const PAGES: Page[] = ['home', 'ride', 'run', 'darts', 'health', 'trainer'];
const fromHash = (): Page => { const p = location.hash.replace('#/', '') as Page; return PAGES.includes(p) ? p : 'home'; };

function Root() {
  const [page, setPage] = useState<Page>(fromHash);
  useEffect(() => { const f = () => setPage(fromHash()); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  const go = (p: Page) => { location.hash = `/${p}`; };
  return (
    <>
      <nav className="modes">
        <button className={page === 'home' ? 'on' : ''} onClick={() => go('home')}>Home</button>
        <button className={page === 'ride' ? 'on' : ''} onClick={() => go('ride')}>Bike</button>
        <button className={page === 'run' ? 'on' : ''} onClick={() => go('run')}>Treadmill</button>
        <button className={page === 'trainer' ? 'on' : ''} onClick={() => go('trainer')}>Trainer</button>
        <button className={page === 'darts' ? 'on' : ''} onClick={() => go('darts')}>Darts</button>
        <button className={page === 'health' ? 'on' : ''} onClick={() => go('health')}>Health</button>
      </nav>
      {page === 'home' && <Home go={go} />}
      {page === 'ride' && <App />}
      {page === 'run' && <div className="app"><RunPage /></div>}
      {page === 'darts' && <div className="app"><DartsPage /></div>}
      {page === 'trainer' && <div className="app"><TrainerPage /></div>}
      {page === 'health' && <div className="app"><HealthPage /></div>}
    </>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><Root /></StrictMode>);
