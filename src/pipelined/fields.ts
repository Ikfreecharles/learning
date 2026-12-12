import { encode, hex } from "../riscv/model.ts";
import type { Frame, Slot } from "./model.ts";

export function fields(slot: Slot | null, bubble: Frame["bubbles"][number]) {
  if (!slot)
    return {
      WB: "RegWrite 0",
      M: "MemRead 0 · MemWrite 0",
      EX: "No operation",
      PC: "—",
      "PC + 4": "—",
      Word: bubble === "Flushed bubble" ? hex(0) : "—",
      rs1: "—",
      rs2: "—",
      "Read data 1": "—",
      "Read data 2": "—",
      Immediate: "—",
      Function: "—",
      Operands: "—",
      Decode: "—",
      Result: "—",
      Store: "—",
      rd: "—",
      Load: "—",
    };
  const { i } = slot;
  const load = i.operation === "lw",
    store = i.operation === "sw",
    branch = i.operation === "beq";
  const second = !load && i.operation !== "addi";
  return {
    rs1: "x" + i.rs1,
    rs2: second ? "x" + i.rs2 : "—",
    "Read data 1": branch ? "—" : String(slot.a | 0),
    "Read data 2": second && !branch ? String(slot.b | 0) : "—",
    Immediate:
      load || store || i.operation === "addi" || branch
        ? String(i.immediate)
        : "—",
    Function: i.operation.toUpperCase(),
    WB: `RegWrite ${Number(!store && !branch)} · MemtoReg ${store || branch ? "—" : load ? 0 : 1}`,
    M: `MemRead ${Number(load)} · MemWrite ${Number(store)}`,
    EX: `ALUSrc ${Number(load || store || i.operation === "addi")} · ALUOp ${load || store || i.operation === "addi" ? "00" : branch ? "—" : "10"}`,
    PC: hex(i.pc),
    "PC + 4": hex(i.pc + 4),
    Word: hex(encode(i)),
    Operands: branch
      ? "Unused"
      : `A ${slot.a | 0} · B ${second ? slot.b | 0 : "—"}`,
    Decode: `rs1 x${i.rs1} · rs2 ${load || i.operation === "addi" ? "—" : "x" + i.rs2} · immediate ${i.immediate} · function ${i.operation.toUpperCase()}`,
    Result: branch
      ? "—"
      : load || store
        ? hex(slot.result)
        : String(slot.result | 0),
    Store: store ? String(slot.b | 0) : "Unused",
    rd: store || branch ? "Unused" : "x" + i.rd,
    Load: load ? String(slot.data | 0) : "Unused",
  };
}
