import { encode, OPERATIONS, type Instruction } from "../riscv/model.ts";

export const examples = {
  Forwarding:
    "sub x2, x1, x3\nand x12, x2, x5\nor x13, x6, x2\nadd x14, x2, x2\nsw x15, 100(x2)",
  "Load-use stall": "lw x10, 0(x1)\nadd x11, x10, x3",
  "Branch dependency":
    "sub x2, x1, x1\nbeq x2, x0, 8\naddi x3, x0, 99\naddi x4, x0, 7",
  "Branch target fault": "addi x7, x0, 9\nbeq x0, x0, 2\nsw x7, 0(x1)",
  "Misaligned load":
    "addi x8, x0, 11\nlw x9, 0(x1)\nlw x10, 2(x1)\nsw x8, 0(x1)\naddi x11, x0, 99",
  "Misaligned store":
    "addi x8, x0, 11\nsw x8, 0(x1)\nsw x8, 2(x1)\naddi x9, x0, 99\nlw x10, 0(x1)",
  "Exception priority":
    "addi x7, x0, 9\nlw x8, -4(x0)\nsw x7, 2(x1)\nbeq x0, x0, 2\naddi x9, x0, 99",
  Independent:
    "lw x10, 40(x1)\nsub x11, x2, x3\nadd x12, x3, x4\nlw x13, 48(x1)\nadd x14, x5, x6",
};
export interface Entry extends Instruction {
  text: string;
  pc: number;
}
export interface Slot {
  i: Entry;
  a: number;
  b: number;
  result: number;
  data: number;
}
type Input = "ID/EX" | "EX/MEM" | "MEM/WB";
type Bubble = "Stall bubble" | "Flushed bubble" | null;
// Fixed PC MUX input for this teaching datapath (Figure 4.67).
export const handlerAddress = 0x1c090000;
export interface Trap {
  stage: "ID" | "EX" | "MEM";
  pc: number;
  cause: 0 | 4 | 5 | 6 | 7;
  value: number;
  reason: string;
}
export interface Frame {
  saved?: { scause: Trap["cause"]; sepc: number };
  requests: Trap[];
  trap?: Trap;
  idFlush: boolean;
  exFlush: boolean;

  bubbles: Bubble[];
  pc: number;
  ifFlush: boolean;
  ifIdWord: number | null;
  slots: (Slot | null)[];
  a: number;
  b: number;
  sourceA: Input;
  sourceB: Input;
  result: number;
  read: number;
  write: number;
  stall: string;
  taken: boolean;
  regs: number[];
  memory: Map<number, number>;
}
export function parseProgram(source: string): Entry[] {
  const program: Entry[] = [];
  for (const [line, raw] of source.split("\n").entries()) {
    const text = raw.split("#")[0].trim().toLowerCase();
    if (!text) continue;
    const match = /^(\w+)\s+(.+)$/.exec(text);
    const op = OPERATIONS.find((o) => o.id === match?.[1]);
    const args = match?.[2].split(",").map((s) => s.trim()) ?? [];
    const fail = (reason: string): never => {
      throw new Error(`Line ${line + 1}: ${reason}`);
    };
    if (!op) throw new Error(`Line ${line + 1}: unsupported operation.`);
    const reg = (s: string) =>
      /^x(?:[0-9]|[12][0-9]|3[01])$/.test(s)
        ? Number(s.slice(1))
        : fail("Expected x0 through x31.");
    const imm = (s: string) =>
      /^-?\d+$/.test(s)
        ? Number(s)
        : fail("Expected a signed decimal immediate.");
    const i: Entry = {
      operation: op.id,
      pc: 0x1000 + program.length * 4,
      text,
      rd: 0,
      rs1: 0,
      rs2: 0,
      immediate: 0,
    };
    if (op.id === "lw" || op.id === "sw") {
      const addr = /^(-?\d+)\s*\(\s*(x\d+)\s*\)$/.exec(args[1] ?? "");
      if (!addr || args.length !== 2)
        throw new Error(`Line ${line + 1}: expected register, offset(base).`);
      i[op.id === "lw" ? "rd" : "rs2"] = reg(args[0]);
      i.rs1 = reg(addr[2]);
      i.immediate = imm(addr[1]);
    } else {
      if (args.length !== 3) fail("Expected three operands.");
      if (op.id === "beq") {
        i.rs1 = reg(args[0]);
        i.rs2 = reg(args[1]);
        i.immediate = imm(args[2]);
      } else {
        i.rd = reg(args[0]);
        i.rs1 = reg(args[1]);
        if (op.id === "addi") i.immediate = imm(args[2]);
        else i.rs2 = reg(args[2]);
      }
    }
    try {
      encode(i);
    } catch {
      fail("Immediate is outside the instruction’s encoding range.");
    }
    program.push(i);
  }
  if (!program.length) throw new Error("Enter at least one instruction.");
  return program;
}
export function simulate(program: Entry[]) {
  // Write-first register file; uninitialized, aligned data words read zero.
  const regs = Array.from({ length: 32 }, (_, n) => n * 4);
  regs[1] = 64;
  const memory = new Map<number, number>([
    [64, 42],
    [104, 12],
    [112, 7],
  ]);
  let pc = 0x1000;
  let saved: Frame["saved"];
  let ifIdWord: number | null = null;
  let pipeline: (Slot | null)[] = [null, null, null, null];
  let bubbles: Bubble[] = [null, null, null, null];
  const frames: Frame[] = [];
  for (let cycle = 0; cycle < 256; cycle++) {
    const [id, ex, mem, wb] = pipeline;
    const i = saved ? undefined : program[(pc - 0x1000) / 4];
    const fetch = i ? { i, a: 0, b: 0, result: 0, data: 0 } : null;
    const empty = !fetch && !id && !ex && !mem && !wb;
    if (empty && !saved) break;
    const write = wb?.i.operation === "lw" ? wb.data : (wb?.result ?? 0);
    if (wb?.i.rd) regs[wb.i.rd] = write;
    const forward = (r: number): Input =>
      r && mem?.i.rd === r && mem.i.operation !== "lw"
        ? "EX/MEM"
        : r && wb?.i.rd === r
          ? "MEM/WB"
          : "ID/EX";
    const sourceA = forward(ex?.i.rs1 ?? 0),
      sourceB = forward(ex?.i.rs2 ?? 0);
    const a: number =
      sourceA === "EX/MEM"
        ? mem!.result
        : sourceA === "MEM/WB"
          ? write
          : (ex?.a ?? 0);
    const b: number =
      sourceB === "EX/MEM"
        ? mem!.result
        : sourceB === "MEM/WB"
          ? write
          : (ex?.b ?? 0);
    const op = ex?.i.operation;
    const rhs =
      op === "lw" || op === "sw" || op === "addi" ? ex!.i.immediate : b;
    const result =
      (op === "and"
        ? a & rhs
        : op === "or"
          ? a | rhs
          : op === "sub"
            ? a - rhs
            : a + rhs) >>> 0;
    const uses = (rd: number | undefined) =>
      !!rd && !!id && (id.i.rs1 === rd || id.i.rs2 === rd);
    const branch: boolean = id?.i.operation === "beq";
    const dependency: string =
      branch && (uses(ex?.i.rd) || uses(mem?.i.rd))
        ? "Branch operands pending register write-back"
        : ex?.i.operation === "lw" && uses(ex.i.rd)
          ? "Load-use dependency"
          : "";
    const equal: boolean =
      !!branch && !dependency && regs[id!.i.rs1] === regs[id!.i.rs2];
    const target = id ? (id.i.pc + id.i.immediate) >>> 0 : 0;
    const access = mem?.i.operation === "lw" || mem?.i.operation === "sw";
    // Requests are ordered by instruction age. The top data page is unmapped
    // in this example. Word alignment is checked one stage earlier, in EX.
    const requests: Trap[] = [];
    if (mem && access && mem.result >= 0xfffff000) {
      const load = mem.i.operation === "lw";
      requests.push({
        stage: "MEM",
        pc: mem.i.pc,
        cause: load ? 5 : 7,
        value: mem.result,
        reason: load ? "Load access fault" : "Store access fault",
      });
    }
    if (ex && (op === "lw" || op === "sw") && result % 4) {
      requests.push({
        stage: "EX",
        pc: ex.i.pc,
        cause: op === "lw" ? 4 : 6,
        value: result,
        reason: op === "lw" ? "Misaligned load" : "Misaligned store",
      });
    }
    if (id && equal && target % 4) {
      requests.push({
        stage: "ID",
        pc: id.i.pc,
        cause: 0,
        value: target,
        reason: "Misaligned branch target",
      });
    }
    // A bad target must wait for an older outstanding data access. That
    // access could still fault in MEM and must take priority if it does.
    const defer = requests[0]?.stage === "ID" && (op === "lw" || op === "sw");
    const trap = defer ? undefined : requests[0];
    const stall = defer
      ? "Older memory access pending"
      : trap
        ? ""
        : dependency;
    // Control takes the accepted exception ahead of any branch redirect.
    const taken = equal && !trap && !defer;
    const ifFlush = taken || !!trap;
    const idFlush = !!trap;
    const exFlush = trap?.stage === "EX" || trap?.stage === "MEM";
    const blockMemory = trap?.stage === "MEM";
    const read =
      mem?.i.operation === "lw" && !blockMemory
        ? (memory.get(mem.result) ?? 0)
        : 0;
    frames.push({
      pc,
      requests,
      trap,
      saved,
      ifFlush,
      idFlush,
      exFlush,
      ifIdWord,
      slots: [fetch, id, ex, mem, wb],
      bubbles: [null, ...bubbles],
      a,
      b,
      sourceA,
      sourceB,
      result,
      read,
      write,
      stall,
      taken,
      regs: [...regs],
      memory: new Map(memory),
    });
    if (empty) break;
    if (mem?.i.operation === "sw" && !blockMemory)
      memory.set(mem.result, mem.b);
    bubbles = [
      ifFlush ? "Flushed bubble" : null,
      idFlush ? "Flushed bubble" : stall ? "Stall bubble" : bubbles[0],
      exFlush ? "Flushed bubble" : bubbles[1],
      blockMemory ? "Flushed bubble" : bubbles[2],
    ];
    pipeline = [
      stall ? id : ifFlush ? null : fetch,
      id && !stall && !idFlush
        ? { ...id, a: regs[id.i.rs1], b: regs[id.i.rs2] }
        : null,
      ex && !exFlush ? { ...ex, a, b, result } : null,
      mem && !blockMemory ? { ...mem, data: read } : null,
    ];
    if (!stall && !saved) {
      ifIdWord = ifFlush ? 0 : fetch ? encode(fetch.i) : null;
      pc = trap ? handlerAddress : taken ? target : (pc + 4) >>> 0;
      if (trap) saved = { scause: trap.cause, sepc: trap.pc };
    }
  }
  return frames;
}
