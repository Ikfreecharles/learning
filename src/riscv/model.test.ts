import assert from "node:assert/strict";
import { test } from "node:test";
import { INITIAL, OPERATIONS, REFERENCE, controlsOf, decode, encode, fieldsOf, hex, instructionFor, parseWord, traceOf } from "./model.ts";

test("the eight requested operations use correct R/I/S/B encodings and reject the removed operations", () => {
  assert.deepEqual(OPERATIONS.map((op) => op.id), ["and", "or", "add", "sub", "lw", "sw", "beq", "addi"]);
  const words = { and: 0x007372b3, or: 0x007362b3, add: 0x007302b3, sub: 0x407302b3, lw: 0x00442283, sw: 0x00742223, beq: 0x00730863, addi: 0x00430293 };
  for (const op of OPERATIONS) {
    const instruction = instructionFor(op.id);
    assert.equal(encode(instruction), words[op.id]);
    const immediates = op.format === "R" ? [0] : op.format === "B" ? [-4096, -4, 0, 2, 16, 4094] : [-2048, -1, 0, 4, 2047];
    for (const immediate of immediates) for (const rs1 of [0, 1, 31]) for (const index of [0, 5, 31]) {
      const input = { ...instruction, immediate, rs1, rd: op.format === "S" || op.format === "B" ? 0 : index, rs2: op.format === "I" ? 0 : index };
      assert.deepEqual(decode(encode(input)), input);
    }
    const fields = fieldsOf(instruction);
    assert.equal(fields.reduce((count, field) => count + field.high - field.low + 1, 0), 32);
    assert.equal(fields.some((field) => field.id === "rd"), op.format === "I" || op.format === "R");
  }
  assert.equal(encode({ ...instructionFor("beq"), rs1: 1, rs2: 2, immediate: -4 }), 0xfe208ee3);
  assert.equal(encode({ ...instructionFor("sw"), rs1: 2, rs2: 3, immediate: -4 }), 0xfe312e23);
  for (const word of [0x027302b3, 0x007342b3, 0x007312b3, 0x007322b3, 0x007352b3, 0x007332b3, -1, 0x100000033]) assert.equal(decode(word), null);
  assert.throws(() => encode({ ...REFERENCE, rd: 32 }), RangeError);
  assert.throws(() => encode({ ...instructionFor("addi"), immediate: 2048 }), RangeError);
  assert.throws(() => encode({ ...instructionFor("beq"), immediate: 3 }), RangeError);
});

test("arithmetic and immediate operations match independent BigInt word arithmetic", () => {
  const words = [0, 1, 0x7fffffff, 0x80000000, 0xffffffff, 0xaaaaaaaa, 0x55555555];
  let random = 0x73192847;
  for (let index = 0; index < 40; index++) { random = (Math.imul(random, 1664525) + 1013904223) >>> 0; words.push(random); }
  for (const a of words) for (const b of words) {
    const before = structuredClone(INITIAL); before.registers[6] = a; before.registers[7] = b;
    for (const operation of ["and", "or", "add", "sub"] as const) {
      const trace = traceOf(instructionFor(operation), before);
      const A = BigInt(a); const B = BigInt(b);
      const expected = { and: A & B, or: A | B, add: A + B, sub: A - B }[operation];
      assert.equal(trace.result, Number(BigInt.asUintN(32, expected)));
      assert.equal(trace.after.registers[5], trace.result);
    }
    const immediate = (b % 4096) - 2048;
    const addi = traceOf({ ...instructionFor("addi"), immediate }, before);
    assert.equal(addi.result, Number(BigInt.asUintN(32, BigInt(a) + BigInt(immediate))));
    assert.equal(addi.controls.aluSrc, 1);
  }
  const bit30 = traceOf({ ...instructionFor("addi"), immediate: 1024 }, INITIAL);
  assert.equal(bit30.aluOperation, "add"); // Immediate bit 30 cannot turn ADDI into SUB.
});

test("the 4-bit ALUControl output is decoded separately from the 2-bit ALUOp request", () => {
  const expected = { and: "0000", or: "0001", add: "0010", sub: "0110", lw: "0010", sw: "0010", beq: "0110", addi: "0010" };
  for (const operation of OPERATIONS) {
    const trace = traceOf(instructionFor(operation.id), INITIAL);
    assert.equal(trace.aluControl, expected[operation.id]);
    assert.equal(trace.controls.aluOp, operation.format === "R" ? "10" : operation.id === "beq" ? "01" : "00");
    assert.equal(controlsOf(trace).find((control) => control.name === "ALUControl")!.value, expected[operation.id]);
  }
  for (const operation of ["lw", "sw", "addi"] as const) for (const immediate of [-2048, -1, 1024, 2047]) {
    assert.equal(traceOf({ ...instructionFor(operation), immediate }, INITIAL).aluControl, "0010", "immediate function-position bits never override an ADD request");
  }
});

test("loads use memory input 0, stores use old rs2, and neither mutates the before-state", () => {
  const before = structuredClone(INITIAL);
  const original = structuredClone(before);
  const load = traceOf(instructionFor("lw"), before);
  assert.equal(load.address, 0x2004); assert.equal(load.result, 0x2004);
  assert.equal(load.readData, 42); assert.equal(load.writeData, 42);
  assert.equal(load.after.registers[5], 42); assert.equal(load.controls.memtoReg, 0);
  assert.equal(load.controls.memRead, 1); assert.equal(load.controls.memWrite, 0);
  const store = traceOf(instructionFor("sw"), before);
  assert.equal(store.address, 0x2004); assert.equal(store.after.memory[1].value, 7);
  assert.equal(store.controls.regWrite, 0); assert.equal(store.controls.memtoReg, null);
  assert.deepEqual(store.after.registers, before.registers);
  assert.deepEqual(before, original);
  const negative = traceOf({ ...instructionFor("lw"), immediate: -4 }, { ...before, registers: before.registers.map((word, index) => index === 8 ? 0x2008 : word) });
  assert.equal(negative.address, 0x2004); assert.equal(negative.writeData, 42);
  const wrapped = traceOf({ ...instructionFor("sw"), immediate: 4 }, { pc: 0xfffffffc, registers: before.registers.map((word, index) => index === 8 ? 0xfffffffc : word), memory: [{ address: 0, value: 9 }] });
  assert.equal(wrapped.address, 0); assert.equal(wrapped.after.memory[0].value, 7); assert.equal(wrapped.after.pc, 0);
  assert.equal(traceOf({ ...instructionFor("lw"), rd: 0 }, before).after.registers[0], 0);
  const zeroStore = traceOf({ ...instructionFor("sw"), rs2: 0 }, before);
  assert.equal(zeroStore.after.memory[1].value, 0);
});

test("BEQ selects a signed byte offset only on equality, with no double shift and no rd write", () => {
  const before = structuredClone(INITIAL); before.registers[7] = before.registers[6];
  const taken = traceOf(instructionFor("beq"), before);
  assert.equal(taken.result, 0); assert.equal(taken.controls.pcSrc, 1); assert.equal(taken.after.pc, 0x1010);
  assert.deepEqual(taken.after.registers, before.registers); assert.deepEqual(taken.after.memory, before.memory);
  const backward = traceOf({ ...instructionFor("beq"), immediate: -16 }, before);
  assert.equal(backward.after.pc, 0xff0);
  const notTaken = traceOf(instructionFor("beq"), INITIAL);
  assert.equal(notTaken.controls.pcSrc, 0); assert.equal(notTaken.after.pc, 0x1004);
  const zero = traceOf({ ...REFERENCE, operation: "sub", rs2: 6 }, INITIAL);
  assert.equal(zero.zero, 1); assert.equal(zero.controls.pcSrc, 0);
  assert.equal(controlsOf(taken).find((control) => control.name === "RegWrite")!.value, "0");
});

test("the teaching memory environment stops invalid accesses, including loads into x0", () => {
  for (const operation of ["lw", "sw"] as const) for (const immediate of [1, 128]) {
    const trace = traceOf({ ...instructionFor(operation), immediate, rd: 0 }, INITIAL);
    assert.ok(trace.fault); assert.deepEqual(trace.after, INITIAL);
  }
  const equal = structuredClone(INITIAL); equal.registers[7] = equal.registers[6];
  const taken = traceOf({ ...instructionFor("beq"), immediate: 2 }, equal);
  assert.match(taken.fault!, /Instruction-address-misaligned/); assert.deepEqual(taken.after, equal);
  const notTaken = traceOf({ ...instructionFor("beq"), immediate: 2 }, INITIAL);
  assert.equal(notTaken.fault, null); assert.equal(notTaken.after.pc, 0x1004);
  assert.throws(() => traceOf(REFERENCE, { ...INITIAL, pc: 0x1002 }), RangeError);
  assert.throws(() => traceOf(REFERENCE, { ...INITIAL, pc: -4 }), RangeError);
});

test("aliases, x0 and replay preserve discrete old-value reads and arithmetic write-back input 1", () => {
  for (const operation of ["and", "or", "add", "sub", "addi"] as const) for (const rd of [0, 5, 6, 7]) {
    const instruction = { ...instructionFor(operation), rd };
    const before = structuredClone(INITIAL); const original = structuredClone(before);
    const trace = traceOf(instruction, before);
    assert.equal(trace.a, 12);
    for (let index = 0; index < 32; index++) assert.equal(trace.after.registers[index], index === 0 ? 0 : index === rd ? trace.result : before.registers[index]);
    assert.equal(trace.controls.memtoReg, 1);
    assert.deepEqual(before, original); assert.deepEqual(traceOf(instruction, before), trace);
  }
});

test("editable words reject invalid text and respect signed/unsigned boundaries", () => {
  for (const [text, word] of [["-2147483648", 0x80000000], ["4294967295", 0xffffffff], ["-1", 0xffffffff], ["0Xffffffff", 0xffffffff], [" 12 ", 12], ["0", 0]] as const) assert.equal(parseWord(text), word);
  for (const text of ["", "-", "0x", "1.2", "1e3", "12x", "-2147483649", "4294967296", "0x100000000", "Infinity"]) assert.equal(parseWord(text), null);
  assert.equal(hex(-1), "0xFFFFFFFF");
});
