import { useEffect, useRef, useState } from 'react';
import { advance, loadDesk, type Row } from './api.js';
import './app.css';

const stamp = (iso: string) => new Date(iso).toLocaleString('en-US', {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC',
});
const message = (e: unknown) => e instanceof Error ? e.message : 'Unable to load desk';
const initials = (name: string) => name.split(' ').map(s => s[0]).join('').slice(0, 2);

export function App() {
  const [data, setData] = useState<Awaited<ReturnType<typeof loadDesk>>>();
  const [id, select] = useState('');
  const [query, search] = useState('');
  const [stage, filter] = useState('All');
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState('');
  const [notice, notify] = useState('');

  async function refresh(row?: Row) {
    setBusy(true);
    fail('');
    notify('');
    if (row) {
      try {
        await advance(row);
        notify(row.name + ' moved to ' + row.next + '.');
        select(row.id);
        filter('All');
      } catch (e) {
        fail(message(e));
      }
    }
    try {
      setData(await loadDesk());
    } catch (e) {
      fail(previous => previous + ' Refresh failed. ' + message(e));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    let active = true;
    loadDesk().then(result => { if (active) setData(result); })
      .catch(e => { if (active) fail(message(e)); });
    return () => { active = false; };
  }, []);

  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = list.current;
    const selected = box?.querySelector<HTMLElement>('[aria-pressed=true]');
    if (!box || !selected) return;
    const top = selected.offsetTop;
    if (top < box.scrollTop || top + selected.offsetHeight > box.scrollTop + box.clientHeight) {
      box.scrollTop = top;
    }
  }, [data, id, stage, query]);

  if (!data) return <main>{error || 'Loading schedule...'}
    {error && <button onClick={() => void refresh()}>Retry</button>}</main>;
  const { dashboard, rate, rows } = data;
  const visible = rows.filter(r => (stage === 'All' || stage === r.stage) &&
    [r.name, r.home, r.away, r.sport, r.id].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const row = visible.find(r => r.id === id) ?? visible.find(r => r.stage === 'Offered') ?? visible[0];
  const metrics = { ...dashboard.openByStage, 'Short crews \u00b7 7d': dashboard.gamesShortOfCrew };
  function reset() { select(''); fail(''); notify(''); }

  return <>
    <header><div><strong><span aria-hidden="true">&diams;</span> DragonFly</strong>
      <span>Officiating</span><b>Demo schedule</b></div></header>
    <main>
      <div className="title">
        <div><small>ASSIGNMENT DESK &nbsp; / &nbsp; {dashboard.totalGames} GAMES</small>
          <h1>Officials schedule</h1></div>
        <button disabled={busy} onClick={() => void refresh()}>&#8635; Refresh</button>
      </div>
      <p>Demo generated {data.generatedOn}. Times are UTC. Crew and fill metrics use today's date.</p>
      <div className="metrics" aria-label="Open assignments and upcoming shortages">
        {Object.entries(metrics).map(([label, value]) =>
          <div key={label}>{label}<b>{value}</b></div>)}
      </div>
      <div className="grid">
        <section>
          <div className="heading"><h2>Assignments</h2><small>{visible.length} OF {rows.length}</small></div>
          <div className="filters">
            <input type="search" aria-label="Search assignments" placeholder="Search official, school or sport"
              value={query} disabled={busy} onChange={e => { search(e.target.value); reset(); }} />
            <select aria-label="Filter stage" value={stage} disabled={busy}
              onChange={e => { filter(e.target.value); reset(); }}>
              <option value="All">All stages</option>
              {[...Object.keys(dashboard.openByStage), 'Paid'].map(s => <option key={s}>{s}</option>)}
            </select>
          </div>
          <div className="list" ref={list}>
            {!visible.length && <p>No matching assignments. Try another name or stage.</p>}
            {visible.map(r => <button className="row" key={r.id} disabled={busy}
              aria-pressed={r.id === row?.id} onClick={() => { reset(); select(r.id); }}>
              <span className="avatar">{initials(r.name)}</span>
              <span><strong>{r.name}</strong><small>{stamp(r.startsAt)} &middot; {r.sport} &middot; {r.position}</small>
                <small>{r.away} at {r.home}</small></span>
              <em>{r.stage}</em>
            </button>)}
          </div>
        </section>
        <div>
          <aside aria-label="Selected assignment">
            <small>SELECTED OFFICIAL</small>
            {row ? <>
              <h2>{row.name}</h2><p>{row.organization}</p>
              <strong>{row.away} at {row.home}</strong>
              <p>{stamp(row.startsAt)} UTC &middot; {row.level} {row.sport}</p>
              <dl><dt>Position</dt><dd>{row.position}</dd><dt>Game fee</dt><dd>${(row.feeCents / 100).toFixed(2)}</dd>
                <dt>Current stage</dt><dd>{row.stage}</dd></dl>
              {row.next ? <button className="primary" disabled={busy} onClick={() => void refresh(row)}>
                {busy ? 'Updating...' : 'Advance to ' + row.next + ' \u2192'}</button> : <strong>Paid &middot; Closed</strong>}
              <details><summary>Stage history &middot; {row.id}</summary>
                {row.statusHistory.map((e, i) => <p key={i}>{e.stage} &middot; {stamp(e.changedAt)}</p>)}</details>
            </> : <p>Select an assignment to see details.</p>}
            {error && <p role="alert">{error}</p>}
            {notice && <p role="status">{notice}</p>}
          </aside>
          <article><small>LAST 14 UTC DATES</small><h2>Fill rate</h2>
            <dl><dt>Accepted per day</dt><dd>{rate.acceptedPerDay}</dd>
              <dt>Offered per day</dt><dd>{rate.offeredPerDay}</dd>
              <dt>Keeping up</dt><dd>{!rate.offeredPerDay ? 'No offers' : rate.keepingUp ? 'Yes' : 'No'}</dd></dl>
          </article>
        </div>
      </div>
    </main>
  </>;
}
