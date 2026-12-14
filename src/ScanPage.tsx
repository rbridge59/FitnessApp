// Processed-food check: scan a barcode with the phone camera (or photograph the label) to see how
// processed a food is, which additives it contains, its traffic lights, and less-processed swaps.
import { useCallback, useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { assess, type ProductInfo, type Verdict } from './scan/processing';
import { alternatives, lookup } from './scan/off';
import { api, postOrQueue } from './api';
import { shrink } from './health/Food';
import { getAppKey } from './strava';

interface Saved { at: string; p: ProductInfo; score: number; band: string }
const HISTORY = 'scan.history';
const loadHistory = (): Saved[] => { try { return JSON.parse(localStorage.getItem(HISTORY) ?? '[]'); } catch { return []; } };
const bandClass = (b: string) => b.toLowerCase().replace(/\s+/g, '-');
const fmt1 = (v?: number) => (v === undefined || v === null ? '–' : (Math.round(v * 10) / 10).toString());

export function ScanPage() {
  const [tab, setTab] = useState<'scan' | 'history'>('scan');
  const [product, setProduct] = useState<ProductInfo | null>(null);
  const [history, setHistory] = useState<Saved[]>(loadHistory);
  const [status, setStatus] = useState('');

  const show = useCallback((p: ProductInfo) => {
    const v = assess(p);
    setProduct(p); setStatus('');
    setHistory((h) => {
      const next = [{ at: new Date().toISOString(), p, score: v.score, band: v.band }, ...h.filter((x) => (p.code ? x.p.code !== p.code : x.p.name !== p.name))].slice(0, 60);
      localStorage.setItem(HISTORY, JSON.stringify(next));
      return next;
    });
    window.scrollTo({ top: 0 });
  }, []);

  const find = useCallback(async (code: string) => {
    setStatus(`Looking up ${code}…`);
    try {
      const p = await lookup(code);
      if (!p) { setStatus(`${code} isn't in the Open Food Facts database yet. Take a photo of the ingredients and nutrition label instead.`); return; }
      show(p);
    } catch { setStatus("Couldn't reach Open Food Facts. Check the phone's internet connection."); }
  }, [show]);

  return (
    <div className="scan-page">
      <header><h1>Processed check</h1>
        <div className="tabs"><button className={tab === 'scan' ? 'on' : 'secondary'} onClick={() => setTab('scan')}>Scan</button><button className={tab === 'history' ? 'on' : 'secondary'} onClick={() => setTab('history')}>History ({history.length})</button></div>
      </header>
      {tab === 'scan' && (product
        ? <Result p={product} onBack={() => setProduct(null)} onOpen={show} />
        : <Scanner onCode={find} onLabel={show} status={status} setStatus={setStatus} />)}
      {tab === 'history' && (
        <ul className="scan-history">
          {history.length === 0 && <li className="muted">Nothing scanned yet.</li>}
          {history.map((h) => (
            <li key={h.at + h.p.name} onClick={() => { setTab('scan'); setProduct(h.p); }}>
              <span className={`score-chip ${bandClass(h.band)}`}>{h.score}</span>
              {h.p.image ? <img src={h.p.image} alt="" /> : <span className="noimg">🛒</span>}
              <span><b>{h.p.name}</b><small className="muted">{h.band} · {new Date(h.at).toLocaleDateString('en-GB')}</small></span>
            </li>
          ))}
          {history.length > 0 && <li><button className="secondary" onClick={() => { localStorage.removeItem(HISTORY); setHistory([]); }}>Clear history</button></li>}
        </ul>
      )}
      <p className="muted small">Product data from <a href="https://world.openfoodfacts.org" target="_blank" rel="noreferrer">Open Food Facts</a> (open database). Scores are a guide built from the NOVA processing groups, additive research and UK traffic-light labels, not medical advice.</p>
    </div>
  );
}

function Scanner({ onCode, onLabel, status, setStatus }: { onCode: (c: string) => void; onLabel: (p: ProductInfo) => void; status: string; setStatus: (s: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const controls = useRef<IScannerControls | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const reader = new BrowserMultiFormatReader();
    let stopped = false;
    reader.decodeFromConstraints({ video: { facingMode: 'environment', width: { ideal: 1280 } } }, video.current!, (result) => {
      if (result && !stopped) { stopped = true; controls.current?.stop(); navigator.vibrate?.(80); onCode(result.getText()); }
    }).then((c) => { controls.current = c; if (stopped) c.stop(); }, (e) => setStatus(`Camera not available (${(e as Error).message}). On iPhone, open this page in Safari and allow camera access, or type the barcode below.`));
    return () => { stopped = true; controls.current?.stop(); };
  }, [onCode, setStatus]);

  const readLabel = async (file: File) => {
    if (!getAppKey()) { setStatus('Reading labels from a photo needs the app key on this phone (Settings).'); return; }
    setBusy(true); setStatus('Reading the label…');
    try {
      const r = await api<{ name: string; ingredients: string; per100: Record<string, number | null>; note: string }>('/api/food/label', { method: 'POST', body: { image: await shrink(file, 1600), mediaType: 'image/jpeg' } });
      const per100 = Object.fromEntries(Object.entries(r.per100).filter(([, v]) => v !== null)) as ProductInfo['per100'];
      onLabel({ name: r.name || 'Labelled product', ingredients: r.ingredients, additives: [], per100, source: 'label' });
    } catch (e) { setStatus((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <section className="scanner">
      <div className="viewfinder"><video ref={video} playsInline muted /><div className="aim" /></div>
      <p className="muted">{status || 'Point your camera at the barcode.'}</p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (code.trim()) onCode(code.trim()); }}>
        <input inputMode="numeric" placeholder="Or type the barcode number" value={code} onChange={(e) => setCode(e.target.value)} />
        <button className="secondary">Check</button>
      </form>
      <label className={`label-photo ${busy ? 'busy' : ''}`}>📷 No barcode? Photograph the ingredients and nutrition label
        <input type="file" accept="image/*" capture="environment" disabled={busy} onChange={(e) => e.target.files?.[0] && readLabel(e.target.files[0])} hidden />
      </label>
    </section>
  );
}

function Result({ p, onBack, onOpen }: { p: ProductInfo; onBack: () => void; onOpen: (p: ProductInfo) => void }) {
  const v: Verdict = assess(p);
  const [alts, setAlts] = useState<{ p: ProductInfo; v: Verdict }[] | null>(null);
  const [grams, setGrams] = useState(p.servingG ?? 100);
  const [logged, setLogged] = useState('');
  useEffect(() => {
    setAlts(null); setLogged(''); setGrams(p.servingG ?? 100);
    if (p.source === 'barcode' && v.score < 80) alternatives(p, v).then(setAlts, () => setAlts([]));
    else setAlts([]);
  }, [p]); // eslint-disable-line react-hooks/exhaustive-deps
  const k = grams / 100;
  const add = async () => {
    const n = p.per100;
    const r = await postOrQueue('/api/log/food', { name: p.name, kcal: Math.round((n.kcal ?? 0) * k), protein: (n.protein ?? 0) * k, carbs: (n.carbs ?? 0) * k, fat: (n.fat ?? 0) * k, grams, source: p.source === 'label' ? 'photo' : 'barcode', barcode: p.code, time: new Date().toISOString(), meal: ((h) => (h < 11 ? 'Breakfast' : h < 15 ? 'Lunch' : h >= 17 && h < 22 ? 'Dinner' : 'Snacks'))(new Date().getHours()) });
    setLogged(r === 'nokey' ? 'Add the app key in Settings to log food.' : r === 'queued' ? 'Saved; it will reach the food log when the server is back.' : 'Added to today\'s food log.');
  };
  const ring = 2 * Math.PI * 42;
  return (
    <section className="scan-result">
      <div className="sr-head">
        {p.image ? <img src={p.image} alt="" /> : <span className="noimg big">🛒</span>}
        <div><h2>{p.name}</h2>{p.code && <small className="muted">Barcode {p.code}</small>}{p.source === 'label' && <small className="muted">Read from your label photo</small>}</div>
      </div>
      <div className="sr-score">
        <svg viewBox="0 0 100 100" className={`ring ${bandClass(v.band)}`}><circle cx="50" cy="50" r="42" className="track" /><circle cx="50" cy="50" r="42" className="val" strokeDasharray={`${(v.score / 100) * ring} ${ring}`} transform="rotate(-90 50 50)" /><text x="50" y="56">{v.score}</text></svg>
        <div><b className={`band ${bandClass(v.band)}`}>{v.band}</b><div>NOVA {v.nova}: {v.novaText}{v.novaGuessed && <small className="muted"> (estimated from the label)</small>}</div>
          {v.positives.length > 0 && <div className="pos">{v.positives.map((x) => <span key={x}>✓ {x}</span>)}</div>}</div>
      </div>
      {v.lights.length > 0 && <div className="lights">{v.lights.map((l) => <div key={l.key} className={`light ${l.light}`}><small>{l.label}</small><b>{fmt1(l.value)} g</b><small>{l.light === 'red' ? 'High' : l.light === 'amber' ? 'Med' : 'Low'}</small></div>)}<small className="muted">per 100 g</small></div>}
      <h3>What's in it {v.flags.length === 0 && <small className="muted">· nothing flagged</small>}</h3>
      <ul className="flags">
        {v.flags.map((f) => <li key={f.key} className={f.level}><details><summary><span className="dot" />{f.label}</summary><p>{f.why}</p></details></li>)}
      </ul>
      {p.ingredients && <details className="ingr"><summary>Ingredients</summary><p>{p.ingredients}</p></details>}
      {alts === null && <p className="muted">Looking for less-processed swaps…</p>}
      {alts && alts.length > 0 && (
        <><h3>Better swaps</h3>
          <ul className="alts">{alts.map((a) => (
            <li key={a.p.code} onClick={() => onOpen(a.p)}>
              <span className={`score-chip ${bandClass(a.v.band)}`}>{a.v.score}</span>
              {a.p.image ? <img src={a.p.image} alt="" /> : <span className="noimg">🛒</span>}
              <span><b>{a.p.name}</b><small className="muted">NOVA {a.v.nova} · {a.v.flags.filter((f) => f.level !== 'info').length} additives of concern</small></span>
            </li>))}</ul></>
      )}
      {p.per100.kcal !== undefined && (
        <div className="row log">
          <input type="number" value={grams} onChange={(e) => setGrams(+e.target.value || 0)} style={{ width: 80 }} /> g · {Math.round((p.per100.kcal ?? 0) * k)} kcal
          <button onClick={add}>Add to food log</button>
          {logged && <small className="muted">{logged}</small>}
        </div>
      )}
      <button className="go" onClick={onBack}>Scan another</button>
    </section>
  );
}
