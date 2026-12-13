import { STYLE_TEXT, ordinal, standings, type Difficulty, type Placing, type Race } from '../sim/race';

export interface RaceChoice { on: boolean; distanceM: number; difficulty: Difficulty; size: number }

const fmt = (s: number) => { const m = Math.floor(s / 60), x = Math.round(s % 60); return `${m}:${String(x).padStart(2, '0')}`; };

export function RacePicker({ value, onChange, distances, disabled, extra }: { value: RaceChoice; onChange: (v: RaceChoice) => void; distances: { m: number; label: string }[]; disabled: boolean; extra?: React.ReactNode }) {
  return (
    <section className="panel race-pick">
      <label className="check"><input type="checkbox" checked={value.on} disabled={disabled} onChange={(e) => onChange({ ...value, on: e.target.checked })} /> <strong>Race the AI riders</strong></label>
      {value.on && <>
        <label>Distance
          <select value={value.distanceM} disabled={disabled} onChange={(e) => onChange({ ...value, distanceM: +e.target.value })}>
            {distances.map((d) => <option key={d.m} value={d.m}>{d.label}</option>)}
          </select>
        </label>
        <label>Difficulty
          <select value={value.difficulty} disabled={disabled} onChange={(e) => onChange({ ...value, difficulty: e.target.value as Difficulty })}>
            <option value="easy">Easy (you should win)</option>
            <option value="matched">Matched to you</option>
            <option value="hard">Hard (dig deep)</option>
          </select>
        </label>
        <label>Riders
          <select value={value.size} disabled={disabled} onChange={(e) => onChange({ ...value, size: +e.target.value })}>
            {[3, 5, 7, 9].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        {extra}
        <p className="muted small">Everyone starts together. Each rider has a style: some attack, some climb, some sit in your draft and sprint at the end. Ride within 12 m behind someone to draft.</p>
      </>}
    </section>
  );
}

export function RaceLive({ race, me, drafting }: { race: Race; me: number; drafting?: boolean }) {
  const order = standings(race, me);
  const myPos = order.findIndex((p) => p.me) + 1;
  const ev = race.events[race.events.length - 1];
  const recent = ev && race.t - ev.t < 8 ? ev.text : '';
  const meP = order[myPos - 1];
  const ahead = order[myPos - 2], behind = order[myPos];
  return (
    <section className="race race-live">
      <div className="race-head">
        <span className="race-pos">{ordinal(myPos)}<small> of {order.length}</small></span>
        <span className="muted">{Math.max(0, Math.round(race.distanceM - me))} m to the line</span>
        {ahead && <span>↑ {ahead.name} {Math.round(ahead.d - meP.d)} m ahead</span>}
        {behind && <span>↓ {behind.name} {Math.round(meP.d - behind.d)} m behind</span>}
        {drafting && <span className="drafting">Drafting</span>}
      </div>
      {recent && <div className="race-event">{recent}</div>}
      <ol>
        {order.map((p: Placing) => (
          <li key={p.id} className={p.me ? 'me' : 'bot'} title={p.style ? STYLE_TEXT[p.style] : ''}>
            <span className="dot" />{p.name}
            <span className="gap">{p.time !== undefined ? `finished ${fmt(p.time)}` : p.me ? '' : `${p.d >= meP.d ? '+' : '−'}${Math.abs(Math.round(p.d - meP.d))} m`}</span>
            {p.status && <span className="status">{p.status}</span>}
          </li>
        ))}
      </ol>
    </section>
  );
}

export function RaceResults({ list, onClose }: { list: Placing[]; onClose: () => void }) {
  const me = list.findIndex((p) => p.me);
  const winner = list[0].time!;
  return (
    <section className="panel race-results">
      <h3>{me === 0 ? 'You won! 🏆' : `You finished ${ordinal(me + 1)} of ${list.length}`}</h3>
      <table>
        <tbody>
          {list.map((p, i) => (
            <tr key={p.id} className={p.me ? 'me' : ''}>
              <td>{ordinal(i + 1)}</td><td>{p.name}{p.style && <small className="muted"> · {STYLE_TEXT[p.style]}</small>}</td>
              <td>{fmt(p.time!)}</td><td className="muted">{i ? `+${fmt(p.time! - winner)}` : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="secondary" onClick={onClose}>Close</button>
    </section>
  );
}
