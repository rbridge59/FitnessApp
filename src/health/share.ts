// Shareable workout card: draws a summary image and opens the phone's share sheet (or downloads it).
import type { WorkoutSummary } from '../activity';

const hms = (s: number) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h}h ${m}m` : `${m} min`; };

export function drawCard(w: WorkoutSummary): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = 1080; c.height = 1080;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 1080, 1080);
  grad.addColorStop(0, '#101828'); grad.addColorStop(1, w.kind === 'bike' ? '#1d4ed8' : w.kind === 'run' ? '#047857' : '#7c3aed');
  g.fillStyle = grad; g.fillRect(0, 0, 1080, 1080);
  g.fillStyle = 'rgba(255,255,255,.08)'; g.beginPath(); g.arc(900, 180, 320, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#fff'; g.font = '700 64px system-ui, sans-serif';
  g.fillText(w.kind === 'bike' ? '🚴 Ride' : w.kind === 'run' ? '🏃 Run' : '💪 Strength', 80, 160);
  g.font = '500 44px system-ui, sans-serif'; g.fillStyle = 'rgba(255,255,255,.8)';
  g.fillText(w.name.slice(0, 40), 80, 230);
  g.fillText(new Date(w.start).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }), 80, 290);
  const stats: [string, string][] = [['Time', hms(w.durationS)]];
  if (w.kind !== 'strength') stats.push(['Distance', `${(w.distanceM / 1000).toFixed(1)} km`], ['Avg speed', `${w.avgSpeedKmh} km/h`]);
  else stats.push(['Reps', String(w.reps ?? 0)], ['Lifted', `${(w.volumeKg ?? 0).toLocaleString('en-GB')} kg`]);
  if (w.avgPower) stats.push(['Avg power', `${w.avgPower} W`]);
  if (w.avgHr) stats.push(['Avg heart rate', `${w.avgHr} bpm`]);
  if (w.climbM) stats.push(['Climbing', `${w.climbM} m`]);
  if (w.kcal) stats.push(['Calories', `${w.kcal} kcal`]);
  if (w.formPct) stats.push(['Form', `${w.formPct}%`]);
  stats.slice(0, 6).forEach(([l, v], i) => {
    const x = 80 + (i % 2) * 470, y = 430 + Math.floor(i / 2) * 200;
    g.fillStyle = 'rgba(255,255,255,.65)'; g.font = '500 36px system-ui, sans-serif'; g.fillText(l, x, y);
    g.fillStyle = '#fff'; g.font = '800 76px system-ui, sans-serif'; g.fillText(v, x, y + 84);
  });
  g.fillStyle = 'rgba(255,255,255,.6)'; g.font = '500 32px system-ui, sans-serif'; g.fillText('fitness.russellbridge.co.uk', 80, 1020);
  return c;
}

export async function shareWorkout(w: WorkoutSummary) {
  const blob: Blob = await new Promise((r) => drawCard(w).toBlob((b) => r(b!), 'image/png'));
  const file = new File([blob], 'workout.png', { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: w.name }); return; } catch { /* cancelled */ } }
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download: `workout-${w.start.slice(0, 10)}.png` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
