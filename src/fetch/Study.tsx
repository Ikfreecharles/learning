import { useEffect, useState } from "react";
import { StudyHeader } from "../StudyHeader";
import { hex } from "../riscv/model";
import { Diagram } from "./Diagram";
import { examples, fetchTrace, scenario, type Trace } from "./model";
import "./study.css";

export function FetchStudy() {
  const [trace, setTrace] = useState(() => scenario(0));
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [preset, setPreset] = useState(0);
  const [draft, setDraft] = useState(hex(trace.pc));
  const frame = trace.frames[position];
  const last = position === trace.frames.length - 1;
  const valid = /^0x[0-9a-f]{1,8}$/i.test(draft) && Number(draft) % 4 === 0;
  const changed = !valid || Number(draft) !== trace.pc;

  function begin(next: Trace, example = -1) {
    setPlaying(false);
    setPosition(0);
    setTrace(next);
    setPreset(example);
    setDraft(hex(next.pc));
  }
  function seek(next: number) {
    setPlaying(false);
    setPosition(next);
  }
  useEffect(() => {
    if (!playing || last) return;
    const timer = window.setTimeout(() => {
      setPosition(position + 1);
      if (position + 2 === trace.frames.length) setPlaying(false);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [playing, position, last, trace]);

  return (
    <div className="im-study">
      <StudyHeader current="fetch" />
      <main>
        <header className="im-header">
          <div>
            <p className="eyebrow">
              <span />
              STUDY 04 / INSTRUCTION MEMORY
            </p>
            <h1>From the PC to the instruction.</h1>
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (valid) begin(fetchTrace(Number(draft), frame.storage));
            }}
          >
            <label>
              Scenario
              <select
                value={preset}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  begin(scenario(next), next);
                }}
              >
                {preset < 0 && (
                  <option value={-1} disabled>
                    Current state
                  </option>
                )}
                {examples.map(([name], n) => (
                  <option value={n} key={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Virtual PC
              <input
                spellCheck={false}
                aria-invalid={!valid}
                value={draft}
                onChange={(event) => {
                  setPlaying(false);
                  setDraft(event.target.value);
                }}
              />
            </label>
            <button disabled={!valid}>
              {changed ? "Fetch" : "Fetch again"}
            </button>
            <button
              type="button"
              onClick={() =>
                begin(fetchTrace((trace.pc + 4) >>> 0, frame.storage))
              }
            >
              PC + 4
            </button>
            <button type="button" onClick={() => begin(scenario(0), 0)}>
              Reset
            </button>
          </form>
        </header>
        {!valid && (
          <p role="alert">
            Use a four-byte-aligned hexadecimal address, such as 0x00403004.
          </p>
        )}

        <div className="im-toolbar">
          <button
            className="im-play"
            onClick={() => {
              if (last) setPosition(0);
              setPlaying(!playing);
            }}
          >
            {playing ? "Pause" : last ? "Replay" : "▶ Play"}
          </button>
          <button disabled={!position} onClick={() => seek(position - 1)}>
            ← Back
          </button>
          <button disabled={last} onClick={() => seek(position + 1)}>
            Next →
          </button>
          <label>
            Step
            <select
              value={position}
              onChange={(e) => seek(Number(e.target.value))}
            >
              {trace.frames.map((item, n) => (
                <option key={item.action} value={n}>
                  {n + 1} · {item.title}
                </option>
              ))}
            </select>{" "}
            of {trace.frames.length}
          </label>
          <div className="im-results">
            <span>
              I-TLB <b>{frame.tlb}</b>
            </span>
            <span>
              L1 <b>{frame.l1}</b>
            </span>
            <span>
              L2 <b>{frame.l2}</b>
            </span>
          </div>
        </div>
        <div className="im-explanation" aria-live="polite">
          <h2>{frame.title}</h2>
          <p>{frame.detail}</p>
        </div>
        <footer>
          <span>RV32I · Sv32 · User mode</span>
          <span>
            <i className="hardware" />
            Hardware unit
          </span>
          <span>
            <i className="stored" />
            Stored contents
          </span>
          <span>
            <i className="bits" />
            Address fields
          </span>
          <span>
            <i /> Active data path
          </span>
          <span>
            <i className="dashed" /> Control line
          </span>
          <span>
            <i className="idle" /> Idle path
          </span>
        </footer>
        <Diagram trace={trace} frame={frame} />
        <details>
          <summary>Address map and circuit assumptions</summary>
          <p>
            Start with a cold fetch. Once the instruction arrives, choose Fetch
            again to reuse its translation and line. PC + 4 requests the next
            word. All 16 aligned words in each 64-byte line share one tag and
            index. Try Last word, then PC + 4 to cross a line boundary. Each new
            request uses the storage visible at the selected step.
          </p>
          <p>
            Code starts at 0x00403000 and 0x00406000. These pages map to
            0x80002000 and 0x80004000. The eight pages starting at 0x00407000
            map to physical pages starting at 0x8000A000, spaced 32 KiB apart.
            Their first lines all use set 128 at both levels. Try L2 way 7 hit
            to see eight valid tags and one match. Unspecified code words
            contain ADDI x0, x0, 0. Page 0x00404000 is readable with execution
            disabled. Other pages are unmapped.
          </p>
          <p>
            Sv32 uses two 10-bit indices for these 4 KiB user pages. The root
            starts at 0x00100000. All mapped pages have the accessed bit set.
            The diagram shows the entries addressed by the current PC. The
            walker reads the root entry to find the second table, then reads its
            leaf entry to get the physical page number and permissions. Both
            tables are data in main memory. The diagram shows these logical
            reads directly. A processor may cache page-table entries.
          </p>
          <p>
            This example processor has a two-entry, fully associative I-TLB and
            a 32 KiB two-way L1 instruction cache and a 256 KiB eight-way L2
            cache. Each uses 64-byte lines and physical addresses. The diagram
            shows one set per cache. W gives the way number, starting at zero. V
            is the valid bit. The way encoder converts the matching valid tag
            into a MUX selection. A full set replaces its oldest line first
            (FIFO). The dashed address boxes show how hardware interprets the
            bits on a wire. A hit requires a valid way and matching tag. The
            status above records the original lookup, while a refill updates the
            stored way. Transfers are logical steps, and the instruction
            register captures the selected 32-bit word for decode.
          </p>
          <a href="https://docs.riscv.org/reference/isa/priv/supervisor.html">
            Sv32 address translation ↗
          </a>
        </details>
      </main>
    </div>
  );
}
