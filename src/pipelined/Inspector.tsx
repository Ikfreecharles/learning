import { hex } from "../riscv/model";
import type { Frame } from "./model";
import type { explain } from "./explain";
import { fields } from "./fields";

const sections = ["Decisions", "IF/ID", "ID/EX", "EX/MEM", "MEM/WB"];
const groups = [
  [],
  ["PC", "PC + 4", "Word"],
  [
    "WB",
    "M",
    "EX",
    "PC",
    "rs1",
    "rs2",
    "Read data 1",
    "Read data 2",
    "Immediate",
    "Function",
    "rd",
  ],
  ["WB", "M", "PC", "Result", "Store", "rd"],
  ["WB", "Load", "Result", "rd"],
] as const;

export function Inspector({
  f,
  next,
  picked,
  select,
  notes,
}: {
  f: Frame;
  next?: Frame;
  picked: string;
  select: (name: string) => void;
  notes: ReturnType<typeof explain>;
}) {
  const [, id, , mem, wb] = f.slots;
  const [name, field] = picked.split(" · ");
  const stage = Math.max(0, sections.indexOf(name));
  const controls =
    f.saved || f.stall ? "Hold" : f.ifFlush ? "Redirect" : "Advance";
  const current = fields(f.slots[stage], f.bubbles[stage]);
  const after = next && fields(next.slots[stage], next.bubbles[stage]);
  if (stage === 1) {
    if (f.ifIdWord !== null) current.Word = hex(f.ifIdWord);
    if (after && next && next.ifIdWord !== null)
      after.Word = hex(next.ifIdWord);
  }
  return (
    <section className="pd-info" aria-label="Pipeline details">
      <nav aria-label="Compare pipeline registers">
        {sections.map((label, k) => (
          <button
            key={label}
            aria-pressed={stage === k}
            onClick={() => select(k ? label + " · " + groups[k][0] : "")}
          >
            {label}
          </button>
        ))}
        <span>Choose a register to compare both sides of the clock edge.</span>
      </nav>
      {stage ? (
        <div className="pd-table">
          <table>
            <thead>
              <tr>
                <th>{name} field</th>
                <th>Current cycle</th>
                <th>After the edge</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th>Instruction</th>
                <td>{f.slots[stage]?.i.text ?? f.bubbles[stage] ?? "Empty"}</td>
                <td>
                  {next
                    ? (next.slots[stage]?.i.text ??
                      next.bubbles[stage] ??
                      "Empty")
                    : "End of trace"}
                </td>
              </tr>
              {groups[stage].map((key) => (
                <tr
                  key={key}
                  data-selected={
                    key === field ||
                    (field === "Operands" && key.startsWith("Read data")) ||
                    (field === "Decode" &&
                      ["rs1", "rs2", "Immediate", "Function"].includes(key))
                  }
                >
                  <th>{key}</th>
                  <td>{current[key]}</td>
                  <td>{after?.[key] ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="pd-events">
          <section
            data-selected={["Exception unit", "SCAUSE", "SEPC"].includes(
              picked,
            )}
          >
            <h2>Exception unit</h2>
            <p>
              {f.trap
                ? f.trap.reason +
                  " in " +
                  f.trap.stage +
                  ". Save the cause and faulting PC at the edge."
                : f.saved
                  ? "Exception saved."
                  : f.requests.length
                    ? "Waiting for the older memory access."
                    : "No exception."}
            </p>
            <dl>
              <div>
                <dt>SCAUSE</dt>
                <dd>
                  {f.saved?.scause ?? "—"}
                  {f.trap && " → " + f.trap.cause}
                </dd>
              </div>
              <div>
                <dt>SEPC</dt>
                <dd>
                  {f.saved ? hex(f.saved.sepc) : "—"}
                  {f.trap && " → " + hex(f.trap.pc)}
                </dd>
              </div>
            </dl>
          </section>
          <section
            data-selected={[
              "Hazard detection",
              "Control MUX",
              "Interlock",
            ].includes(picked)}
          >
            <h2>Hazard detection</h2>
            <p>{notes.hazard}</p>
            <dl>
              {[
                ["PCWrite", Number(!f.stall && !f.saved) + " · " + controls],
                [
                  "IF/IDWrite",
                  f.saved || f.stall
                    ? "0 · Hold"
                    : f.ifFlush
                      ? "1 · Clear word"
                      : "1 · Capture",
                ],
                [
                  "Control MUX",
                  f.stall || f.idFlush
                    ? "Zero → ID/EX bubble"
                    : id
                      ? "Decoded controls"
                      : "No instruction",
                ],
                ["IF.Flush", Number(f.ifFlush)],
                ["ID.Flush", Number(f.idFlush)],
                ["EX.Flush", Number(f.exFlush)],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section>
            <h2>Architectural writes</h2>
            <p>
              {wb?.i.rd
                ? "Write x" +
                  wb.i.rd +
                  " = " +
                  (f.write | 0) +
                  " before decode reads the register file."
                : "No register update."}
            </p>
            {mem?.i.operation === "sw" && f.trap?.stage !== "MEM" && (
              <p>
                Write {mem.b | 0} to {hex(mem.result)} at the edge.
              </p>
            )}
            {mem?.i.operation === "lw" && f.trap?.stage !== "MEM" && (
              <p>
                Read {f.read | 0} at {hex(mem.result)} for the next write-back.
              </p>
            )}
            {notes.equation && (
              <>
                <h2>ALU calculation</h2>
                <p>{notes.equation}</p>
              </>
            )}
          </section>
        </div>
      )}
    </section>
  );
}
