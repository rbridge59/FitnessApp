// Virtual doctor: blood test upload and analysis, a full health report, a health assistant chat
// and the person's medical history. The AI explains and flags; it never diagnoses or prescribes.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import { shrink } from './health/Food';
import { Sparkline } from './health/Chart';
import { KeyGate } from './SettingsPage';

type Flag = 'low' | 'normal' | 'high' | 'borderline' | 'unknown';
export interface Marker { name: string; key: string; category: string; value: number | null; text?: string; unit: string; low: number | null; high: number | null; refText?: string; flag: Flag }
export interface LabReport { id: string; takenOn: string; lab: string; note?: string; markers: Marker[]; addedAt: string }
interface Trend { key: string; name: string; unit: string; category: string; points: { date: string; value: number; flag: Flag; low: number | null; high: number | null }[]; change?: number | null }
interface Area { area: string; status: 'good' | 'watch' | 'act'; summary: string; evidence: string[]; actions: string[] }
interface HealthReport {
  headline: string; summary: string; urgent: string | null; areas: Area[];
  plan: { exercise: string[]; nutrition: string[]; sleep: string[]; supplementsToDiscuss: string[]; lifestyle: string[] };
  askYourGp: string[]; retest: string[]; missing: string[];
}
interface ChatMsg { role: 'user' | 'assistant'; text: string; at: string; urgent?: boolean }
type Medical = Partial<Record<'conditions' | 'medications' | 'supplements' | 'allergies' | 'family' | 'lifestyle' | 'goals', string>> & { updatedAt?: string };
interface DoctorData { reports: LabReport[]; trends: Record<string, Trend>; medical: Medical; report: { at: string; report: HealthReport } | null; chat: ChatMsg[]; aiConfigured: boolean }

const TABS = [['overview', 'Overview'], ['tests', 'Blood tests'], ['ask', 'Ask'], ['history', 'My history']] as const;
type Tab = (typeof TABS)[number][0];
const FLAG_LABEL: Record<Flag, string> = { low: 'Low', high: 'High', borderline: 'Borderline', normal: 'In range', unknown: '–' };
const STATUS_LABEL = { act: 'Needs action', watch: 'Keep an eye on', good: 'Looking good' };
const fmtDate = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const range = (m: { low: number | null; high: number | null; refText?: string }) => m.refText || (m.low !== null && m.high !== null ? `${m.low}–${m.high}` : m.low !== null ? `> ${m.low}` : m.high !== null ? `< ${m.high}` : '');

function Disclaimer() {
  return <p className="muted small doc-disclaimer">This is an AI health assistant, not a doctor. It can explain your results and suggest what to ask, but it can’t diagnose or prescribe. For anything worrying, see your GP or call NHS 111. In an emergency call 999.</p>;
}

export function DoctorPage() {
  return <><header><h1>Doctor</h1></header><KeyGate><DoctorInner /></KeyGate></>;
}

function DoctorInner() {
  const [data, setData] = useState<DoctorData | null>(null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState<Tab>(() => { const t = localStorage.getItem('doctor.tab') as Tab; return TABS.some(([k]) => k === t) ? t : 'overview'; });
  useEffect(() => { localStorage.setItem('doctor.tab', tab); }, [tab]);
  const load = useCallback(() => api<DoctorData>('/api/doctor').then((d) => { setData(d); setErr(''); }, (e) => setErr((e as Error).message)), []);
  useEffect(() => { load(); }, [load]);
  if (err) return <p className="warn-text">{err}</p>;
  if (!data) return <p className="muted">Loading…</p>;
  return (
    <div className="doctor">
      <div className="subtabs">{TABS.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      {!data.aiConfigured && <p className="warn">The AI parts need ANTHROPIC_API_KEY in Settings &gt; Connections. You can still type in results and keep your history.</p>}
      {tab === 'overview' && <Overview data={data} reload={load} go={setTab} />}
      {tab === 'tests' && <Tests data={data} reload={load} />}
      {tab === 'ask' && <Ask data={data} />}
      {tab === 'history' && <History medical={data.medical} reload={load} />}
      <Disclaimer />
    </div>
  );
}

// ---------- Overview: the health report ----------
function Overview({ data, reload, go }: { data: DoctorData; reload: () => void; go: (t: Tab) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const flagged = Object.values(data.trends).filter((t) => ['low', 'high', 'borderline'].includes(t.points.at(-1)!.flag));
  const run = async () => {
    setBusy(true); setErr('');
    try { await api('/api/doctor/report', { method: 'POST', body: {} }); reload(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const r = data.report?.report;
  const latest = data.reports[0];
  return (
    <>
      <div className="panel">
        <h3>Your health review</h3>
        <p className="muted small">Reads your blood tests, Garmin / Withings / Apple Health numbers, training, food log and medical history together, then writes a report with a plan, like a clinic’s results letter.</p>
        {!data.reports.length && <p className="small">Tip: <a href="#/doctor" onClick={(e) => { e.preventDefault(); go('tests'); }}>add a blood test</a> and <a href="#/doctor" onClick={(e) => { e.preventDefault(); go('history'); }}>your medical history</a> first for a much better review.</p>}
        <button className="primary" onClick={run} disabled={busy || !data.aiConfigured}>{busy ? 'Writing your review… (up to a minute)' : r ? 'Update my review' : 'Write my health review'}</button>
        {data.report && <span className="muted small"> Last written {fmtDate(data.report.at)}</span>}
        {err && <p className="warn-text">{err}</p>}
      </div>
      {latest && (
        <div className="panel">
          <h3>Latest blood test · {fmtDate(latest.takenOn)}</h3>
          <p>{latest.markers.length} results, <b>{flagged.length}</b> outside or near the edge of the range.</p>
          {flagged.length > 0 && <MarkerTable trends={flagged} />}
        </div>
      )}
      {r && <ReportView r={r} />}
    </>
  );
}

function ReportView({ r }: { r: HealthReport }) {
  const list = (title: string, items: string[]) => (items.length ? <div><h4>{title}</h4><ul>{items.map((x, i) => <li key={i}>{x}</li>)}</ul></div> : null);
  return (
    <>
      {r.urgent && <div className="panel doc-urgent"><b>Please act on this:</b> {r.urgent}</div>}
      <div className="panel"><h2>{r.headline}</h2><p>{r.summary}</p></div>
      {r.areas.map((a) => (
        <div key={a.area} className={`panel doc-area ${a.status}`}>
          <div className="doc-area-head"><h3>{a.area}</h3><span className={`pill doc-${a.status}`}>{STATUS_LABEL[a.status]}</span></div>
          <p>{a.summary}</p>
          {a.evidence.length > 0 && <p className="muted small">{a.evidence.join(' · ')}</p>}
          {a.actions.length > 0 && <ul>{a.actions.map((x, i) => <li key={i}>{x}</li>)}</ul>}
        </div>
      ))}
      <div className="panel doc-plan">
        <h3>Your plan</h3>
        {list('Exercise', r.plan.exercise)}{list('Nutrition', r.plan.nutrition)}{list('Sleep', r.plan.sleep)}{list('Lifestyle', r.plan.lifestyle)}
        {list('Supplements to discuss with your GP or pharmacist', r.plan.supplementsToDiscuss)}
      </div>
      <div className="panel">{list('Ask your GP', r.askYourGp)}{list('When to re-test', r.retest)}{list('What would make this review better', r.missing)}</div>
    </>
  );
}

function MarkerTable({ trends }: { trends: Trend[] }) {
  return (
    <table className="steps doc-markers"><tbody>{trends.map((t) => {
      const last = t.points.at(-1)!;
      return (
        <tr key={t.key}>
          <td>{t.name}<div className="muted small">{range(last)} {t.unit}</div></td>
          <td className={`doc-val ${last.flag}`}>{last.value} <small>{t.unit}</small></td>
          <td><span className={`pill doc-flag ${last.flag}`}>{FLAG_LABEL[last.flag]}</span></td>
          <td>{t.points.length > 1 ? <><Sparkline points={t.points.map((p) => [Date.parse(p.date), p.value])} />{t.change != null && <div className="muted small">{t.change > 0 ? '+' : ''}{t.change}% since last</div>}</> : null}</td>
        </tr>
      );
    })}</tbody></table>
  );
}

// ---------- Blood tests: upload, review, list ----------
const toB64 = (f: File) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(f); });
const blankMarker = (): Marker => ({ name: '', key: '', category: 'Other', value: null, unit: '', low: null, high: null, flag: 'unknown' });

function Tests({ data, reload }: { data: DoctorData; reload: () => void }) {
  const [draft, setDraft] = useState<{ id?: string; takenOn: string; lab: string; note?: string; markers: Marker[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [cat, setCat] = useState('');

  const upload = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true); setMsg('Reading your results… this can take up to a minute for a long report.');
    try {
      const files = await Promise.all([...list].slice(0, 10).map(async (f) => (f.type === 'application/pdf'
        ? { mediaType: 'application/pdf', data: await toB64(f) }
        : { mediaType: 'image/jpeg', data: await shrink(f, 2000) })));
      const r = await api<{ lab: string; takenOn: string | null; markers: Marker[]; note: string }>('/api/doctor/labs/read', { method: 'POST', body: { files } });
      setDraft({ lab: r.lab, takenOn: r.takenOn ?? new Date().toISOString().slice(0, 10), note: r.note, markers: r.markers });
      setMsg(r.markers.length ? `Found ${r.markers.length} results. Check them against your report, fix anything misread, then save.` : r.note || 'No results found in that file.');
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  };
  const save = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      const body = { ...draft, markers: draft.markers.filter((m) => m.name) };
      if (draft.id) await api(`/api/doctor/labs/${draft.id}`, { method: 'PUT', body }); else await api('/api/doctor/labs', { method: 'POST', body });
      setDraft(null); setMsg('Saved. Open Overview to update your health review.'); reload();
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  };
  const remove = async (id: string) => { if (!confirm('Delete this blood test?')) return; await api(`/api/doctor/labs/${id}`, { method: 'DELETE' }); reload(); };
  const setM = (i: number, patch: Partial<Marker>) => draft && setDraft({ ...draft, markers: draft.markers.map((m, j) => (j === i ? { ...m, ...patch, ...('value' in patch || 'low' in patch || 'high' in patch ? { flag: 'unknown' as Flag } : {}) } : m)) });
  const numOrNull = (s: string) => (s.trim() === '' || !Number.isFinite(Number(s)) ? null : Number(s));

  if (draft) return (
    <div className="panel">
      <h3>{draft.id ? 'Edit blood test' : 'Check your results'}</h3>
      {msg && <p className="muted small">{msg}</p>}
      <div className="row"><label>Date taken <input type="date" value={draft.takenOn} onChange={(e) => setDraft({ ...draft, takenOn: e.target.value })} /></label>
        <label>Lab / clinic <input value={draft.lab} onChange={(e) => setDraft({ ...draft, lab: e.target.value })} /></label></div>
      <table className="steps doc-edit"><thead><tr><th>Marker</th><th>Result</th><th>Unit</th><th>Range low</th><th>Range high</th><th /></tr></thead><tbody>
        {draft.markers.map((m, i) => (
          <tr key={i}>
            <td><input value={m.name} onChange={(e) => setM(i, { name: e.target.value })} /></td>
            <td><input value={m.value ?? m.text ?? ''} style={{ width: 80 }} onChange={(e) => setM(i, numOrNull(e.target.value) === null ? { value: null, text: e.target.value } : { value: numOrNull(e.target.value), text: undefined })} /></td>
            <td><input value={m.unit} style={{ width: 80 }} onChange={(e) => setM(i, { unit: e.target.value })} /></td>
            <td><input value={m.low ?? ''} style={{ width: 70 }} onChange={(e) => setM(i, { low: numOrNull(e.target.value), refText: undefined })} /></td>
            <td><input value={m.high ?? ''} style={{ width: 70 }} onChange={(e) => setM(i, { high: numOrNull(e.target.value), refText: undefined })} /></td>
            <td><button className="secondary" onClick={() => setDraft({ ...draft, markers: draft.markers.filter((_, j) => j !== i) })} title="Remove">✕</button></td>
          </tr>
        ))}
      </tbody></table>
      <button className="secondary" onClick={() => setDraft({ ...draft, markers: [...draft.markers, blankMarker()] })}>+ Add a result</button>{' '}
      <button className="primary" onClick={save} disabled={busy}>Save</button>{' '}
      <button className="secondary" onClick={() => { setDraft(null); setMsg(''); }}>Cancel</button>
    </div>
  );

  const trends = Object.values(data.trends).filter((t) => !cat || t.category === cat).sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  const cats = [...new Set(Object.values(data.trends).map((t) => t.category))].sort();
  return (
    <>
      <div className="panel">
        <h3>Add a blood test</h3>
        <p className="muted small">Upload the PDF from your lab (Medichecks, Thriva, Randox, NHS App, private GP…) or photos of the printed pages. The results are read for you to check before saving.</p>
        <label className="button primary file-btn">{busy ? 'Reading…' : 'Upload PDF or photos'}<input type="file" accept="application/pdf,image/*" multiple hidden disabled={busy || !data.aiConfigured} onChange={(e) => { upload(e.target.files); e.target.value = ''; }} /></label>{' '}
        <button className="secondary" onClick={() => setDraft({ takenOn: new Date().toISOString().slice(0, 10), lab: '', markers: [blankMarker()] })}>Type results in</button>
        {msg && <p className="muted small">{msg}</p>}
      </div>
      {cats.length > 0 && (
        <div className="panel">
          <h3>All your markers</h3>
          <div className="chips">{['', ...cats].map((c) => <button key={c || 'all'} className={`pill ${cat === c ? 'on' : ''}`} onClick={() => setCat(c)}>{c || 'All'}</button>)}</div>
          <MarkerTable trends={trends} />
        </div>
      )}
      {data.reports.map((r) => (
        <div key={r.id} className="panel">
          <div className="doc-area-head">
            <h3 style={{ cursor: 'pointer' }} onClick={() => setOpen(open === r.id ? null : r.id)}>{fmtDate(r.takenOn)}{r.lab ? ` · ${r.lab}` : ''} <small className="muted">({r.markers.length} results, {r.markers.filter((m) => m.flag === 'low' || m.flag === 'high').length} flagged)</small></h3>
            <span><button className="secondary" onClick={() => setDraft({ id: r.id, takenOn: r.takenOn, lab: r.lab, markers: r.markers })}>Edit</button> <button className="secondary" onClick={() => remove(r.id)}>Delete</button></span>
          </div>
          {open === r.id && (
            <table className="steps doc-markers"><tbody>{r.markers.map((m, i) => (
              <tr key={i}><td>{m.name}<div className="muted small">{m.category}</div></td><td className={`doc-val ${m.flag}`}>{m.value ?? m.text} <small>{m.unit}</small></td><td className="muted small">{range(m)}</td><td><span className={`pill doc-flag ${m.flag}`}>{FLAG_LABEL[m.flag]}</span></td></tr>
            ))}</tbody></table>
          )}
        </div>
      ))}
    </>
  );
}

// ---------- Ask: chat with the health assistant ----------
const STARTERS = ['Explain my latest blood test in plain English', 'What can I do about my cholesterol?', 'Why is my resting heart rate higher this week?', 'Is my iron OK for endurance training?'];

function Ask({ data }: { data: DoctorData }) {
  const [chat, setChat] = useState<ChatMsg[]>(data.chat);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [chat.length, busy]);
  const send = async (q = text) => {
    const t = q.trim(); if (!t || busy) return;
    setText(''); setErr(''); setBusy(true);
    setChat((c) => [...c, { role: 'user', text: t, at: new Date().toISOString() }]);
    try { const r = await api<{ reply: ChatMsg }>('/api/doctor/chat', { method: 'POST', body: { text: t } }); setChat((c) => [...c, r.reply]); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const clear = async () => { if (!confirm('Clear this conversation?')) return; await api('/api/doctor/chat', { method: 'DELETE' }); setChat([]); };
  return (
    <div className="panel doc-chat">
      <p className="muted small">Ask about your results, symptoms, training or diet. It knows your blood tests, wearable numbers and history.</p>
      {!chat.length && <div className="chips">{STARTERS.map((s) => <button key={s} className="pill" onClick={() => send(s)} disabled={!data.aiConfigured}>{s}</button>)}</div>}
      <div className="doc-msgs">
        {chat.map((m, i) => <div key={i} className={`doc-msg ${m.role}${m.urgent ? ' urgent' : ''}`}>{m.text.split('\n').map((l, j) => <p key={j}>{l}</p>)}</div>)}
        {busy && <div className="doc-msg assistant muted">Thinking…</div>}
        <div ref={end} />
      </div>
      {err && <p className="warn-text">{err}</p>}
      <form className="doc-input" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <textarea rows={2} value={text} placeholder="Ask a question…" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
        <button className="primary" disabled={busy || !text.trim()}>Send</button>
      </form>
      {chat.length > 0 && <button className="secondary small" onClick={clear}>Clear conversation</button>}
    </div>
  );
}

// ---------- My history ----------
const FIELDS: [keyof Medical, string, string][] = [
  ['conditions', 'Conditions', 'e.g. asthma, high blood pressure (diagnosed 2021)'],
  ['medications', 'Prescribed medicines', 'Name, dose and how often'],
  ['supplements', 'Supplements', 'e.g. vitamin D 1000 IU daily, creatine 5 g'],
  ['allergies', 'Allergies', 'Medicines, foods…'],
  ['family', 'Family history', 'e.g. dad: heart attack at 58; mum: type 2 diabetes'],
  ['lifestyle', 'Lifestyle', 'Alcohol units a week, smoking, job, stress, diet type'],
  ['goals', 'Health goals', 'What you want from this: live longer, lose weight, more energy, a race…'],
];

function History({ medical, reload }: { medical: Medical; reload: () => void }) {
  const [form, setForm] = useState<Medical>(medical);
  const [saved, setSaved] = useState('');
  const save = async () => { await api('/api/doctor/medical', { method: 'PUT', body: form }); setSaved('Saved'); reload(); };
  return (
    <div className="panel doc-history">
      <p className="muted small">Kept in your own account on your server and only sent to the AI when you ask for a review or a question. Your coach can’t see it.</p>
      {FIELDS.map(([k, label, ph]) => (
        <label key={k} className="block">{label}<textarea rows={2} value={form[k] ?? ''} placeholder={ph} onChange={(e) => { setForm({ ...form, [k]: e.target.value }); setSaved(''); }} /></label>
      ))}
      <button className="primary" onClick={save}>Save</button> <span className="muted small">{saved || (medical.updatedAt ? `Last updated ${fmtDate(medical.updatedAt)}` : '')}</span>
    </div>
  );
}
