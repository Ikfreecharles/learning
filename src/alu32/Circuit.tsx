import { type Flat } from "../../kit/iso-kit";
import { Solid } from "../../kit/react/draw";
import { extrudeBlock } from "../datapathArt";
import { Flowchart } from "../Flowchart";
import { hex } from "../riscv/model";
import type { WordSignals } from "./model";

const sliceShape = extrudeBlock([[365, -39], [570, -39], [570, 39], [365, 39]]);
const branchGate = extrudeBlock([
  [1012, 336],
  ...Array.from({ length: 33 }, (_, i): Flat => {
    const theta = Math.PI * i / 32;
    return [1060 + 39 * Math.sin(theta), 375 - 39 * Math.cos(theta)];
  }),
  [1012, 414],
]);

// A reduction NOR has one 32-bit bus on the curved input side and an inversion bubble.
const upperArc = Array.from({ length: 32 }, (_, i): Flat => {
  const t = i / 32;
  return [752 + 140 * t - 18 * t * t, 344 + 53 * t * t];
});
const norGate = extrudeBlock([
  ...upperArc, [874, 397],
  ...upperArc.slice().reverse().map(([x, y]): Flat => [x, 794 - y]),
  ...Array.from({ length: 33 }, (_, i): Flat => {
    const t = (i + 1) / 34;
    return [752 + 96 * t * (1 - t), 450 - 106 * t];
  }),
], false);

const rows = [
  { bit: 0, y: 145 }, { bit: 1, y: 278 }, { bit: 2, y: 411 },
  { bit: 3, y: 546 }, { bit: 31, y: 684 },
] as const;

function Wire({ d, active = true, control = false }: { d: string; active?: boolean; control?: boolean }) {
  return <path className={active ? "alu-wire" : "alu-wire alu-muted"} d={d}
    strokeDasharray={control ? "5 4" : undefined}
    markerEnd={active ? "url(#word-arrow)" : "url(#word-muted)"} />;
}

function Port({ x, y, width, label, value }: {
  x: number; y: number; width: number; label: string; value: string | number;
}) {
  return (
    <g className="alu-port">
      <rect x={x} y={y - 17} width={width} height="34" />
      <text x={x + 10} y={y + 5} textAnchor="start">{label}</text>
      <text x={x + width - 10} y={y + 5} textAnchor="end" className="alu-selected">{value}</text>
    </g>
  );
}

export function Circuit({ t }: { t: WordSignals }) {
  const compare = t.operation === "SLT";
  const beq = t.operation === "BEQ";
  return (
    <Flowchart className="alu-circuit word-circuit" viewBox="0 -30 1170 840"
      role="img" aria-labelledby="word-title word-description">
      <title id="word-title">32 one-bit ALUs and a zero detector</title>
      <desc id="word-description">
        {t.operation} on {hex(t.inputA)} and {hex(t.inputB)} produces {hex(t.result)}.
        Carry runs from bit 0 to bit 31. Bits 3 through 30 are grouped.
        Set {t.set} feeds Less at bit 0. The NOR of all result bits gives Zero {t.zero}.
        Branch {t.branch} AND Zero gives PCSrc {t.pcSrc}.
      </desc>
      <defs>
        {["word-arrow", "word-muted"].map(id =>
          <marker key={id} id={id} markerWidth="9" markerHeight="9" refX="9" refY="4.5"
            markerUnits="userSpaceOnUse" orient="auto">
            <path fill={id === "word-arrow" ? "#111" : "#bcbcbc"} d="M0 0L9 4.5L0 9Z" />
          </marker>)}
      </defs>

      <rect className="alu-enclosure" x="129" y="33" width="789" height="756" />
      <text className="alu-caption alu-selected" x="897" y="79" textAnchor="end">32-BIT ALU</text>

      {/* All slices tap the same three control lines. Only ALU 0 takes Binvert as CarryIn. */}
      <Port x={12} y={-6} width={141} label="Ainvert" value={t.ainvert} />
      <Port x={170} y={-6} width={140} label="Binvert" value={t.binvert} />
      <Port x={329} y={-6} width={166} label="Operation" value={t.selector} />
      <path className="alu-wire" strokeDasharray="5 4"
        d="M82 11V22H199V607 M240 11V620 M412 11V22H281V633" />
      <Wire d="M240 50H485V106" active={t.arithmetic} />
      <circle cx="240" cy="50" r="4" />
      <text x="536" y="56" className={t.arithmetic ? "" : "alu-muted"}>C0 - {t.binvert}</text>

      {rows.map(({ bit, y }, i) => {
        const folded = bit === 3;
        const msb = bit === 31;
        const slice = t.slices[bit];
        const range = folded ? "30:3" : bit;
        const next = rows[i + 1];
        return (
          <g key={bit} transform={`translate(0 ${y})`}>
            {([[199, -77, 535], [240, -64, 435], [281, -51, 395]] as const).map(([x, line, pin]) =>
              <g key={x}>
                <Wire d={`M${x} ${line}H${pin}V-39`} control />
                {!msb && <circle cx={x} cy={line} r="4" />}
              </g>)}
            <text x="10" y="-18" textAnchor="start">A[{range}]</text>
            <text x="10" y="5" textAnchor="start">B[{range}]</text>
            {!folded && <>
              <text className="alu-selected" x="95" y="-18">{slice.inputA}</text>
              <text className="alu-selected" x="95" y="5">{slice.inputB}</text>
            </>}
            <Wire d="M108 -23H365" />
            <Wire d="M108 0H365" />
            {folded && <path className="alu-wire" d="M311 -30l-7 14 M311 -7l-7 14" />}
            {bit !== 0 && <>
              <text x="319" y="28" className={compare ? "" : "alu-muted"}>0</text>
              <Wire d="M331 23H365" active={compare} />
            </>}

            {folded ?
              <rect className="alu-boundary" x="365" y="-39" width="205" height="78" /> :
              <Solid paths={sliceShape} tone="mid" crease="lo" />}
            <g textAnchor="start" className="alu-caption">
              <text x="376" y="-18">A</text>
              <text x="376" y="5">B</text>
              <text x="376" y="28">Less</text>
            </g>
            {folded ? <>
              <text x="485" y="-5" className="alu-selected">ALUs 3–30</text>
              {[-1, 0, 1].map(n => <circle key={n} cx="485" cy={17 + 7 * n} r="1.8" />)}
            </> : <>
              <text x="485" y="5" className="word-slice">ALU {bit}</text>
              <text x="485" y="-19" className="alu-caption">CarryIn</text>
              <text x="485" y="29" className="alu-caption">CarryOut</text>
            </>}
            {next && <>
              <Wire d={`M485 ${folded ? 39 : 42}V${next.y - y - 39}`} active={t.arithmetic} />
              <text x="550" y="60" textAnchor="start" className={t.arithmetic ? "" : "alu-muted"}>
                C{next.bit} - {t.slices[next.bit].carryIn}
              </text>
            </>}

            <Wire d="M570 0H686" />
            <text x="628" y="-12">{folded ? "R[30:3]" : `R[${bit}] - ${t.results[bit]}`}</text>
            {folded && <>
              <path className="alu-wire" d="M634 -7l-8 14" />
              <text x="628" y="28" className="alu-caption">28 bits</text>
            </>}
          </g>
        );
      })}

      {/* The last slice supplies the corrected sign, final carry and signed overflow. */}
      <Wire d="M395 726V769H153V168H365" active={compare} />
      <text x="262" y="757" className={compare ? "alu-selected" : "alu-muted"}>Set - {t.set}</text>
      <Wire d="M485 726V753H960" active={t.arithmetic} />
      <Wire d="M570 707H960" active={t.arithmetic} />
      <Port x={960} y={707} width={194} label="Overflow" value={t.arithmetic ? t.overflow : "—"} />
      <Port x={960} y={753} width={194} label="CarryOut" value={t.arithmetic ? t.carryOut : "—"} />

      {/* Each slice supplies a distinct bit to the result bus. NOR reduces all 32 bits. */}
      <path className="word-bus" d="M686 684V106H945" />
      <Wire d="M945 106H960" />
      <text x="792" y="134">Result[31:0]</text>
      <Port x={960} y={106} width={194} label="R" value={hex(t.result)} />
      <circle cx="686" cy="397" r="4" />
      <Wire d="M686 397H776" />
      <path className="alu-wire" d="M729 389l-8 16" />
      <text x="725" y="381">32</text>
      <text x="813" y="316" className="alu-caption">Zero detector</text>
      <Solid paths={norGate} tone="mid" crease="lo" />
      <circle className="alu-inverter" cx="881" cy="397" r="7" />
      <text x="815" y="402" className="alu-selected">NOR</text>
      <Wire d="M888 397H1012" />
      <text x="961" y="384" className="alu-selected">Zero {t.zero}</text>

      {/* Branch qualification belongs to the processor, outside the ALU. */}
      <Port x={960} y={228} width={194} label="Branch" value={t.branch} />
      <Wire d="M1057 245V278H972V353H1012" control active={beq} />
      <g className={beq ? "" : "alu-muted"}>
        <Solid paths={branchGate} tone="mid" crease="lo" />
        <text x="1050" y="380">AND</text>
      </g>
      <Wire d="M1099 375H1138V478H1057V514" active={beq} control />
      <Port x={960} y={531} width={194} label="PCSrc" value={t.pcSrc} />
    </Flowchart>
  );
}
