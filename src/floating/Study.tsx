import { useState } from "react";
import { hex } from "../riscv/model";
import { StudyHeader } from "../StudyHeader";
import { calculate, decode, operators, parseInput, type Operation, type Word } from "./model";
import "./study.css";

type Setup = { op: Operation; a: string; b: string };
const examples: (Setup & { title: string })[] = [
  { title: "Align and add", op: "FADD.S", a: "6.5", b: "2.75" },
  { title: "Cancellation", op: "FSUB.S", a: "0.5", b: "0.4375" },
  { title: "Negative product", op: "FMUL.S", a: "-1.5", b: "2.5" },
  { title: "Repeating fraction", op: "FDIV.S", a: "1", b: "3" },
  { title: "Halfway between values", op: "FADD.S", a: "1", b: "5.9604644775390625e-8" },
];

function Scientific({ digits, power, negative = false }: {
  digits: string; power: number; negative?: boolean;
}) {
  return <span>{negative && "−"}{digits}<sub>2</sub> × 2<sup>{power}</sup></span>;
}

function Fields({ word, register }: { word: Word; register: number }) {
  const { field, sign, fraction, special, exponent } = word;
  return (
    <div className="float-explain" aria-live="polite">
      <div>
        <b>Sign · bit 31</b>
        <p>{sign} → {sign ? "negative" : "positive"}</p>
        <small>{word.kind === "NaN" ? "The sign has no numeric meaning for NaN." :
          "The sign bit multiplies the magnitude by " + (sign ? "−1." : "+1.")}</small>
      </div>
      <div>
        <b>Exponent · bits 30–23</b>
        <p>{word.digits.slice(1, 9)}<sub>2</sub> = {field}</p>
        <small>{special ? "All ones reserve this word for infinity or NaN." :
          field ? <>Subtract the bias of 127. The power is {field} − 127 = {exponent}.</> :
          "An all-zero exponent field uses the minimum normal power, −126."}</small>
      </div>
      <div>
        <b>Fraction · bits 22–0</b>
        <p>{special ? (fraction ? "Nonzero fraction → NaN" : "Zero fraction → infinity") :
          <>{fraction} / 2<sup>23</sup> = {fraction / 2 ** 23}</>}</p>
        <small>{special ? "There is no finite significand." :
          field ? "The leading 1 is implicit. Only the bits after the binary point are stored." :
          "The leading bit is 0 for zero and subnormal numbers."}</small>
      </div>
      <div>
        <b>Value of f{register} · {word.kind}</b>
        <p>{special || word.zero ? word.decimal :
          <Scientific digits={word.significand} power={exponent} negative={!!sign} />}</p>
        <small>{special ? "This encoding has no finite decimal value." : word.zero ? "Signed zero" :
          <>{sign ? "−" : ""}({field ? 1 : 0} + {fraction / 2 ** 23}) × 2<sup>{exponent}</sup> = {word.decimal}</>}</small>
      </div>
    </div>
  );
}

export default function FloatingStudy() {
  const [setup, setSetup] = useState<Setup>(examples[0]);
  const [selected, setSelected] = useState(0);
  const left = parseInput(setup.a);
  const right = parseInput(setup.b);
  const a = left === null ? null : decode(left);
  const b = right === null ? null : decode(right);
  const trace = a && b ? calculate(setup.op, a, b) : null;
  const words = a && b && trace ? [a, b, trace.result] : [];
  const preset = examples.findIndex(item =>
    item.op === setup.op && item.a === setup.a && item.b === setup.b);
  return (
    <div className="float-study">
      <StudyHeader current="floating" />
      <main>
        <header className="float-title">
          <div>
            <p className="eyebrow"><span />STUDY 05 / RISC-V</p>
            <h1>Floating-point representation and arithmetic.</h1>
          </div>
          <label>Example
            <select value={preset} onChange={event => {
              setSetup(examples[Number(event.target.value)]);
              setSelected(0);
            }}>
              {preset < 0 && <option value="-1" disabled>Custom</option>}
              {examples.map((item, index) => <option key={item.title} value={index}>{item.title}</option>)}
            </select>
          </label>
        </header>
        <section className="float-inputs" aria-label="RISC-V calculation">
          <label>Instruction
            <select value={setup.op} onChange={event => setSetup({ ...setup, op: event.target.value as Operation })}>
              {Object.entries(operators).map(([op, symbol]) => <option key={op} value={op}>{op}  {symbol}</option>)}
            </select>
          </label>
          {(["a", "b"] as const).map((key, index) =>
            <label key={key}>Operand · f{index + 1}
              <input value={setup[key]} spellCheck={false} aria-invalid={(index ? right : left) === null}
                maxLength={180} onFocus={() => setSelected(index)}
                onChange={event => setSetup({ ...setup, [key]: event.target.value })} />
            </label>)}
          <div><span>Result · f3</span><output>{trace?.result.decimal ?? "—"}</output></div>
          <button onClick={() => { setSetup(examples[0]); setSelected(0); }}>Reset</button>
        </section>
        {a && b && trace ? <>
          <section className="float-section">
            <div className="float-heading">
              <h2>IEEE 754 single precision</h2>
              <span>Select a register to decode it. Toggle any bit in f1 or f2.</span>
            </div>
            <div className="float-layout">
              <div className="float-row float-labels" aria-hidden="true">
                <span>Register</span><span>Sign</span><span>Exponent · 8 bits</span>
                <span>Fraction · 23 bits</span><span>Hexadecimal</span>
              </div>
              {words.map((word, i) =>
                <div className="float-row" key={i}>
                  <button className="float-reg" aria-pressed={i === selected}
                    onClick={() => setSelected(i)}>f{i + 1}</button>
                  {["Sign", "Exponent", "Fraction"].map((field, j) => {
                    const start = [0, 1, 9][j];
                    const digits = word.digits.slice(start, [1, 9, 32][j]);
                    return <div key={field} className="float-field" data-field={field}>
                      {digits.split("").map((digit, k) => {
                        const bit = 31 - start - k;
                        return i === 2 ? <span key={bit}>{digit}</span> :
                          <button key={bit} aria-pressed={digit === "1"} title={"Toggle bit " + bit}
                            aria-label={"f" + (i + 1) + " " + field + " bit " + bit}
                            onClick={() => {
                              const changed = decode((word.word ^ (1 << bit)) >>> 0);
                              setSelected(i);
                              setSetup({ ...setup, [i ? "b" : "a"]: changed.special ? hex(changed.word) : changed.decimal });
                            }}>{digit}</button>;
                      })}
                    </div>;
                  })}
                  <code>{word.hex}</code>
                </div>)}
            </div>
            <Fields word={words[selected]} register={selected + 1} />
          </section>
        </> : <p role="alert">Enter a decimal number or a 32-bit hexadecimal word such as 0x3F800000.</p>}
        <footer>
          <p>The RISC-V F extension uses 32-bit operands here. Decimal inputs and results round to nearest, ties to even (rne).
            An ellipsis marks a shortened binary expansion.</p>
          <a href="https://www.oreilly.com/library/view/computer-organization-and/9780128122761/xhtml/chp003.xhtml">
            Computer Organization and Design, RISC-V Edition §3.5</a> ·{" "}
          <a href="https://docs.riscv.org/reference/isa/unpriv/f-st-ext.html">RISC-V F extension</a>
        </footer>
      </main>
    </div>
  );
}
