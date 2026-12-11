import { useEffect, useRef, useState } from "react";
import { Line } from "../../kit/react/draw";
import { StudyHeader } from "../StudyHeader";
import "./pipeline.css";

const program = [
  { op: "lw", rd: 10, base: 1, offset: 40 },
  { op: "sub", rd: 11, a: 2, b: 3 },
  { op: "add", rd: 12, a: 3, b: 4 },
  { op: "lw", rd: 13, base: 1, offset: 48 },
  { op: "add", rd: 14, a: 5, b: 6 },
] as const;
type Instruction = (typeof program)[number];
function assembly(i: Instruction) {
  return i.op === "lw"
    ? `lw x${i.rd}, ${i.offset}(x${i.base})`
    : `${i.op} x${i.rd}, x${i.a}, x${i.b}`;
}
const stages = [
  { code: "IF", name: "Instruction fetch", unit: "IM", wires: "M67 35H100" },
  {
    code: "ID",
    name: "Decode and register read",
    unit: "Reg",
    wires: "M0 35H33 M67 27H100 M67 43H100",
  },
  {
    code: "EX",
    name: "Execution / address calculation",
    unit: "ALU",
    wires: "M0 27H27 M0 43H27 M73 35H100",
  },
  {
    code: "MEM",
    name: "Memory access",
    unit: "DM",
    wires: "M0 35H33 M67 35H100",
  },
  { code: "WB", name: "Register write-back", unit: "Reg", wires: "M0 35H33" },
] as const;
const registers = ["IF/ID", "ID/EX", "EX/MEM", "MEM/WB"] as const;

function payload(i: Instruction, stage: number) {
  const result =
    i.op === "lw"
      ? `address x${i.base} + ${i.offset}`
      : `result x${i.a} ${i.op === "add" ? "+" : "−"} x${i.b}`;
  switch (stage) {
    case 0:
      return `the fetched instruction word for ${assembly(i)} and its PC`;
    case 1:
      return i.op === "lw"
        ? `the value of x${i.base}, offset ${i.offset}, destination x${i.rd}, and load controls`
        : `the values of x${i.a} and x${i.b}, destination x${i.rd}, and ${i.op.toUpperCase()} controls`;
    case 2:
      return `the ALU ${result}, destination x${i.rd}, and the remaining memory and write-back controls`;
    default:
      return `${i.op === "lw" ? "the word read from memory" : "the ALU " + result}, destination x${i.rd}, and write-back controls`;
  }
}
const cycles = Array.from(
  { length: program.length + stages.length - 1 },
  (_, i) => i + 1,
);
function describe(i: Instruction, stage: number) {
  const load = i.op === "lw";
  switch (stage) {
    case 0:
      return "Fetch the instruction word from instruction memory.";
    case 1:
      return load
        ? `Read base register x${i.base} and decode the ${i.offset}-byte offset.`
        : `Read operands x${i.a} and x${i.b} from the register file.`;
    case 2:
      return load
        ? `Calculate the byte address x${i.base} + ${i.offset}.`
        : `Calculate x${i.a} ${i.op === "add" ? "+" : "−"} x${i.b} in the ALU.`;
    case 3:
      return load
        ? `Read one word from data memory at x${i.base} + ${i.offset}.`
        : "Pass the ALU result through MEM with data memory idle.";
    default:
      return `Write the ${load ? "loaded word" : "ALU result"} to x${i.rd} at the end of the cycle.`;
  }
}

export function PipelineStudy() {
  const [cycle, setCycle] = useState(5);
  const [selected, setSelected] = useState<number | null>(null);
  const [boundary, setBoundary] = useState(false);
  const [playing, setPlaying] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => {
      setCycle(cycle + 1);
      if (cycle + 1 === cycles.length) setPlaying(false);
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [cycle, playing]);
  useEffect(() => {
    const container = frame.current;
    const header = container?.querySelector<HTMLElement>(
      '[aria-current="step"]',
    );
    if (!container || !header || container.scrollWidth <= container.clientWidth)
      return;
    const right =
      header.getBoundingClientRect().right -
      container.getBoundingClientRect().right;
    const left =
      header.getBoundingClientRect().left -
      container.getBoundingClientRect().left -
      (container.querySelector("th")?.offsetWidth ?? 0);
    container.scrollLeft += right > 0 ? right : Math.min(left, 0);
  }, [cycle]);
  function inspect(next: number, row: number | null = null, latch = false) {
    setBoundary(latch);
    setPlaying(false);
    setCycle(next);
    setSelected(row);
  }
  const active = program
    .map((instruction, row) => ({ instruction, row, stage: cycle - row - 1 }))
    .filter(({ stage }) => stage >= 0 && stage < stages.length);
  return (
    <div className="pipeline">
      <StudyHeader current="pipeline" />
      <main>
        <header className="pl-intro">
          <p className="eyebrow">Study 02 / RISC-V pipeline</p>
          <h1>Five instructions in flight.</h1>
          <p>
            Select a hardware block to inspect its work. Select a vertical
            pipeline register to follow its data across the next clock edge.
          </p>
        </header>
        <div className="pl-toolbar">
          <button
            className="pl-play"
            onClick={() => {
              if (!playing && cycle === cycles.length) setCycle(1);
              setBoundary(false);
              setSelected(null);
              setPlaying(!playing);
            }}
          >
            {playing ? "Pause" : cycle === cycles.length ? "Replay" : "Play"}
          </button>
          <button disabled={cycle === 1} onClick={() => inspect(cycle - 1)}>
            ← Previous
          </button>
          <button
            disabled={cycle === cycles.length}
            onClick={() => inspect(cycle + 1)}
          >
            Next →
          </button>
          <span>
            Clock cycle {cycle} of {cycles.length}
          </span>
        </div>
        <div className="pl-frame" ref={frame}>
          <table aria-label="Five-stage pipeline timing chart">
            <thead>
              <tr>
                <th scope="col">Instruction</th>
                {cycles.map((n) => (
                  <th key={n} scope="col">
                    <button
                      aria-current={cycle === n ? "step" : undefined}
                      aria-label={`Inspect clock cycle ${n}`}
                      onClick={() => inspect(n)}
                    >
                      CC {n}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {program.map((i, row) => (
                <tr key={i.rd} data-selected={selected === row || undefined}>
                  <th scope="row">
                    <button
                      onClick={() =>
                        inspect(
                          Math.max(
                            row + 1,
                            Math.min(cycle, row + stages.length),
                          ),
                          row,
                        )
                      }
                    >
                      {assembly(i)}
                    </button>
                  </th>
                  {cycles.map((n) => {
                    const index = n - row - 1;
                    const stage = stages[index];
                    const chosen = n === cycle && row === selected;
                    const register = registers[index];
                    const memory = stage?.code === "MEM";
                    return (
                      <td key={n} data-current={n === cycle || undefined}>
                        {stage && (
                          <>
                            <button
                              className="pl-unit"
                              aria-label={`${assembly(i)}, cycle ${n}, ${stage.name}`}
                              aria-pressed={chosen && !boundary}
                              onClick={() => inspect(n, row)}
                            >
                              <svg
                                viewBox="0 0 100 70"
                                preserveAspectRatio="none"
                                aria-hidden="true"
                              >
                                <g
                                  className={
                                    memory && i.op !== "lw"
                                      ? "pl-idle"
                                      : undefined
                                  }
                                >
                                  <Line d={stage.wires} />
                                </g>
                                {memory && (
                                  <g
                                    className={
                                      i.op === "lw" ? "pl-idle" : undefined
                                    }
                                  >
                                    <Line d="M0 35H13V56H87V35H100" />
                                  </g>
                                )}
                                {index === 2 ? (
                                  <path
                                    className="pl-shape"
                                    d="M27 7L73 22V48L27 63V42L33 35L27 28Z"
                                  />
                                ) : (
                                  <g
                                    className={
                                      memory && i.op !== "lw"
                                        ? "pl-idle"
                                        : undefined
                                    }
                                  >
                                    <rect
                                      className="pl-shape"
                                      x="33"
                                      y="19"
                                      width="34"
                                      height="32"
                                    />
                                    {index !== 3 && (
                                      <rect
                                        x={index === 4 ? 33 : 50}
                                        y="20"
                                        width="16"
                                        height="30"
                                        fill="#ddd"
                                      />
                                    )}
                                  </g>
                                )}
                              </svg>
                              <span
                                className={
                                  memory && i.op !== "lw"
                                    ? "pl-idle"
                                    : undefined
                                }
                              >
                                {stage.unit}
                              </span>
                            </button>
                            {register && (
                              <button
                                className="pl-register"
                                title={register}
                                aria-label={`${register} register after cycle ${n} for ${assembly(i)}`}
                                aria-pressed={chosen && boundary}
                                onClick={() => inspect(n, row, true)}
                              />
                            )}
                          </>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <section aria-live="polite" className="pl-detail">
          <h2>Cycle {cycle}</h2>
          <p>
            {active.length}{" "}
            {active.length === 1 ? "instruction" : "instructions"} in flight
            {active.length === 5 ? " · all five stages occupied" : ""}
          </p>
          {boundary && selected !== null && (
            <div className="pl-handoff">
              <b>
                {registers[cycle - selected - 1]} ·{" "}
                {assembly(program[selected])}
              </b>
              <p>
                At the end of cycle {cycle}, this register captures{" "}
                {payload(program[selected], cycle - selected - 1)}. The{" "}
                {stages[cycle - selected].code} stage receives it in cycle{" "}
                {cycle + 1}.
              </p>
              <button onClick={() => inspect(cycle + 1, selected)}>
                Follow to {stages[cycle - selected].code} →
              </button>
            </div>
          )}
          {!boundary && selected !== null && cycle - selected > 1 && (
            <p>
              Input from {registers[cycle - selected - 2]} at the end of cycle{" "}
              {cycle - 1}: {payload(program[selected], cycle - selected - 2)}.
            </p>
          )}
          <ul>
            {active.map(({ instruction, row, stage }) => (
              <li key={row} data-selected={selected === row || undefined}>
                <strong>{stages[stage].code}</strong>
                <span>{assembly(instruction)}</span>
                <span>
                  <b>{stages[stage].name}.</b> {describe(instruction, stage)}
                </span>
              </li>
            ))}
          </ul>
        </section>
        <p className="pl-note">
          One instruction enters per cycle. Instruction fetch and load data
          access use separate memories, preventing a structural hazard when both
          occur in the same cycle. The loads both read x1, and two arithmetic
          instructions read x3. Every destination is in x10–x14 and every source
          is in x1–x6. No later instruction consumes an earlier result, so
          forwarding stays idle and there are no data stalls. The fifth
          instruction finishes in cycle 9.
        </p>
      </main>
    </div>
  );
}
