import assert from "node:assert/strict";
import { test } from "node:test";
import { OPERATIONS, REFERENCE, decode, encode, fieldsOf, instructionFor } from "./model.ts";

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
