import { type Flat } from "../../kit/iso-kit";
import { Solid } from "../../kit/react/draw";
import { extrudeBlock } from "../datapathArt";
import { Flowchart } from "../Flowchart";
import type { Signals } from "./model";

// The carry OR has a third input at y = 0 between the two inputs at y = ±14.
const andShape = extrudeBlock([
  [0, -34],
  ...Array.from({ length: 33 }, (_, i): Flat => {
    const theta = Math.PI * i / 32;
    return [64 + 34 * Math.sin(theta), -34 * Math.cos(theta)];
  }),
  [0, 34],
]);

// The OR and XOR share the same curved input edge. The XOR has a second arc.
const orOutline: Flat[] = [];
for (let i = 0; i < 32; i++) {
  const t = i / 32;
  orOutline.push([114 * t - 16 * t * t, -34 + 34 * t * t]);
}
const orShape = extrudeBlock([
  ...orOutline, [98, 0],
  ...orOutline.slice().reverse().map(([x, y]): Flat => [x, -y]),
  ...Array.from({ length: 33 }, (_, i): Flat => {
    const t = (i + 1) / 34;
    return [72 * t * (1 - t), 34 - 68 * t];
  }),
], false);
const inputMux = extrudeBlock([[176, -52], [226, -34], [226, 34], [176, 52]]);
const inverter = extrudeBlock([[111, 4], [144, 23], [111, 42]]);
const muxShape = extrudeBlock([[852, 47], [916, 79], [916, 388], [852, 420]]);
const detector = extrudeBlock([[120, 718], [920, 718], [920, 784], [120, 784]]);

function Gate({ x, y, kind, muted = false }: {
  x: number; y: number; kind: "AND" | "OR" | "XOR"; muted?: boolean;
}) {
  return (
    <g transform={'translate(' + x + ' ' + y + ')'} className={muted ? "alu-muted" : undefined}>
      {kind === "XOR" && <path className="alu-arc" d="M-9 -34Q27 0 -9 34" />}
      <Solid paths={kind === "AND" ? andShape : orShape} tone="mid" crease="lo" />
      <text x={kind === "AND" ? 45 : 50} y="5">{kind}</text>
    </g>
  );
}

function Wire({ d, muted = false }: { d: string; muted?: boolean }) {
  return <path className={muted ? "alu-wire alu-muted" : "alu-wire"} d={d}
    markerEnd={muted ? "url(#alu-inactive)" : "url(#alu-arrow)"} />;
}

export function Circuit({ t }: { t: Signals }) {
  const logicAnd = t.operation === "AND";
  const logicOr = t.operation === "OR";
  const arithmetic = t.selector === "10";
  const less = t.operation === "Less";
  return (
    <Flowchart className="alu-circuit" viewBox="-126 -56 1336 882"
      role="img" aria-labelledby="alu-title alu-description">
      <title id="alu-title">1-bit ALU with a gate-level full adder</title>
      <desc id="alu-description">
        A is {t.inputA}, B is {t.inputB}, CarryIn is {t.carryIn}.
        Ainvert is {t.ainvert} and Binvert is {t.binvert}, giving a = {t.a} and b = {t.b}.
        AND gives {t.and}, OR gives {t.or}. The first XOR gives {t.partial}.
        The second XOR gives sum {t.sum}. b AND CarryIn gives {t.bCarryIn},
        a AND CarryIn gives {t.aCarryIn}, and a AND b gives {t.ab}.
        The three-input OR gives CarryOut {t.carryOut}.
        The overflow detector takes Binvert, a, b, Sum and CarryOut. Overflow is {t.overflow}.
        Set is {t.set} and connects to the external Less input.
        Operation {t.selector} gives Result {t.result} for {t.operation}.
      </desc>
      <defs>
        {["alu-arrow", "alu-inactive"].map(id =>
          <marker key={id} id={id} markerWidth="9" markerHeight="9" refX="9" refY="4.5"
            markerUnits="userSpaceOnUse" orient="auto">
            <path fill={id === "alu-arrow" ? "#111" : "#bcbcbc"} d="M0 0L9 4.5L0 9Z" />
          </marker>)}
      </defs>

      <rect className="alu-enclosure" x="48" y="12" width="954" height="794" />
      <text className="alu-caption alu-selected" x="66" y="39" textAnchor="start">1-BIT ALU</text>
      <rect className="alu-boundary" x="318" y="249" width="480" height="428" />
      <text className="alu-caption" x="336" y="271" textAnchor="start">FULL ADDER</text>

      {/* Each input branches into a direct path and an inverter before its MUX. */}
      {(["A", "B"] as const).map(name => {
        const first = name === "A";
        const invert = first ? t.ainvert : t.binvert;
        return (
          <g key={name} transform={`translate(0 ${first ? 95 : 235})`}>
            <path className="alu-wire" d="M22 -23H97" />
            <Wire d="M97 -23H176" muted={!!invert} />
            <Wire d="M97 -23V23H111" muted={!invert} />
            <circle cx="97" cy="-23" r="4" />
            <g className={invert ? "" : "alu-muted"}>
              <Solid paths={inverter} tone="mid" crease="lo" />
              <circle cx="149" cy="23" r="5" className="alu-inverter" />
            </g>
            <Wire d="M154 23H176" muted={!invert} />
            <Solid paths={inputMux} tone="mid" crease="lo" />
            <text x="190" y="-18" className={invert ? "alu-muted" : "alu-selected"}>0</text>
            <text x="201" y="5">MUX</text>
            <text x="190" y="28" className={invert ? "alu-selected" : "alu-muted"}>1</text>
            <text x="251" y="-12">{first ? "a" : "b"} - {first ? t.a : t.b}</text>
          </g>
        );
      })}

      <path className="alu-wire" d="M201 -14V52" strokeDasharray="5 4" markerEnd="url(#alu-arrow)" />
      <path className="alu-wire" d="M22 163H201V192" strokeDasharray="5 4" markerEnd="url(#alu-arrow)" />
      <path className="alu-wire" d="M226 95H276V609 M226 235H300V123 M300 235V637" />
      <Wire d="M276 95H375" muted={!logicAnd} />
      <Wire d="M300 123H375" muted={!logicAnd} />
      <Wire d="M276 187H390" muted={!logicOr} />
      <Wire d="M300 215H390" muted={!logicOr} />
      <Wire d="M276 298H381" />
      <Wire d="M300 326H381" />
      {[95, 187, 298, 512, 609].map(y => <circle key={y} cx="276" cy={y} r="4" />)}
      {[215, 235, 326, 415, 637].map(y => <circle key={y} cx="300" cy={y} r="4" />)}

      <Gate kind="AND" x={375} y={109} muted={!logicAnd} />
      <Gate kind="OR" x={375} y={201} muted={!logicOr} />
      <Wire d="M473 109H852" muted={!logicAnd} />
      <Wire d="M473 201H852" muted={!logicOr} />
      <text x="659" y="95" className={logicAnd ? "" : "alu-muted"}>a AND b - {t.and}</text>
      <text x="659" y="187" className={logicOr ? "" : "alu-muted"}>a OR b - {t.or}</text>

      <Gate kind="XOR" x={375} y={312} />
      <Wire d="M473 312H497V298H601" />
      <Wire d="M22 372H545V326H601" />
      <text x="511" y="273">a XOR b - {t.partial}</text>
      <Gate kind="XOR" x={595} y={312} />
      <path className="alu-wire" d="M693 312H812" />
      <Wire d="M812 312H852" muted={!arithmetic} />
      <text x="748" y="298">Sum - {t.sum}</text>

      {/* CarryOut uses the three pairwise products in equation order. */}
      <path className="alu-wire" d="M343 372V540" />
      <circle cx="343" cy="372" r="4" />
      <circle cx="343" cy="443" r="4" />
      <Wire d="M300 415H385" />
      <Wire d="M343 443H385" />
      <Wire d="M276 512H385" />
      <Wire d="M343 540H385" />
      <Wire d="M276 609H385" />
      <Wire d="M300 637H385" />
      <Gate kind="AND" x={385} y={429} />
      <Gate kind="AND" x={385} y={526} />
      <Gate kind="AND" x={385} y={623} />
      <Wire d="M483 429H660V512H695" />
      <Wire d="M483 526H698" />
      <Wire d="M483 623H660V540H695" />
      <text x="571" y="415">b · CarryIn = {t.bCarryIn}</text>
      <text x="571" y="512">a · CarryIn = {t.aCarryIn}</text>
      <text x="571" y="609">a · b = {t.ab}</text>
      <Gate kind="OR" x={680} y={526} />
      <Wire d="M778 526H838V541H1036" />

      {/* Branch from the selected operands, the adder outputs and the Binvert control. */}
      <path className="alu-wire" d="M74 163V697H185V718" strokeDasharray="5 4"
        markerEnd="url(#alu-arrow)" />
      <circle cx="74" cy="163" r="4" />
      <Wire d="M276 609V718" />
      <Wire d="M300 637V697H402V718" />
      <Wire d="M812 474V697H679V718" />
      <circle cx="812" cy="474" r="4" />
      <Wire d="M838 541V718" />
      <circle cx="838" cy="541" r="4" />
      <Solid paths={detector} tone="mid" crease="lo" />
      <text x="185" y="742">Binvert {t.binvert}</text>
      <text x="276" y="742">a {t.a}</text>
      <text x="402" y="742">b {t.b}</text>
      <text x="679" y="742">Sum {t.sum}</text>
      <text x="838" y="742">CarryOut {t.carryOut}</text>
      <text x="520" y="770" className="alu-selected">Overflow detection</text>
      <Wire d="M920 751H1036" />

      {/* This one-bit word connects its sign-bit output to its low-bit Less input. */}
      <Wire d="M812 312V474H886" />
      <circle cx="812" cy="312" r="4" />
      <Wire d="M964 751V573H861V502H886" />
      <circle cx="964" cy="751" r="4" />
      <Gate kind="XOR" x={880} y={488} />
      <Wire d="M978 488H1036" />
      <Wire d="M1170 488H1192V439H1170" muted={!less} />
      <Wire d="M1036 439H841V390H852" muted={!less} />

      <path className="alu-wire" d="M884 -14V63" strokeDasharray="5 4"
        markerEnd="url(#alu-arrow)" />
      <Solid paths={muxShape} tone="mid" crease="lo" />
      <text x="872" y="114" className={logicAnd ? "alu-selected" : "alu-muted"}>00</text>
      <text x="872" y="206" className={logicOr ? "alu-selected" : "alu-muted"}>01</text>
      <text x="872" y="317" className={arithmetic ? "alu-selected" : "alu-muted"}>10</text>
      <text x="872" y="395" className={less ? "alu-selected" : "alu-muted"}>11</text>
      <text x="884" y="259">MUX</text>
      <Wire d="M916 254H1036" />

      {([
        ["A", t.inputA, -112, 72, 134],
        ["B", t.inputB, -112, 212, 134],
        ["CarryIn", t.carryIn, -112, 372, 134],
        ["Ainvert", t.ainvert, 134, -33, 134],
        ["Binvert", t.binvert, -112, 163, 134],
        ["Operation", t.selector, 798, -33, 172],
        ["Result", t.result, 1036, 254, 134],
        ["Less", t.set, 1036, 439, 134],
        ["Set", t.set, 1036, 488, 134],
        ["CarryOut", t.carryOut, 1036, 541, 134],
        ["Overflow", t.overflow, 1036, 751, 134],
      ] as const).map(([label, value, x, y, width]) =>
        <g key={label} className="alu-port">
          <rect x={x} y={y - 19} width={width} height="38" />
          <text textAnchor="start" x={x + 11} y={y + 5}>{label}</text>
          <text className="alu-selected" textAnchor="end" x={x + width - 10} y={y + 5}>{value}</text>
        </g>)}
    </Flowchart>
  );
}
