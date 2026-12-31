import { useMemo } from "react";
import { Solid } from "../../kit/react/draw";
import { extrudeBlock } from "../datapathArt";
import { Flowchart } from "../Flowchart";
import { execution, simulate, type Frame, type Phase, type Settings } from "./model";
import { Setting, Timeline, usePlayback, Workload, type Experiment } from "./Shared";
import "../alu/study.css";

function Unit({ x, y, width, title, value, active }: {
  x: number; y: number; width: number; title: string; value: string; active: boolean;
}) {
  const shape = useMemo(() => extrudeBlock([[0, 0], [width, 0], [width, 68], [0, 68]]), [width]);
  return <g transform={`translate(${x} ${y})`} className={active ? "os-active" : "alu-muted"}>
    <Solid paths={shape} tone="mid" crease="lo" />
    <text x={width / 2} y="29" fontWeight="600">{title}</text>
    <text x={width / 2} y="51">{value}</text>
  </g>;
}

function Machine({ frame, quantum }: { frame: Frame; quantum: number }) {
  const { tick, phase, owner } = frame;
  const pid = owner?.id ?? "—";
  const device = tick.processes.filter(p => p.state === "Blocked").map(p => p.id);
  const trap = ["timer", "fault", "syscall", "exit", "wake"].includes(phase);
  const cpu = phase === "user" ? pid + " - User mode" : phase === "idle" || phase === "done" ? "Idle" : "Kernel mode";
  const lines: [string, Phase[], string, number, number][] = [
    ["M178 90H296", ["timer"], "Interrupt", 237, 80],
    ["M494 90H646", ["syscall"], "Start I/O", 570, 80],
    ["M316 132V182H106V256", ["timer", "fault", "syscall", "exit", "wake"], "Trap entry", 210, 173],
    ["M646 118H494", ["wake"], "I/O complete", 570, 112],
    ["M185 290H227", ["save"], "", 0, 0],
    ["M385 290H427", ["dispatch"], "", 0, 0],
    ["M585 290H627", ["restore"], "", 0, 0],
    ["M752 256V159H478V132", ["restore"], "Return from trap", 604, 150],
  ];
  return <Flowchart viewBox="0 0 820 358" className="alu-circuit os-machine" role="img" aria-label={`One CPU, ${cpu}. ${frame.title}. ${frame.detail}`}>
    <defs>{["on", "off"].map(state => <marker key={state} id={`os-${state}`} markerWidth="8" markerHeight="8" refX="8" refY="4" orient="auto">
      <path d="M0 0L8 4L0 8Z" fill={state === "on" ? "#111" : "#bcbcbc"} />
    </marker>)}</defs>
    <text x="20" y="31" textAnchor="start" className="alu-caption">HARDWARE</text>
    <rect x="7" y="231" width="806" height="118" className="alu-boundary" />
    <rect x="314" y="219" width="192" height="23" fill="white" />
    <text x="410" y="236" className="alu-caption">OPERATING SYSTEM</text>
    {lines.map(([d, phases, label, x, y]) => {
      const active = phases.includes(phase);
      return <g key={d}>
        <path className={active ? "alu-wire" : "alu-wire alu-muted"} d={d} markerEnd={`url(#os-${active ? "on" : "off"})`} />
        {label && <text x={x} y={y} className={active ? "" : "alu-muted"}>{label}</text>}
      </g>;
    })}
    <Unit x={20} y={61} width={158} title="Timer" active={phase === "timer" || phase === "user"}
      value={phase === "timer" ? "Expired" : tick.running ? `${quantum - tick.running.slice} ticks left` : "—"} />
    <Unit x={296} y={61} width={198} title="Physical CPU" value={cpu} active={cpu !== "Idle"} />
    <Unit x={646} y={61} width={154} title="I/O device" active={phase === "wake" || phase === "syscall" || !!device.length}
      value={phase === "wake" ? "Interrupt" : device.join(" ") || "Idle"} />
    <Unit x={27} y={256} width={158} title="Trap handler" active={trap} value={trap ? phase === "wake" ? "Device" : phase === "timer" ? "Timer" : phase === "fault" ? "Fault" : "System call" : "—"} />
    <Unit x={227} y={256} width={158} title="Save context" active={phase === "save"} value={phase === "save" ? pid : "—"} />
    <Unit x={427} y={256} width={158} title="Scheduler" active={phase === "dispatch"} value={phase === "dispatch" ? "Pick " + pid : "Round Robin"} />
    <Unit x={627} y={256} width={158} title="Restore" active={phase === "restore"} value={phase === "restore" ? pid : "—"} />
  </Flowchart>;
}

export default function VirtualStudy({ settings, update }: Experiment) {
  const ticks = useMemo(() => simulate(settings, "Round Robin").ticks, [settings]);
  const frames = useMemo(() => execution(ticks), [ticks]);
  const { index, controls, seek, pause } = usePlayback(frames.length - 1, settings);
  const frame = frames[index];
  const { tick, phase, saved, live, owner } = frame;
  function apply(patch: Partial<Settings>) { seek(0); update(patch); }
  const shortcuts = [
    ["fault", "Restricted write"], ["timer", "Timer interrupt"], ["save", "Save context"],
    ["syscall", "I/O request"], ["wake", "I/O completion"], ["exit", "Exit"],
  ] as const;
  return <>
    <p className="os-description">Limited direct execution lets user code run on the CPU. A timer interrupt returns control to the operating system even if the process never yields.</p>
    <div className="os-bar">
      {controls}
      <Setting label="Timer interval" value={settings.quantum} max={10} change={quantum => apply({ quantum })} />
      <Workload settings={settings} pause={pause} apply={apply} />
      <output>t = {tick.time} - Step {index + 1} / {frames.length}</output>
    </div>
    <div className="os-cpu-layout">
      <section>
        <div className="os-scroll"><Machine frame={frame} quantum={settings.quantum} /></div>
        <div className="os-event" role="status"><b>{frame.title}</b><p>{frame.detail}</p></div>
      </section>
      <section className="os-records">
        <h2>Process list <small>Saved user context</small></h2>
        <div className="os-scroll"><table>
          <thead><tr>{["PID", "State", "CPU used", "PC", "SP", "a0", "t0"].map(col => <th key={col}>{col}</th>)}</tr></thead>
          <tbody>{tick.processes.map((p, i) => <tr key={p.id} className={owner?.id === p.id ? "current" : ""}>
            <th>{p.id}</th><td>{p.state}</td><td>{p.used} / {p.cpu}</td>
            {Object.values(saved[i]).map((v, j) => <td key={j}>{p.state === "New" ? "—" : v}</td>)}
          </tr>)}</tbody>
          <tfoot><tr><th colSpan={3}>{phase === "user" ? "Live" : "User registers"} - {live ? owner?.id : "—"}</th>
            {[live?.pc, live?.sp, live?.a0, live?.t0].map((v, j) => <td key={j}>{v ?? "—"}</td>)}</tr></tfoot>
        </table></div>
        <p>PC points to the next instruction. SP points to the stack. a0 and t0 hold example working values.</p>
        <div className="os-line"><b>Ready</b> {tick.ready.map(p => p.id).join(" → ") || "—"}
          <b>Blocked</b> {tick.processes.filter(p => p.state === "Blocked").map(p => p.id + " until " + p.wake).join(", ") || "—"}</div>
        <h2>Jump to an event</h2>
        <div className="os-jumps">{shortcuts.map(([key, name]) => {
          const target = frames.findIndex(f => f.phase === key);
          return <button key={key} disabled={target < 0} onClick={() => seek(target)} aria-pressed={phase === key}>{name}</button>;
        })}</div>
      </section>
      <aside className="os-cpu-notes">
        <section>
          <h2>Time sharing</h2>
          <p>One tick models one user instruction. Step through the kernel actions at a tick boundary to see how a context switch works. Their time cost is omitted.</p>
        </section>
        <section>
          <h2>Process states</h2>
          <p>New processes become ready on arrival. Running processes can block for I/O, return to the ready queue or terminate.</p>
          <a href="#scheduling">Explore scheduling →</a>
        </section>
      </aside>
    </div>
    <Timeline ticks={ticks} time={tick.time} jump={t => seek(frames.findIndex(f => f.tick.time === t))} />
  </>;
}
