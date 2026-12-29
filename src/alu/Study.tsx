import { useState } from "react";
import { StudyHeader } from "../StudyHeader";
import { Circuit } from "./Circuit";
import { evaluate, select, type Bit, type Operation } from "./model";
import "./study.css";

const initial = { A: 1, B: 0, CarryIn: 1, Ainvert: 0, Binvert: 0 } satisfies Record<string, Bit>;
type Inputs = Record<keyof typeof initial, Bit>;

export default function AluStudy() {
  const [inputs, setInputs] = useState<Inputs>(initial);
  const [operation, setOperation] = useState<Operation>("ADD");
  const t = evaluate(inputs.A, inputs.B, inputs.CarryIn, operation, inputs.Ainvert, inputs.Binvert);
  const controls = { ...inputs, CarryIn: t.carryIn, Ainvert: t.ainvert, Binvert: t.binvert };
  const path = t.selector === "10" ? "Sum" : operation;
  return (
    <div className="alu-study">
      <StudyHeader current="alu" />
      <main>
        <header className="alu-intro">
          <p className="eyebrow"><span />STUDY 06 / ARITHMETIC LOGIC UNIT</p>
          <h1>Inside a 1-bit ALU.</h1>
          <p>Toggle A and B. The input MUXes pass each bit or its inverse to the gates as a and b. Operation selects the result.</p>
        </header>
        <div className="alu-toolbar">
          <div role="group" aria-label="Input bits">
            {(["A", "B", "CarryIn", "Ainvert", "Binvert"] as const).map(name =>
              <button key={name} aria-label={name} aria-pressed={!!controls[name]}
                disabled={t.subtracting && name !== "A" && name !== "B"}
                onClick={() => setInputs({ ...inputs, [name]: inputs[name] ? 0 : 1 })}>
                {name}<b>{controls[name]}</b>
              </button>)}
          </div>
          <div role="group" aria-label="Operation">
            {(["AND", "OR", "ADD", "SUB", "Less"] as const).map(op =>
              <button key={op} aria-pressed={operation === op}
                onClick={() => setOperation(op)}>
                {op}<span>{select[op]}</span>
              </button>)}
          </div>
          <output aria-live="polite">
            <span>Result <b>{t.result}</b></span>
            <span>CarryOut <b>{t.carryOut}</b></span>
            <span>Overflow <b>{t.overflow}</b></span>
          </output>
          <button className="alu-reset" onClick={() => {
            setInputs(initial);
            setOperation("ADD");
          }}>Reset</button>
        </div>

        <div className="alu-layout">
          <div className="alu-figure" role="region" aria-label="ALU circuit">
            <Circuit t={t} />
          </div>
          <aside className="alu-notes">
            <div className="alu-legend">
              <span>Data</span><span>Operation / invert</span><span>Unselected path</span><span>Junction</span>
            </div>
            <section>
              <h2>Full adder</h2>
              <p className="alu-equation">
                CarryOut = <span>(b · CarryIn)</span> + <span>(a · CarryIn)</span> + <span>(a · b)</span>
              </p>
            </section>
            <section>
              <h2>Output selection</h2>
              <p className="alu-equation">Operation {t.selector} → {path} → Result {t.result}</p>
              <p>{t.subtracting ?
                "SUB and Less hold Ainvert at 0, Binvert at 1 and CarryIn at 1 to compute A − B. SUB passes the sum bit. Less passes Set." :
                operation === "ADD" ?
                `The adder computes ${t.a} + ${t.b} + ${t.carryIn} = ${t.a + t.b + t.carryIn}. The MUX passes the low bit to Result.` :
                `The MUX passes ${t.a} ${operation} ${t.b} to Result. CarryIn only affects the arithmetic path.`}</p>
            </section>
            <section>
              <h2>Signed comparison</h2>
              <p className="alu-equation">Overflow = {t.overflow}</p>
              <p>Binvert tells the detector whether the B MUX inverted the input.
                Overflow occurs when a and b match and Sum differs from CarryOut.</p>
              <p className="alu-equation">Set = Sum ⊕ Overflow = {t.set}</p>
              <p>In one-bit two’s complement, 1 means −1 and 0 means 0. {t.subtracting ?
                `A is ${inputs.A ? "−1" : "0"} and B is ${inputs.B ? "−1" : "0"}. ${t.overflow ? "The difference +1 overflows. Set corrects the sign bit from 1 to 0." : t.set ? "A is less than B, so Set is 1." : "A equals B, so Set is 0."}` :
                "Choose Less to subtract B from A and test whether A is smaller. Set corrects the sign bit if the difference overflows."}</p>
            </section>
          </aside>
        </div>
      </main>
    </div>
  );
}
