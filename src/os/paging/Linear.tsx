import { useEffect, useRef, useState } from "react";
import { Solid } from "../../../kit/react/draw";
import { extrudeBlock } from "../../datapathArt";
import { Flowchart } from "../../Flowchart";
import { usePlayback } from "../Shared";
import { Processes, rowY } from "./Processes";
import { Formats } from "./Fields";
import { base, hex, initialMemory, pids, translate, type Access, type Query, type Stage, type Translation } from "./model";

const names: Partial<Record<Stage, string>> = {
  issue: "Load PTBR", split: "Split address", leaf: "Read PTE",
  check: "Permissions", join: "Form address", data: "Access memory", fault: "Page fault",
};
const validAddress = (value: string) => /^(0x[0-9a-f]+|\d+)$/i.test(value) && Number(value) < 65536;
const initial: Query = { pid: 1, va: 0x1434, access: "Read" };
const address = (value: number) => hex(value, 4);
const cpu = extrudeBlock([[200, 58], [482, 58], [482, 351], [200, 351]]);
const table = extrudeBlock([[0, -30], [372, -30], [372, 30], [0, 30]]);
const frameHeight = 9;
const stripTop = 44;
const stripBottom = stripTop + 64 * frameHeight;
const frameY = (pfn: number) => stripTop + (pfn + 0.5) * frameHeight;

function MemoryMap({ trace, index, switchTo }: {
  trace: Translation; index: number; switchTo: (pid: number, page?: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [stacked, setStacked] = useState(false);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setStacked(entry.contentRect.width < 790));
    if (box.current) observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  const { query, ptbr, vpn, offset, pteAddress, mapping, frames } = trace;
  const { memory, stage, pa, reads } = frames[index];
  // Frame occupancy is shared across all processes, even when the PTBR changes.
  const owners = Array.from({ length: 64 }, (): string[] => []);
  memory.tables.forEach((entries, i) => {
    for (const [page, entry] of entries) owners[entry.pfn].push(`P${i + 1} VPN ${page}`);
  });
  const target = pa === null ? undefined : mapping?.pfn;
  const selected = query.pid - 1;
  const y = rowY(selected);
  const read = reads > 0;
  const right = stacked ? "translate(-534 370)" : undefined;
  return <div ref={box} className="os-scroll">
    <Flowchart viewBox={`0 0 ${stacked ? 760 : 1290} ${stripBottom + 46 + (stacked ? 370 : 0)}`} className="alu-circuit linear-diagram"
      role="group" aria-label="Four processes, one CPU and shared physical memory">
      <defs>
        <marker id="linear-on" markerWidth="9" markerHeight="8" refX="9" refY="4" orient="auto" markerUnits="userSpaceOnUse">
          <path d="M0 0L9 4L0 8Z" fill="#111" />
        </marker>
        <pattern id="table-storage" width="6" height="6" patternUnits="userSpaceOnUse">
          <path d="M-1 1L1 -1M0 6L6 0M5 7L7 5" stroke="#111" strokeWidth="1.5" />
        </pattern>
      </defs>
      <g transform={stacked ? "translate(120 0)" : undefined}>
        <Processes active={query.pid} mode="linear" switchTo={switchTo} />
        <text x="341" y="32" fontWeight="600">CPU - P{query.pid}</text>
        <Solid paths={cpu} tone="mid" crease="lo" />
        <text x="341" y="85">Page table base register</text>
        <rect x="219" y="98" width="244" height="35" fill="#111" />
        <text x="341" y="121" fill="#fff" fontWeight="600">PTBR = {address(ptbr)}</text>
        <rect className="pt-address" x="211" y="144" width="260" height="98" />
        <text x="341" y="167">Virtual address - {address(query.va)}</text>
        <g fill={index ? "#111" : "#888"}>
          <path d="M211 182H471M320 182V242" stroke="#aaa" />
          <text x="269" y="205">VPN {vpn}</text>
          <text x="392" y="205">Offset {offset}</text>
          <text x="269" y="227" fontWeight="600">{vpn.toString(2).padStart(6,"0")}</text>
          <text x="392" y="227" fontWeight="600">{offset.toString(2).padStart(10,"0")}</text>
        </g>
        <text x="341" y="282">{stage === "check" ? query.access + (frames[index + 1].stage === "fault" ? " denied" : " allowed") : "PTE address"}</text>
        <text x="341" y="311" fontWeight="600">{read ? address(ptbr) + " + " + vpn + " × 4 = " + address(pteAddress) : "PTBR + VPN × 4"}</text>
      </g>
      <g transform={right}>
        <rect x="539" y="25" width="418" height="345" className="alu-boundary" />
        <rect x="617" y="12" width="262" height="26" fill="white" />
        <text x="748" y="30" fontWeight="600">Page tables - 4 × 256 B</text>
        {read && <path className="alu-wire" d={stacked ? `M1136 -60H1270V-8H548V${y}H562` : `M482 311H512V${y}H562`} markerEnd="url(#linear-on)" />}
        {pids.map((pid,i) => {
          const entry = memory.tables[i].get(vpn);
          const on = i === selected;
          return <g key={pid} transform={`translate(562 ${rowY(i)})`} className={on && read ? "os-active" : "pt-idle"}>
            <Solid paths={table} tone="mid" crease="lo" />
            <text x="13" y="-7" textAnchor="start" fontWeight="600">P{pid} - {address(base("linear", pid))}</text>
            <text x="358" y="-7" textAnchor="end" fontWeight={on && stage === "check" ? 700 : 400}>
              {on && !read ? "PTE [" + vpn + "]" : `[${vpn}] - ${entry ? "F" + entry.pfn + " - " + entry.rights + (entry.user ? "" : " - OS") : "Unmapped"}`}
            </text>
            <g className="linear-strip" role="slider" tabIndex={0} aria-label={`P${pid} virtual page`}
              aria-valuenow={vpn} aria-valuemin={0} aria-valuemax={63}
              onKeyDown={event => {
                const keys: Record<string, number> = { ArrowLeft: vpn-1, ArrowDown: vpn-1, ArrowRight: vpn+1, ArrowUp: vpn+1, Home: 0, End: 63 };
                const target = keys[event.key];
                if (typeof target !== "number") return;
                event.preventDefault();
                switchTo(pid, Math.max(0, Math.min(63, target)));
              }}>
              {Array.from({length:64}, (_, v) => {
                const cell = memory.tables[i].get(v);
                return <g key={v} transform={`translate(${13+v*5.42} 0)`} onClick={() => switchTo(pid, v)}>
                  <title>{`VPN ${v} - ${cell ? "Frame " + cell.pfn : "Unmapped"}`}</title>
                  <rect width="5.42" height="27" fill="transparent" />
                  <rect y={on && v === vpn ? 2 : 6} width="4.42" height={on && v === vpn ? 21 : 13}
                    fill={on && v === vpn ? "#111" : cell ? "#888" : "#eee"} />
                </g>;
              })}
            </g>
          </g>;
        })}
        <rect x="985" y="25" width="300" height={stripBottom + 13} className="alu-boundary" />
        <rect x="1010" y="12" width="250" height="26" fill="white" />
        <text x="1135" y="30" fontWeight="600">Physical memory - 64 KiB</text>
        {owners.map((pages, pfn) => (
          <g key={pfn} transform={`translate(1110 ${frameY(pfn)})`}>
            <title>{`Frame ${pfn} - ${pfn === 0 ? "Table storage" : pages.join(", ") || "Unmapped"}`}</title>
            <rect y={-frameHeight / 2} width="112" height={frameHeight} stroke="#aaa" strokeWidth=".5"
              fill={pfn === 0 ? "url(#table-storage)" : target === pfn ? "#111" : pages.length ? "#888" : "#eee"} />
            {pfn % 8 === 0 && <>
              <path d="M112 0h9" stroke="#777" />
              <text x="128" y="5" textAnchor="start">{pfn}</text>
            </>}
          </g>
        ))}
        {target !== undefined && pa !== null && <>
          <path className="alu-wire" d={`M934 ${y}H971V${frameY(target)}H1110`} markerEnd="url(#linear-on)" />
          <text x="1045" y={frameY(target) + (target < 4 ? 19 : -7)} fontWeight="600">Frame {target}</text>
          <rect className="pt-address" x="1005" y={stripBottom + 6} width="260" height="28" />
          <text x="1135" y={stripBottom + 25}>{address(target * 1024)} + {offset} = {address(pa)}</text>
        </>}
      </g>
    </Flowchart>
  </div>;
}

export function Linear({ visible }: { visible: boolean }) {
  const [trace, setTrace] = useState(() => translate("linear", initialMemory("linear"), initial));
  const [input, setInput] = useState(address(initial.va));
  const [previous, setPrevious] = useState<number | null>(null);
  const { query, vpn, offset, mapping, frames } = trace;
  const { index, seek, start, pause, playing, resume } = usePlayback(frames.length - 1);
  const [overview, showAll] = useState(true);
  const step = overview ? frames.length - 1 : index;
  const f = frames[step];
  const valid = validAddress(input);
  const canResume = !overview && step < frames.length - 1;
  const next = query.pid % 4 + 1;
  function request(q: Query, memory = f.memory) {
    setPrevious(q.pid === query.pid ? null : query.pid);
    setTrace(translate("linear", memory, q));
    setInput(address(q.va));
    showAll(true);
    seek(0);
  }
  function switchTo(pid: number, page = vpn) {
    request({...query, pid, va: page * 1024 + offset});
  }
  return <div className="linear" hidden={!visible}>
    <div className="pt-summary">
      <section>
        <h2>Parameters</h2>
        <dl>
          <dt>Page size</dt><dd>1 KiB</dd>
          <dt>Virtual address space</dt><dd>16 bits → 2¹⁶ B = 64 KiB</dd>
          <dt>PTE size</dt><dd>4 bytes</dd>
          <dt>Processes</dt><dd>4</dd>
        </dl>
      </section>
      <section>
        <h2>Page table size</h2>
        <dl>
          <dt>Address space</dt><dd>2¹⁶ bytes = 64 KiB</dd>
          <dt>Pages per process</dt><dd>64 KiB ÷ 1 KiB = 64</dd>
          <dt>One table</dt><dd>64 × 4 B = <b>256 B</b></dd>
          <dt>Four tables</dt><dd>4 × 256 B = <b>1 KiB</b></dd>
        </dl>
      </section>
      <section>
        <h2>Physical memory</h2>
        <dl>
          <dt>RAM size</dt><dd>64 KiB</dd>
          <dt>Physical address width</dt><dd>16 bits</dd>
          <dt>Page frame size</dt><dd>1 KiB</dd>
          <dt>Total page frames</dt><dd>64 KiB ÷ 1 KiB = <b>64</b></dd>
        </dl>
      </section>
    </div>
    <div className="linear-grid">
      <section aria-label="Process flow">
        <div className="os-bar">
          <button className="primary" onClick={() => switchTo(next)}>Context switch → P{next}</button>
          <form className="os-line" onSubmit={e => {
            e.preventDefault();
            if (!valid) return;
            if (playing) { pause(); return; }
            setPrevious(null);
            showAll(false);
            if (canResume) resume();
            else start();
          }}>
            <label>Virtual address <input type="text" value={input} aria-invalid={!valid} onChange={e => {
              const value = e.target.value.trim();
              if (validAddress(value)) request({...query, va:Number(value)});
              else pause();
              setInput(value);
            }} /></label>
            <select aria-label="User access type" value={query.access} onChange={e => request({...query, access: e.target.value as Access})}>
              {["Read", "Write", "Execute"].map(a => <option key={a}>{a}</option>)}
            </select>
            <button disabled={!valid}>{playing ? "Ⅱ Pause" : canResume ? "▶ Resume" : "▶ Translate"}</button>
          </form>
          <button className="os-link" onClick={() => {request(initial, initialMemory("linear")); setPrevious(null);}}>Reset</button>
          <output aria-live="polite">
            {previous && <span>PTBR {address(base("linear", previous))} → {address(trace.ptbr)}</span>}
            <b>{f.pa === null ? f.title : "Physical address " + address(f.pa)}</b>
          </output>
        </div>
        {!valid && <p role="alert">Use 0–65535 or 0x0000–0xFFFF. Showing {address(query.va)}.</p>}
        <MemoryMap trace={trace} index={step} switchTo={switchTo} />
        <div className="linear-footer">
          <div className="pt-steps">
            {frames.map((s, i) => <button key={s.stage} aria-pressed={!overview && i === step}
              onClick={() => {setPrevious(null); showAll(false); seek(i);}}>
              {i+1} {names[s.stage] ?? s.title}
            </button>)}
          </div>
          <small><i/>Selected <i/>Mapped <i/>Unmapped <i/>Table storage</small>
        </div>
      </section>
      <Formats mapping={mapping} />
    </div>
  </div>;
}
