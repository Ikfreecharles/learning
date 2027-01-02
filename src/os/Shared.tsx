import { useEffect, useRef, useState, type ReactNode } from "react";
import { defaults, randomArrivals, type Settings, type Tick } from "./model";
import "./study.css";

// Both CPU tabs use the same workload, including after leaving the study.
let experiment = defaults;
export function useExperiment() {
  const [settings, setSettings] = useState(experiment);
  function update(patch: Partial<Settings>) {
    experiment = { ...settings, ...patch };
    setSettings(experiment);
  }
  return { settings, update };
}
export type Experiment = ReturnType<typeof useExperiment>;

export function Workload({ settings, apply, pause }: {
  settings: Settings; apply: (patch: Partial<Settings>) => void; pause: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [jobs, edit] = useState(settings.jobs);
  const [seed, setSeed] = useState(settings.seed);
  const [error, setError] = useState("");
  const fields = [
    ["arrival", "Arrival", 0, 30], ["cpu", "CPU ticks", 1, 40],
    ["every", "I/O every", 0, 39], ["wait", "I/O length", 1, 10],
    ["tickets", "Tickets", 1, 999],
  ] as const;
  return <>
    <button onClick={() => {
      pause();
      edit(settings.jobs);
      setSeed(settings.seed);
      setError("");
      dialog.current?.showModal();
    }}>Edit workload</button>
    <dialog ref={dialog} className="os-dialog" aria-label="Edit shared workload">
      <form onSubmit={event => {
        event.preventDefault();
        if (new Set(jobs.map(p => p.arrival)).size !== jobs.length) return setError("Give each process a different arrival time.");
        if (new Set(jobs.map(p => p.cpu)).size !== jobs.length) return setError("Give each process a different CPU duration.");
        if (jobs.some(p => p.every >= p.cpu)) return setError("I/O every must be less than CPU ticks. Use 0 for CPU only.");
        if (jobs.every(p => p.every === 0) || jobs.every(p => p.every > 0)) return setError("Include at least one CPU-only process and one that requests I/O.");
        apply({ jobs, seed });
        dialog.current?.close();
      }}>
        <h2>Four processes - Shared workload</h2>
        <p>Changes apply to both CPU tabs until you reload. Times are in ticks.</p>
        <div className="os-scroll"><table>
          <thead><tr><th>PID</th>{fields.map(([key, label]) => <th key={key}>{label}</th>)}</tr></thead>
          <tbody>{jobs.map(p => <tr key={p.id}><th>{p.id}</th>
            {fields.map(([key, label, min, max]) => <td key={key}>
              <input type="number" aria-label={p.id + " " + label} min={min} max={max} required
                value={Number.isNaN(p[key]) ? "" : p[key]} onChange={event => {
                  const value = event.target.valueAsNumber;
                  edit(jobs.map(j => j === p ? { ...p, [key]: value } : j));
                  setError("");
                }} />
            </td>)}
          </tr>)}</tbody>
        </table></div>
        <p><b>I/O every</b> counts CPU ticks between requests. Set it to 0 for CPU only. The final CPU tick ends the job.</p>
        <p><b>I/O length</b> is the duration of each request in ticks. Tickets set the lottery weight.</p>
        <div className="os-options">
          <label>Seed <input type="number" min="1" max="999999" required value={Number.isNaN(seed) ? "" : seed}
            onChange={e => setSeed(e.target.valueAsNumber)} /></label>
          <button type="button" disabled={!Number.isInteger(seed) || seed < 1 || seed > 999999} onClick={() => edit(randomArrivals(jobs, seed))}>Generate arrivals</button>
          <button type="button" onClick={() => {
            const n = Math.floor(Math.random() * 999999) + 1;
            setSeed(n);
            edit(randomArrivals(jobs, n));
          }}>New seed</button>
        </div>
        <p>Generate arrivals repeats the same draw for a given seed. The seed also controls the lottery.</p>
        {error && <p role="alert"><b>{error}</b></p>}
        <footer>
          <button type="button" onClick={() => { edit(defaults.jobs); setSeed(defaults.seed); setError(""); }}>Default jobs</button>
          <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
          <button className="primary">Apply and restart</button>
        </footer>
      </form>
    </dialog>
  </>;
}

export function usePlayback(last: number, settings?: Settings) {
  const [previous, setPrevious] = useState(settings);
  const [position, setIndex] = useState(0);
  const [playing, play] = useState(false);
  const [delay, setDelay] = useState(750);
  // An edit in the other CPU tab can replace the run with a shorter one.
  const index = previous === settings ? position : 0;
  if (previous !== settings) {
    setPrevious(settings);
    setIndex(0);
    play(false);
  }
  useEffect(() => {
    if (!playing) return;
    if (index >= last) { play(false); return; }
    const timer = window.setTimeout(() => setIndex(index + 1), delay);
    return () => window.clearTimeout(timer);
  }, [index, playing, delay, last]);
  function seek(target: number) {
    play(false);
    setIndex(Math.max(0, Math.min(last, target)));
  }
  const controls = <div className="os-transport">
    <button className="primary" onClick={() => {
      if (index === last) setIndex(0);
      play(!playing);
    }}>{playing ? "Ⅱ Pause" : index === last ? "↻ Replay" : "▶ Play"}</button>
    <button disabled={!index} onClick={() => seek(index - 1)}>← Back</button>
    <button disabled={index === last} onClick={() => seek(index + 1)}>Next →</button>
    <button onClick={() => seek(0)}>Restart</button>
    <select aria-label="Playback speed" value={delay} onChange={e => setDelay(Number(e.target.value))}>
      <option value="1500">0.5×</option><option value="750">1×</option><option value="375">2×</option><option value="125">6×</option>
    </select>
  </div>;
  function start() {
    setIndex(0);
    play(true);
  }
  return { index, seek, controls, start, playing, resume: () => play(true), pause: () => play(false) };
}

export function Setting({ label, value, max, change }: {
  label: string; value: number; max: number; change: (value: number) => void;
}) {
  return <label>{label} <select value={value} onChange={e => change(Number(e.target.value))}>
    {Array.from({ length: max }, (_, i) => <option key={i}>{i + 1}</option>)}
  </select></label>;
}

export function Timeline({ ticks, time, jump, includesIO = false, children }: {
  ticks: Tick[]; time: number; jump: (time: number) => void; includesIO?: boolean; children?: ReactNode;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const end = ticks.length - 1;
  useEffect(() => {
    const area = viewport.current;
    if (!area) return;
    const x = area.scrollWidth * time / end;
    if (x < area.scrollLeft || x + 24 > area.scrollLeft + area.clientWidth) area.scrollLeft = x - area.clientWidth / 2;
  }, [time, end]);
  return <section className="os-time">
    <div className="os-line">
      <h2>CPU timeline</h2>
      <span className="os-key">
        <i className="Running" /> {includesIO ? "CPU" : "Running"}
        <i className={includesIO ? "IO" : "Blocked"} /> {includesIO ? "I/O" : "Blocked"}
        <i className="Ready" /> Ready
      </span>
      {children}
      <button className="os-link" onClick={() => jump(end)}>End - t = {end} →</button>
    </div>
    <div className="os-track">
      <div className="os-axis"><span>Tick</span>{ticks[0].processes.map(p => <b key={p.id}>{p.id}</b>)}</div>
      <div className="os-scroll" ref={viewport}>
        <div className="os-ticks" style={{ minWidth: end * 2.45 + "rem" }}>
          {ticks.slice(0, -1).map(t => {
            const phase = includesIO && t.running ? (t.running.inlineIO ? " - I/O" : " - CPU") : "";
            const label = `Tick ${t.time} - ${t.running?.id ?? "Idle"}${phase}. ${t.events.join(" ")} ${t.decision}`;
            return <button key={t.time} title={label} aria-label={label} aria-current={t.time === time ? "step" : undefined}
              onClick={() => jump(t.time)}>
              <span>{t.time}</span>
              {t.processes.map(p => <span key={p.id} className={p.state === "Running" && p.inlineIO ? "IO" : p.state} />)}
            </button>;
          })}
        </div>
      </div>
    </div>
    <label className="os-scrub">t = {time}<input type="range" min="0" max={end} value={time} aria-label="Simulation time"
      style={{ background: `linear-gradient(to right,#111 ${time / end * 100}%,#ddd 0)` }}
      onChange={e => jump(Number(e.target.value))} /></label>
  </section>;
}
