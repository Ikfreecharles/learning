import { Solid } from "../../../kit/react/draw";
import { extrudeBlock } from "../../datapathArt";
import { Flowchart } from "../../Flowchart";
import type { Frame } from "./model";

const unit = extrudeBlock([[0, 0], [204, 0], [204, 90], [0, 90]]);
const controller = extrudeBlock([[-89, 0], [89, 0], [89, 58], [-89, 58]]);
const cpuLabels = {
  Issue: "Read command", Poll: "Read status", IRQ: "Interrupt entry", Handle: "IRQ handler",
  Setup: "Program DMA", Copy: "Copy data", Switch: "Context switch", User: "User task", Finish: "All reads complete",
};

export function Machine({ frame }: { frame: Frame }) {
  const { action, reads, cpu, dma, time } = frame;
  const task = cpu === null ? null : reads[cpu];
  const servicing = action === "IRQ" || action === "Handle";
  const dmaIRQ = servicing && task?.delivered === task?.blocks;
  const copy = action === "Copy";
  const setup = action === "Setup";
  const signals: string[] = [];
  if (task) {
    const x = 105 + task.id * 210;
    if (action === "Issue") signals.push(`M122 124V164H${x}V274`);
    if (action === "Poll") signals.push(`M${x} 274V164H122V124`);
    if (servicing) signals.push(dmaIRQ ? "M350 124V244H36V124" : `M${x - 45} 274V244H36V124`);
    if (copy) signals.push(`M${x + 45} 274V204H187V124`, "M68 34V15H758V34");
    if (setup) signals.push("M218 80H318");
  }
  if (dma !== null) signals.push(`M${150 + dma * 210} 274V204H475V124`, "M522 80H622");

  return <Flowchart viewBox="0 0 840 414" className="io-machine" role="img"
    aria-label={`CPU - ${cpuLabels[action]}. ${frame.detail} ${reads.map(r => r.name + " - " + (r.readyAt > time ? "Busy" : r.state)).join(". ")}`}>
    <defs>
      <marker id="io-arrow" markerWidth="8" markerHeight="8" refX="8" refY="4" orient="auto" markerUnits="userSpaceOnUse">
        <path d="M0 0L8 4L0 8Z" />
      </marker>
    </defs>
    <g className="io-wires">
      <path d="M68 34V15H758V34 M218 80H318 M522 80H622" />
      <path d="M122 124V164 M105 164H735 M187 124V204 M475 124V204 M150 204H780 M36 124V244H690 M350 124V244" />
      {reads.map(r => <g key={r.id} transform={`translate(${105 + 210 * r.id} 0)`}>
        <path d="M0 274V164 M45 274V204 M-45 274V244 M0 332V360" />
        {r.id > 0 && r.id < 3 && <><circle cy="164" r="3" /><circle cx="45" cy="204" r="3" /></>}
        {r.id < 3 && <circle cx="-45" cy="244" r="3" />}
      </g>)}
      <circle cx="122" cy="164" r="3" /><circle cx="187" cy="204" r="3" />
      <circle cx="475" cy="204" r="3" /><circle cx="350" cy="244" r="3" />
    </g>
    <g fill="#555">
      <text x="414" y="12">CPU copy</text>
      <text x="268" y="70">Setup</text>
      <text x="572" y="70">Write</text>
      <text x="610" y="155">Command / status</text>
      <text x="630" y="196">Data</text>
      <text x="630" y="236">Interrupt</text>
    </g>
    <g className="io-wires io-live">
      {signals.map(d => <path key={d} d={d} markerEnd="url(#io-arrow)" />)}
    </g>
    <g transform="translate(14 34)" className={action === "Finish" ? "" : "os-active"}>
      <Solid paths={unit} tone="mid" crease="lo" />
      <text x="102" y="23" fontWeight="600">CPU{action !== "Switch" && action !== "Finish" && ` - ${frame.process}`}</text>
      <text x="102" y="47">{cpuLabels[action]}</text>
      <text x="102" y="71">{frame.switchedFrom ? `${frame.switchedFrom} → ${frame.process}`
        : task ? `OS - ${task.name}` : action === "User" ? "User mode" : "Idle"}</text>
    </g>
    <g transform="translate(318 34)" className={dma !== null || setup || dmaIRQ ? "os-active" : ""}>
      <Solid paths={unit} tone="mid" crease="lo" />
      <text x="102" y="23" fontWeight="600">DMA controller</text>
      <text x="102" y="47">{dma !== null ? reads[dma].name : setup ? "Load descriptor" : dmaIRQ ? "Completion IRQ" : "Idle"}</text>
      <text x="102" y="71">{dma !== null ? `B${dma + 1} - ${reads[dma].blocks - reads[dma].delivered} left`
        : setup && task ? `B${task.id + 1} - ${task.blocks} blocks` : dmaIRQ ? task?.name : "1 channel"}</text>
    </g>
    <g transform="translate(622 34)" className={dma !== null || copy ? "os-active" : ""}>
      <Solid paths={unit} tone="mid" crease="lo" />
      <text x="102" y="23" fontWeight="600">Main memory</text>
      {reads.map(r => <g key={r.id} transform={`translate(${27 + r.id * 50} 0)`}>
        <text y="46">B{r.id + 1}</text>
        <rect x="-20" width="40" height="6" y="53" fill="#ccc" />
        <rect x="-20" width={40 * r.delivered / r.blocks} height="6" y="53" fill="#111" />
        <text y="80">{r.delivered}/{r.blocks}</text>
      </g>)}
    </g>
    {reads.map(r => {
      const reading = dma === r.id || (copy && cpu === r.id);
      const issuing = action === "Issue" && cpu === r.id;
      const active = reading || (cpu === r.id && !dmaIRQ);
      const remaining = r.readyAt - time;
      return <g key={r.id} transform={`translate(${105 + 210 * r.id} 274)`} className={active ? "os-active" : ""}>
        <Solid paths={controller} tone="mid" crease="lo" />
        <text y="23" fontWeight="600">Controller {r.id + 1}</text>
        <text y="46">{remaining > 0 ? `Busy - ${remaining} ${remaining === 1 ? "tick" : "ticks"} left` : r.state === "Done" ? "Complete" : r.state}</text>
        {(issuing || reading) && <path d={issuing ? "M0 58V86" : "M0 86V58"} className="io-live" markerEnd="url(#io-arrow)" />}
        <g transform="translate(0 98)" className="io-icon">
          {r.id === 0 && <><ellipse cy="-8" rx="20" ry="5" /><path d="M-20 -8V8A20 5 0 0 0 20 8V-8 M-20 0A20 5 0 0 0 20 0" /></>}
          {r.id === 1 && <path d="M-19 -12H19V12H-19Z M-13 6V-6H13V6H6V9H-6V6Z M-7 -6V-1M-2 -6V-1M3 -6V-1M8 -6V-1" />}
          {r.id === 2 && <path d="M-24 -10H24V10H-24Z M-18 -5H-8V5H-18Z M-3 -5H7V5H-3Z M15 -10V10 M19 -6H24 M19 0H24 M19 6H24" />}
          {r.id === 3 && <path d="M-26 -10H26V10H-26Z M-21 -4H-17M-12 -4H-8M-3 -4H1M6 -4H10M15 -4H20 M-21 3H-17M-12 3H11M15 3H20" />}
        </g>
        <text y="135">{r.name}</text>
      </g>;
    })}
  </Flowchart>;
}
