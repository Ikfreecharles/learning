import { Solid } from "../../kit/react/draw";
import { extrudeBlock } from "../datapathArt";
import { bits, hex } from "../riscv/model";
import type { Signals } from "./model";

const box = extrudeBlock([[156, 56], [306, 56], [306, 278], [156, 278]]);

function Wire({ d, active = true, control = false, arrow = true }: {
  d: string; active?: boolean; control?: boolean; arrow?: boolean;
}) {
  return <path className={active ? "alu-wire" : "alu-wire alu-muted"} d={d}
    strokeDasharray={control ? "5 4" : undefined}
    markerEnd={arrow ? active ? "url(#rf-arrow)" : "url(#rf-muted)" : undefined} />;
}

export function Interface({ t }: { t: Signals }) {
  return (
    <svg className="alu-circuit rf-box" viewBox="0 0 462 334" textAnchor="middle"
      role="img" aria-label={`Three 5-bit addresses, one 32-bit write input and two 32-bit read outputs. Read 1 returns ${hex(t.read1)} from x${t.r1}. Read 2 returns ${hex(t.read2)} from x${t.r2}. Write address x${t.wr}. RegWrite ${Number(t.regWrite)}.`}>
      <defs>
        {["rf-arrow", "rf-muted"].map(id =>
          <marker key={id} id={id} markerWidth="8" markerHeight="8" refX="8" refY="4"
            markerUnits="userSpaceOnUse" orient="auto">
            <path fill={id === "rf-arrow" ? "#111" : "#bcbcbc"} d="M0 0L8 4L0 8Z" />
          </marker>)}
      </defs>
      <Solid paths={box} tone="mid" crease="lo" />
      <text x="231" y="22">RegWrite · {Number(t.regWrite)}</text>
      <Wire d="M231 30V56" control active={t.regWrite} />
      <text x="231" y="160" className="alu-selected">Register file</text>
      <text x="231" y="181" className="alu-caption">32 × 32 bits</text>
      {(["r1", "r2", "wr", "wd"] as const).map((name, i) => {
        const y = [86, 130, 208, 252][i];
        const value = name === "wd" ? t.data === null ? "—" : hex(t.data) : bits(t[name], 5);
        const active = name !== "wd" || (t.enable[t.wr] && t.data !== null);
        return (
          <g key={name}>
            <text x="18" y={y - 10} textAnchor="start" className={active ? "" : "alu-muted"}>{value}</text>
            <Wire d={`M18 ${y}H156`} active={active} />
            <path className={active ? "alu-wire" : "alu-wire alu-muted"} d={`M127 ${y + 6}l10 -12`} />
            <text x="132" y={y - 11} className="alu-caption">{name === "wd" ? 32 : 5}</text>
            <text x="167" y={y + 5} textAnchor="start">{name}</text>
          </g>
        );
      })}
      {[t.read1, t.read2].map((value, i) => {
        const y = 111 + i * 110;
        return (
          <g key={i}>
            <text x="316" y={y - 10} textAnchor="start">Read {i + 1}</text>
            <Wire d={`M306 ${y}H444`} />
            <path className="alu-wire" d={`M415 ${y + 6}l10 -12`} />
            <text x="420" y={y - 11} className="alu-caption">32</text>
            <text x="316" y={y + 23} textAnchor="start" className="alu-selected">{hex(value)}</text>
          </g>
        );
      })}
      <path d="M222 278L231 268L240 278" className="alu-wire" />
      <Wire d="M231 304V281" control />
      <text x="231" y="324">Clock ↑</text>
    </svg>
  );
}
