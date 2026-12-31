import type { Flat } from "../../kit/iso-kit";
import { Solid } from "../../kit/react/draw";
import { extrudeBlock } from "../datapathArt";
import { Flowchart } from "../Flowchart";
import { bits, hex } from "../riscv/model";
import type { Signals } from "./model";

const box = extrudeBlock([[156, 56], [306, 56], [306, 278], [156, 278]]);
const decoder = extrudeBlock([[90, 60], [178, 60], [178, 480], [90, 480]]);
const register = extrudeBlock([[378, -30], [544, -30], [544, 30], [378, 30]]);
const mux = extrudeBlock([[716, -104], [784, -74], [784, 74], [716, 104]]);
const gate = extrudeBlock([
  [248, -15],
  ...Array.from({ length: 25 }, (_, i): Flat => {
    const angle = Math.PI * i / 24;
    return [269 + 15 * Math.sin(angle), -15 * Math.cos(angle)];
  }),
  [248, 15],
]);

function Wire({ d, active = true, control = false, arrow = true }: {
  d: string; active?: boolean; control?: boolean; arrow?: boolean;
}) {
  return <path className={active ? "alu-wire" : "alu-wire alu-muted"} d={d}
    strokeDasharray={control ? "5 4" : undefined}
    markerEnd={arrow ? active ? "url(#rf-arrow)" : "url(#rf-muted)" : undefined} />;
}

export function Interface({ t }: { t: Signals }) {
  return (
    <Flowchart className="alu-circuit rf-box" viewBox="0 0 462 334"
      role="img" aria-label={`Three 5-bit addresses, one 32-bit write input and two 32-bit read outputs. Read 1 returns ${hex(t.read1)} from x${t.r1}. Read 2 returns ${hex(t.read2)} from x${t.r2}. Write address x${t.wr}. RegWrite ${Number(t.regWrite)}.`}>
      <defs>
        {["rf-arrow", "rf-muted"].map(id =>
          <marker key={id} id={id} markerWidth="8" markerHeight="8" refX="8" refY="4"
            markerUnits="userSpaceOnUse" orient="auto">
            <path fill={id === "rf-arrow" ? "#111" : "#bcbcbc"} d="M0 0L8 4L0 8Z" />
          </marker>)}
      </defs>
      <Solid paths={box} tone="mid" crease="lo" />
      <text x="231" y="22">RegWrite - {Number(t.regWrite)}</text>
      <Wire d="M231 30V56" control active={t.regWrite} />
      <text x="231" y="160" className="alu-selected">Register file</text>
      <text x="231" y="181" className="alu-caption">32 × 32 bits</text>
      {(["r1", "r2", "wr", "wd"] as const).map((name, i) => {
        const y = [86, 130, 208, 252][i];
        const value = name === "wd" ? t.data === null ? "—" : hex(t.data) : bits(t[name], 5);
        const active = name !== "wd" || (t.enable[t.wr] && t.data !== null);
        return (
          <g key={name}>
            <text x="8" y={y - 10} textAnchor="start" className={active ? "" : "alu-muted"}>{value}</text>
            <Wire d={`M8 ${y}H156`} active={active} />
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
    </Flowchart>
  );
}

export function Architecture({ t }: { t: Signals }) {
  const write = t.enable[t.wr] && t.data !== null;
  return (
    <Flowchart className="alu-circuit rf-architecture" viewBox="-12 -10 940 560"
      role="img" aria-labelledby="rf-title rf-desc">
      <title id="rf-title">Register file with a write decoder and two read multiplexers</title>
      <desc id="rf-desc">
        Decoder output {t.wr} is high. {write ? `x${t.wr} will capture write data on the rising edge.` : "No word will change."}
        The two multiplexers select x{t.r1} and x{t.r2} independently. Dots between rows represent omitted registers.
      </desc>

      <rect className="alu-enclosure" x="75" y="36" width="724" height="468" />
      <Solid paths={decoder} tone="mid" crease="lo" />
      <text x="134" y="281">5 to 32</text>
      <text x="134" y="302" className="alu-selected">Decoder</text>
      <text x="34" y="231">wr - x{t.wr}</text>
      <text x="34" y="255" className="alu-selected">{bits(t.wr, 5)}</text>
      <Wire d="M0 270H90" />

      {/* The decoder has a line for x0, but that output has no write gate. */}
      <Wire d="M178 71H206" control arrow={false} active={t.decoded[0]} />
      <path className={t.decoded[0] ? "alu-wire" : "alu-wire alu-muted"} d="M206 64V78" />
      <text x="160" y="76" textAnchor="end" className={t.decoded[0] ? "alu-selected" : "alu-muted"}>0</text>
      <text x="175" y="53" className="alu-caption">Unused</text>

      <text x="222" y="13">RegWrite - {Number(t.regWrite)}</text>
      <Wire d="M222 20V431" control active={t.regWrite} arrow={false} />
      <text x="325" y="13" textAnchor="start">wd - {t.data === null ? "—" : hex(t.data)}</text>
      <Wire d="M325 20V454" arrow={false} active={write} />
      <path className={write ? "alu-wire" : "alu-wire alu-muted"} d="M319 62l12 -12" />
      <text x="349" y="60" className="alu-caption">32</text>
      <text x="351" y="539">Clock ↑</text>
      <Wire d="M351 520V195" arrow={false} control />

      {t.rows.map((index, i) => {
        const y = 86 + i * 92;
        const enabled = t.enable[index];
        const selected = index === t.r1 || index === t.r2;
        const lane = 582 + i * 26;
        return (
          <g key={index}>
            {index !== 0 && <g transform={`translate(0 ${y})`}>
              <text x="160" y="-10" textAnchor="end" className={t.decoded[index] ? "alu-selected" : "alu-muted"}>{index}</text>
              <Wire d="M178 -9H248" control active={t.decoded[index]} />
              <Wire d="M222 -23H248" control active={t.regWrite} />
              {i < 4 && <circle cx="222" cy="-23" r="3.5" fill={t.regWrite ? "#111" : "#bbb"} />}
              <g transform="translate(0 -16)" className={enabled ? "" : "alu-muted"}>
                <Solid paths={gate} tone="mid" crease="lo" />
                <text x="264" y="5">{Number(enabled)}</text>
              </g>
              <Wire d="M284 -16H378" control active={enabled} />
              <Wire d="M325 0H378" active={write && enabled} />
              {i < 4 && <circle cx="325" cy="0" r="3.5" fill={write ? "#111" : "#bbb"} />}
              <Wire d="M351 17H378" control />
              {i > 1 && <circle cx="351" cy="17" r="3.5" />}
            </g>}
            <g transform={`translate(0 ${y})`}>
              {index > t.rows[i - 1] + 1 &&
                [-1, 0, 1].map(n => <circle key={n} cx="461" cy={-45 + n * 6} r="1.7" />)}
              <g className={enabled || selected ? "" : "alu-muted"}>
                <Solid paths={register} tone="mid" crease="lo" />
                {index !== 0 && <>
                  <text x="397" y="-11" className="alu-caption">EN</text>
                  <text x="392" y="5" className="alu-caption">D</text>
                  <path d="M378 10L387 17L378 24" className="alu-wire" />
                </>}
                <text x="470" y="-6" className="alu-selected">{index === 0 ? "x0 - fixed" : `x${index}`}</text>
                <text x="470" y="15">{hex(t.words[index])}</text>
                <text x="532" y="5" className="alu-caption">Q</text>
              </g>
            </g>

            {/* Each Q output has a private lane with a tap into each MUX. */}
            <Wire d={`M544 ${y}H${lane}`} active={selected} arrow={false} />
            <Wire d={`M${lane} ${y}V${72 + 40 * i}H716`} active={t.r1 === index} />
            <Wire d={`M${lane} ${y}V${308 + 40 * i}H716`} active={t.r2 === index} />
            <circle cx={lane} cy={y} r="3.5" fill={selected ? "#111" : "#bbb"} />
          </g>
        );
      })}

      {[t.r1, t.r2].map((address, i) => {
        const y = i === 0 ? 152 : 388;
        return (
          <g key={i}>
            <text x="750" y={i === 0 ? 13 : 539}>r{i + 1} - x{address} - {bits(address, 5)}</text>
            <Wire d={i === 0 ? "M750 20V63" : "M750 520V482"} control />
            <g transform={`translate(0 ${y})`}><Solid paths={mux} tone="mid" crease="lo" /></g>
            {t.rows.map((index, j) =>
              <text key={index} x="724" y={y - 75 + j * 40} textAnchor="start"
                className={index === address ? "alu-selected" : "alu-muted"}>{index}</text>)}
            {["M", "U", "X"].map((letter, j) =>
              <text key={letter} x="764" y={y - 15 + j * 20}>{letter}</text>)}
            <text x="862" y={y - 33}>Read {i + 1}</text>
            <text x="862" y={y - 11} className="alu-selected">{hex(i === 0 ? t.read1 : t.read2)}</text>
            <Wire d={`M784 ${y}H922`} />
            <text x="862" y={y + 22} className="alu-caption">32-to-1 MUX</text>
          </g>
        );
      })}
    </Flowchart>
  );
}
