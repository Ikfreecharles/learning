export type Operation =
  | "and"
  | "or"
  | "add"
  | "sub"
  | "lw"
  | "sw"
  | "beq"
  | "addi";
export type Format = "R" | "I" | "S" | "B";
export type AluControl = "0000" | "0001" | "0010" | "0110";
export type PartId =
  | "pc"
  | "instruction"
  | "control"
  | "registers"
  | "immediate"
  | "alu-control"
  | "alu-src"
  | "alu"
  | "memory"
  | "writeback"
  | "plus4"
  | "branch-add"
  | "branch-and"
  | "pc-mux";
export type FieldId =
  | "funct7"
  | "rs2"
  | "rs1"
  | "funct3"
  | "rd"
  | "opcode"
  | "imm12"
  | "imm-hi"
  | "imm-lo";
export interface Instruction {
  operation: Operation;
  rd: number;
  rs1: number;
  rs2: number;
  immediate: number;
}
export interface MemoryWord {
  address: number;
  value: number;
}
export interface Machine {
  pc: number;
  registers: number[];
  memory: MemoryWord[];
}
export interface OperationInfo {
  id: Operation;
  format: Format;
  opcode: number;
  funct3: number;
  funct7: number;
  description: string;
}
export interface Field {
  id: FieldId;
  label: string;
  high: number;
  low: number;
  destination: PartId;
  description: string;
}
export interface Control {
  name: string;
  value: string;
  part: PartId;
  explanation: string;
}
export const OPERATIONS: OperationInfo[] = [
  {
    id: "and",
    format: "R",
    opcode: 0x33,
    funct3: 7,
    funct7: 0,
    description:
      "Bitwise AND of both source words. A result bit is 1 only when both input bits are 1.",
  },
  {
    id: "or",
    format: "R",
    opcode: 0x33,
    funct3: 6,
    funct7: 0,
    description:
      "Bitwise OR of both source words. A result bit is 1 when either input bit is 1.",
  },
  {
    id: "add",
    format: "R",
    opcode: 0x33,
    funct3: 0,
    funct7: 0,
    description:
      "Add the two source words and keep the low 32 bits. Arithmetic overflow does not trap.",
  },
  {
    id: "sub",
    format: "R",
    opcode: 0x33,
    funct3: 0,
    funct7: 32,
    description:
      "Subtract rs2 from rs1 and keep the low 32 bits. Arithmetic overflow does not trap.",
  },
  {
    id: "lw",
    format: "I",
    opcode: 0x03,
    funct3: 2,
    funct7: 0,
    description:
      "Add the sign-extended offset to rs1, read a 32-bit memory word, then write that word to rd.",
  },
  {
    id: "sw",
    format: "S",
    opcode: 0x23,
    funct3: 2,
    funct7: 0,
    description:
      "Add the sign-extended offset to rs1. Store the pre-edge word from rs2 at that effective address.",
  },
  {
    id: "beq",
    format: "B",
    opcode: 0x63,
    funct3: 0,
    funct7: 0,
    description:
      "Compare rs1 and rs2 by subtraction. If equal, select PC plus the decoded byte offset; otherwise select PC plus four.",
  },
  {
    id: "addi",
    format: "I",
    opcode: 0x13,
    funct3: 0,
    funct7: 0,
    description:
      "Add the sign-extended 12-bit immediate to rs1 and write the low 32 bits to rd.",
  },
];
export function instructionFor(operation: Operation): Instruction {
  return {
    operation,
    rd: operation === "sw" || operation === "beq" ? 0 : 5,
    rs1: operation === "lw" || operation === "sw" ? 8 : 6,
    rs2: operation === "addi" || operation === "lw" ? 0 : 7,
    immediate:
      operation === "beq"
        ? 16
        : operation === "lw" || operation === "sw" || operation === "addi"
          ? 4
          : 0,
  };
}
export const PARTS: Array<{ id: PartId; name: string; text: string }> = [
  {
    id: "pc",
    name: "PC",
    text: "Stores the current instruction address. It feeds instruction memory, the PC+4 ALU and the branch-address ALU. The selected next address is captured at the clock edge.",
  },
  {
    id: "instruction",
    name: "Instruction memory",
    text: "Returns the selected 32-bit instruction at the current PC. This is a logical fetch interface. Actual caches, further memory levels, misses and access delays depend on the implementation and are not simulated.",
  },
  {
    id: "control",
    name: "Control unit",
    text: "The opcode selects register write enable, ALU operand source, ALUOp, memory access enables, write-back source and Branch. These numeric control encodings describe this teaching circuit, not mandatory ISA wires.",
  },
  {
    id: "registers",
    name: "Register file",
    text: "32 registers of 32 bits, two read ports and one edge-triggered write port. Both source words come from the before-state, including when rd is also a source. x0 always reads zero and discards writes.",
  },
  {
    id: "immediate",
    name: "Imm Gen",
    text: "Decodes and sign-extends the I, S or B immediate from instruction bits. R-type has no immediate. The B output is already a byte offset with bit 0 zero; it must not be shifted left again.",
  },
  {
    id: "alu-control",
    name: "ALU Control",
    text: "The 2-bit ALUOp input requests R-type decoding (10), ADD for addresses/ADDI (00), or SUB for BEQ (01). The 4-bit ALUControl output uses this teaching circuit's convention: 0000 AND, 0001 OR, 0010 ADD, 0110 SUB. These internal codes are not prescribed by RISC-V. Immediate bits occupying the funct7 position never become an R-type SUB function.",
  },
  {
    id: "alu-src",
    name: "ALUSrc MUX",
    text: "Input 0 is the second register word. Input 1 is the sign-extended immediate. R-type and BEQ select 0; LW, SW and ADDI select 1.",
  },
  {
    id: "alu",
    name: "Execution ALU",
    text: "Performs AND, OR, ADD or SUB. The same ADD path calculates load/store addresses. BEQ uses SUB and tests whether the 32-bit result is zero. Zero is combinational, not a stored ISA flag.",
  },
  {
    id: "memory",
    name: "Data memory",
    text: "LW reads a word at the ALU address. SW writes rs2 at the clock edge. Other instructions leave memory inactive. The editable teaching window has eight mapped, aligned words; out-of-window or misaligned accesses stop the example without committing state.",
  },
  {
    id: "writeback",
    name: "Write-back MUX",
    text: "The first (upper) input, input 0, is data-memory read data. The second (lower) input, input 1, is the ALU result. LW selects 0; arithmetic selects 1. SW and BEQ do not write a register, so this select is a don’t-care.",
  },
  {
    id: "plus4",
    name: "ALUi · PC + 4",
    text: "A dedicated ALU adds 4 to the current PC. All instructions in this RV32I subset occupy four bytes. Address arithmetic keeps the low 32 bits.",
  },
  {
    id: "branch-add",
    name: "ALUo · branch address",
    text: "Adds the current PC and the signed B-format byte offset. BEQ chooses this target only when its two source words are equal. PC+4 remains the alternative.",
  },
  {
    id: "branch-and",
    name: "Branch AND Zero",
    text: "BEQ sets Branch to 1. Only when the execution ALU also reports Zero = 1 does PCSrc become 1. All other supported instructions set Branch to 0. Other RISC-V branch types are outside this subset.",
  },
  {
    id: "pc-mux",
    name: "PC MUX",
    text: "Input 0 is PC+4. Input 1 is the branch-address ALU output. PCSrc = Branch AND Zero selects the next PC. A taken BEQ targeting a non-four-byte-aligned address stops this RV32I-only example.",
  },
];
export const STAGES = [
  "Instruction Fetch",
  "Instruction Decode",
  "Register File Read",
  "Execution/Address calc",
  "Memory Access",
  "Clock edge",
] as const;
export function hex(word: number): string {
  return `0x${(word >>> 0).toString(16).toUpperCase().padStart(8, "0")}`;
}
export function bits(word: number, width: number): string {
  return (word >>> 0).toString(2).padStart(width, "0");
}
export function parseWord(text: string): number | null {
  if (!/^(?:-?\d+|0x[\da-f]+)$/i.test(text.trim())) return null;
  const value = BigInt(text.trim());
  return value < -2147483648n || value > 4294967295n
    ? null
    : Number(BigInt.asUintN(32, value));
}
export function encode(instruction: Instruction): number {
  const op = OPERATIONS.find((item) => item.id === instruction.operation)!;
  if (
    ![instruction.rd, instruction.rs1, instruction.rs2].every(
      (index) => Number.isInteger(index) && index >= 0 && index < 32,
    )
  )
    throw new RangeError("Register index must be 0–31.");
  const imm = instruction.immediate;
  if (
    !Number.isInteger(imm) ||
    (op.format === "B"
      ? imm < -4096 || imm > 4094 || imm % 2 !== 0
      : op.format !== "R" && (imm < -2048 || imm > 2047))
  )
    throw new RangeError("Immediate is outside its format’s range.");
  const common = (instruction.rs1 << 15) | (op.funct3 << 12) | op.opcode;
  if (op.format === "R")
    return (
      ((op.funct7 << 25) |
        (instruction.rs2 << 20) |
        common |
        (instruction.rd << 7)) >>>
      0
    );
  if (op.format === "I")
    return ((imm << 20) | common | (instruction.rd << 7)) >>> 0;
  if (op.format === "S")
    return (
      (((imm & 0xfe0) << 20) |
        (instruction.rs2 << 20) |
        common |
        ((imm & 31) << 7)) >>>
      0
    );
  return (
    (((imm & 0x1000) << 19) |
      ((imm & 0x7e0) << 20) |
      (instruction.rs2 << 20) |
      common |
      ((imm & 0x1e) << 7) |
      ((imm & 0x800) >>> 4)) >>>
    0
  );
}
export function decode(word: number): Instruction | null {
  if (!Number.isInteger(word) || word < 0 || word > 0xffffffff) return null;
  const op = OPERATIONS.find(
    (item) =>
      item.opcode === (word & 127) &&
      item.funct3 === ((word >>> 12) & 7) &&
      (item.format !== "R" || item.funct7 === word >>> 25),
  );
  if (!op) return null;
  const rs1 = (word >>> 15) & 31;
  const rs2 = op.format === "I" ? 0 : (word >>> 20) & 31;
  const rd = op.format === "S" || op.format === "B" ? 0 : (word >>> 7) & 31;
  const raw =
    op.format === "I"
      ? word >>> 20
      : op.format === "S"
        ? ((word >>> 25) << 5) | ((word >>> 7) & 31)
        : ((word >>> 31) << 12) |
          (((word >>> 7) & 1) << 11) |
          (((word >>> 25) & 63) << 5) |
          (((word >>> 8) & 15) << 1);
  const immediate =
    op.format === "R"
      ? 0
      : op.format === "B"
        ? (raw << 19) >> 19
        : (raw << 20) >> 20;
  return { operation: op.id, rd, rs1, rs2, immediate };
}
export function fieldsOf(instruction: Instruction): Field[] {
  const format = OPERATIONS.find(
    (op) => op.id === instruction.operation,
  )!.format;
  const fields: Field[] = [];
  if (format === "R")
    fields.push({
      id: "funct7",
      label: "funct7",
      high: 31,
      low: 25,
      destination: "alu-control",
      description:
        "Function bits wire directly to ALU Control. The full field distinguishes the supported ADD and SUB encodings.",
    });
  else
    fields.push({
      id: format === "I" ? "imm12" : "imm-hi",
      label:
        format === "I"
          ? "imm[11:0]"
          : format === "S"
            ? "imm[11:5]"
            : "imm[12|10:5]",
      high: 31,
      low: format === "I" ? 20 : 25,
      destination: "immediate",
      description:
        "Immediate bits go to Imm Gen, where they are reassembled and sign-extended to 32 bits.",
    });
  if (format !== "I")
    fields.push({
      id: "rs2",
      label: "rs2",
      high: 24,
      low: 20,
      destination: "registers",
      description:
        "Select the second source register. Its word is an ALU operand or the store data.",
    });
  fields.push(
    {
      id: "rs1",
      label: "rs1",
      high: 19,
      low: 15,
      destination: "registers",
      description:
        "Select the first register word, used as ALU operand A and as the base address for LW/SW.",
    },
    {
      id: "funct3",
      label: "funct3",
      high: 14,
      low: 12,
      destination: "alu-control",
      description:
        "These bits come from the instruction. R-type uses them with funct7; the other supported opcodes fix the requested function or word access.",
    },
  );
  if (format === "S" || format === "B")
    fields.push({
      id: "imm-lo",
      label: format === "S" ? "imm[4:0]" : "imm[4:1|11]",
      high: 11,
      low: 7,
      destination: "immediate",
      description:
        "This format uses bits [11:7] for the immediate, not rd. For B-format, instruction bit 7 becomes immediate bit 11 and immediate bit 0 is zero.",
    });
  else
    fields.push({
      id: "rd",
      label: "rd",
      high: 11,
      low: 7,
      destination: "registers",
      description:
        "Select the destination register. It captures the selected write-back word at the edge; x0 discards it.",
    });
  fields.push({
    id: "opcode",
    label: "opcode",
    high: 6,
    low: 0,
    destination: "control",
    description:
      "The opcode identifies the instruction family and selects this circuit’s data and control paths.",
  });
  return fields;
}
export function traceOf(instruction: Instruction, before: Machine) {
  if (
    before.registers.length !== 32 ||
    before.registers[0] !== 0 ||
    !before.registers.every(
      (word) => Number.isInteger(word) && word >= 0 && word <= 0xffffffff,
    )
  )
    throw new RangeError("Supply 32 unsigned words with x0 = 0.");
  if (
    !Number.isInteger(before.pc) ||
    before.pc < 0 ||
    before.pc > 0xffffffff ||
    before.pc % 4 !== 0
  )
    throw new RangeError("PC must be four-byte aligned.");
  if (
    new Set(before.memory.map((word) => word.address)).size !==
      before.memory.length ||
    !before.memory.every(
      (word) =>
        word.address >= 0 &&
        word.address <= 0xffffffff &&
        Number.isInteger(word.address) &&
        word.address % 4 === 0 &&
        Number.isInteger(word.value) &&
        word.value >= 0 &&
        word.value <= 0xffffffff,
    )
  )
    throw new RangeError(
      "Memory must contain unique aligned addresses and 32-bit values.",
    );
  const word = encode(instruction);
  const op = OPERATIONS.find((item) => item.id === instruction.operation)!;
  const a = before.registers[instruction.rs1];
  const readB = op.format === "I" ? 0 : before.registers[instruction.rs2];
  const immediate = op.format === "R" ? null : instruction.immediate;
  const aluSrc = op.format === "I" || op.format === "S" ? 1 : 0;
  const b = aluSrc ? instruction.immediate >>> 0 : readB;
  const branch = instruction.operation === "beq" ? 1 : 0;
  const aluOp = op.format === "R" ? "10" : branch ? "01" : "00";
  const funct3 = (word >>> 12) & 7;
  // Decode the main control request first: immediate bit 30 must not select SUB.
  const aluControl: AluControl =
    aluOp === "00"
      ? "0010"
      : aluOp === "01"
        ? "0110"
        : funct3 === 7
          ? "0000"
          : funct3 === 6
            ? "0001"
            : (word >>> 30) & 1
              ? "0110"
              : "0010";
  const aluOperation =
    aluControl === "0000"
      ? "and"
      : aluControl === "0001"
        ? "or"
        : aluControl === "0110"
          ? "sub"
          : "add";
  const result =
    aluOperation === "and"
      ? (a & b) >>> 0
      : aluOperation === "or"
        ? (a | b) >>> 0
        : aluOperation === "sub"
          ? (a - b) >>> 0
          : (a + b) >>> 0;
  const zero = result === 0 ? 1 : 0;
  const branchTaken = branch === 1 && zero === 1;
  const sequentialPC = (before.pc + 4) >>> 0;
  const branchTarget = branch
    ? (before.pc + instruction.immediate) >>> 0
    : null;
  const nextPC = branchTaken ? branchTarget! : sequentialPC;
  const memoryRead = instruction.operation === "lw" ? 1 : 0;
  const memoryWrite = instruction.operation === "sw" ? 1 : 0;
  const address = memoryRead || memoryWrite ? result : null;
  const cell =
    address === null
      ? undefined
      : before.memory.find((item) => item.address === address);
  const fault =
    address !== null && address % 4 !== 0
      ? "Misaligned word access: this teaching environment requires a multiple-of-four address."
      : address !== null && !cell
        ? "Unmapped word address: use the editable memory window, 0x00002000–0x0000201C."
        : branchTaken && nextPC % 4 !== 0
          ? "Instruction-address-misaligned: a taken branch in RV32I must target a multiple-of-four address."
          : null;
  const readData = memoryRead && cell && !fault ? cell.value : null;
  const regWrite = memoryWrite || branch ? 0 : 1;
  const writeData = regWrite ? (memoryRead ? readData : result) : null;
  const registers = [...before.registers];
  if (!fault && regWrite && instruction.rd !== 0 && writeData !== null)
    registers[instruction.rd] = writeData;
  const memory = before.memory.map((item) =>
    !fault && memoryWrite && item.address === address
      ? { ...item, value: readB }
      : { ...item },
  );
  const controls = {
    regWrite,
    aluSrc,
    aluOp,
    memRead: memoryRead,
    memWrite: memoryWrite,
    memtoReg: regWrite ? (memoryRead ? 0 : 1) : null,
    branch,
    pcSrc: branchTaken ? 1 : 0,
  };
  return {
    instruction,
    format: op.format,
    word,
    a,
    readB,
    b,
    immediate,
    aluOperation,
    aluControl,
    result,
    zero,
    sequentialPC,
    branchTarget,
    branchTaken,
    nextPC,
    address,
    readData,
    writeData,
    fault,
    controls,
    before,
    after: {
      pc: fault ? before.pc : nextPC,
      registers,
      memory,
    } satisfies Machine,
  };
}
export type Trace = ReturnType<typeof traceOf>;
export function controlsOf(trace: Trace): Control[] {
  const c = trace.controls;
  return [
    {
      name: "RegWrite",
      value: String(c.regWrite),
      part: "registers",
      explanation: c.regWrite
        ? "Capture write-back at the edge; x0 still discards writes."
        : "No register is written.",
    },
    {
      name: "ALUSrc",
      value: String(c.aluSrc),
      part: "alu-src",
      explanation: c.aluSrc
        ? "Input 1: sign-extended immediate."
        : "Input 0: second register word.",
    },
    {
      name: "ALUOp",
      value: c.aluOp,
      part: "alu-control",
      explanation:
        c.aluOp === "10"
          ? "Request R-type funct7/funct3 decoding."
          : c.aluOp === "01"
            ? "Request SUB to compare the branch operands."
            : "Request ADD for an address or immediate sum.",
    },
    {
      name: "ALUControl",
      value: trace.aluControl,
      part: "alu",
      explanation: `${trace.aluOperation.toUpperCase()} · 4-bit output from ALU Control to the execution ALU. This circuit's encoding convention.`,
    },
    {
      name: "MemRead",
      value: String(c.memRead),
      part: "memory",
      explanation: c.memRead
        ? "Read one word at the calculated address."
        : "No data-memory read.",
    },
    {
      name: "MemWrite",
      value: String(c.memWrite),
      part: "memory",
      explanation: c.memWrite
        ? "Store rs2 at the edge."
        : "No data-memory write.",
    },
    {
      name: "MemtoReg",
      value: c.memtoReg === null ? "—" : String(c.memtoReg),
      part: "writeback",
      explanation:
        c.memtoReg === null
          ? "Don’t-care: register write disabled."
          : c.memtoReg === 0
            ? "First input 0: memory read data."
            : "Second input 1: ALU result.",
    },
    {
      name: "Branch",
      value: String(c.branch),
      part: "branch-and",
      explanation: c.branch
        ? "BEQ enables the equality branch."
        : "Branch selection disabled.",
    },
    {
      name: "PCSrc",
      value: String(c.pcSrc),
      part: "pc-mux",
      explanation: c.pcSrc
        ? "Input 1: PC + branch offset."
        : "Input 0: PC + 4.",
    },
  ];
}
export function assemblyOf(i: Instruction): string {
  return i.operation === "lw"
    ? `lw x${i.rd}, ${i.immediate}(x${i.rs1})`
    : i.operation === "sw"
      ? `sw x${i.rs2}, ${i.immediate}(x${i.rs1})`
      : i.operation === "beq"
        ? `beq x${i.rs1}, x${i.rs2}, ${i.immediate}`
        : i.operation === "addi"
          ? `addi x${i.rd}, x${i.rs1}, ${i.immediate}`
          : `${i.operation} x${i.rd}, x${i.rs1}, x${i.rs2}`;
}
export function explanationOf(
  t: Trace,
  stage: number,
): { title: string; text: string } {
  const i = t.instruction;
  if (stage === 0)
    return {
      title: "One PC feeds fetch and both address ALUs.",
      text: `Fetch ${assemblyOf(i)} at ${hex(t.before.pc)}. ALUi adds 4 to give ${hex(t.sequentialPC)}. ALUo also receives the current PC; its branch offset is decoded separately.`,
    };
  if (stage === 1)
    return {
      title: `${t.format}-format fields select the paths.`,
      text:
        t.format === "R"
          ? "Opcode enables register write-back. rs1, rs2 and rd select register ports; funct7/funct3 go directly to ALU Control. No immediate is used."
          : `${t.format}-format immediate bits are reassembled and sign-extended to ${i.immediate} (${hex(i.immediate)}). ${t.format === "S" || t.format === "B" ? "Bits [11:7] are immediate bits, not a destination register." : "rs1 and rd select the register ports; this instruction has no rs2 field."}`,
    };
  if (stage === 2)
    return {
      title: t.controls.aluSrc
        ? "The second ALU operand is the immediate."
        : "Both ALU operands come from registers.",
      text: `A = x${i.rs1} = ${hex(t.a)}. ALUSrc = ${t.controls.aluSrc} selects B = ${hex(t.b)}${t.controls.aluSrc ? `, the sign-extended ${i.immediate}` : ` from x${i.rs2}`}. ${i.operation === "sw" ? `The separate store-data wire carries x${i.rs2} = ${hex(t.readB)}.` : `ALU Control selects ${t.aluOperation.toUpperCase()}.`}`,
    };
  if (stage === 3)
    return {
      title:
        t.address !== null
          ? "The ALU calculates the byte address."
          : t.controls.branch
            ? "Subtract to test register equality."
            : "The ALU produces the result.",
      text: `${hex(t.a)} ${t.aluOperation.toUpperCase()} ${hex(t.b)} = ${hex(t.result)}. Zero = ${t.zero}. Branch ${t.controls.branch} AND Zero ${t.zero} gives PCSrc ${t.controls.pcSrc}. ${t.controls.branch ? `The target is ${hex(t.before.pc)} + ${i.immediate} = ${hex(t.branchTarget!)}.` : "The next PC is sequential."}`,
    };
  if (stage === 4)
    return {
      title: t.fault
        ? "The example cannot commit this access."
        : i.operation === "lw"
          ? "Read memory, then select MUX input 0."
          : i.operation === "sw"
            ? "Prepare the memory write; disable register write."
            : i.operation === "beq"
              ? t.branchTaken
                ? "Equality selects the branch target."
                : "Inequality selects PC + 4."
              : "Select ALU write-back on MUX input 1.",
      text:
        t.fault ??
        (i.operation === "lw"
          ? `Memory[${hex(t.address!)}] supplies ${hex(t.readData!)} to the first write-back input. MemtoReg = 0 selects it for x${i.rd}.`
          : i.operation === "sw"
            ? `Memory[${hex(t.address!)}] will receive ${hex(t.readB)} at the edge. MemWrite = 1; RegWrite = 0. The write-back MUX is unused.`
            : i.operation === "beq"
              ? `PCSrc = ${t.controls.pcSrc} selects ${hex(t.nextPC)}. No register or data memory is written.`
              : `MemtoReg = 1 chooses ${hex(t.result)} on the second input. Memory access is disabled. The value waits at the register-file input.`),
    };
  return {
    title: t.fault
      ? "State remains unchanged."
      : "The clock edge captures the chosen state.",
    text: t.fault
      ? `${t.fault} The example stops here; trap-handler state is outside this model.`
      : `PC ← ${hex(t.nextPC)}. ${i.operation === "sw" ? `Memory[${hex(t.address!)}] ← ${hex(t.readB)}.` : !t.controls.regWrite ? "Registers and data memory stay unchanged." : i.rd === 0 ? "x0 discards the write-back word." : `x${i.rd} ← ${hex(t.writeData!)}.`} Replaying starts again from the same before-state.`,
  };
}
export const REFERENCE = instructionFor("add");
export const INITIAL: Machine = {
  pc: 0x1000,
  registers: Array.from({ length: 32 }, (_, index) =>
    index === 6 ? 12 : index === 7 ? 7 : index === 8 ? 0x2000 : 0,
  ),
  memory: Array.from({ length: 8 }, (_, index) => ({
    address: 0x2000 + index * 4,
    value: index === 1 ? 42 : 0,
  })),
};
