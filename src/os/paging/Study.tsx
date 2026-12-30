import { useState } from "react";
import { usePlayback } from "../Shared";
import { Diagram, type MappingFocus } from "./Diagram";
import { Linear } from "./Linear";
import { Editor } from "./Fields";
import { Builder } from "./Builder";
import { base, edit, hex, initialMemory, leafBase, pageSize, pids, roots, tableBytes, translate,
  type Access, type Mapping, type Query, type Stage, type Translation } from "./model";
import "./study.css";

function Internals({ trace, follow, save }: {
  trace: Translation; follow: (pid: number, vpn: number, focus: MappingFocus) => void;
  save: (value: Mapping | null) => void;
}) {
  const { mode, query: {pid}, vpn, high, low, mapping, leaf, rootAddress, pteAddress } = trace;
  const { tables } = trace.frames[0].memory;
  const aliases = new Map<number, { pid: number; vpn: number }[]>();
  tables.forEach((entries, i) => {
    for (const [page, entry] of entries) {
      const owners = aliases.get(entry.pfn) ?? [];
      owners.push({ pid: i + 1, vpn: page });
      aliases.set(entry.pfn, owners);
    }
  });
  const table = tables[pid - 1];
  const installed = roots(table);
  const size = pageSize(mode);
  const pages = [...new Set([...table.keys(), vpn])].sort((a, b) => a - b);
  function selectTable(directory: number) {
    const sameIndex = directory * 1024 + low;
    const page = table.has(sameIndex) ? sameIndex : pages.find(v => Math.floor(v / 1024) === directory);
    follow(pid, page ?? sameIndex, "table");
  }
  return <aside className="pt-mappings" aria-label="Mappings and physical memory">
    <div className="pt-internals">
      <section>
        <h2>Mappings - P{pid}</h2>
        <div className="os-line pt-roots">
          {[...new Set([...installed, high])].sort((a,b) => a-b).map(r =>
            <button key={r} aria-pressed={r === high} onClick={() => selectTable(r)}>PDE [{r}]</button>)}
        </div>
        <p>{hex(rootAddress)} → {installed.has(high) ? "PFN " + leaf / size + " → table base " + hex(leaf) : "invalid PDE"}</p>
        <div className="pt-grid">
          {pages.filter(v => Math.floor(v / 1024) === high).map(v => {
            const m = table.get(v);
            return <button key={v} className={m ? "current" : ""} aria-pressed={v === vpn} onClick={() => follow(pid, v, "frame")}>
              VPN {v}<b>{m ? "→ " + m.pfn : "—"}</b>
            </button>;
          })}
        </div>
        <p>{installed.has(high) ? "PTE [" + low + "] at " + hex(pteAddress) + (mapping ? " → PFN " + mapping.pfn : " → invalid") : "Map this VPN to allocate a page of the page table."}</p>
      </section>
      <section>
        <h2>Physical memory</h2>
        {[...aliases].filter(([, owners]) => owners.length > 1).map(([pfn, owners]) =>
          <div className="os-line pt-shared" key={pfn}>
            <b>Shared PFN {pfn}</b>
            {owners.map(owner => <button key={owner.pid + "-" + owner.vpn}
              aria-pressed={pid === owner.pid && vpn === owner.vpn} onClick={() => follow(owner.pid, owner.vpn, "frame")}>
              P{owner.pid} VPN {owner.vpn}
            </button>)}
          </div>)}
        <div className="pt-ram">
          {tables.map((entries, i) => <button key={i} aria-pressed={pid === i + 1}
            onClick={() => follow(i + 1, entries.has(vpn) ? vpn : entries.keys().next().value ?? vpn, "directory")}>
            <span>{hex(base(mode, i + 1))}</span><b>P{i + 1} directory - 4 KiB</b>
          </button>)}
          {[...installed].sort((a,b) => a-b).map(r => <button key={"r" + r} aria-pressed={r === high} onClick={() => selectTable(r)}>
            <span>{hex(leafBase(pid, r))}</span><b>P{pid} table for PDE [{r}]</b>
          </button>)}
          {[...table.entries()].sort((a,b) => a[1].pfn - b[1].pfn).map(([v, m]) => <button key={"p" + v} aria-pressed={v === vpn}
            onClick={() => follow(pid, v, "frame")}>
            <span>{hex(m.pfn * size)}</span><b>Frame {m.pfn} - VPN {v}</b>
          </button>)}
        </div>
      </section>
      <Editor key={[pid, vpn, mapping?.pfn, mapping?.rights, mapping?.user].join("-")} trace={trace} save={save} />
    </div>
  </aside>;
}

const stepNames: Record<Stage, string> = {
  issue: "Process", split: "Split address", tlb: "TLB lookup", root: "Read PDE", leaf: "Read PTE",
  check: "Permissions", fill: "Fill TLB", retry: "Retry", join: "Form address", data: "Access memory", fault: "Page fault",
};

function TwoLevel({ visible }: { visible: boolean }) {
  const mode = "sv32";
  const initial: Query = { pid: 1, va: 0x00001034, access: "Read" };
  const [trace, setTrace] = useState(() => translate(mode, initialMemory(mode), initial));
  const [focus, setFocus] = useState<MappingFocus | null>(null);
  const { query, frames, vpn, offset } = trace;
  const { index, controls, seek, start, pause } = usePlayback(frames.length - 1);
  const f = frames[index];
  const [input, setInput] = useState(hex(initial.va));
  const valid = /^(0x[0-9a-f]+|\d+)$/i.test(input) && Number(input) < 2 ** 32;
  function request(next: Query, memory = f.memory, play = false, selection: MappingFocus | null = null) {
    setFocus(selection);
    setTrace(translate(mode, memory, next));
    setInput(hex(next.va));
    if (play) start();
    else seek(0);
  }
  const next = pids[query.pid % pids.length];
  function switchTo(pid: number) {
    request({...query, pid});
  }
  const { tables, hits, misses } = f.memory;
  const table = tables[query.pid - 1];
  const processKiB = tables.map(t => tableBytes(mode, t) / 1024);
  const totalKiB = processKiB.reduce((sum, size) => sum + size, 0);
  const linearMiB = (2 ** 32 / pageSize(mode)) * 4 / 2 ** 20;
  let explanation = f.detail;
  if (f.stage === "issue") explanation = "The TLB compares the ASID and VPN with all four rows. Select a cell to inspect its bits.";
  if (f.stage === "data") explanation = trace.hit
    ? "The matching TLB row supplied the frame and permissions. Both table reads were skipped."
    : "The retry used the new TLB entry. Translate again to skip both table reads.";
  return <div hidden={!visible}>
    <div className="pt-summary">
      <section>
        <h2>Parameters</h2>
        <dl>
          <dt>Page size</dt><dd>4 KiB</dd>
          <dt>Virtual address space</dt><dd>32 bits → 2³² B = 4 GiB</dd>
          <dt>PTE size</dt><dd>4 bytes</dd>
          <dt>Processes</dt><dd>{tables.length}</dd>
        </dl>
      </section>
      <section>
        <h2>Page table size</h2>
        <dl>
          <dt>Virtual pages</dt><dd>4 GiB ÷ 4 KiB = 1,048,576</dd>
          <dt>Entries per table page</dt><dd>4 KiB ÷ 4 B = 1,024</dd>
          <dt>Linear per process</dt><dd>1,048,576 × 4 B = <b>{linearMiB} MiB</b></dd>
        </dl>
      </section>
      <section>
        <h2>Allocated page tables</h2>
        <dl>
          <dt>P{query.pid} directory</dt><dd>1 × 4 KiB</dd>
          <dt>P{query.pid} table pages</dt><dd>{roots(table).size} × 4 KiB</dd>
          <dt>P{query.pid} total</dt><dd><b>{processKiB[query.pid - 1]} KiB</b></dd>
          <dt>Linear page size</dt><dd><b>{linearMiB} MiB</b></dd>
          <dt>All processes</dt><dd>({processKiB.join(" + ")}) KiB = <b>{totalKiB} KiB</b></dd>
        </dl>
      </section>
    </div>
    <div className="pt-two-level">
      <section className="pt-flow" aria-label="Address translation">
        <div className="os-bar pt-lookup">
          <button className="primary" onClick={() => switchTo(next)}>Context switch → P{next}</button>
          <form className="os-line" onSubmit={e => {
            e.preventDefault();
            if (valid) request({...query, va: Number(input)}, f.memory, true);
          }}>
            <label>Virtual address <input aria-invalid={!valid} type="text" value={input} onChange={e => {
              pause();
              const value = e.target.value.trim();
              if (/^(0x[0-9a-f]+|\d+)$/i.test(value) && Number(value) < 2 ** 32) {
                request({...query, va: Number(value)});
              }
              setInput(value);
            }} /></label>
            <select aria-label="User access type" value={query.access} onChange={e => request({...query, access: e.target.value as Access})}>
              {["Read", "Write", "Execute"].map(a => <option key={a}>{a}</option>)}
            </select>
            <button className="primary" disabled={!valid}>{index === frames.length - 1 ? "Translate again" : "Translate"}</button>
          </form>
          <div className="os-line">
            <button onClick={() => request({...query, va: 0x403034, access: "Write"}, f.memory, true)}>Write to code</button>
            <button onClick={() => request({...query, va: 0x803034, access: "Read"}, f.memory, true)}>Unmapped page</button>
            <button disabled={!f.memory.tlb.length} onClick={() => request(query, {...f.memory, tlb: []})}>Flush TLB</button>
            <button className="os-link" onClick={() => request(initial, initialMemory(mode))}>Reset</button>
          </div>
        </div>
        {!valid && <p role="alert">Enter a decimal or hex address from 0 to 0xFFFFFFFF. The trace still shows {hex(query.va)}.</p>}
        <Diagram trace={trace} index={index} focus={focus} switchTo={switchTo}
          selectPage={v => request({...query, va: v * pageSize(mode) + offset}, f.memory, true)} />
        <div className="pt-playback">
          {controls}
          <button disabled={index === frames.length - 1} onClick={() => seek(frames.length - 1)}>Finish →</button>
          <output>Hits {hits} - Misses {misses} - Table reads {f.reads} - Final accesses {f.stage === "data" ? 1 : 0}</output>
        </div>
        <div className="pt-steps">{frames.map((step, i) => <button key={step.stage} aria-pressed={i === index} onClick={() => seek(i)}>{i+1} {stepNames[step.stage]}</button>)}</div>
        <p aria-live="polite"><b>{f.title}</b> - {explanation}</p>
        <small>Each table page holds 1,024 entries. Select a row to trace a lookup with the same byte offset.</small>
      </section>
      <Internals trace={trace}
        follow={(pid, page, selection) => request({pid, va: page * pageSize(mode) + offset, access: query.access}, f.memory, false, selection)}
        save={value => request(query, edit(f.memory, mode, query.pid, vpn, value))} />
    </div>
  </div>;
}

export default function Study() {
  const [tab, select] = useState(0);
  return <div className="pt-study">
    <nav className="pt-tabs" aria-label="Page table illustrations">
      {["Linear page table", "TLB and two-level paging", "Build a multi-level table"].map((name, i) =>
        <button key={name} aria-pressed={tab === i} onClick={() => select(i)}>{name}</button>)}
    </nav>
    <Linear visible={tab === 0} />
    <TwoLevel visible={tab === 1} />
    <div hidden={tab !== 2}><Builder /></div>
  </div>;
}
