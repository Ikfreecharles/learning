import { useEffect, useRef, useState } from "react";
import { Solid } from "../../../kit/react/draw";
import { extrudeBlock } from "../../datapathArt";
import { Flowchart } from "../../Flowchart";
import { usePlayback } from "../Shared";
import { examples, replay, type Problem, type ProblemFrame } from "./problems";
import "./comparison.css";

const shape = extrudeBlock([[0, 0], [144, 0], [144, 62], [0, 62]]);
const threads = ["T1", "T2"] as const;
const locks = ["A", "B"] as const;

function LegendArrow({ dashed = false }: { dashed?: boolean }) {
  return <svg viewBox="0 0 20 13" role="img"
    aria-label={dashed ? "Dashed arrow" : "Solid arrow"}>
    <path className="cp-wires" d="M0 6.5H13" strokeDasharray={dashed ? "3 2" : undefined} />
    <path d="M13 3L20 6.5L13 10Z" />
  </svg>;
}

function Unit({ x, y, title, value, active = false }: {
  x: number; y: number; title: string; value: string; active?: boolean;
}) {
  return <g transform={`translate(${x} ${y})`} className={active ? "cp-active" : ""}>
    <Solid paths={shape} tone="mid" crease="lo" />
    <text x="72" y="24">{title}</text><text x="72" y="46" fontWeight="600">{value}</text>
  </g>;
}

function Diagram({ f, problem, fixed }: { f: ProblemFrame; problem: Problem; fixed: boolean }) {
  const arrow = fixed ? "cp-fix" : "cp-bug";
  const deadlock = problem === "deadlock";
  const counter = problem === "atomicity";
  const condition = problem === "order" && fixed;
  const side = f.thread === "T1" ? 0 : 1;
  const read = f.op === "load" || f.op === "use";
  const write = f.op === "store" || f.op === "init";
  return <Flowchart viewBox="0 0 620 216" className="cp-diagram" role="img"
    aria-label={`${f.thread} - ${f.detail} ${locks.map(l => f.owners[l] ? `Mutex ${l} held by ${f.owners[l]}.` : "").join(" ")}`}>
    <defs><marker id={arrow} markerWidth="8" markerHeight="8" refX="8" refY="4" orient="auto">
      <path d="M0 0L8 4L0 8Z" /></marker></defs>
    <g className="cp-wires" markerEnd={`url(#${arrow})`}>
      {deadlock ? <>
        {locks.map((lock, i) => {
          const owner = f.owners[lock];
          if (!owner) return null;
          const y = 41 + i * 129;
          return <path key={lock} d={`M468 ${y} L152 ${owner === "T1" ? 41 : 170}`} />;
        })}
        {threads.map((thread, i) => {
          const lock = f.waiting[thread];
          if (!lock) return null;
          return <path key={thread} strokeDasharray="5 4" d={`M152 ${57 + i * 129} L468 ${lock === "A" ? 57 : 186}`} />;
        })}
      </> : <>
        {(read || write) && <path d={read ? (side ? "M382 54H468" : "M238 54H152") : (side ? "M468 54H382" : "M152 54H238")} />}
        {condition && f.waiting.T2 === "CV" && <path strokeDasharray="5 4" d="M540 87V135" />}
        {condition && f.op === "signal" && <path d="M540 135V87" />}
        {threads.map((thread, i) => {
          const held = f.owners.A === thread;
          if (!held && f.waiting[thread] !== "A") return null;
          if (condition && thread === "T2") return <path key={thread} strokeDasharray={held ? undefined : "5 4"}
            d={held ? "M382 166H425V105H488V87" : "M488 87V105H425V166H382"} />;
          const x = i ? 540 : 80;
          const edge = i ? 382 : 238;
          return <path key={thread} strokeDasharray={held ? undefined : "5 4"}
            d={held ? `M${edge} 166H${x}V87` : `M${x} 87V166H${edge}`} />;
        })}
      </>}
    </g>
    {deadlock ? <>
      {threads.map((thread, i) => <Unit key={thread} x={8} y={10+129*i} title={thread}
        active={f.thread === thread} value={f.waiting[thread] ? `Needs ${f.waiting[thread]}` : "Runnable"} />)}
      {locks.map((l,i) => <Unit key={l} x={468} y={10+129*i} title={"Mutex " + l}
        value={f.owners[l] ? "Held by " + f.owners[l] : "Free"} />)}
      {f.failure && <text x="310" y="99" className="cp-cycle">Circular wait</text>}
    </> : <>
      {threads.map((thread,i) => {
        const waiting = f.waiting[thread];
        const value = waiting === "CV" ? "Wait on CV" : waiting ? f.owners.A ? "Wait on lock" : "Ready to lock"
          : counter ? `Local = ${f.local[thread] ?? "—"}` : !i ? f.ready ? "Initialized" : "Producer"
          : f.used ? `Read ${f.local.T2 ?? "empty"}` : "Consumer";
        return <Unit key={thread} x={8+i*460} y={22} title={thread} value={value} active={f.thread === thread} />;
      })}
      <Unit x={238} y={22} title={counter ? "Shared count" : "Shared value"}
        value={counter ? String(f.counter) : f.ready ? "42" : "Empty"} />
      <Unit x={238} y={135} title="Mutex"
        value={counter && !fixed ? "Unused" : f.owners.A ? "Held by " + f.owners.A : "Free"} />
      {condition && <Unit x={468} y={135} title="Condition"
        value={f.waiting.T2 === "CV" ? "T2 asleep" : f.op === "signal" ? "Wake T2" : "No waiters"} />}
      {!counter && <text x="310" y="114">ready = {String(f.ready)}</text>}
      {(read || write) && <text x={side ? 425 : 195} y="44">{read ? "Read" : "Write"}</text>}
    </>}
  </Flowchart>;
}

export function Problems() {
  const [problem, select] = useState<Problem>("atomicity");
  return <div className="cp">
    <nav className="cp-options" aria-label="Concurrency problem">
      {(["atomicity", "order", "deadlock"] as const).map(id =>
        <button key={id} aria-pressed={id === problem} onClick={() => select(id)}>{examples[id].name}</button>)}
    </nav>
    <Comparison key={problem} problem={problem} />
  </div>;
}

function Comparison({ problem }: { problem: Problem }) {
  const [runs] = useState(() => [replay(problem, false), replay(problem, true)]);
  const failure = runs[0].findIndex(f => f.failure);
  const last = Math.max(...runs.map(r => r.length)) - 1;
  const { controls, index, seek } = usePlayback(last);
  const example = examples[problem];
  const sides = useRef<HTMLDivElement>(null);
  useEffect(() => {
    sides.current?.querySelectorAll<HTMLDivElement>(".cp-track").forEach(track => {
      if (track.scrollWidth <= track.clientWidth) return;
      const step = track.querySelector("button[aria-current]")!.getBoundingClientRect();
      const left = track.firstElementChild!.getBoundingClientRect().right;
      const right = track.getBoundingClientRect().right;
      if (step.left < left) track.scrollLeft += step.left - left;
      if (step.right > right) track.scrollLeft += step.right - right;
    });
  }, [index]);
  return <>
    <div className="cp-goal"><b>1 core - 2 threads</b><span>{example.goal}</span></div>
    <div className="os-bar">
      {controls}
      <button onClick={() => seek(failure)}>Jump to failure</button>
      <button onClick={() => seek(last)}>Finish →</button>
      <output>Step {index+1} / {last+1}</output>
    </div>
    <div className="cp-sides" ref={sides}>
      {runs.map((run, i) => {
        const fixed = i === 1;
        const f = run[Math.min(index, run.length - 1)];
        const ended = index >= run.length;
        const name = fixed ? "Fix" : "Bug";
        const result = problem === "atomicity" ? `Counter = ${f.counter}` :
          problem === "order" ? `T2 read = ${f.used ? f.local.T2 ?? "empty" : "—"}` :
          `Locks held = ${Object.values(f.owners).filter(Boolean).length}`;
        return <section key={name} aria-label={name}>
          <h2><b>{name}</b>{fixed ? example.fix : example.bug}</h2>
          <div className="cp-track">
            <div className="cp-row-labels"><small>Step</small><span>T1</span><span>T2</span></div>
            {Array.from({ length: last+1 }, (_, step) => {
              const event = run[step];
              const failed = !fixed && step === failure;
              const title = event ? `${event.thread} - ${event.call}` : run[run.length - 1].failure;
              return <button key={step} onClick={() => seek(step)} className={failed ? "cp-failure" : ""}
                aria-current={index === step ? "step" : undefined} title={title} aria-label={`${name} step ${step+1} - ${title}`}>
                <small>{step+1}{failed ? "!" : ""}</small>
                {threads.map(t => {
                  const active = event?.thread === t;
                  const blocked = (event ?? run[run.length - 1]).blocked.includes(t);
                  return <span key={t} className={active ? "cp-event" : blocked ? "cp-blocked" : ""}>{active ? event.label : ""}</span>;
                })}
              </button>;
            })}
          </div>
          <Diagram f={f} problem={problem} fixed={fixed} />
          <div className="cp-state" aria-live="polite">
            <b>{ended ? `Failure at step ${failure + 1}` : `${f.thread} - ${f.call}`}</b>
            <p>{ended ? run[failure].detail : f.detail}</p>
          </div>
          <div className="cp-result">
            <strong>{f.failure || (index === last ? "Completed" : "In progress")}</strong><span>{result}</span>
          </div>
        </section>;
      })}
    </div>
    <div className="cp-legend">
      <span><i />Executing</span><span><i className="cp-blocked" />Blocked</span>
      <span>! Failure step</span>
      <span><LegendArrow />{problem === "deadlock" ? "Lock to owner" : "Data transfer or lock to owner"}{problem === "order" && " or wake-up"}</span>
      <span><LegendArrow dashed />Lock request{problem === "order" && " or condition wait"}</span>
    </div>
  </>;
}
