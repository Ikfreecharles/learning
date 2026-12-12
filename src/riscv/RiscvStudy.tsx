import { useEffect, useMemo, useRef, useState } from "react";
import { follow, useInView, useLoop, useStillness } from "../../kit/react/live";
import { StudyHeader } from "../StudyHeader";
import { Datapath } from "./Datapath";
import { createScene } from "./geometry";
import {
  INITIAL,
  OPERATIONS,
  PARTS,
  REFERENCE,
  STAGES,
  assemblyOf,
  bits,
  controlsOf,
  explanationOf,
  fieldsOf,
  hex,
  instructionFor,
  parseWord,
  traceOf,
  type FieldId,
  type Instruction,
  type Machine,
  type PartId,
} from "./model";
import "./riscv.css";
const STAGE_PARTS: PartId[] = [
  "pc",
  "control",
  "registers",
  "alu",
  "writeback",
  "pc",
];
export function RiscvStudy() {
  const [instruction, setInstruction] = useState<Instruction>({ ...REFERENCE });
  const [machine, setMachine] = useState<Machine>(() =>
    structuredClone(INITIAL),
  );
  const [drafts, setDrafts] = useState(INITIAL.registers.map(String));
  const [memoryDrafts, setMemoryDrafts] = useState(
    INITIAL.memory.map((item) => String(item.value)),
  );
  const [immDraft, setImmDraft] = useState("0");
  const [stage, setStage] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [selected, setSelected] = useState<PartId | null>("pc");
  const [field, setField] = useState<FieldId>("opcode");
  const [register, setRegister] = useState(6);
  const [frameWidth, setFrameWidth] = useState(1120);
  const plate = useRef<HTMLDivElement>(null);
  const diagramFrame = useRef<HTMLDivElement>(null);
  const attention = useRef<SVGGElement>(null);
  const opacity = useRef(1);
  const elapsed = useRef(0);
  const stageRef = useRef(stage);
  const visible = useInView(plate);
  const still = useStillness();
  const scene = useMemo(() => createScene(frameWidth), [frameWidth]);
  const trace = useMemo(
    () => traceOf(instruction, machine),
    [instruction, machine],
  );
  const fields = fieldsOf(instruction);
  const selectedField =
    fields.find((item) => item.id === field) ?? fields[fields.length - 1];
  const operation = OPERATIONS.find(
    (item) => item.id === instruction.operation,
  )!;
  const controls = controlsOf(trace);
  const explanation = explanationOf(trace, stage);
  const invalidImm =
    trace.format !== "R" &&
    (!/^-?\d+$/.test(immDraft) ||
      !Number.isSafeInteger(Number(immDraft)) ||
      (trace.format === "B"
        ? Number(immDraft) < -4096 ||
          Number(immDraft) > 4094 ||
          Number(immDraft) % 2 !== 0
        : Number(immDraft) < -2048 || Number(immDraft) > 2047));
  const invalid =
    drafts.some((text) => parseWord(text) === null) ||
    memoryDrafts.some((text) => parseWord(text) === null) ||
    invalidImm;
  const part = PARTS.find((item) => item.id === selected);
  const state = stage === 5 ? trace.after : machine;
  const assembly = assemblyOf(instruction);
  stageRef.current = stage;
  const kick = useLoop((dt, calm) => {
    opacity.current = follow(opacity.current, 1, dt, 0.18, calm);
    attention.current?.setAttribute("opacity", String(opacity.current));
    if (playing && !calm && visible && !invalid) {
      elapsed.current += dt;
      if (elapsed.current >= 2.6) {
        elapsed.current = 0;
        const next = Math.min(5, stageRef.current + 1);
        stageRef.current = next;
        setStage(next);
        setSelected(
          next === 4 && trace.address !== null
            ? "memory"
            : next === 4 && trace.controls.branch
              ? "pc-mux"
              : STAGE_PARTS[next],
        );
        if (next === 5) setPlaying(false);
      }
    }
    return opacity.current !== 1 || (playing && !calm && visible && !invalid);
  }, true);
  useEffect(() => {
    opacity.current = 0.2;
    kick();
  }, [selected, kick]);
  useEffect(() => {
    if (playing && visible) kick();
  }, [playing, visible, kick]);
  useEffect(() => {
    if (still) setPlaying(false);
  }, [still]);
  useEffect(() => {
    const frame = diagramFrame.current;
    if (!frame) return;
    const observer = new ResizeObserver(([entry]) =>
      setFrameWidth(Math.floor(entry.contentRect.width)),
    );
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPlaying(false);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);
  const inspectStage = (next: number) => {
    setStage(next);
    setSelected(
      next === 4 && trace.address !== null
        ? "memory"
        : next === 4 && trace.controls.branch
          ? "pc-mux"
          : STAGE_PARTS[next],
    );
    setPlaying(false);
    elapsed.current = 0;
  };
  const resetCycle = () => {
    setStage(0);
    setSelected("pc");
    setPlaying(false);
    elapsed.current = 0;
  };
  const editWord = (index: number, text: string) => {
    if (index === 0) return;
    setDrafts((values) =>
      values.map((item, at) => (at === index ? text : item)),
    );
    const value = parseWord(text);
    if (value !== null)
      setMachine((current) => ({
        ...current,
        registers: current.registers.map((word, at) =>
          at === index ? value : word,
        ),
      }));
    resetCycle();
  };
  return (
    <div className="rv-study iso" data-theme="light">
      <StudyHeader current="riscv" />
      <main id="main">
        <section className="rv-hero" aria-labelledby="rv-title">
          <div>
            <p className="eyebrow">
              <span /> STUDY 01 / RISC-V DATAPATH
            </p>
            <h1 id="rv-title">A simplified single-cycle RISC-V datapath.</h1>
          </div>
          <div className="rv-editor">
            <div className="rv-section-heading">
              <p className="rv-label">BUILD THE INSTRUCTION</p>
              <button
                type="button"
                onClick={() => {
                  setInstruction({ ...REFERENCE });
                  setMachine(structuredClone(INITIAL));
                  setDrafts(INITIAL.registers.map(String));
                  setMemoryDrafts(
                    INITIAL.memory.map((item) => String(item.value)),
                  );
                  setImmDraft("0");
                  setRegister(6);
                  setField("opcode");
                  resetCycle();
                }}
              >
                Reset example
              </button>
            </div>
            <div className="rv-assembly">
              <code>{assembly}</code>
              <span>{trace.format}-FORMAT</span>
            </div>
            <div className="rv-instruction-inputs">
              <label>
                <span>Operation</span>
                <select
                  name="rv-operation"
                  value={instruction.operation}
                  onChange={(event) => {
                    const chosen = OPERATIONS.find(
                      (item) => item.id === event.target.value,
                    )!;
                    const next = instructionFor(chosen.id);
                    setInstruction(next);
                    setImmDraft(String(next.immediate));
                    setField("opcode");
                    resetCycle();
                  }}
                >
                  {OPERATIONS.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.id.toUpperCase()}
                    </option>
                  ))}
                </select>
              </label>
              {(["rd", "rs1", "rs2"] as const)
                .filter((name) =>
                  name === "rd"
                    ? trace.controls.regWrite
                    : name === "rs2"
                      ? trace.format !== "I"
                      : true,
                )
                .map((name) => (
                  <label key={name}>
                    <span>
                      {name} · {name === "rd" ? "destination" : "source"}
                    </span>
                    <select
                      name={`rv-${name}`}
                      value={instruction[name]}
                      onChange={(event) => {
                        setInstruction({
                          ...instruction,
                          [name]: Number(event.target.value),
                        });
                        resetCycle();
                      }}
                    >
                      {machine.registers.map((_, index) => (
                        <option key={index} value={index}>
                          x{index}
                          {index === 0 ? " · zero" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              {trace.format !== "R" && (
                <label>
                  <span>
                    {trace.format === "B"
                      ? "Branch byte offset"
                      : "Signed immediate"}
                  </span>
                  <input
                    name="rv-immediate"
                    aria-label="Signed immediate or branch byte offset"
                    value={immDraft}
                    aria-invalid={invalidImm}
                    onChange={(event) => {
                      const text = event.target.value;
                      setImmDraft(text);
                      const value = Number(text);
                      if (
                        /^-?\d+$/.test(text) &&
                        Number.isSafeInteger(value) &&
                        (trace.format === "B"
                          ? value >= -4096 && value <= 4094 && value % 2 === 0
                          : value >= -2048 && value <= 2047)
                      )
                        setInstruction({ ...instruction, immediate: value });
                      resetCycle();
                    }}
                  />
                  <small>
                    {trace.format === "B" ? "−4096…4094, even" : "−2048…2047"}
                  </small>
                </label>
              )}
              {(["rs1", "rs2"] as const)
                .filter((source) => source === "rs1" || trace.format !== "I")
                .map((source) => (
                  <label key={`${source}-value`}>
                    <span>
                      {source} · x{instruction[source]} before edge
                    </span>
                    <input
                      name={`rv-value-${source}`}
                      aria-label={`Value in ${source} register x${instruction[source]}`}
                      placeholder={`${hex(machine.registers[instruction[source]])} · signed ${machine.registers[instruction[source]] | 0}`}
                      value={drafts[instruction[source]]}
                      disabled={instruction[source] === 0}
                      spellCheck={false}
                      autoComplete="off"
                      aria-invalid={
                        parseWord(drafts[instruction[source]]) === null
                      }
                      onChange={(event) =>
                        editWord(instruction[source], event.target.value)
                      }
                    />
                  </label>
                ))}
            </div>
            {instruction.operation === "beq" && (
              <button
                className="rv-equal-button"
                type="button"
                disabled={instruction.rs2 === 0}
                onClick={() => editWord(instruction.rs2, String(trace.a))}
              >
                Make source words equal
              </button>
            )}
            {invalid && (
              <p role="alert" className="rv-error">
                Correct the invalid input to play. Register/memory words accept
                −2147483648…4294967295 or 32-bit hex. Immediate limits are shown
                above. The drawing retains the last valid values.
              </p>
            )}
          </div>
        </section>
        <section className="rv-encoding" aria-label="Instruction bit fields">
          <div className="rv-section-heading">
            <p className="rv-label">THE 32-BIT WORD · {trace.format}-FORMAT</p>
            <code>{hex(trace.word)}</code>
          </div>
          <div className="rv-bit-scroll">
            <div className="rv-bit-strip">
              {fields.map((item) => {
                const width = item.high - item.low + 1;
                const value = (trace.word >>> item.low) & ((1 << width) - 1);
                return (
                  <button
                    type="button"
                    key={item.id}
                    style={{ flex: width }}
                    aria-pressed={selectedField.id === item.id}
                    onClick={() => {
                      setField(item.id);
                      setSelected(item.destination);
                    }}
                  >
                    <span>
                      {item.label} [{item.high}:{item.low}]
                    </span>
                    <code>{bits(value, width)}</code>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
        <section
          className="rv-explorer"
          aria-label="Interactive datapath walkthrough"
        >
          <div className="rv-section-heading rv-map-heading">
            <div>
              <p className="rv-label">
                ILLUSTRATION 1 / SINGLE-CYCLE TEACHING CIRCUIT
              </p>
              <h2>The route from instruction to state.</h2>
            </div>
            <div className="rv-legend">
              <span>
                <i /> Data
              </span>
              <span>
                <i /> Control
              </span>
              <span>
                <i /> Unused
              </span>
            </div>
          </div>
          <div
            className="rv-stages"
            role="group"
            aria-label="Instruction propagation checkpoints"
          >
            {STAGES.map((name, index) => (
              <button
                type="button"
                key={name}
                aria-pressed={stage === index}
                onClick={() => inspectStage(index)}
              >
                <span>{index + 1}</span>
                {name}
              </button>
            ))}
          </div>
          <div ref={plate}>
            <figure className="drawing-plate iso-plate rv-plate">
              <div className="rv-plate-top">
                <span>FIG. 01 · {assembly}</span>
                <span>Single-cycle datapath</span>
              </div>
              <div ref={diagramFrame} className="rv-art-frame">
                <Datapath
                  scene={scene}
                  trace={trace}
                  stage={stage}
                  selected={selected}
                  onSelect={setSelected}
                  attention={attention}
                />
              </div>
            </figure>
          </div>
          <div className="rv-playback">
            <button
              type="button"
              className="rv-primary"
              disabled={still || invalid}
              aria-pressed={playing}
              onClick={() => {
                if (stage === 5) {
                  setStage(0);
                  setSelected("pc");
                  elapsed.current = 0;
                }
                setPlaying(!playing);
              }}
            >
              {playing
                ? "Ⅱ Pause"
                : stage === 5
                  ? "↺ Replay"
                  : "▶ Play instruction"}
            </button>
            <div
              className="rv-step-buttons"
              role="group"
              aria-label="Step through instruction"
            >
              <button
                type="button"
                disabled={stage === 0}
                onClick={() => inspectStage(stage - 1)}
              >
                ← Back
              </button>
              <button
                type="button"
                disabled={stage === 5}
                onClick={() => inspectStage(stage + 1)}
              >
                Next →
              </button>
            </div>
          </div>
          <div className="rv-explanation" aria-live="polite" aria-atomic="true">
            <div>
              <p className="rv-label">
                {stage + 1} / {STAGES[stage]}
              </p>
              <h2>{explanation.title}</h2>
            </div>
            <p>{explanation.text}</p>
          </div>
          {trace.fault && stage >= 4 && (
            <p role="alert" className="rv-error">
              {trace.fault} No state is committed; trap-handler state is outside
              this study.
            </p>
          )}
          <div className="rv-readouts" aria-label="Instruction values">
            <div>
              <span>ALU OPERAND A</span>
              <strong>{stage >= 2 ? hex(trace.a) : "—"}</strong>
              <small>x{instruction.rs1} · before edge</small>
            </div>
            <div>
              <span>ALU OPERAND B</span>
              <strong>{stage >= 2 ? hex(trace.b) : "—"}</strong>
              <small>
                {trace.controls.aluSrc
                  ? `Immediate ${instruction.immediate}`
                  : `x${instruction.rs2}`}
              </small>
            </div>
            <div>
              <span>
                {trace.address !== null ? "EFFECTIVE ADDRESS" : "ALU RESULT"}
              </span>
              <strong>{stage >= 3 ? hex(trace.result) : "—"}</strong>
              <small>
                {stage >= 3
                  ? `signed ${trace.result | 0}`
                  : "Waiting for execution"}
              </small>
            </div>
            <div>
              <span>ZERO / PCSrc</span>
              <strong>
                {stage >= 3
                  ? `${trace.zero} / ${trace.controls.pcSrc}`
                  : "— / —"}
              </strong>
              <small>Branch {trace.controls.branch} AND Zero</small>
            </div>
          </div>
        </section>
        <section className="rv-bottom-grid">
          <div className="rv-inspector">
            <p className="rv-label">INSPECT THE COMPONENTS</p>
            <div className="rv-part-buttons">
              {PARTS.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  aria-pressed={selected === item.id}
                  onClick={() => setSelected(item.id)}
                >
                  {item.name}
                </button>
              ))}
            </div>
            <div className="rv-part-detail" aria-live="polite">
              <h2>{part?.name ?? "Select a component"}</h2>
              <p>{part?.text ?? "Trace a connection on the board."}</p>
              {selected === "alu" && <p>{operation.description}</p>}
              {selected === "instruction" && (
                <p>
                  Possible backing: instruction cache → further cache levels →
                  main memory. Cache organization and miss stalls are
                  implementation-dependent.
                </p>
              )}
            </div>
          </div>
          <div className="rv-control-card">
            <p className="rv-label">
              CONTROL SIGNALS · {instruction.operation.toUpperCase()}
            </p>
            <div className="rv-controls">
              {controls.map((item) => (
                <button
                  type="button"
                  key={item.name}
                  onClick={() => setSelected(item.part)}
                  aria-label={`${item.name} ${item.value}. ${item.explanation}`}
                >
                  <code>{item.name}</code>
                  <strong>{item.value}</strong>
                  <span>{item.explanation}</span>
                </button>
              ))}
            </div>
            <p className="rv-input-note">
              Mux input 0 is the upper input. Write-back: 0 = memory, 1 = ALU.
              “—” means don’t-care when register write is disabled.
            </p>
          </div>
        </section>
        <section
          className="rv-memory-section"
          aria-label="Editable data memory"
        >
          <div className="rv-section-heading">
            <div>
              <p className="rv-label">DATA MEMORY / EIGHT MAPPED WORDS</p>
              <h2>
                {stage === 5
                  ? "Memory after the edge."
                  : "Memory before the edge."}
              </h2>
            </div>
            <span>32-bit words · four-byte aligned</span>
          </div>
          <p>
            LW and SW use rs1 + the signed offset. Default x8 points to
            0x00002000. Edit the pre-edge words below; changes restart the
            walkthrough.
          </p>
          <div className="rv-memory-grid">
            {state.memory.map((item, index) => (
              <label
                key={item.address}
                data-addressed={
                  trace.address === item.address && stage >= 3 ? "" : undefined
                }
              >
                <span>{hex(item.address)}</span>
                <strong>{hex(item.value)}</strong>
                <input
                  name={`rv-memory-${index}`}
                  aria-label={`Pre-edge memory at ${hex(item.address)}`}
                  value={memoryDrafts[index]}
                  spellCheck={false}
                  aria-invalid={parseWord(memoryDrafts[index]) === null}
                  onChange={(event) => {
                    const text = event.target.value;
                    setMemoryDrafts((values) =>
                      values.map((value, at) => (at === index ? text : value)),
                    );
                    const value = parseWord(text);
                    if (value !== null)
                      setMachine((current) => ({
                        ...current,
                        memory: current.memory.map((word, at) =>
                          at === index ? { ...word, value } : word,
                        ),
                      }));
                    resetCycle();
                  }}
                />
                <small>Edit before-state</small>
              </label>
            ))}
          </div>
        </section>
        <section
          className="rv-register-section"
          aria-label="Register and PC state"
        >
          <div className="rv-section-heading">
            <div>
              <p className="rv-label">ARCHITECTURAL STATE</p>
              <h2>
                {stage === 5
                  ? "After the clock edge."
                  : "Before the clock edge."}
              </h2>
            </div>
            <code>PC {hex(state.pc)}</code>
          </div>
          <p className="rv-state-note">
            {stage === 5
              ? explanationOf(trace, 5).text
              : "Stored state waits for the edge. Select any register below to edit its before-state."}
          </p>
          <div className="rv-register-grid">
            {state.registers.map((word, index) => (
              <button
                type="button"
                key={index}
                aria-pressed={register === index}
                data-destination={
                  index === instruction.rd &&
                  trace.controls.regWrite &&
                  stage === 5 &&
                  !trace.fault
                    ? ""
                    : undefined
                }
                onClick={() => setRegister(index)}
              >
                <span>
                  x{index}
                  <small>
                    {index === 0
                      ? "zero"
                      : index === instruction.rd && trace.controls.regWrite
                        ? "rd"
                        : index === instruction.rs1
                          ? "rs1"
                          : index === instruction.rs2 && trace.format !== "I"
                            ? "rs2"
                            : ""}
                  </small>
                </span>
                <code>{hex(word)}</code>
              </button>
            ))}
          </div>
          <div className="rv-register-edit">
            <label htmlFor="rv-register-word">Edit pre-edge x{register}</label>
            <input
              id="rv-register-word"
              name="rv-register-word"
              value={drafts[register]}
              disabled={register === 0}
              aria-invalid={parseWord(drafts[register]) === null}
              spellCheck={false}
              onChange={(event) => editWord(register, event.target.value)}
            />
            <span>
              {register === 0
                ? "Hardwired zero · writes discarded"
                : `Pre-edge: ${hex(machine.registers[register])} · signed ${machine.registers[register] | 0}`}
            </span>
          </div>
        </section>
      </main>
      <footer className="rv-footer">
        <span>ANATOMY / STUDY 01</span>
        <a href="#pipeline">Explore the pipeline ↗</a>
      </footer>
    </div>
  );
}
