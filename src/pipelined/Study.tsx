import { useEffect, useMemo, useState } from "react";
import { StudyHeader } from "../StudyHeader";
import { explain } from "./explain";
import { Inspector } from "./Inspector";
import { Board } from "./Board";
import { examples, parseProgram, simulate } from "./model";
import "./study.css";

export function PipelinedStudy() {
  const [source, setSource] = useState(examples.Forwarding);
  const [program, setProgram] = useState(() =>
    parseProgram(examples.Forwarding),
  );
  const [at, setAt] = useState(0);
  const [focus, setFocus] = useState<number | null>(null);
  const [picked, setPicked] = useState("");
  const [playing, play] = useState(false);
  const [error, setError] = useState("");
  const frames = useMemo(() => simulate(program), [program]);
  const f = frames[at];
  const end = at === frames.length - 1;
  useEffect(() => {
    if (!playing || end) return;
    const timer = window.setTimeout(() => {
      setAt(at + 1);
      if (at + 2 === frames.length) play(false);
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [playing, end, at, frames.length]);
  function apply(text: string) {
    play(false);
    try {
      const next = parseProgram(text);
      setFocus(null);
      setPicked("");
      setProgram(next);
      setSource(text);
      setAt(0);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Invalid instruction.");
    }
  }
  const notes = explain(f, frames[at - 1]);
  function select(name: string) {
    play(false);
    setPicked(name);
    if (name === "Forwarding unit" && notes.inputs.length) setFocus(2);
    else if (name === "Hazard detection" && f.slots[1]) setFocus(1);
    else if (!name) setFocus(null);
  }
  return (
    <div className="pd-study">
      <StudyHeader current="pipelined" />
      <main>
        <p className="eyebrow">Study 03 / RISC-V</p>
        <h1>A simplified five-stage, single-issue RISC-V pipeline.</h1>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            apply(source);
          }}
        >
          <label>
            Instruction sequence
            <textarea
              value={source}
              rows={5}
              spellCheck={false}
              onChange={(e) => {
                setSource(e.target.value);
                play(false);
                setError("");
              }}
            />
          </label>
          <div>
            <label>
              Example{" "}
              <select
                value={
                  Object.entries(examples).find(([, v]) => v === source)?.[0] ??
                  ""
                }
                onChange={(e) =>
                  apply(examples[e.target.value as keyof typeof examples])
                }
              >
                <option disabled value="">
                  Custom
                </option>
                {Object.keys(examples).map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>{" "}
            <button type="submit">Run sequence</button>
            <p>
              Use AND, OR, ADD, SUB, ADDI, LW, SW or BEQ. Branch offsets are
              signed byte displacements from the branch PC. This model traps on
              misaligned words, misaligned taken targets and data accesses in
              the unmapped top page (0xFFFFF000–0xFFFFFFFF).
            </p>
            {error && <p role="alert">{error}</p>}
          </div>
        </form>
        <nav className="pd-play" aria-label="Clock controls">
          <button
            onClick={() => {
              setFocus(null);
              if (end) setAt(0);
              play(!playing);
            }}
          >
            {playing ? "Pause" : end ? "Replay" : "Play"}
          </button>
          <button
            disabled={!at}
            onClick={() => {
              play(false);
              setFocus(null);
              setAt(at - 1);
            }}
          >
            ← Previous
          </button>
          <button
            disabled={end}
            onClick={() => {
              play(false);
              setFocus(null);
              setAt(at + 1);
            }}
          >
            Next →
          </button>
          <label>
            Cycle{" "}
            <select
              value={at}
              onChange={(e) => {
                play(false);
                setFocus(null);
                setAt(Number(e.target.value));
              }}
            >
              {frames.map((_, n) => (
                <option value={n} key={n}>
                  {n + 1}
                  {frames[n].trap
                    ? " · Trap"
                    : frames[n].ifFlush
                      ? " · Branch"
                      : ""}
                </option>
              ))}
            </select>{" "}
            of {frames.length}
          </label>
          <button
            disabled={focus === null && !picked}
            onClick={() => select("")}
          >
            Show full cycle
          </button>
          <div className="pd-legend">
            <span>Data</span>
            <span>Control</span>
            <span>Inactive</span>
            <span>Junction</span>
            <span>Forwarded</span>
          </div>
        </nav>
        <div className="pd-reason" aria-live="polite">
          <h2>{notes.title}</h2>
          <p>{notes.detail}</p>
          {notes.equation && <b>{notes.equation}</b>}
        </div>
        <div className="pd-schematic">
          <div
            className="pd-stages"
            aria-label="Select an instruction to highlight its paths"
          >
            {[
              "Instruction fetch",
              "Instruction decode",
              "Execution",
              "Memory access",
              "Write-back",
            ].map((stage, k) => (
              <button
                key={stage}
                disabled={!f.slots[k]}
                data-producer={notes.inputs.some(
                  (input) => input.producer && input.producer === f.slots[k],
                )}
                data-bubble={!!f.bubbles[k]}
                aria-pressed={focus === k}
                onClick={() => {
                  play(false);
                  setPicked("");
                  setFocus(focus === k ? null : k);
                }}
              >
                <strong>{stage}</strong>
                <span>
                  {f.slots[k]?.i.text ??
                    f.bubbles[k] ??
                    (k === 0 && f.saved ? "Handler pending" : "Empty")}
                </span>
                {f.slots[k] &&
                  [f.ifFlush, f.idFlush, f.exFlush, f.trap?.stage === "MEM"][
                    k
                  ] && (
                    <small>
                      {["IF", "ID", "EX", "MEM"][k] === f.trap?.stage
                        ? "Fault"
                        : "Discard"}{" "}
                      → NOP
                    </small>
                  )}
              </button>
            ))}
          </div>
          <Board f={f} picked={picked} select={select} focus={focus} />
        </div>
        <Inspector
          f={f}
          next={frames[at + 1]}
          picked={picked}
          select={select}
          notes={notes}
        />
        {end && frames.length === 256 && (
          <p>Trace limit reached at 256 cycles.</p>
        )}
      </main>
    </div>
  );
}
