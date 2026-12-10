export type Operation = "and" | "or" | "add" | "sub" | "lw" | "sw" | "beq" | "addi";
export type Format = "R" | "I" | "S" | "B";
export type AluControl = "0000" | "0001" | "0010" | "0110";
export type PartId = "pc" | "instruction" | "control" | "registers" | "immediate" | "alu-control" | "alu-src" | "alu" | "memory" | "writeback" | "plus4" | "branch-add" | "branch-and" | "pc-mux";
export type FieldId = "funct7" | "rs2" | "rs1" | "funct3" | "rd" | "opcode" | "imm12" | "imm-hi" | "imm-lo";
export interface Instruction { operation: Operation; rd: number; rs1: number; rs2: number; immediate: number }
export interface MemoryWord { address: number; value: number }
export interface Machine { pc: number; registers: number[]; memory: MemoryWord[] }
export interface OperationInfo { id: Operation; format: Format; opcode: number; funct3: number; funct7: number; description: string }
export interface Field { id: FieldId; label: string; high: number; low: number; destination: PartId; description: string }
export interface Control { name: string; value: string; part: PartId; explanation: string }
export const OPERATIONS: OperationInfo[] = [
  { id: "and", format: "R", opcode: 0x33, funct3: 7, funct7: 0, description: "Bitwise AND of both source words. A result bit is 1 only when both input bits are 1." },
  { id: "or", format: "R", opcode: 0x33, funct3: 6, funct7: 0, description: "Bitwise OR of both source words. A result bit is 1 when either input bit is 1." },
  { id: "add", format: "R", opcode: 0x33, funct3: 0, funct7: 0, description: "Add the two source words and keep the low 32 bits. Arithmetic overflow does not trap." },
  { id: "sub", format: "R", opcode: 0x33, funct3: 0, funct7: 32, description: "Subtract rs2 from rs1 and keep the low 32 bits. Arithmetic overflow does not trap." },
  { id: "lw", format: "I", opcode: 0x03, funct3: 2, funct7: 0, description: "Add the sign-extended offset to rs1, read a 32-bit memory word, then write that word to rd." },
  { id: "sw", format: "S", opcode: 0x23, funct3: 2, funct7: 0, description: "Add the sign-extended offset to rs1. Store the pre-edge word from rs2 at that effective address." },
  { id: "beq", format: "B", opcode: 0x63, funct3: 0, funct7: 0, description: "Compare rs1 and rs2 by subtraction. If equal, select PC plus the decoded byte offset; otherwise select PC plus four." },
  { id: "addi", format: "I", opcode: 0x13, funct3: 0, funct7: 0, description: "Add the sign-extended 12-bit immediate to rs1 and write the low 32 bits to rd." },
];
export function instructionFor(operation: Operation): Instruction {
  return { operation, rd: operation === "sw" || operation === "beq" ? 0 : 5, rs1: operation === "lw" || operation === "sw" ? 8 : 6, rs2: operation === "addi" || operation === "lw" ? 0 : 7, immediate: operation === "beq" ? 16 : operation === "lw" || operation === "sw" || operation === "addi" ? 4 : 0 };
}
export const PARTS: Array<{ id: PartId; name: string; text: string }> = [
  { id: "pc", name: "PC", text: "Stores the current instruction address. It feeds instruction memory, the PC+4 ALU and the branch-address ALU. The selected next address is captured at the clock edge." },
  { id: "instruction", name: "Instruction memory", text: "Returns the selected 32-bit instruction at the current PC. This is a logical fetch interface. Actual caches, further memory levels, misses and access delays depend on the implementation and are not simulated." },
  { id: "control", name: "Control unit", text: "The opcode selects register write enable, ALU operand source, ALUOp, memory access enables, write-back source and Branch. These numeric control encodings describe this teaching circuit, not mandatory ISA wires." },
  { id: "registers", name: "Register file", text: "32 registers of 32 bits, two read ports and one edge-triggered write port. Both source words come from the before-state, including when rd is also a source. x0 always reads zero and discards writes." },
  { id: "immediate", name: "Imm Gen", text: "Decodes and sign-extends the I, S or B immediate from instruction bits. R-type has no immediate. The B output is already a byte offset with bit 0 zero; it must not be shifted left again." },
  { id: "alu-control", name: "ALU Control", text: "The 2-bit ALUOp input requests R-type decoding (10), ADD for addresses/ADDI (00), or SUB for BEQ (01). The 4-bit ALUControl output uses this teaching circuit's convention: 0000 AND, 0001 OR, 0010 ADD, 0110 SUB. These internal codes are not prescribed by RISC-V. Immediate bits occupying the funct7 position never become an R-type SUB function." },
  { id: "alu-src", name: "ALUSrc MUX", text: "Input 0 is the second register word. Input 1 is the sign-extended immediate. R-type and BEQ select 0; LW, SW and ADDI select 1." },
  { id: "alu", name: "Execution ALU", text: "Performs AND, OR, ADD or SUB. The same ADD path calculates load/store addresses. BEQ uses SUB and tests whether the 32-bit result is zero. Zero is combinational, not a stored ISA flag." },
  { id: "memory", name: "Data memory", text: "LW reads a word at the ALU address. SW writes rs2 at the clock edge. Other instructions leave memory inactive. The editable teaching window has eight mapped, aligned words; out-of-window or misaligned accesses stop the example without committing state." },
  { id: "writeback", name: "Write-back MUX", text: "The first (upper) input, input 0, is data-memory read data. The second (lower) input, input 1, is the ALU result. LW selects 0; arithmetic selects 1. SW and BEQ do not write a register, so this select is a don’t-care." },
  { id: "plus4", name: "ALUi · PC + 4", text: "A dedicated ALU adds 4 to the current PC. All instructions in this RV32I subset occupy four bytes. Address arithmetic keeps the low 32 bits." },
  { id: "branch-add", name: "ALUo · branch address", text: "Adds the current PC and the signed B-format byte offset. BEQ chooses this target only when its two source words are equal. PC+4 remains the alternative." },
  { id: "branch-and", name: "Branch AND Zero", text: "BEQ sets Branch to 1. Only when the execution ALU also reports Zero = 1 does PCSrc become 1. All other supported instructions set Branch to 0. Other RISC-V branch types are outside this subset." },
  { id: "pc-mux", name: "PC MUX", text: "Input 0 is PC+4. Input 1 is the branch-address ALU output. PCSrc = Branch AND Zero selects the next PC. A taken BEQ targeting a non-four-byte-aligned address stops this RV32I-only example." },
];
export const STAGES = ["Instruction Fetch", "Instruction Decode", "Register File Read", "Execution/Address calc", "Memory Access", "Clock edge"] as const;
export function hex(word: number): string { return `0x${(word >>> 0).toString(16).toUpperCase().padStart(8, "0")}`; }
export function bits(word: number, width: number): string { return (word >>> 0).toString(2).padStart(width, "0"); }
export function parseWord(text: string): number | null {
  if (!/^(?:-?\d+|0x[\da-f]+)$/i.test(text.trim())) return null;
  const value = BigInt(text.trim());
  return value < -2147483648n || value > 4294967295n ? null : Number(BigInt.asUintN(32, value));
}
export function encode(instruction: Instruction): number {
  const op = OPERATIONS.find((item) => item.id === instruction.operation)!;
  if (![instruction.rd, instruction.rs1, instruction.rs2].every((index) => Number.isInteger(index) && index >= 0 && index < 32)) throw new RangeError("Register index must be 0–31.");
  const imm = instruction.immediate;
  if (!Number.isInteger(imm) || (op.format === "B" ? imm < -4096 || imm > 4094 || imm % 2 !== 0 : op.format !== "R" && (imm < -2048 || imm > 2047))) throw new RangeError("Immediate is outside its format’s range.");
  const common = (instruction.rs1 << 15) | (op.funct3 << 12) | op.opcode;
  if (op.format === "R") return ((op.funct7 << 25) | (instruction.rs2 << 20) | common | (instruction.rd << 7)) >>> 0;
  if (op.format === "I") return ((imm << 20) | common | (instruction.rd << 7)) >>> 0;
  if (op.format === "S") return (((imm & 0xfe0) << 20) | (instruction.rs2 << 20) | common | ((imm & 31) << 7)) >>> 0;
  return (((imm & 0x1000) << 19) | ((imm & 0x7e0) << 20) | (instruction.rs2 << 20) | common | ((imm & 0x1e) << 7) | ((imm & 0x800) >>> 4)) >>> 0;
}
export function decode(word: number): Instruction | null {
  if (!Number.isInteger(word) || word < 0 || word > 0xffffffff) return null;
  const op = OPERATIONS.find((item) => item.opcode === (word & 127) && item.funct3 === ((word >>> 12) & 7) && (item.format !== "R" || item.funct7 === (word >>> 25)));
  if (!op) return null;
  const rs1 = (word >>> 15) & 31;
  const rs2 = op.format === "I" ? 0 : (word >>> 20) & 31;
  const rd = op.format === "S" || op.format === "B" ? 0 : (word >>> 7) & 31;
  const raw = op.format === "I" ? word >>> 20 : op.format === "S" ? ((word >>> 25) << 5) | ((word >>> 7) & 31) : ((word >>> 31) << 12) | (((word >>> 7) & 1) << 11) | (((word >>> 25) & 63) << 5) | (((word >>> 8) & 15) << 1);
  const immediate = op.format === "R" ? 0 : op.format === "B" ? (raw << 19) >> 19 : (raw << 20) >> 20;
  return { operation: op.id, rd, rs1, rs2, immediate };
}
export function fieldsOf(instruction: Instruction): Field[] {
  const format = OPERATIONS.find((op) => op.id === instruction.operation)!.format;
  const fields: Field[] = [];
  if (format === "R") fields.push({ id: "funct7", label: "funct7", high: 31, low: 25, destination: "alu-control", description: "Function bits wire directly to ALU Control. The full field distinguishes the supported ADD and SUB encodings." });
  else fields.push({ id: format === "I" ? "imm12" : "imm-hi", label: format === "I" ? "imm[11:0]" : format === "S" ? "imm[11:5]" : "imm[12|10:5]", high: 31, low: format === "I" ? 20 : 25, destination: "immediate", description: "Immediate bits go to Imm Gen, where they are reassembled and sign-extended to 32 bits." });
  if (format !== "I") fields.push({ id: "rs2", label: "rs2", high: 24, low: 20, destination: "registers", description: "Select the second source register. Its word is an ALU operand or the store data." });
  fields.push({ id: "rs1", label: "rs1", high: 19, low: 15, destination: "registers", description: "Select the first register word, used as ALU operand A and as the base address for LW/SW." }, { id: "funct3", label: "funct3", high: 14, low: 12, destination: "alu-control", description: "These bits come from the instruction. R-type uses them with funct7; the other supported opcodes fix the requested function or word access." });
  if (format === "S" || format === "B") fields.push({ id: "imm-lo", label: format === "S" ? "imm[4:0]" : "imm[4:1|11]", high: 11, low: 7, destination: "immediate", description: "This format uses bits [11:7] for the immediate, not rd. For B-format, instruction bit 7 becomes immediate bit 11 and immediate bit 0 is zero." });
  else fields.push({ id: "rd", label: "rd", high: 11, low: 7, destination: "registers", description: "Select the destination register. It captures the selected write-back word at the edge; x0 discards it." });
  fields.push({ id: "opcode", label: "opcode", high: 6, low: 0, destination: "control", description: "The opcode identifies the instruction family and selects this circuit’s data and control paths." });
  return fields;
}
export const REFERENCE = instructionFor("add");
