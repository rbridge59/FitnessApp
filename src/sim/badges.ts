// Badges and levels, worked out from your saved workouts. Original names and rules.
import type { WorkoutSummary } from '../activity';

export interface Badge { id: string; name: string; text: string; earned: boolean; progress?: string }

const weekKey = (iso: string) => { const d = new Date(iso); const day = (d.getDay() + 6) % 7; d.setDate(d.getDate() - day); return d.toISOString().slice(0, 10); };

export function computeBadges(ws: WorkoutSummary[], ftpHistory: number[] = []): { badges: Badge[]; xp: number; level: number; levelStartXp: number; nextLevelXp: number } {
  const bikes = ws.filter((w) => w.kind === 'bike');
  const km = (list: WorkoutSummary[]) => list.reduce((s, w) => s + (w.distanceM ?? 0) / 1000, 0);
  const climb = bikes.reduce((s, w) => s + (w.climbM ?? 0), 0);
  const weeks = new Map<string, number>();
  for (const w of bikes) weeks.set(weekKey(w.start), (weeks.get(weekKey(w.start)) ?? 0) + (w.distanceM ?? 0) / 1000);
  const bestWeek = Math.max(0, ...weeks.values());
  const days = [...new Set(ws.map((w) => w.start.slice(0, 10)))].sort();
  let streak = 0, run = 0;
  for (let i = 0; i < days.length; i++) { run = i && (Date.parse(days[i]) - Date.parse(days[i - 1])) === 864e5 ? run + 1 : 1; streak = Math.max(streak, run); }
  const longest = Math.max(0, ...bikes.map((w) => (w.distanceM ?? 0) / 1000));
  const totalKm = km(bikes);
  const ftpUp = ftpHistory.length > 1 && ftpHistory[ftpHistory.length - 1] > ftpHistory[0];
  const b = (id: string, name: string, text: string, earned: boolean, progress?: string): Badge => ({ id, name, text, earned, progress: earned ? undefined : progress });
  const badges = [
    b('first-ride', 'First pedal stroke', 'Finish your first indoor ride.', bikes.length > 0),
    b('ten-rides', 'Regular', 'Ride 10 times.', bikes.length >= 10, `${bikes.length}/10`),
    b('fifty-km', 'Half century', 'Ride 50 km in one go.', longest >= 50, `${longest.toFixed(0)}/50 km`),
    b('hundred-week', 'Big week', 'Ride 100 km in one week.', bestWeek >= 100, `${bestWeek.toFixed(0)}/100 km`),
    b('thousand', 'Thousand club', 'Ride 1,000 km in total.', totalKm >= 1000, `${totalKm.toFixed(0)}/1000 km`),
    b('climber', 'Mountain goat', 'Climb 8,848 m in total, the height of Everest.', climb >= 8848, `${Math.round(climb)}/8848 m`),
    b('streak', 'On a roll', 'Train 5 days in a row (any workout).', streak >= 5, `${streak}/5 days`),
    b('all-rounder', 'All-rounder', 'Do a bike, treadmill and strength session.', ['bike', 'run', 'strength'].every((k) => ws.some((w) => w.kind === k))),
    b('ftp-up', 'Getting stronger', 'Raise your FTP with a ramp test.', ftpUp),
  ];
  // XP: 10 per km, 1 per metre climbed / 10, 50 per badge.
  const xp = Math.round(totalKm * 10 + climb / 10 + badges.filter((x) => x.earned).length * 50 + ws.filter((w) => w.kind !== 'bike').length * 30);
  let level = 1, need = 500, acc = 0;
  while (xp >= acc + need) { acc += need; level++; need = Math.round(need * 1.25); }
  return { badges, xp, level, levelStartXp: acc, nextLevelXp: acc + need };
}
