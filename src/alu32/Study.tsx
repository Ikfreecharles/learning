import { useState } from "react";
import { StudyHeader } from "../StudyHeader";
import { bits, hex, parseWord } from "../riscv/model";
import { Circuit } from "./Circuit";
import { evaluateWord, operations, type Operation } from "./model";
import "../alu/study.css";
import "./study.css";

const examples = [
  ["Equal words", "BEQ", "42", "42"],
  ["Bit 16 differs", "BEQ", "0x0001002A", "42"],
  ["Carry chain", "ADD", "0xFFFFFFFF", "1"],
  ["Signed overflow", "SLT", "-2147483648", "1"],
] as const;

export default function Alu32Study() {
  const [inputs, setInputs] = useState({ A: "42", B: "42" });
  const [operation, setOperation] = useState<Operation>("BEQ");
  const a = parseWord(inputs.A);
  const b = parseWord(inputs.B);
  const t = a === null || b === null ? null : evaluateWord(a, b, operation);

  return (
    <div className="alu-study word-study">
      <StudyHeader current="alu32" />
      <main>
        <header className="alu-intro">
          <p className="eyebrow"><span />STUDY 07 / ARITHMETIC LOGIC UNIT</p>
          <h1>Inside a 32-bit ALU.</h1>
          <p>Each of the 32 slices handles one bit. Follow the carry from bit 0 to bit 31, or try BEQ to see how the ALU checks equality.</p>
        </header>
        <div className="alu-toolbar">
          {(["A", "B"] as const).map(name =>
            <label key={name}>{name}
              <input value={inputs[name]} spellCheck={false} autoComplete="off"
                aria-invalid={(name === "A" ? a : b) === null}
                aria-describedby={t ? undefined : "word-error"}
                onChange={event => setInputs({ ...inputs, [name]: event.target.value })} />
            </label>)}
          <div role="group" aria-label="Operation">
            {operations.map(op =>
              <button key={op} aria-pressed={operation === op} onClick={() => setOperation(op)}>
                {op}
              </button>)}
          </div>
          <output aria-live="polite">
            <span>Result <b>{t ? hex(t.result) : "—"}</b></span>
            <span>Zero <b>{t?.zero ?? "—"}</b></span>
          </output>
          <button className="alu-reset" onClick={() => {
            setInputs({ A: "42", B: "42" });
            setOperation("BEQ");
          }}>Reset</button>
        </div>

        <div className="alu-layout">
          <div className="alu-figure" role="region" aria-label="32-bit ALU circuit">
            {t ? <Circuit t={t} /> :
              <p id="word-error" role="alert">Enter a 32-bit word for {a === null ? "A" : "B"}.
                Use decimal (−2147483648 to 4294967295) or hex (0x0 to 0xFFFFFFFF).</p>}
          </div>
          <aside className="alu-notes">
            <div className="alu-legend">
              <span>Data</span><span>Control</span><span>Inactive</span><span>Junction</span>
            </div>
            {t && <>
              <section>
                <h2>{operation === "BEQ" ? (t.pcSrc ? "Branch taken" : "Branch not taken") :
                  operation === "SLT" ? "Signed comparison" :
                  operation === "ADD" || operation === "SUB" ? "Carry propagation" : "Bitwise logic"}</h2>
                {operation === "BEQ" ? <>
                  <p className="alu-equation">PCSrc = Branch AND Zero = {t.pcSrc}</p>
                  <p>BEQ subtracts B from A. {t.zero ?
                    "All 32 result bits are 0, so the NOR gate outputs 1. With Branch enabled, the processor selects the branch target." :
                    `Result bit ${t.results.indexOf(1)} is 1, so the NOR gate outputs 0. The processor continues at PC + 4.`}
                    {" "}The difference stays in the datapath. BEQ writes no register.</p>
                </> : operation === "SLT" ? <>
                  <p className="alu-equation">Set = Sum[31] ⊕ Overflow = {t.slices[31].sum} ⊕ {t.overflow} = {t.set}</p>
                  <p>{t.inputA | 0} is {t.set ? "" : "not "}less than {t.inputB | 0}.
                    {" "}{t.overflow ? "Overflow reverses the sign of the wrapped difference. " : ""}
                    Set feeds Less at bit 0. Every other Less input is tied to 0.</p>
                </> : t.arithmetic ? <>
                  <p className="alu-equation">CarryOut = {t.carryOut} - Signed overflow = {t.overflow}</p>
                  <p>{operation === "ADD" ? "Bit 0 starts with CarryIn = 0." :
                    "Binvert flips every bit of B. Bit 0 adds the initial 1 to complete two’s complement subtraction."}
                    {" "}Each slice passes its carry to the next. The result keeps the low 32 bits.</p>
                </> : <>
                  <p className="alu-equation">A {operation} B = {hex(t.result)}</p>
                  <p>Each output bit is 1 when {operation === "AND" ? "both input bits are" : "at least one input bit is"} 1.
                    {" "}The selected path uses no carry. Zero still tests the result, but Branch is off.</p>
                </>}
              </section>
              <section>
                <h2>Bit values</h2>
                <div className="word-bits">
                  <span /><span>31–24</span><span>23–16</span><span>15–8</span><span>7–0</span>
                  {([["A", t.inputA], ["B", t.inputB], ["Result", t.result]] as const).map(([name, value]) =>
                    <div className="word-row" key={name}>
                      <span>{name}</span>
                      {[24, 16, 8, 0].map(shift => {
                        const byte = bits((value >>> shift) & 255, 8);
                        return <span key={shift}>{name === "Result" && t.branch ?
                          [...byte].map((bit, index) => bit === "1" ?
                            <mark key={index} title={`Bit ${shift + 7 - index}`}>1</mark> : bit) : byte}</span>;
                      })}
                    </div>)}
                </div>
                <p>Bits 3–30 share one row in the drawing. All 28 slices contribute to the result and the zero test.</p>
              </section>
            </>}
            <section>
              <h2>Try an example</h2>
              <div className="word-examples">
                {examples.map(([label, op, A, B]) =>
                  <button key={label} onClick={() => {
                    setInputs({ A, B });
                    setOperation(op);
                  }}>{label}</button>)}
              </div>
              <p>Edit A and B in decimal or 0x hex. <a href="#alu">Inside a single slice ↗</a></p>
            </section>
          </aside>
        </div>
      </main>
    </div>
  );
}
