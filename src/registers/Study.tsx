import { useState } from "react";
import { StudyHeader } from "../StudyHeader";
import { hex, parseWord } from "../riscv/model";
import { Architecture, Interface } from "./Circuit";
import { initialWords, readFile, risingEdge } from "./model";
import "../alu/study.css";
import "./study.css";

const defaults = { r1: 6, r2: 7, wr: 6, regWrite: true, wd: "42" };
const addresses = [["r1", "Read 1"], ["r2", "Read 2"], ["wr", "Write register"]] as const;

export default function RegisterStudy() {
  const [inputs, setInputs] = useState(defaults);
  const [words, setWords] = useState(initialWords);
  const [edge, setEdge] = useState({ count: 0, message: "" });
  const { r1, r2, wr, wd, regWrite } = inputs;
  const data = parseWord(wd);
  const t = readFile(words, { r1, r2, wr, regWrite, data });
  const blocked = !regWrite ? "RegWrite is off." : wr === 0 ? "x0 is hardwired to zero." : "";

  return (
    <div className="alu-study rf-study">
      <StudyHeader current="registers" />
      <main>
        <header className="alu-intro">
          <p className="eyebrow"><span />STUDY 08 / RV32I</p>
          <h1>Inside a register file.</h1>
          <p>Two read ports select words immediately. On a rising clock edge, RegWrite allows the selected register to store the input word. x0 always reads zero.</p>
        </header>
        <div className="alu-toolbar rf-toolbar">
          {addresses.map(([key, label]) =>
            <label key={key}>{label}
              <select value={inputs[key]} onChange={event => setInputs({ ...inputs, [key]: Number(event.target.value) })}>
                {words.map((_, i) => <option key={i} value={i}>x{i}</option>)}
              </select>
            </label>)}
          <label>Write data
            <input spellCheck={false} autoComplete="off" value={wd} aria-invalid={data === null}
              aria-describedby={data === null ? "rf-error" : undefined}
              onChange={event => setInputs({ ...inputs, wd: event.target.value })} />
          </label>
          <button type="button" aria-pressed={regWrite} onClick={() => setInputs({ ...inputs, regWrite: !regWrite })}>
            RegWrite <b>{Number(regWrite)}</b>
          </button>
          <button className="rf-pulse" disabled={data === null} onClick={() => {
            const next = risingEdge(t);
            setWords(next);
            setEdge({ count: edge.count + 1, message: blocked ? `${blocked} No write.` :
              `x${wr} - ${hex(words[wr])} → ${hex(next[wr])}` });
          }}>
            <svg width="20" height="14" viewBox="0 0 20 14" aria-hidden="true">
              <path d="M0 12H5V2H15V12H20" fill="none" stroke="currentColor" strokeWidth="1.5" />
            </svg>
            Pulse clock
          </button>
          <button className="alu-reset" onClick={() => {
            setInputs(defaults);
            setWords(initialWords);
            setEdge({ count: 0, message: "" });
          }}>Reset</button>
        </div>
        {data === null && <p role="alert" id="rf-error">Enter a 32-bit word in decimal (−2147483648 to 4294967295) or hex (0x0 to 0xFFFFFFFF).</p>}
        <div className="rf-views">
          <section>
            <header><h2>External interface</h2></header>
            <Interface t={t} />
            <div className="rf-status" role="status" aria-atomic="true">
              <p><b>Read 1</b> x{r1} → {hex(t.read1)}</p>
              <p><b>Read 2</b> x{r2} → {hex(t.read2)}</p>
              <p><b>Next edge</b> {data === null ? "Enter valid write data." : blocked ?
                `${blocked} No write.` : `x${wr} ← ${hex(data)}`}</p>
              <p>{edge.count > 0 ? <><b>Edge {edge.count}</b> {edge.message}</> :
                "Try a clock pulse with Read 1 and Write register set to the same address."}</p>
            </div>
          </section>
          <section>
            <header>
              <h2>Internal architecture</h2>
              <div className="alu-legend">
                <span>Data</span><span>Control</span><span>Inactive</span><span>Junction</span>
              </div>
            </header>
            <Architecture t={t} />
            <p className="rf-caption">Each AND gate combines a decoder output with RegWrite. Only the register with EN = 1 captures D. Vertical dots mark omitted rows.</p>
          </section>
        </div>
      </main>
    </div>
  );
}
