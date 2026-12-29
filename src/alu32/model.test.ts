import test from "node:test";
import assert from "node:assert/strict";
import { evaluateWord, operations } from "./model.ts";

test("32 slices agree with independent signed and unsigned word arithmetic", () => {
  const words = [0, 1, 2, 7, 8, 0x12345678, 0xAAAAAAAA, 0x55555555,
    0x7FFFFFFF, 0x80000000, 0x80000001, 0xFFFFFFFE, 0xFFFFFFFF];
  for (const a of words) for (const b of words) for (const op of operations) {
    const t = evaluateWord(a, b, op);
    const x = BigInt.asIntN(32, BigInt(a));
    const y = BigInt.asIntN(32, BigInt(b));
    const expected = { AND: x & y, OR: x | y, ADD: x + y, SUB: x - y,
      SLT: BigInt(x < y), BEQ: x - y }[op];
    assert.equal(t.result, Number(BigInt.asUintN(32, expected)));
    assert.equal(t.zero, Number(t.result === 0));
    assert.equal(t.pcSrc, Number(op === "BEQ" && a === b));
    assert.equal(t.slices.length, 32);
    assert.equal(t.slices[0].carryIn, Number(["SUB", "SLT", "BEQ"].includes(op)));
    for (let i = 1; i < 32; i++) assert.equal(t.slices[i].carryIn, t.slices[i - 1].carryOut);
    if (t.arithmetic) {
      const total = op === "ADD" ? x + y : x - y;
      assert.equal(t.overflow, Number(BigInt.asIntN(32, total) !== total));
      assert.equal(t.carryOut, Number(op === "ADD" ? a + b >= 2 ** 32 : a >= b));
    }
  }
});

test("BEQ sees every bit, including single differences in the collapsed group", () => {
  for (let i = 0; i < 32; i++) {
    const t = evaluateWord(2 ** i, 0, "BEQ");
    assert.equal(t.results[i], 1);
    assert.equal(t.zero, 0);
    assert.equal(t.pcSrc, 0);
  }
  assert.equal(evaluateWord(42, 42, "BEQ").pcSrc, 1);
  assert.equal(evaluateWord(42, 42, "SUB").pcSrc, 0);
});

test("SLT feeds the corrected sign into bit zero alone when subtraction overflows", () => {
  const t = evaluateWord(0x80000000, 1, "SLT");
  assert.equal(t.slices[31].sum, 0);
  assert.equal(t.overflow, 1);
  assert.equal(t.set, 1);
  assert.deepEqual(t.results, [1, ...Array(31).fill(0)]);
  assert.equal(evaluateWord(0x7FFFFFFF, 0xFFFFFFFF, "SLT").result, 0);
});
