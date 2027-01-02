import { useMemo, useRef, useState, useEffect } from "react";
import { StudyHeader } from "../../StudyHeader";
import { usePlayback } from "../Shared";
import { Machine } from "./Machine";
import { devices, policies, simulate, type Frame, type Policy, type Request } from "./model";
import "./study.css";

export default function Study() {
  const [requests, setRequests] = useState(devices);
  const [threshold, setThreshold] = useState(2);
  const [policy, select] = useState<Policy>("Hybrid");
  const runs = useMemo(() => policies.map(mode => ({ mode, ...simulate(requests, mode, threshold) })), [requests, threshold]);
  const run = runs[policies.indexOf(policy)];
  const cpuOnly = useMemo(() => simulate(requests.map(r => ({ ...r, transfer: "CPU" })), policy, threshold),
    [requests, policy, threshold]);
  const { controls, index, seek } = usePlayback(run.elapsed);
  const frame = run.frames[index];
  const jumps = [
    { label: "Poll hit", at: run.frames.findIndex(f => f.action === "Poll" && f.cpu !== null && f.reads[f.cpu].state === "Ready") },
    { label: "Switch to interrupts", at: run.frames.findIndex(f => f.action === "Poll" && f.cpu !== null && f.reads[f.cpu].state === "Waiting") },
    { label: "Context switch", at: run.frames.findIndex(f => f.action === "Switch") },
    { label: "Device interrupt", at: run.frames.findIndex(f => f.action === "IRQ" && f.cpu !== null && !f.reads[f.cpu].delivered) },
    { label: "DMA overlap", at: run.frames.findIndex(f => f.dma !== null) },
    { label: "DMA interrupt", at: run.frames.findIndex(f => f.action === "IRQ" && f.cpu !== null && f.reads[f.cpu].delivered > 0) },
    { label: "Finish", at: run.elapsed },
  ].filter(j => j.at >= 0).sort((a, b) => a.at - b.at);

  function edit(i: number, patch: Partial<Request>) {
    seek(0);
    setRequests(requests.map((request, n) => n === i ? { ...request, ...patch } : request));
  }
  return <div className="os-study io-study">
    <StudyHeader current="persistence" />
    <main>
      <header className="os-intro">
        <p className="eyebrow"><span />STUDY 12 / OPERATING SYSTEMS</p>
        <h1>Persistence</h1>
      </header>
      <div className="io-summary">
        <section>
          <h2>Parameters</h2>
          <p>1 CPU - 1 DMA channel - 4 readers (P1–P4) and a background process (BG).</p>
          <p>1 tick per poll or context switch. Interrupt entry and handling take 2 ticks together.</p>
          <p>Only changing processes adds a switch tick. All timings are illustrative.</p>
        </section>
        <section>
          <h2>Polling and interrupts</h2>
          <p>A quick status check can cost less than an interrupt. For a slow device, repeated checks waste CPU time.</p>
          <p>{policy === "Hybrid" ? `Poll ${threshold === 1 ? "once" : `up to ${threshold} times`}. If the device is still busy, enable its interrupt and run other work.`
            : policy === "Poll only" ? "Keep checking until the device is ready." : "Enable the device interrupt immediately and run other work."}</p>
        </section>
        <section>
          <h2>Direct memory access (DMA)</h2>
          <p>The OS programs the DMA controller in one tick. The controller then copies data into RAM while the CPU can do other work.</p>
          <p>CPU and DMA copies both move one block per tick. DMA completion triggers an interrupt even if the OS polled for readiness.</p>
        </section>
      </div>
      <div className="os-bar">
        {controls}
        <label>Device readiness <select value={policy} onChange={e => { seek(0); select(policies[e.target.selectedIndex]); }}>
          {policies.map(p => <option key={p}>{p}</option>)}
        </select></label>
        <label>Polling threshold <select value={threshold} disabled={policy !== "Hybrid"}
          onChange={e => { seek(0); setThreshold(Number(e.target.value)); }}>
          {Array.from({ length: 10 }, (_, n) => <option value={n + 1} key={n}>{n + 1} {n ? "ticks" : "tick"}</option>)}
        </select></label>
        <button onClick={() => { seek(0); setRequests(devices); setThreshold(2); select("Hybrid"); }}>Reset example</button>
        <output>t = {index} / {run.elapsed}</output>
      </div>
      <div className="io-layout">
        <section>
          <div className="os-scroll"><Machine frame={frame} /></div>
          <div className="os-event" role="status"><b>t = {index}</b> {frame.detail}</div>
        </section>
        <div className="io-panel">
          <section>
            <h2>Read requests <small>Delay in ticks</small></h2>
            <div className="os-scroll"><table aria-label="Device read requests">
              <thead><tr><th>Device</th><th>Delay</th><th>Blocks</th><th>Transfer</th><th>Detected by</th></tr></thead>
              <tbody>{requests.map((r, i) => <tr key={r.name} className={frame.cpu === i || frame.dma === i ? "current" : ""}>
                <th scope="row">{i + 1} - {r.name}</th>
                {(["delay", "blocks"] as const).map(field => <td key={field}>
                  <select aria-label={r.name + " " + field} value={r[field]} onChange={e => edit(i, { [field]: Number(e.target.value) })}>
                    {Array.from({ length: field === "delay" ? 30 : 8 }, (_, n) => <option key={n}>{n + 1}</option>)}
                  </select>
                </td>)}
                <td><select aria-label={r.name + " transfer"} value={r.transfer}
                  onChange={e => edit(i, { transfer: e.target.value === "DMA" ? "DMA" : "CPU" })}>
                  <option>CPU</option><option>DMA</option>
                </select></td>
                <td>{frame.reads[i].detection ?? "—"}</td>
              </tr>)}</tbody>
            </table></div>
            <small>Each reader uses its matching device and RAM buffer. P1 reads device 1 into B1. Delay ends when data is ready.</small>
          </section>
          <section>
            <h2>Full run comparison <small>Time in ticks</small></h2>
            <div className="os-scroll"><table aria-label="Full run comparison in ticks">
              <thead><tr><th>Device readiness</th><th>Polling</th><th>Interrupts</th><th>Switching</th><th>CPU on I/O</th><th>Elapsed</th></tr></thead>
              <tbody>{runs.map(r => <tr key={r.mode} className={policy === r.mode ? "current" : ""}>
                <th scope="row"><button className="os-link" onClick={() => { seek(0); select(r.mode); }}>{r.mode}</button></th>
                <td>{r.polls}</td><td>{r.irq}</td><td>{r.switching}</td><td>{r.busy}</td><td>{r.elapsed}</td>
              </tr>)}</tbody>
            </table></div>
            <p>CPU time spent on I/O - <b>{run.busy} ticks</b> with these transfers, <b>{cpuOnly.busy} ticks</b> with CPU copies only.</p>
            <small>CPU time includes context switches and interrupt handling. Devices and DMA continue during a switch.</small>
          </section>
        </div>
      </div>
      <div className="os-jumps">
        <h2>I/O timeline</h2>
        {jumps.map(j => <button key={j.label} onClick={() => seek(j.at)}>{j.label}</button>)}
      </div>
      <Timeline frames={run.frames} index={index} seek={seek} />
    </main>
  </div>;
}

function Timeline({ frames, index, seek }: { frames: Frame[]; index: number; seek: (time: number) => void }) {
  const viewport = useRef<HTMLDivElement>(null);
  const end = frames.length - 1;
  useEffect(() => {
    const area = viewport.current;
    if (!area) return;
    const width = area.scrollWidth / end;
    const x = width * Math.min(index, end - 1);
    if (x < area.scrollLeft || x + width > area.scrollLeft + area.clientWidth) area.scrollLeft = x - area.clientWidth / 2;
  }, [index, end]);
  return <>
    <div className="io-key">
      <span>Numbers identify devices</span>
      <span><i className="io-cpu" /> CPU work</span>
      <span><i className="io-dma" /> DMA transfer</span>
      <span><i className="io-busy" /> Device busy</span>
      <span><i className="io-wait" /> Waiting</span>
      <span><i className="io-switch" /> CS - Context switch</span>
      <span>P - Poll</span><span>U - User task</span><span>IRQ - Interrupt</span><span>✓ - Complete</span>
    </div>
    <div className="io-track">
      <div className="io-axis"><span>Tick</span><b>Process</b><b>CPU</b><b>DMA</b>{frames[0].reads.map(r => <span key={r.id}>{r.id + 1} - {r.name}</span>)}</div>
      <div ref={viewport} className="os-scroll">
        <div className="io-ticks" style={{ minWidth: end * 2.8 + "rem" }}>
          {frames.slice(0, -1).map(f => {
            const label = `Tick ${f.time} - ${f.process}. ${f.detail}`;
            return <button key={f.time} title={label} aria-label={label} aria-current={index === f.time ? "step" : undefined}
              onClick={() => seek(f.time)}>
              <span>{f.time}</span>
              <span>{f.process}</span>
              {f.action === "Switch" ? <span className="io-switch">CS</span> :
                <span className={f.cpu !== null ? "io-cpu" : ""}>{f.cpu === null ? "U" : f.cpu + 1}</span>}
              <span className={f.dma !== null ? "io-dma" : ""}>{f.dma !== null && f.dma + 1}</span>
              {f.reads.map(r => {
                const cpu = f.cpu === r.id;
                const irq = cpu && (f.action === "IRQ" || f.action === "Handle");
                const waiting = r.state === "Ready" || r.state === "IRQ pending" || r.state === "DMA IRQ";
                return <span key={r.id} className={r.readyAt > f.time ? "io-busy" : cpu ? "io-cpu" : f.dma === r.id ? "io-dma" : waiting ? "io-wait" : ""}>
                  {cpu && r.state === "Done" ? "✓" : irq ? "IRQ" : cpu && f.action === "Poll" ? "P" : ""}
                </span>;
              })}
            </button>;
          })}
        </div>
      </div>
    </div>
    <label className="os-scrub">t = {index}<input type="range" min="0" max={end} value={index} aria-label="I/O timeline tick"
      style={{ background: `linear-gradient(to right,#111 ${index / end * 100}%,#ddd 0)` }}
      onChange={e => seek(Number(e.target.value))} /></label>
  </>;
}
