import { useMemo, useState } from "react";
import { Solid } from "../../../kit/react/draw";
import { extrudeBlock } from "../../datapathArt";
import { Processes } from "./Processes";
import { tlbFields } from "./Fields";
import { hex, leafBase, roots, tlbSlots, type Stage, type Translation } from "./model";
import "../../alu/study.css";

function Block({ x, y, width, height, active, children }: {
  x: number; y: number; width: number; height: number; active: boolean; children: React.ReactNode;
}) {
  const shape = useMemo(() => extrudeBlock([[0, 0], [width, 0], [width, height], [0, height]]), [width, height]);
  return <g transform={`translate(${x} ${y})`} className={active ? "os-active" : "pt-idle"}>
    <Solid paths={shape} tone="mid" crease="lo" />
    {children}
  </g>;
}

// Column edges for V, ASID, VPN, PFN and the four permission bits.
const columns = [50, 110, 180, 280, 378, 416, 454, 492, 530];

// Keep the first and last indices and the selected entry visible even after edits.
function abbreviatedRows(indices: number[], selected: number) {
  let rows = [...new Set([0, 1, 2, 1023, selected, ...indices])].sort((a,b) => a-b);
  if (rows.length > 9) {
    const start = Math.max(1, Math.min(rows.length - 8, rows.indexOf(selected) - 3));
    rows = [0, ...rows.slice(start, start + 7), 1023];
  }
  return rows.flatMap((row, i) => row - rows[i - 1] > 1 ? [null, row] : [row]);
}

export type MappingFocus = "directory" | "table" | "frame";

export function Diagram({ trace, index, focus, switchTo, selectPage }: {
  trace: Translation; index: number; focus: MappingFocus | null; switchTo: (pid: number) => void; selectPage: (vpn: number) => void;
}) {
  const { query, vpn, high, low, offset, ptbr, mapping, hit, frames } = trace;
  const { stage, pa, memory, title } = frames[index];
  const [cell, select] = useState<[number, number] | null>(null);
  const inspected = cell && memory.tlb.find(e => e.slot === cell[0]);
  const field = cell && tlbFields[cell[1]];
  const reached = (s: Stage) => frames.slice(0, index + 1).some(f => f.stage === s);
  const lookup = reached("tlb");
  const walk = lookup && !hit;
  const root = reached("root");
  const leaf = reached("leaf");
  const checked = reached("check");
  const filled = reached("fill");
  const table = memory.tables[query.pid - 1];
  // An outline locates a selection even when the TLB bypasses the table reads.
  const selectedFrame = focus === "frame" && !!mapping;
  const installed = roots(table);
  const present = installed.has(high);
  const retry = reached("retry");
  const directory = [...installed].sort((a,b) => a-b);
  // Keep the requested page in view and align the same PTE index across up to three pages.
  const start = Math.max(0, Math.min(directory.length - 3, directory.indexOf(high) - 1));
  const pages = directory.slice(start, start + 3);
  const vpns = [...table.keys()].sort((a,b) => a-b);
  const directoryRows = abbreviatedRows(directory, high);
  const pageRows = abbreviatedRows(vpns.filter(v => pages.includes(Math.floor(v / 1024))).map(v => v % 1024), low);
  const tableViews = [
    { x: 60, width: 194, page: null, base: ptbr, rows: directoryRows, read: root },
    ...pages.map((page, i) => ({
      x: 330 + i * 295, width: 224, page, base: leafBase(query.pid, page), rows: pageRows, read: leaf && page === high,
    })),
  ];
  const memoryHeight = (directory.length > 3 ? 174 : 154) + 24 * Math.max(directoryRows.length, pageRows.length);
  const fault = stage === "fault";
  const allowed = mapping?.user && mapping.rights.includes(query.access === "Execute" ? "X" : query.access[0]);
  const rights = mapping ? mapping.rights + (mapping.user ? " - User" : " - Kernel") : "—";
  const wires: [string, boolean, string?, number?, number?][] = [
    ["M260 80V52H1350V107", pa !== null, `Offset ${offset} unchanged`, 800, 44],
    ["M310 164H400", lookup, "VPN", 355, 153],
    ["M48 310V287H354V232H400", lookup, "ASID", 248, 278],
    ["M930 164H1020", (lookup && hit) || retry, "Hit", 975, 153],
    ["M1180 164H1260", pa !== null, "PFN", 1220, 153],
    ["M1350 217V520", stage === "data", query.access, 1392, 382],
    ["M505 289V345", walk, "Miss + VPN", 571, 323],
    ["M310 382H400", walk, "PDBR", 355, 371],
    ["M430 415V432H84V520", root, `Read [${high}]`, 156, 505],
    ["M228 520V444H458V415", root, "PDE", 253, 505],
    ["M1110 345V216", checked && !hit, "PFN + flags", 1172, 283],
    ["M1050 216V310H830V289", filled, "Fill", 956, 299],
  ];
  if (present) {
    const pageX = tableViews[1 + pages.indexOf(high)].x;
    const readX = Math.max(493, pageX + 46);
    const returnX = Math.min(1096, pageX + 196);
    wires.push(
      [`M${readX} 415V520`, leaf, `Read [${low}]`, readX - 61, 505],
      [`M${returnX} 520V415`, leaf, "PTE", returnX + 25, 505],
    );
  }
  return <>
    <div className="os-scroll">
      <svg viewBox={`-190 0 1650 ${memoryHeight + 480}`} className="alu-circuit pt-diagram" textAnchor="middle"
        role="group" aria-label={`P${query.pid} address translation - ${title}`}>
        <defs>{["on", "off"].map(state => <marker key={state} id={"sv32-" + state} markerWidth="8" markerHeight="8" refX="8" refY="4" orient="auto">
          <path d="M0 0L8 4L0 8Z" fill={state === "on" ? "#111" : "#aaa"} />
        </marker>)}</defs>
        <rect x="-10" y="26" width="1466" height="428" className="alu-boundary" />
        <rect x="10" y="13" width="120" height="26" fill="white" />
        <text x="70" y="32" fontWeight="600">CPU - P{query.pid}</text>
        <rect x="-10" y="472" width="1466" height={memoryHeight} className="alu-boundary" />
        <rect x="1140" y="459" width="176" height="26" fill="white" />
        <text x="1228" y="478" fontWeight="600">Physical memory</text>
        {wires.map(([d, active, label, x, y]) => <g key={d}>
          <path className={active ? "alu-wire" : "alu-wire alu-muted"} d={d}
            markerEnd={active ? "url(#sv32-on)" : "url(#sv32-off)"} />
          <text x={x} y={y} fill={active ? "#111" : "#777"}>{label}</text>
        </g>)}
        <g transform="translate(-190 0)">
          <Processes active={query.pid} mode="sv32" switchTo={switchTo} />
        </g>
        <g transform="translate(10 80)">
          <rect className="pt-address" width="300" height="167" />
          <text x="150" y="25" fontWeight="600">Virtual address</text>
          <text x="150" y="52">{hex(query.va)}</text>
          <path d="M0 69H300M100 69V139M200 69V139M0 139H300" stroke="#aaa" fill="none" />
          {["PD index", "PT index", "Offset"].map((name, i) => <g key={name} transform={`translate(${50+100*i} 0)`}>
            <text y="88">{name}</text>
            <text y="108" fill="#666">{["[31:22]", "[21:12]", "[11:0]"][i]}</text>
            <text y="130" fontWeight="600">{[high, low, offset][i]}</text>
          </g>)}
          <text x="150" y="159">VPN {vpn}</text>
        </g>
        <Block x={400} y={75} width={530} height={210} active={lookup}>
          <text x="15" y="25" textAnchor="start" fontWeight="600">Translation lookaside buffer (TLB)</text>
          <text x="515" y="25" textAnchor="end" fontWeight="600">{!lookup ? "Ready" : hit ? "Hit" : retry ? "Miss → retry hit" : filled ? "Miss - filled" : "Miss"}</text>
          <path d="M0 38H530M0 70H530M0 105H530M0 140H530M0 175H530" stroke="#aaa" />
          {tlbFields.map(([name], col) => <g key={name}>
            <path d={`M${columns[col]} 38V210`} stroke="#aaa" />
            <text x={(columns[col]+columns[col+1])/2} y="59">{name}</text>
          </g>)}
          {tlbSlots.map(row => {
            const entry = memory.tlb.find(e => e.slot === row);
            const match = entry?.asid === query.pid && entry.vpn === vpn;
            const active = match && ((lookup && hit) || filled);
            return <g key={row} transform={`translate(0 ${70+row*35})`} fill={active ? "#fff" : "#333"}>
              {active && <rect width="530" height="35" fill="#111" />}
              <circle cx="25" cy="17.5" r="11" stroke={active ? "#fff" : "#999"} fill="none" />
              <text x="25" y="22">{!lookup || match ? "=" : entry ? "≠" : "—"}</text>
              {tlbFields.map(([name, value, , description], col) => {
                const shown = entry ? value(entry) : col ? "—" : 0;
                const width = columns[col+1] - columns[col];
                const selected = cell?.[0] === row && cell[1] === col;
                return <g key={name} transform={`translate(${columns[col]} 0)`} className="pt-cell"
                  role="button" tabIndex={0} aria-pressed={selected} aria-label={`Row ${row+1} ${name} ${shown}`}
                  onClick={() => select(selected ? null : [row,col])}
                  onKeyDown={event => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      select(selected ? null : [row,col]);
                    }
                  }}>
                  <title>{description}</title>
                  <rect x="2" y="2" width={width-4} height="31" fill="transparent" />
                  <text x={width/2} y="23">{shown}</text>
                </g>;
              })}
            </g>;
          })}
        </Block>
        <Block x={1020} y={115} width={160} height={97} active={checked}>
          <text x="80" y="25" fontWeight="600">Permissions</text>
          <text x="80" y="50">{checked ? rights : "—"}</text>
          <text x="80" y="77">{query.access}{checked && (allowed ? " allowed" : " denied")}</text>
        </Block>
        <g transform="translate(1260 107)" fill={pa === null && !fault ? "#777" : "#111"}>
          <rect className="pt-address" width="180" height="110" />
          <text x="90" y="26" fontWeight="600">Physical address</text>
          <text x="90" y="57">PFN {pa !== null ? mapping?.pfn : "—"}</text>
          <text x="90" y="86" fontWeight="600">{pa !== null ? hex(pa) : fault ? "Page fault" : "—"}</text>
        </g>
        <Block x={10} y={310} width={300} height={101} active>
          <text x="150" y="23" fontWeight="600">Translation registers</text>
          <path d="M0 34H300M76 34V101" fill="none" stroke="#aaa" />
          <text x="38" y="58">ASID</text>
          <text x="38" y="84">{query.pid}</text>
          <text x="188" y="58">Page directory base</text>
          <text x="188" y="84">{hex(ptbr)}</text>
        </Block>
        <Block x={400} y={345} width={730} height={66} active={walk}>
          <text x="365" y="24" fontWeight="600">Page-table walker</text>
          <text x="365" y="49">{!walk ? "Idle" : !root ? `Directory base ${hex(ptbr)}`
            : !present ? `PDE [${high}] invalid` : !leaf ? `PDE [${high}] → page table in PFN ${trace.leaf / 4096}`
            : mapping ? `PTE [${low}] → page frame ${mapping.pfn}` : `PTE [${low}] invalid`}</text>
        </Block>
        {tableViews.map(({ x, width, base, page, rows, read }) => {
          const isDirectory = page === null;
          const pointedTo = root && page === high;
          const selectedTable = isDirectory ? focus === "directory" : focus === "table" && page === high;
          const height = 84 + 24 * rows.length;
          return <Block key={base} x={x} y={520} width={width} height={height} active={read || pointedTo}>
            {selectedTable && <rect className="pt-selection" x="-4" y="-4" width={width+8} height={height+11} />}
            {pointedTo && <rect width={width} height="54" fill="#111" />}
            <g fill={pointedTo ? "white" : undefined} fontWeight="600">
              <text x={width/2} y="21">{isDirectory ? "Page directory" : "Page of PT"}</text>
              <text x={width/2} y="43">PFN {base / 4096}</text>
            </g>
            <path d={`M0 54H${width}M0 84H${width}`} stroke="#aaa" />
            <text x="-10" y="74" textAnchor="end" fill="#666">Index</text>
            <text x="51" y="74">PFN</text>
            <text x={isDirectory ? 148 : 132} y="74">Valid</text>
            {!isDirectory && <text x="193" y="74">Prot</text>}
            <path d={`M102 54V${height}` + (isDirectory ? "" : `M162 54V${height}`)} stroke="#bbb" />
            {rows.map((slot, i) => {
              const y = 84 + 24 * i;
              if (slot === null) return <g key={-i} transform={`translate(0 ${y})`}>
                <rect width={width} height="24" fill="#f3f3f3" />
                <text x={width/2} y="17">⋮</text>
              </g>;
              const entry = page === null ? undefined : table.get(page * 1024 + slot);
              const valid = isDirectory ? installed.has(slot) : !!entry;
              const pfn = isDirectory ? leafBase(query.pid, slot) / 4096 : entry?.pfn;
              const active = read && slot === (isDirectory ? high : low);
              const selected = focus !== null && (isDirectory ? slot === high : page === high && slot === low);
              const rights = entry ? [..."RWX"].map(bit => entry.rights.includes(bit) ? bit.toLowerCase() : "-").join("") : "—";
              const target = page !== null ? page * 1024 + slot
                : table.has(slot * 1024 + low) ? slot * 1024 + low
                : vpns.find(v => Math.floor(v / 1024) === slot) ?? slot * 1024 + low;
              const label = isDirectory ? `Directory entry ${slot}` : `Table in PFN ${base / 4096}, entry ${slot}`;
              return <g key={slot} transform={`translate(0 ${y})`} className="pt-cell"
                role="button" tabIndex={0} aria-current={selected} aria-label={label + (valid ? `, PFN ${pfn}` : ", invalid")}
                onClick={() => selectPage(target)} onKeyDown={event => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    selectPage(target);
                  }
                }}>
                <title>{label} at {hex(base + slot * 4)}</title>
                <text x="-10" y="17" textAnchor="end" fontWeight={active || selected ? "700" : "400"}>{slot}</text>
                <path d={`M0 0H${width}`} stroke="#ccc" />
                <rect width={width} height="24" fill={active ? "#111" : "transparent"} stroke={selected ? "#111" : "none"} strokeWidth={2} />
                <g fill={active ? "white" : valid ? "#111" : "#777"} fontWeight={valid ? "600" : "400"}>
                  <text x="51" y="17">{valid ? pfn : "—"}</text>
                  <text x={isDirectory ? 148 : 132} y="17">{Number(valid)}</text>
                  {!isDirectory && <text x="193" y="17">{rights}</text>}
                </g>
              </g>;
            })}
          </Block>;
        })}
        {!pages.length && <text x="740" y="620">No page-table pages allocated</text>}
        {directory.length > 3 && <text x="765" y={memoryHeight + 467}>Pages {start+1}–{start+3} of {directory.length}</text>}
        <Block x={1210} y={520} width={230} height={150} active={stage === "data"}>
          {selectedFrame && <rect className="pt-selection" x="-4" y="-4" width="238" height="161" />}
          <text x="115" y="24" fontWeight="600">Page frame</text>
          <path d="M0 34H230" stroke="#aaa" />
          <text x="115" y="64">PFN {selectedFrame || stage === "data" ? mapping?.pfn : "—"}</text>
          <text x="115" y="95">Offset {stage === "data" ? offset : "—"}</text>
          <text x="115" y="126" fontWeight="600">{stage === "data" && pa !== null ? hex(pa) : "—"}</text>
        </Block>
      </svg>
    </div>
    {field && <p className="pt-field"><b>{field[0]} - {field[2]} bit{field[2] === 1 ? "" : "s"}</b> - {inspected ? field[1](inspected).toString(2).padStart(field[2], "0") : field[0] === "Valid" ? "0" : "Empty"} - {field[3]}</p>}
  </>;
}
