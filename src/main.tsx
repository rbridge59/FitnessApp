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
import { loadFeatures, pageOn, useFeatures } from './features.ts';
import { MedsPage } from './MedsPage.tsx';
import { FastingPage } from './FastingPage.tsx';
import { CyclePage } from './CyclePage.tsx';
import { FamilyPage, ViewingBanner } from './FamilyPage.tsx';
import { startTranslation } from './i18n.ts';
import { refreshGame } from './game.ts';

function FeatureOff({ page, go }: { page: Page; go: (p: Page) => void }) {
  return <div className="panel"><h3>This part of the app is turned off</h3><p className="muted">“{NAV.find(([p]) => p === page)?.[1] ?? page}” is switched off in Settings › Features. Turning it back on brings everything back as it was.</p><button className="primary" onClick={() => go('settings')}>Open Settings</button></div>;
}

const PAGES: Page[] = ['home', 'outdoor', 'ride', 'run', 'row', 'week', 'stamina', 'history', 'duel', 'darts', 'health', 'trainer', 'pt', 'coach', 'food', 'scan', 'settings', 'exercises', 'challenges', 'doctor', 'body', 'dashboard', 'meds', 'fasting', 'cycle', 'family'];
const NAV: [Page, string][] = [['home', 'Home'], ['dashboard', 'Dashboard'], ['outdoor', 'Outdoor'], ['ride', 'Bike'], ['run', 'Treadmill'], ['row', 'Rower'], ['week', 'My week'], ['stamina', 'Plans'], ['history', 'History'], ['duel', 'Duel'],
  ['trainer', 'Trainer'], ['pt', 'PT'], ['coach', 'Coach'], ['challenges', 'Challenges'], ['darts', 'Darts'], ['health', 'Health'], ['doctor', 'Doctor'], ['meds', 'Medicines'], ['cycle', 'Cycle'], ['food', 'Food'], ['fasting', 'Fasting'], ['scan', 'Scan'], ['family', 'Family']];
const fromHash = (): Page => { const p = location.hash.replace('#/', '') as Page; return PAGES.includes(p) ? p : 'home'; };

function Root() {
  useFeatures();
  useEffect(() => { loadFeatures().catch(() => {}); void startTranslation(); refreshGame(); }, []);
  const [page, setPage] = useState<Page>(fromHash);
  useEffect(() => { const f = () => setPage(fromHash()); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  const go = (p: Page) => { location.hash = `/${p}`; };
  return (
    <>
      {page !== 'dashboard' && <nav className="modes">
        <a className="rb-brand" href="#/home" aria-label="Fitness home">
          <svg className="rb-mark" viewBox="0 0 32 32" fill="none" aria-hidden="true"><rect x="1.5" y="1.5" width="29" height="29" rx="7.5" stroke="currentColor" strokeWidth="2.6" /><path d="M7.5 25 V21 C7.5 15.5 11 11.5 16 11.5 C21 11.5 24.5 15.5 24.5 21 V25" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /><path d="M5 11.5 H27" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /><circle className="rb-dot" cx="16" cy="20.5" r="2.8" /></svg>
          <span className="rb-word">rb<span className="rb-sep">/</span><span className="rb-app">fitness</span></span>
        </a>
        {NAV.filter(([p]) => pageOn(p) && (p !== 'coach' || currentUser()?.role === 'coach' || currentUser()?.role === 'admin') && (p !== 'family' || !!currentUser())).map(([p, label]) => (
          <button key={p} className={page === p ? 'on' : ''} onClick={() => go(p)}>{label}</button>
        ))}
        <button className={page === 'settings' ? 'on' : ''} onClick={() => go('settings')} title="Settings">⚙️</button>
        <AccountChip />
      </nav>}
      <ViewingBanner />
      <ZoneToast />
      {page !== 'home' && page !== 'settings' && !pageOn(page) && <div className="app"><FeatureOff page={page} go={go} /></div>}
      {page === 'home' && <Home go={go} />}
      {page === 'ride' && pageOn(page) && <App />}
      {page === 'run' && pageOn(page) && <div className="app"><RunPage /></div>}
      {page === 'outdoor' && pageOn(page) && <div className="app"><OutdoorPage /></div>}
      {page === 'row' && pageOn(page) && <div className="app"><RowPage /></div>}
      {page === 'week' && pageOn(page) && <div className="app"><WeekPage go={go} /></div>}
      {page === 'stamina' && pageOn(page) && <div className="app"><StaminaPage go={go} /></div>}
      {page === 'history' && pageOn(page) && <div className="app"><HistoryPage /></div>}
      {page === 'duel' && pageOn(page) && <DuelPage />}
      {page === 'scan' && pageOn(page) && <div className="app"><ScanPage /></div>}
      {page === 'darts' && pageOn(page) && <div className="app"><DartsPage /></div>}
      {page === 'food' && pageOn(page) && <div className="app"><header><h1>Food</h1></header><KeyGate><FoodView /></KeyGate></div>}
      {page === 'settings' && <div className="app"><SettingsPage /></div>}
      {page === 'trainer' && pageOn(page) && <div className="app"><TrainerPage /></div>}
      {page === 'pt' && pageOn(page) && <div className="app"><PtPage /></div>}
      {page === 'exercises' && pageOn(page) && <div className="app"><ExercisesPage /></div>}
      {page === 'challenges' && pageOn(page) && <div className="app"><ChallengesPage /></div>}
      {page === 'coach' && pageOn(page) && <div className="app"><CoachPage /></div>}
      {page === 'health' && pageOn(page) && <div className="app"><HealthPage /></div>}
      {page === 'dashboard' && pageOn(page) && <KeyGate><DashboardPage /></KeyGate>}
      {page === 'doctor' && pageOn(page) && <div className="app"><DoctorPage /></div>}
      {page === 'body' && pageOn(page) && <div className="app"><BodyPage /></div>}
      {page === 'meds' && pageOn(page) && <div className="app"><KeyGate><MedsPage /></KeyGate></div>}
      {page === 'fasting' && pageOn(page) && <div className="app"><KeyGate><FastingPage /></KeyGate></div>}
      {page === 'cycle' && pageOn(page) && <div className="app"><KeyGate><CyclePage /></KeyGate></div>}
      {page === 'family' && pageOn(page) && <div className="app"><FamilyPage go={go} /></div>}
    </>
  );
}

if ('serviceWorker' in navigator && import.meta.env.PROD) window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });

createRoot(document.getElementById('root')!).render(<StrictMode><LoginGate><Root /></LoginGate></StrictMode>);
