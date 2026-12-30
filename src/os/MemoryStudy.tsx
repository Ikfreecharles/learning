import { useState } from "react";

import { address, changeSpace, createSpace, gaps, placements, type MemoryAction, type Space } from "./memory";

export default function MemoryStudy() {
  const [selected, select] = useState(0);
  const [spaces, setSpaces] = useState(() => placements.map(createSpace));
  const [size, setSize] = useState(2);
  const { id, base, code } = placements[selected];
  const next = (selected + 1) % placements.length;
  const space = spaces[selected];
  const { arena, depth: stack } = space;
  const heap = arena.top - code;
  const holes = gaps(arena);
  const used = arena.blocks.reduce((sum, b) => sum + b.size, 0);
  function replace(next: Space) {
    setSpaces(spaces.map((s, i) => i === selected ? next : s));
  }
  function run(request: MemoryAction) {
    replace(changeSpace(space, request));
  }
  const regions = [
    { name: "Program code", start: 0, size: code, label: "Instructions" },
    { name: "Heap", start: code, size: heap, label: used + " KB allocated" },
    { name: "Free space", start: code + heap, size: 16 - code - heap - stack, label: "Available for growth" },
    { name: "Stack", start: 16 - stack, size: stack, label: "Function calls and local data" },
  ];
  return <>
    <p className="os-description">Each process sees its own memory starting at address zero. Select a process to locate its 16 KB in physical memory.</p>
    <div className="os-maps">
      <div className="os-bar">
        <button className="primary" onClick={() => select(next)}>Context switch → {placements[next].id}</button>
        <label>Size <select value={size} onChange={e => setSize(Number(e.target.value))}>
          {Array.from({ length: 14 }, (_, i) => <option key={i} value={i + 1}>{i + 1} KB</option>)}
        </select></label>
        <button onClick={() => run({ op: "malloc", size })}>malloc({size * 1024})</button>
        <button disabled={!space.selected} onClick={() => run({ op: "free", name: space.selected })}>free({space.selected})</button>
        <button onClick={() => run({ op: "call" })}>Call fn{stack}()</button>
        <button disabled={stack === 1} onClick={() => run({ op: "return" })}>Return</button>
        <button onClick={() => replace(createSpace(placements[selected]))}>Reset {id}</button>
      </div>
      <section className="os-processes">
        <h2>Processes</h2>
        <div>
          {placements.map((p, i) =>
            <button key={p.id} aria-pressed={i === selected} onClick={() => select(i)}>
              <b>{p.id}</b>
              <span>{i === selected ? "Running" : "Ready"}</span>
            </button>)}
        </div>
      </section>
      <section>
        <h2>{id} - Virtual space <small>16 KB</small></h2>
        <div className="os-map">
          {regions.map(({ name, start, size, label }, index) =>
            size > 0 && <div key={name} className={`os-region region-${index}`} style={{ top: start / 16 * 100 + "%", height: size / 16 * 100 + "%" }}>
              <span className="os-address">{start} KB</span>
              <strong>{name} - {size} KB</strong>{size >= 2 && <span>{label}</span>}
              {index === 2 && size >= 4 && <><span className="os-growth down">↓ Heap grows</span><span className="os-growth up">↑ Stack grows</span></>}
            </div>)}
          <span className="os-address end">16 KB</span>
        </div>
      </section>
      <svg className="os-zoom" viewBox="0 0 100 512" preserveAspectRatio="none" aria-hidden="true">
        <path d={`M0 0L100 ${base}v16L0 512`} fill="#f7f7f7" />
        <path d={`M0 0L100 ${base}M0 512L100 ${base+16}`} fill="none" stroke="#777" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
      </svg>
      <section>
        <h2>Physical memory <small>512 KB</small></h2>
        <div className="os-map os-physical">
          <div className="os-region region-0" style={{ height: "12.5%" }}>
            <span className="os-address">0 KB</span><strong>Operating system - 64 KB</strong>
          </div>
          {[64, ...placements.map(p => p.base + 16)].map((start, i) => {
            const size = (placements[i]?.base ?? 512) - start;
            return <div key={start} className="os-region region-2" style={{ top: start / 512 * 100 + "%", height: size / 512 * 100 + "%" }}>
              <span className="os-address">{start} KB</span>Free - {size} KB
            </div>;
          })}
          {placements.map((p, i) =>
            <button key={p.id} className="os-region" style={{ top: p.base / 512 * 100 + "%", height: "3.125%" }}
              onClick={() => select(i)} aria-pressed={selected === i} aria-label={`Select ${p.id} at ${p.base} KB`}>
              <span className="os-address">{p.base} KB</span>{p.id} - 16 KB
            </button>)}
          <span className="os-address end">512 KB</span>
        </div>
      </section>
      <section className="os-activity">
        <h2>Stack and heap <small>SP {address(16 - stack)}</small></h2>
        <div className="os-map">
          <div className="os-region region-0" style={{ height: code * 6.25 + "%" }}>Program code</div>
          {arena.blocks.map(b => <button key={b.name} className="os-region" aria-pressed={space.selected === b.name}
            style={{ top: b.start * 6.25 + "%", height: b.size * 6.25 + "%" }}
            onClick={() => replace({ ...space, selected: b.name })}>{b.name} - {address(b.start)} - {b.size} KB</button>)}
          {holes.map(b => <div key={b.start} className="os-region os-hole"
            style={{ top: b.start * 6.25 + "%", height: b.size * 6.25 + "%" }}>Reusable - {b.size} KB</div>)}
          {16 - stack > arena.top && <div className="os-region region-2" style={{ top: arena.top * 6.25 + "%", height: (16 - stack - arena.top) * 6.25 + "%" }}>
            {16 - stack - arena.top} KB available
          </div>}
          {Array.from({ length: stack }, (_, i) => <div key={i} className="os-region os-frame"
            style={{ bottom: i * 6.25 + "%", height: "6.25%" }}>
            {i === stack - 1 ? "SP → " : ""}{i === 0 ? "main" : "fn" + i}() - {address(15 - i)}
          </div>)}
        </div>
      </section>
      <aside className="os-memory-notes">
        <h2>{id} - Last operation</h2>
        <div className="os-event" role="status"><b>{space.statement}</b><p>{space.result}</p></div>
        <h2>{id} - Address mapping</h2>
        <output>
          <span>Virtual</span><b>0–16 KB</b>
          <span>Physical</span><b>{base}–{base + 16} KB</b>
        </output>
        <p>Each process has its own address 0. For {id}, that byte sits at {base} KB in physical memory.</p>
        <h2>Scale</h2>
        <p>Both 16 KB maps show {id} at 32× the scale of physical memory.</p>
        <p>Each stack frame uses 1 KB. The heap uses first fit in 1,024-byte units. Pointers stay accessible across calls.</p>
      </aside>
    </div>
  </>;
}
