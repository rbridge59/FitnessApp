import { pageOn, useFeatures } from './features';
export type Page = 'home' | 'outdoor' | 'ride' | 'run' | 'row' | 'week' | 'stamina' | 'history' | 'duel' | 'darts' | 'health' | 'trainer' | 'pt' | 'coach' | 'food' | 'scan' | 'settings' | 'exercises' | 'challenges' | 'doctor' | 'body' | 'dashboard' | 'meds' | 'fasting' | 'cycle' | 'family';

const TILES: { page: Page; title: string; text: string; icon: string; soon?: boolean; before?: () => void }[] = [
  { page: 'dashboard', title: 'My 2027 dashboard', text: 'Readiness, health, workouts, food and your 5K plan in one place, from your own Garmin, Withings and Apple Health data.', icon: '📊' },
  { page: 'ride', title: 'Bike', text: 'Ride real-world routes in 3D on the KICKR, with the Climb, virtual gears and Zwift controllers.', icon: '🚴' },
  { page: 'run', title: 'Treadmill', text: 'Walking and running workouts that set the speed and incline for you.', icon: '🏃' },
  { page: 'outdoor', title: 'Outdoor', text: 'Record a walk, run or ride with your phone’s GPS: km by km pace, steps and heart rate, plotted on a map.', icon: '📍' },
  { page: 'week', title: 'My week', text: 'A plan built around the days and time you have, with coach tips, zones that keep up with you, and workouts sent to your Garmin.', icon: '🗓️' },
  { page: 'row', title: 'Rower', text: 'Row a river through the game world or real routes, with split, stroke rate and rowing workouts.', icon: '🚣' },
  { page: 'stamina', title: 'Stamina 10', text: 'A 10-week plan that alternates bike and treadmill to build your endurance. Shows your next session.', icon: '📈' },
  { page: 'run', title: 'Walk to 5K', text: 'A 9-week treadmill plan from walk/jog intervals to running 5 km. Picks up your next session.', icon: '👟', before: () => localStorage.setItem('run.workout', 'p5k-next') },
  { page: 'history', title: 'History', text: 'Every saved ride, run and outdoor walk, with maps, km stages, charts, and the option to download the .FIT file or upload it to Strava later.', icon: '🗂️' },
  { page: 'duel', title: 'Bike vs Treadmill', text: 'Race each other on one screen: one on the KICKR, one on the treadmill, side by side on the same route.', icon: '⚔️' },
  { page: 'pt', title: 'PT sessions', text: 'Follow a programme or your coach’s plan, log every set with targets that explain themselves, plate maths, records, a muscle map and imports from Strong or Hevy.', icon: '🏋️' },
  { page: 'exercises', title: 'Exercise library', text: 'Pulse’s own how-to guides plus about 870 more exercises with photos, searchable by muscle and equipment.', icon: '📖' },
  { page: 'body', title: 'Body', text: 'Your weight against a goal line with your weekly rate, and progress photos with a before/after slider.', icon: '⚖️' },
  { page: 'challenges', title: 'Challenges', text: 'Set a distance or time challenge with friends and family on the app and race up the leaderboard.', icon: '🏆' },
  { page: 'trainer', title: 'Trainer', text: 'A camera coach that counts your reps, checks your form and talks you through guided workouts.', icon: '💪' },
  { page: 'doctor', title: 'Doctor', text: 'Upload your blood tests for a plain-English review, get a health report and plan built from your results and wearables, and ask health questions.', icon: '🩺' },
  { page: 'food', title: 'Food', text: 'Search, scan or photograph food, log saved meals and recipes, and see vitamins, minerals, fibre and salt for the day.', icon: '🥗' },
  { page: 'meds', title: 'Medicines', text: 'Your medicines and supplements with dose reminders, a taken/skipped log and a warning before you run out.', icon: '💊' },
  { page: 'fasting', title: 'Fasting', text: 'A 16:8 (or longer) fasting timer with stages, streaks and an alert when you reach your target.', icon: '⏳' },
  { page: 'cycle', title: 'Cycle', text: 'Log periods and symptoms, see predictions and how to train in each phase.', icon: '🌙' },
  { page: 'family', title: 'Family', text: 'See or log the parts of family members’ data they’ve shared with you, and choose what you share.', icon: '👪' },
  { page: 'scan', title: 'Processed check', text: 'Scan a barcode with your iPhone to see how processed a food is, its additives and healthier swaps.', icon: '🔍' },
  { page: 'darts', title: 'Darts', text: 'Automatic scoring from three cameras on the dartboard: 501, Cricket and more.', icon: '🎯' },
  { page: 'health', title: 'Health', text: 'Garmin, Withings and Apple Health (Hume) from Home Assistant in one dashboard.', icon: '❤️' },
];

export function Home({ go }: { go: (p: Page) => void }) {
  useFeatures();
  const hour = new Date().getHours();
  const hello = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  return (
    <div className="home">
      <h1>{hello}</h1>
      <p className="muted">What are we doing today?</p>
      <div className="tiles">
        {TILES.filter((t) => pageOn(t.page)).map((t) => (
          <button key={t.title} className={`tile ${t.soon ? 'soon' : ''}`} onClick={() => { if (t.soon) return; t.before?.(); go(t.page); }} disabled={t.soon}>
            <span className="tile-icon">{t.icon}</span>
            <span className="tile-title">{t.title}{t.soon && <em>Coming soon</em>}</span>
            <span className="tile-text">{t.text}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
