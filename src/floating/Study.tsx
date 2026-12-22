import { useState } from "react";
import { hex } from "../riscv/model";
import { StudyHeader } from "../StudyHeader";
import { binary, calculate, decode, operators, parseInput, type Operation, type Word } from "./model";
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

function Arithmetic({ a, b, op, result, work }: SetupForCalculation) {
  const symbol = operators[op];
  if (!work) {
    return <p className="float-special">{a.decimal} {symbol} ({b.decimal}) = {result.decimal}.{" "}
      {result.kind === "NaN" ? "An undefined operation or a NaN input gives the canonical quiet NaN." :
        b.zero && !a.special ? "A nonzero finite number divided by signed zero gives signed infinity." :
        "An infinite operand determines the result. The ordinary significand calculation does not apply."}</p>;
  }
  const { add, base, delta, shift, rounded, negative, zero } = work;
  const times = op === "FMUL.S";
  const places = Math.max(work.first.length, work.second.length);
  const sumPlaces = Math.max(places - 2, work.raw.split(".")[1].length);
  const firstPlaces = a.digits.slice(9).split("").flatMap((bit, index) =>
    bit === "1" ? [a.exponent - index - 1] : []);
  if (a.field) firstPlaces.unshift(a.exponent);
  const number = (word: Word) => word.zero ? word.decimal :
    <Scientific digits={word.significand} power={word.exponent} negative={!!word.sign} />;
  return (
    <ol className="float-method">
      <li>
        <h3>Convert to binary</h3>
        <div>
          {[a, b].map((x, i) => <div key={i}>
            f{i + 1} = {x.decimal} = {x.sign ? "−" : ""}{binary(x.mantissa, 1n, x.exponent - 23)}<sub>2</sub>
          </div>)}
        </div>
        <p>Each place left of the binary point doubles in value. To the right, the places are ½, ¼, ⅛ and so on.
          {firstPlaces.length > 0 && firstPlaces.length <= 5 && <> The 1s in f1 contribute{" "}
            {firstPlaces.map((power, index) => <span key={power}>{index > 0 && " + "}2<sup>{power}</sup></span>)}{" "}
            to its magnitude.</>}</p>
      </li>
      <li>
        <h3>Normalize the operands</h3>
        <div><div>f1 = {number(a)}</div><div>f2 = {number(b)}</div></div>
        <p>Move the point until one leading 1 remains. The power of two compensates for that move.
          {(!a.field || !b.field) && " Zero and subnormal values have no implicit 1."}</p>
      </li>
      <li>
        <h3>{add ? "Align the exponents" : "Combine the exponents"}</h3>
        {add ? <div>
          <div>f1 = <Scientific digits={work.first.padEnd(places, "0")} power={base} negative={!!a.sign} /></div>
          <div>f2 = <Scientific digits={work.second.padEnd(places, "0")} power={base} negative={!!b.sign} /></div>
        </div> : <div>
          <div>e = {a.exponent} {times ? "+" : "−"} ({b.exponent}) = {base}</div>
          <div>Sign = {a.sign} XOR {b.sign} = {Number(negative)}</div>
        </div>}
        <p>{add ? delta ?
          "Shift f" + (a.exponent < b.exponent ? 1 : 2) + "’s significand right by " +
            delta + (delta === 1 ? " place." : " places.") + " Both powers now equal " + base + "." :
          "The exponents already match. No shift is needed." :
          (times ? "Add" : "Subtract") + " the powers of two. Different signs give a negative result."}</p>
      </li>
      <li>
        <h3>{{"FADD.S":"Add", "FSUB.S":"Subtract", "FMUL.S":"Multiply", "FDIV.S":"Divide"}[op]} the significands</h3>
        <div className="float-sum">
          <div><span /><span>{a.sign ? "−" : ""}{work.first.padEnd(add ? sumPlaces + 2 : places, "0")}</span></div>
          <div><span>{symbol}</span><span>{b.sign ? "−" : ""}{work.second.padEnd(add ? sumPlaces + 2 : places, "0")}</span></div>
          <div><span>=</span><span>{negative ? "−" : ""}{add ?
            work.raw.padEnd(work.raw.indexOf(".") + 1 + sumPlaces, "0") : work.raw}</span></div>
        </div>
        <p>Work in base 2 and keep the factor 2<sup>{base}</sup> outside the calculation.{" "}
          {add ? "Line up the binary points before combining the signed values." :
            "Keep the full precision for the next step."}</p>
      </li>
      <li>
        <h3>Normalize the result</h3>
        <div>{zero ? result.decimal :
          <Scientific digits={work.normalized} power={rounded.exponent} negative={negative} />}</div>
        <p>{zero ? "Both the exponent and fraction fields are zero." :
          (shift ? "Move the point " + Math.abs(shift) + (Math.abs(shift) === 1 ? " place " : " places ") +
          (shift > 0 ? "left" : "right") + ". The exponent changes from " + base + " to " + rounded.exponent + "." :
          "The binary point stays in place.") +
          (work.normalized.startsWith("0.") ? " A subnormal significand can have a leading 0 at the minimum exponent." : "")}</p>
      </li>
      <li>
        <h3>Round and store</h3>
        <div>
          <div>f3 = {number(result)}</div>
          <div>{result.decimal} · {result.hex}</div>
        </div>
        <p>{result.special ? "The result exceeds the single-precision range and rounds to infinity." :
          rounded.exact ? "The result fits exactly. No nonzero bits are discarded." :
          rounded.tie ? "The result lies exactly halfway between two values. Choose the one whose final stored bit is 0." :
          "Round to the nearest representable value. The discarded part is " +
          (rounded.up ? "more" : "less") + " than half a step."}
          {!!result.field && !result.special && <> Store {result.exponent} + 127 = {result.field} in the exponent field.</>}</p>
      </li>
    </ol>
  );
}

type SetupForCalculation = { a: Word; b: Word; op: Operation } & ReturnType<typeof calculate>;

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
  const asm = setup.op.toLowerCase() + " f3, f1, f2, rne";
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
          <section className="float-section">
            <div className="float-heading"><h2>Arithmetic step by step</h2><code>{asm}</code></div>
            <Arithmetic a={a} b={b} op={setup.op} {...trace} />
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
