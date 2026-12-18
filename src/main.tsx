import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { RunPage } from './RunPage.tsx';
import { Home, type Page } from './Home.tsx';
import { DartsPage } from './DartsPage.tsx';
import { HealthPage } from './HealthPage.tsx';
import { TrainerPage } from './TrainerPage.tsx';
import { DuelPage } from './DuelPage.tsx';
import { ScanPage } from './ScanPage.tsx';
import { SettingsPage, KeyGate } from './SettingsPage.tsx';
import { FoodView } from './health/Food.tsx';
import { StaminaPage } from './StaminaPage.tsx';
import { HistoryPage } from './HistoryPage.tsx';
import { LoginGate, AccountChip } from './ui/Accounts.tsx';
import { PtPage } from './PtPage.tsx';
import { CoachPage } from './CoachPage.tsx';
import { currentUser } from './auth.ts';
import { RowPage } from './RowPage.tsx';
import { WeekPage } from './WeekPage.tsx';
import { OutdoorPage } from './OutdoorPage.tsx';
import { ZoneToast } from './ui/ZonesPanel.tsx';
import { ExercisesPage } from './library/ExercisesPage.tsx';
import { ChallengesPage } from './social/ChallengesPage.tsx';
import { DoctorPage } from './DoctorPage.tsx';
import { BodyPage } from './BodyPage.tsx';
import { DashboardPage } from './dashboard/DashboardPage.tsx';

const PAGES: Page[] = ['home', 'outdoor', 'ride', 'run', 'row', 'week', 'stamina', 'history', 'duel', 'darts', 'health', 'trainer', 'pt', 'coach', 'food', 'scan', 'settings', 'exercises', 'challenges', 'doctor', 'body', 'dashboard'];
const fromHash = (): Page => { const p = location.hash.replace('#/', '') as Page; return PAGES.includes(p) ? p : 'home'; };

function Root() {
  const [page, setPage] = useState<Page>(fromHash);
  useEffect(() => { const f = () => setPage(fromHash()); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  const go = (p: Page) => { location.hash = `/${p}`; };
  return (
    <>
      {page !== 'dashboard' && <nav className="modes">
        <button className={page === 'home' ? 'on' : ''} onClick={() => go('home')}>Home</button>
        <button onClick={() => go('dashboard')}>Dashboard</button>
        <button className={page === 'outdoor' ? 'on' : ''} onClick={() => go('outdoor')}>Outdoor</button>
        <button className={page === 'ride' ? 'on' : ''} onClick={() => go('ride')}>Bike</button>
        <button className={page === 'run' ? 'on' : ''} onClick={() => go('run')}>Treadmill</button>
        <button className={page === 'row' ? 'on' : ''} onClick={() => go('row')}>Rower</button>
        <button className={page === 'week' ? 'on' : ''} onClick={() => go('week')}>My week</button>
        <button className={page === 'stamina' ? 'on' : ''} onClick={() => go('stamina')}>Plans</button>
        <button className={page === 'history' ? 'on' : ''} onClick={() => go('history')}>History</button>
        <button className={page === 'duel' ? 'on' : ''} onClick={() => go('duel')}>Duel</button>
        <button className={page === 'trainer' ? 'on' : ''} onClick={() => go('trainer')}>Trainer</button>
        <button className={page === 'pt' ? 'on' : ''} onClick={() => go('pt')}>PT</button>
        {(currentUser()?.role === 'coach' || currentUser()?.role === 'admin') && <button className={page === 'coach' ? 'on' : ''} onClick={() => go('coach')}>Coach</button>}
        <button className={page === 'challenges' ? 'on' : ''} onClick={() => go('challenges')}>Challenges</button>
        <button className={page === 'darts' ? 'on' : ''} onClick={() => go('darts')}>Darts</button>
        <button className={page === 'health' ? 'on' : ''} onClick={() => go('health')}>Health</button>
        <button className={page === 'doctor' ? 'on' : ''} onClick={() => go('doctor')}>Doctor</button>
        <button className={page === 'food' ? 'on' : ''} onClick={() => go('food')}>Food</button>
        <button className={page === 'scan' ? 'on' : ''} onClick={() => go('scan')}>Scan</button>
        <button className={page === 'settings' ? 'on' : ''} onClick={() => go('settings')} title="Settings">⚙️</button>
        <AccountChip />
      </nav>}
      <ZoneToast />
      {page === 'home' && <Home go={go} />}
      {page === 'ride' && <App />}
      {page === 'run' && <div className="app"><RunPage /></div>}
      {page === 'outdoor' && <div className="app"><OutdoorPage /></div>}
      {page === 'row' && <div className="app"><RowPage /></div>}
      {page === 'week' && <div className="app"><WeekPage go={go} /></div>}
      {page === 'stamina' && <div className="app"><StaminaPage go={go} /></div>}
      {page === 'history' && <div className="app"><HistoryPage /></div>}
      {page === 'duel' && <DuelPage />}
      {page === 'scan' && <div className="app"><ScanPage /></div>}
      {page === 'darts' && <div className="app"><DartsPage /></div>}
      {page === 'food' && <div className="app"><header><h1>Food</h1></header><KeyGate><FoodView /></KeyGate></div>}
      {page === 'settings' && <div className="app"><SettingsPage /></div>}
      {page === 'trainer' && <div className="app"><TrainerPage /></div>}
      {page === 'pt' && <div className="app"><PtPage /></div>}
      {page === 'exercises' && <div className="app"><ExercisesPage /></div>}
      {page === 'challenges' && <div className="app"><ChallengesPage /></div>}
      {page === 'coach' && <div className="app"><CoachPage /></div>}
      {page === 'health' && <div className="app"><HealthPage /></div>}
      {page === 'dashboard' && <KeyGate><DashboardPage /></KeyGate>}
      {page === 'doctor' && <div className="app"><DoctorPage /></div>}
      {page === 'body' && <div className="app"><BodyPage /></div>}
    </>
  );
}

if ('serviceWorker' in navigator && import.meta.env.PROD) window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });

createRoot(document.getElementById('root')!).render(<StrictMode><LoginGate><Root /></LoginGate></StrictMode>);
