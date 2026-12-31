import { Activity, useState } from "react";
import { Solid } from "../../../kit/react/draw";
import { extrudeBlock } from "../../datapathArt";
import { StudyHeader } from "../../StudyHeader";
import { usePlayback } from "../Shared";
import { threshold, counterGoal, ioDelay, names, processes, quantum, simulate, type CoreCount, type Event, type Pid, type Snapshot } from "./model";
import { Problems } from "./Comparison";
import "./study.css";

const results = { 1: simulate(1), 4: simulate(4) };
const threadName = (event: Event | null) => event ? `${event.pid} ${names[event.tid]}` : "Idle";

function timelines({ coreCount, clock }: ReturnType<typeof simulate>) {
  const lanes = Array.from({ length: coreCount }, (_, core) => {
    const groups: { pid: Pid | undefined; length: number }[] = [];
    for (const f of clock) {
      const pid = f.cores[core]?.pid;
      const last = groups.at(-1);
      if (last && last.pid === pid) last.length++;
      else groups.push({ pid, length: 1 });
    }
    return groups;
  });
  const jumps = new Map<string, { index: number; core: number }>();
  clock.forEach((f, index) => {
    f.cores.forEach((e, core) => {
      if (!e) return;
      const prev = clock[index - 1]?.cores[core];
      const p = f.spaces[e.pid];
      const target = { index, core };
      if (prev && prev.pid !== e.pid && !jumps.has("Process switch")) jumps.set("Process switch", target);
      if (prev && prev.pid === e.pid && prev.tid !== e.tid && !jumps.has("Thread switch")) jumps.set("Thread switch", target);
      if (e.action === "lock" && p.threads[e.tid].state === "Mutex wait" && !jumps.has("Mutex wait")) jumps.set("Mutex wait", target);
      if (e.action === "join" && p.threads[e.child].state === "Joined" && !jumps.has("Join")) jumps.set("Join", target);
      if (e.action === "increment" && !jumps.has("Local") &&
        (coreCount === 1 || f.cores.filter(op => op?.action === "increment").length === 2)) {
        jumps.set("Local", target);
      }
      const label = { merge: "Global", write: "File I/O", wait: "Wait", signal: "Signal" };
      if (e.action === "merge" || e.action === "write" || e.action === "wait" || e.action === "signal") {
        const name = label[e.action];
        if (!jumps.has(name)) jumps.set(name, target);
      }
    });
  });
  jumps.set("Finish", { index: clock.length - 1, core: 0 });
  return { lanes, jumps };
}
const charts = { 1: timelines(results[1]), 4: timelines(results[4]) };
const memory = extrudeBlock([[1, 1], [299, 1], [299, 101], [1, 101]]);

function AddressSpace({ frame, pid }: { frame: Snapshot; pid: Pid }) {
  const { threads } = frame.spaces[pid];
  const width = 218 / threads.length;
  const released = threads[0].state === "Exited";
  const data = pid === "P1" ? `global = ${frame.counter}` : pid === "P2" ? "file descriptor" : "Two CVs";
  const heap = pid === "P1" ? "Worker arguments" : pid === "P2" ? "Write buffers" : `Slot = ${frame.buffer || "empty"}`;
  return <svg viewBox="0 0 300 106" className="cc-map" role="img"
    aria-label={released ? `${pid} address space released` : `${pid} shared code, ${data}, mutex and heap. ${heap}. Separate stacks for ${threads.flatMap((t, i) => t.state === "New" || t.state === "Joined" ? [] : [names[i]]).join(", ")}.`}>
    <Solid paths={memory} tone="mid" crease="lo" />
    {released ? <text x="150" y="55" textAnchor="middle">Address space released</text> : <>
      <path d="M1 22H299 M1 44H299 M1 66H299 M1 78H299 M81 1V66 M81 78V101" />
      <text x="9" y="16">Code</text><text x="90" y="16">Main + worker routines</text>
      <text x="9" y="37">Globals</text><text x="90" y="37">{data}, mutex</text>
      <text x="9" y="59">Heap ↓</text><text x="90" y="59">{heap}</text>
      <text x="9" y="94">Stacks ↑</text>
      {threads.map(({ state, local }, i) => {
        const active = frame.cores.some(e => e?.pid === pid && e.tid === i);
        const empty = state === "New" || state === "Joined";
        return <g transform={`translate(${81 + i * width} 78)`} key={i}>
          <rect width={width} height="23" fill={active ? "#111" : empty ? "white" : "#e5e5e5"} />
          <text x={width / 2} y="16" textAnchor="middle" fill={active ? "white" : "#111"}>{empty ? "—" : pid === "P1" && i > 0 ? `${names[i]} = ${local}` : names[i]}</text>
        </g>;
      })}
    </>}
  </svg>;
}

export default function Study() {
  const [problems, showProblems] = useState(false);
  return <div className="os-study cc">
    <StudyHeader current="concurrency" />
    <main>
      <header className="os-intro">
        <p className="eyebrow"><span />STUDY 11 / OPERATING SYSTEMS</p>
        <h1>Concurrency</h1>
      </header>
      <nav className="os-tabs" aria-label="Concurrency views">
        <button aria-pressed={!problems} onClick={() => showProblems(false)}>Thread execution</button>
        <button aria-pressed={problems} onClick={() => showProblems(true)}>Concurrency problems</button>
      </nav>
      <Activity mode={problems ? "hidden" : "visible"}><Execution /></Activity>
      <Activity mode={problems ? "visible" : "hidden"}><Problems /></Activity>
    </main>
  </div>;
}

function Execution() {
  const [count, select] = useState<CoreCount>(4);
  return <>
      <div className="cc-summary">
        <section>
          <h2>Parameters</h2>
          <dl>
            <dt>CPU cores</dt><dd className="cc-choice">{([1, 4] as const).map(n =>
              <button key={n} aria-pressed={count === n} onClick={() => select(n)}>{n} {n === 1 ? "core" : "cores"}</button>)}</dd>
            <dt>Processes</dt><dd>3 processes, 11 threads</dd>
            <dt>Scheduling</dt><dd>Round Robin, {quantum} ticks per slice</dd>
            <dt>Synchronization</dt><dd>Mutexes and condition variables</dd>
          </dl>
        </section>
        <section>
          <h2>Workload</h2>
          <dl>
            <dt>P1 - Counter</dt><dd>Main + 2 workers, {counterGoal / 2} increments each</dd>
            <dt>P2 - File I/O</dt><dd>Main + 3 writers, {ioDelay} ticks per write</dd>
            <dt>P3 - Buffer</dt><dd>Main + 1 producer + 2 consumers, 1 slot</dd>
            <dt>Threshold S</dt><dd>{threshold} local increments per global update</dd>
          </dl>
        </section>
        <section>
          <h2>Full run comparison</h2>
          <table aria-label="Full run comparison">
            <thead><tr><th>CPU</th><th>Ticks</th><th>Core use</th><th>Ready</th><th>Blocked</th></tr></thead>
            <tbody>{Object.values(results).map(r => <tr key={r.coreCount} className={count === r.coreCount ? "current" : ""}>
              <th>{r.coreCount} {r.coreCount === 1 ? "core" : "cores"}</th><td>{r.clock.length}</td>
              <td>{+(r.utilization * 100).toFixed(1)}%</td><td>{r.ready}</td><td>{r.blocked}</td>
            </tr>)}</tbody>
          </table>
          <small>Ready and blocked times sum waiting ticks across threads.</small>
        </section>
      </div>
      <Playback key={count} count={count} />
  </>;
}

function Playback({ count }: { count: CoreCount }) {
  const { clock } = results[count];
  const { lanes, jumps } = charts[count];
  const { controls, index, seek } = usePlayback(clock.length - 1);
  const [focus, setFocus] = useState(0);
  const frame = clock[index];
  const core = frame.cores[focus] ? focus : Math.max(0, frame.cores.findIndex(Boolean));
  const selected = frame.cores[core];
  const prev = clock[index - 1]?.cores[core];
  const switched = prev && selected && threadName(prev) !== threadName(selected);
  const event = !prev ? "Dispatch" : prev.pid !== selected?.pid ? "Process switch" : switched ? "Thread switch" : "Same thread";
  const change = !selected ? "Waiting for work." : !prev ? `Load ${selected.pid}’s address space and ${names[selected.tid]}’s registers.`
    : prev.pid !== selected.pid ? `Switch to ${selected.pid}’s address space and load ${names[selected.tid]}’s registers.`
    : !switched ? "Continue with the same stack and address space."
    : prev.action === "exit" ? `${names[prev.tid]} exited. Resume ${names[selected.tid]} in the same address space.`
    : `Save ${names[prev.tid]}’s registers and switch stacks within ${selected.pid}.`;
  const cursor = { left: (index + 0.5) * 100 / clock.length + "%" };
  function inspect(tick: number, lane: number) {
    setFocus(lane);
    seek(tick);
  }
  return <>
    <div className="os-bar">
      {controls}
      <div className="os-jumps"><span>Jump to</span>
        {["Process switch", "Thread switch", "Mutex wait", "Local", "Global", "File I/O", "Wait", "Signal", "Join", "Finish"].map(name => {
          const target = jumps.get(name);
          return target && <button key={name} onClick={() => inspect(target.index, target.core)}
            aria-pressed={index === target.index && core === target.core}>{name}</button>;
        })}
      </div>
      <output>Tick {frame.tick} / {clock.length}</output>
    </div>
    <section className="cc-inspect" aria-label="Current event" aria-live="polite">
      <div><b>Core {core + 1} - {event}</b><strong>{switched && `${threadName(prev)} → `}{threadName(selected)}</strong><span>{change}</span></div>
      <div><b>{threadName(selected)}</b><strong>{selected?.call}</strong><span>{selected?.detail}</span></div>
    </section>
    <div className="cc-key">
      <span><i className="run" />On CPU</span><span><i className="ready" />Ready</span>
      <span><i className="blocked" />Blocked</span><span><i className="exited" />Awaiting join</span>
      <span>● Created</span><span>◆ Joined</span>
      <small>{frame.cores.filter(Boolean).length} of {count} cores busy</small>
    </div>
    <section className="cc-grid cc-axis" aria-label="CPU timeline">
      <h2>CPU timeline</h2>
      <div className="cc-scale">
        {clock.map(({tick}, i) => <span key={tick}>{(tick === 1 || tick % 10 === 0) && <small>{i+1}</small>}</span>)}
      </div>
      <h2 className="cc-address">Current operation</h2>
      {lanes.map((groups, lane) => {
        const e = frame.cores[lane];
        return <div className="cc-lane" key={lane}>
          <button className="cc-core" aria-pressed={core === lane} disabled={!e}
            onClick={() => inspect(index, lane)}>Core {lane + 1}<b>{threadName(e)}</b></button>
          <div className="cc-ticks">
            <div className="cc-intervals" aria-hidden="true">
              {groups.map(({pid, length}, i) => <b key={i} style={{ flex: length }} className={pid ? "busy" : ""}><span>{pid}</span></b>)}
            </div>
            {clock.map((f, i) => {
              const op = f.cores[lane];
              const label = `Tick ${f.tick} - Core ${lane + 1} - ${threadName(op)} ${op?.call ?? ""}`;
              return <button key={f.tick} onClick={() => inspect(i, lane)} aria-label={label} title={label}
                disabled={!op} tabIndex={-1} aria-current={index === i && lane === core ? "step" : undefined} />;
            })}
            <i className="cc-cursor" style={cursor} />
          </div>
          <span className="cc-op">{e?.call ?? "—"}</span>
        </div>;
      })}
      <small>Select a busy core</small>
      <input type="range" min="1" max={clock.length} value={frame.tick} aria-label="CPU tick"
        aria-valuetext={`Tick ${frame.tick}, Core ${core + 1}, ${threadName(selected)}, ${selected?.call}`}
        style={{ background: `linear-gradient(to right,#111 ${cursor.left},#ddd ${cursor.left})` }}
        onChange={e => seek(Number(e.target.value) - 1)} />
      <h2 className="cc-address">Virtual address spaces ↓</h2>
    </section>
    {processes.map(({ id, name, roles }) => {
      const { owner, threads, nextJoin } = frame.spaces[id];
      const active = frame.cores.some(e => e?.pid === id);
      const result = id === "P1" ? `Global = ${frame.counter} / ${counterGoal}` : id === "P2" ?
        `File = ${frame.file || "empty"}${frame.pending ? "  + " + frame.pending + " pending" : ""}` :
        `Slot = ${frame.buffer || "empty"}   /   Consumed = ${frame.consumed || "none"}`;
      return <section className={`cc-grid cc-flow${active ? " active" : ""}`} key={id} aria-label={`${id} ${name}`}>
        <h2><b>{id}</b> {name}</h2>
        <div className="cc-resource">
          <span>{result}</span>
          {id === "P1" && threads[0].state !== "Exited" && threads.slice(1).map((t, i) =>
            <span key={i}>T{i + 1} local = {t.state === "New" || t.state === "Joined" ? "—" : t.local}</span>
          )}
          <span>{threads[0].state === "Exited" ? "Finished" : owner === null ? "Mutex free" : `Mutex held by ${names[owner]}`}</span>
        </div>
        <div className="cc-threads">
          {threads.map(({ state }, i) => {
            const lane = frame.cores.findIndex(e => e?.pid === id && e.tid === i);
            const status = state === "Joining" ? `Join T${nextJoin}` : lane >= 0 && state === "Ready" ? `Core ${lane + 1}` : state;
            return <div key={i} className={lane >= 0 ? "selected" : ""}>
              <span>{i ? `T${i} ` : ""}{roles[i]}</span><span>{status}</span>
            </div>;
          })}
        </div>
        <div className="cc-chart" style={{ backgroundSize: 1000 / clock.length + "% 100%" }}>
          {clock.map((f, col) => {
            const main = f.cores.find(e => e?.pid === id && e.tid === 0);
            const fork = main?.action === "create";
            const join = main?.action === "join" && f.spaces[id].threads[main.child].state === "Joined";
            return <div key={col} aria-hidden="true" className={col === index ? "now" : ""}>
              {f.spaces[id].threads.map(({ state }, row) => {
                const lane = f.cores.findIndex(e => e?.pid === id && e.tid === row);
                const style = lane >= 0 ? "run" : state === "Ready" ? "ready" :
                  state === "Exited" && row ? "exited" : ["Exited", "New", "Joined"].includes(state) ? "" : "blocked";
                const label = lane >= 0 ? `Core ${lane+1} - ${f.cores[lane]?.call}` : state;
                return <span key={row} title={`Tick ${f.tick} - ${id} ${names[row]} - ${label}`}
                  onClick={() => inspect(col, lane < 0 ? core : lane)}><i className={style} /></span>;
              })}
              {main && (fork || join) && <i className={fork ? "fork" : "join"} style={{
                top: 50 / roles.length + "%", height: main.child * 100 / roles.length + "%"
              }} />}
            </div>;
          })}
          <i className="cc-cursor" style={cursor} />
        </div>
        <div className="cc-memory"><AddressSpace frame={frame} pid={id} /></div>
      </section>;
    })}
    <footer>Each busy core runs one event per tick. Black stacks mark those threads. The rows show states after the tick. CV means condition variable. Core use is busy core ticks divided by all available core ticks.</footer>
  </>;
}
