import { useState } from "react";
import { encode, hex, permissions, validFrame, type Translation, type Entry, type Mapping } from "./model";

type Field = [name: string, width: number, meaning: string];
const sv32: Field[] = [
  ["PPN[1]", 12, "Upper physical page number."], ["PPN[0]", 10, "Lower physical page number."],
  ["RSW", 2, "Reserved for supervisor software."], ["D", 1, "Dirty flag. Preset in this study."],
  ["A", 1, "Accessed flag. Preset in this study."], ["G", 1, "Global mapping across address spaces."],
  ["U", 1, "Allows user-mode access."], ["X", 1, "Allows instruction fetch."],
  ["W", 1, "Allows writes. A writable page must also be readable."], ["R", 1, "Allows reads."],
  ["V", 1, "Valid entry. With R, W and X all clear, a valid entry points to another table."],
];
const ia32: Field[] = [
  ["Frame", 20, "Physical address bits 31 through 12."], ["Ignored", 3, "Available for software use."],
  ["G", 1, "Global page when global pages are enabled."], ["PAT", 1, "Page attribute table selection bit."],
  ["D", 1, "Dirty page."], ["A", 1, "Accessed page."], ["PCD", 1, "Page cache disable bit."],
  ["PWT", 1, "Page write-through bit."], ["U/S", 1, "User access requires this bit in both levels."],
  ["R/W", 1, "Permits user writes if the directory entry also permits them."], ["P", 1, "Present in memory."],
];
function BitFields({ fields, word }: { fields: Field[]; word: number }) {
  const [selected, select] = useState(0);
  const bits = word.toString(2).padStart(32, "0");
  let start = 0;
  return <>
    <div className="os-scroll">
      <div className="pt-bits">
        {fields.map(([name, width], i) => {
          const begin = start;
          start += width;
          return <button key={name} aria-pressed={selected === i} onClick={() => select(i)} style={{flexGrow: width}}>
            <span>{width === 1 ? 31 - begin : (31 - begin) + "–" + (32 - start)}</span>
            <b>{name}</b>{bits.slice(begin, start)}
          </button>;
        })}
      </div>
    </div>
    <p><b>{fields[selected][0]}</b> - {fields[selected][2]}</p>
  </>;
}

export function Formats({ mapping }: { mapping?: Mapping }) {
  return <section className="linear-compare">
    <h2>Compare x86 and RISC-V</h2>
    <small>4-byte entries - 4 KiB pages</small>
    <h3>RISC-V - Sv32 <span>{hex(encode(mapping))}</span></h3>
    <BitFields fields={sv32} word={encode(mapping)} />
    <h3>x86 - 32-bit without PAE <span>0x12345067</span></h3>
    <BitFields fields={ia32} word={0x12345067} />
  </section>;
}

export const tlbFields: [string, (entry: Entry) => number, number, string][] = [
  ["Valid", () => 1, 1, "Only valid entries can match."],
  ["ASID", e => e.asid, 9, "The address space identifier distinguishes identical VPNs in different processes."],
  ["VPN", e => e.vpn, 20, "Match the virtual page number and ASID together. The offset stays outside the TLB."],
  ["PFN", e => e.pfn, 22, "The physical frame number replaces the VPN on a hit."],
  ["R", e => Number(e.rights.includes("R")), 1, "May the CPU read this page?"],
  ["W", e => Number(e.rights.includes("W")), 1, "May the CPU write this page?"],
  ["X", e => Number(e.rights.includes("X")), 1, "May the CPU fetch instructions here?"],
  ["U", e => Number(e.user), 1, "May user mode access this page?"],
];
export function Editor({ trace, save }: { trace: Translation; save: (value: Mapping | null) => void }) {
  const { mapping, mode, vpn, query } = trace;
  const [frame, setFrame] = useState(String(mapping?.pfn ?? ""));
  const [rights, setRights] = useState<Mapping["rights"]>(mapping?.rights ?? "RW");
  const [user, setUser] = useState(mapping?.user ?? true);
  const pfn = Number(frame);
  const valid = /^(0x[0-9a-f]+|\d+)$/i.test(frame) && validFrame(mode, pfn);
  return <section>
    <h2>P{query.pid} - Edit VPN {vpn}</h2>
    <p>{mapping ? "Current PTE " + hex(encode(mapping)) : "Unmapped - V = 0"}</p>
    <form className="pt-edit" onSubmit={event => {
      event.preventDefault();
      if (valid) save({ pfn, rights, user });
    }}>
      <label>Physical frame number (PFN)<input type="text" placeholder="Frame number" value={frame} onChange={e => setFrame(e.target.value.trim())} /></label>
      <label>Permissions<select value={rights} onChange={e => setRights(e.target.value as Mapping["rights"])}>
        {permissions.map(r => <option key={r}>{r}</option>)}
      </select></label>
      <label><input type="checkbox" checked={user} onChange={e => setUser(e.target.checked)} /> User access</label>
      <div className="os-line">
        <button className="primary" disabled={!valid}>{mapping ? "Update mapping" : "Map page"}</button>
        <button type="button" disabled={!mapping} onClick={() => save(null)}>Unmap</button>
      </div>
    </form>
    <p>{mode === "linear" ? "Choose frame 1–63." : "Choose frame 0–4194303. Ranges 256–259 and 1024–5119 are reserved for tables. Edits invalidate the matching TLB entry."}</p>
    {frame && !valid && <p role="alert">Enter an available frame number in decimal or hex.</p>}
    <small>Mapping the same physical frame twice shares that page.</small>
  </section>;
}
