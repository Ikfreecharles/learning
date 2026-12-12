import { hex } from "../riscv/model.ts";
import { handlerAddress, type Frame, type Slot } from "./model.ts";

export const selectBits = { "ID/EX": "00", "EX/MEM": "10", "MEM/WB": "01" };

export function writesRegister(slot: Slot | null) {
  return !!slot && slot.i.operation !== "sw" && slot.i.operation !== "beq";
}

// A load's EX/MEM result is an address. Only its WB value can be forwarded.
export function candidate(slot: Slot | null, stage: "EX/MEM" | "MEM/WB") {
  if (!slot || !writesRegister(slot) || !slot.i.rd) return undefined;
  if (slot.i.operation === "lw")
    return stage === "MEM/WB" ? slot.data : undefined;
  return slot.result;
}

export function operands(f: Frame) {
  const [, , ex, mem, wb] = f.slots;
  if (!ex || ex.i.operation === "beq") return [];
  const sources = [
    {
      port: "A",
      register: ex.i.rs1,
      original: ex.a,
      source: f.sourceA,
      value: f.a,
    },
    {
      port: "B",
      register: ex.i.rs2,
      original: ex.b,
      source: f.sourceB,
      value: f.b,
    },
  ];
  if (ex.i.operation === "lw" || ex.i.operation === "addi") sources.pop();
  return sources.map((input) => ({
    ...input,
    code: selectBits[input.source],
    producer:
      input.source === "EX/MEM" ? mem : input.source === "MEM/WB" ? wb : null,
  }));
}

export function explain(f: Frame, previous?: Frame) {
  const [fetch, id, ex, mem, wb] = f.slots;
  const op = ex?.i.operation;
  const address = op === "lw" || op === "sw";
  const rhs = ex && (address || op === "addi") ? ex.i.immediate : f.b | 0;
  const symbol =
    op === "and" ? "AND" : op === "or" ? "OR" : op === "sub" ? "−" : "+";
  const equation =
    ex && f.trap?.stage !== "MEM" && op !== "beq"
      ? (f.a | 0) +
        " " +
        symbol +
        " " +
        (rhs < 0 ? "(" + rhs + ")" : rhs) +
        " = " +
        (f.result | 0)
      : "";
  const inputs = operands(f);
  const forwarded = inputs.filter((input) => input.producer);
  const branch = id?.i.operation === "beq";
  const waiting = [ex, mem].find(
    (slot) =>
      slot?.i.rd && id && (id.i.rs1 === slot.i.rd || id.i.rs2 === slot.i.rd),
  );
  let hazard = "No dependency requires a stall. PC and IF/ID can advance.";
  if (f.trap) {
    hazard =
      "IF.Flush clears the fetched word. ID.Flush zeros the decoded controls." +
      (f.exFlush
        ? " EX.Flush selects zero for the memory and write-back controls."
        : " Older execution continues.") +
      (f.trap.stage === "MEM"
        ? " Block the memory transfer and its write-back."
        : "");
  } else if (f.saved)
    hazard =
      "The PC holds the handler address. Flushed slots act as NOPs and cannot write registers or memory.";
  else if (f.stall && f.requests.length)
    hazard =
      "The branch target is misaligned. Wait for the older data access to finish its permission check before accepting this exception.";
  else if (f.stall && id && waiting) {
    hazard =
      id.i.operation.toUpperCase() +
      " needs x" +
      waiting.i.rd +
      " from " +
      waiting.i.operation.toUpperCase() +
      ". " +
      (branch
        ? "The comparator in decode must wait for write-back because forwarding only feeds execution."
        : "The ALU has calculated the load address. The data arrives at the end of memory access, too late for the next execution stage.");
  } else if (branch) {
    hazard =
      "BEQ compares " +
      (f.regs[id.i.rs1] | 0) +
      " and " +
      (f.regs[id.i.rs2] | 0) +
      ". " +
      (f.ifFlush
        ? "Redirect the PC to " +
          hex(id.i.pc + id.i.immediate) +
          " and clear the IF/ID word" +
          (fetch ? " to discard " + fetch.i.text : "") +
          "."
        : "The operands differ, so the sequential instruction can proceed.");
  } else if (f.bubbles[2] === "Stall bubble") {
    hazard =
      "The bubble has reached execution. Decode can now advance while the load reads memory.";
  }

  let title = "The pipeline drains";
  let detail = "The remaining instructions pass through the final stages.";
  if (f.trap) {
    const { stage, reason, pc, cause } = f.trap;
    title = stage + " · " + reason;
    detail =
      (f.requests.length > 1 ? "The oldest fault wins. " : "") +
      "Save " +
      cause +
      " in SCAUSE and " +
      hex(pc) +
      " in SEPC. Control flushes the faulting instruction and younger work, then selects " +
      hex(handlerAddress) +
      " for the PC.";
  } else if (f.saved) {
    title = f.slots.some(Boolean)
      ? "Older instructions finish"
      : "Ready to fetch the handler";
    detail =
      hazard +
      (f.slots.some(Boolean)
        ? " Only work older than the fault can commit."
        : " The trace ends before handler execution.");
  } else if (f.stall || branch) {
    title = f.stall
      ? branch
        ? "Hold the branch"
        : "Stall for the load"
      : f.ifFlush
        ? "Flush the sequential fetch"
        : "Continue in sequence";
    detail =
      hazard +
      (f.stall ? " Hold PC and IF/ID and insert a bubble into ID/EX." : "");
  } else if (forwarded.length && ex) {
    const names = [...new Set(forwarded.map((input) => "x" + input.register))];
    title = "Forward " + names.join(" and ") + " to " + op!.toUpperCase();
    detail = forwarded
      .map(
        (input) =>
          input.producer!.i.operation.toUpperCase() +
          " supplies " +
          (input.value | 0) +
          " from " +
          input.source +
          " to " +
          input.port +
          " (select " +
          input.code +
          "), replacing the latched " +
          (input.original | 0) +
          ".",
      )
      .join(" ");
  } else if (f.bubbles[2] === "Stall bubble") {
    title = "The load reaches memory";
    detail =
      hazard +
      " The value " +
      (f.read | 0) +
      " will be available from MEM/WB next cycle.";
  } else if (f.bubbles[1] === "Flushed bubble") {
    title = "Fetch from the branch target";
    detail =
      "The cleared IF/ID word carries no instruction. " +
      (fetch
        ? "Fetch " + fetch.i.text + " at " + hex(f.pc) + "."
        : "The target is outside this program.");
  } else if (ex && op !== "beq") {
    const justWritten = previous?.slots[4]?.i.rd;
    if (justWritten && inputs.some((input) => input.register === justWritten)) {
      title = "Read x" + justWritten + " without forwarding";
      detail =
        "Write-back updated x" +
        justWritten +
        " to " +
        (previous!.write | 0) +
        " before decode read it last cycle. ID/EX already holds the correct value.";
    } else if (address) {
      title = "Calculate the " + (op === "lw" ? "load" : "store") + " address";
      detail =
        "The ALU adds the signed offset to x" +
        ex.i.rs1 +
        ". " +
        (op === "lw"
          ? "Memory will read the word next cycle."
          : "The B MUX sends " + (f.b | 0) + " separately as store data.");
    } else {
      title = op!.toUpperCase() + " executes";
      detail = ex.i.rd
        ? "The ALU produces " +
          (f.result | 0) +
          " for x" +
          ex.i.rd +
          ". EX/MEM can supply it next cycle, before write-back."
        : "The result is discarded because x0 always reads as zero.";
    }
  } else if (mem && (mem.i.operation === "lw" || mem.i.operation === "sw")) {
    title = mem.i.operation === "lw" ? "Read data memory" : "Write data memory";
    detail =
      mem.i.operation === "lw"
        ? "The word " +
          (f.read | 0) +
          " at " +
          hex(mem.result) +
          " enters MEM/WB for write-back."
        : "Store " +
          (mem.b | 0) +
          " from x" +
          mem.i.rs2 +
          " at " +
          hex(mem.result) +
          ". The store has no register destination.";
  } else if (id) {
    title = "Decode " + id.i.operation.toUpperCase();
    detail =
      "Read x" +
      id.i.rs1 +
      " = " +
      (f.regs[id.i.rs1] | 0) +
      (["lw", "addi"].includes(id.i.operation)
        ? " and use immediate " + id.i.immediate
        : " and x" + id.i.rs2 + " = " + (f.regs[id.i.rs2] | 0)) +
      ". ID/EX captures these inputs at the clock edge.";
  } else if (fetch) {
    title = "Fetch " + fetch.i.operation.toUpperCase();
    detail =
      "The PC selects " +
      fetch.i.text +
      " at " +
      hex(f.pc) +
      ". IF/ID captures the instruction and its address for decode.";
  } else if (wb) {
    title = "Write-back";
    detail = wb.i.rd
      ? "The register file receives " + (f.write | 0) + " in x" + wb.i.rd + "."
      : wb.i.operation.toUpperCase() +
        " leaves the pipeline without changing a register.";
  } else if (mem?.i.operation === "beq") {
    title = "Branch already resolved";
    detail =
      "The comparator in decode already selected the next PC. BEQ requires no data memory access or register write.";
  } else if (mem) {
    title = "Bypass data memory";
    detail =
      "The ALU result travels directly to MEM/WB. This instruction needs no memory access.";
  }
  return { title, detail, equation, hazard, inputs };
}
