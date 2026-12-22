import test from "node:test";
import assert from "node:assert/strict";
import { calculate, decode, operators, parseInput, type Operation } from "./model.ts";

function input(text: string) {
  return decode(parseInput(text)!);
}

test("binary32 fields recover the sign, exponent bias and implicit leading bit", () => {
  const x = input("-6.5");
  assert.equal(x.digits, "11000000110100000000000000000000");
  assert.equal(x.field, 129);
  assert.equal(x.exponent, 2);
  assert.equal(x.significand, "1.101");
  assert.equal(input("0x00000001").significand, "0." + "0".repeat(22) + "1");
  assert.equal(input("-0").decimal, "-0");
  assert.equal(parseInput("2e-"), null);
});

test("alignment, sum and normalization retain the same value", () => {
  const { work, result } = calculate("FADD.S", input("6.5"), input("2.75"));
  assert.equal(work?.first, "1.101");
  assert.equal(work?.second, "0.1011");
  assert.equal(work?.raw, "10.0101");
  assert.equal(work?.shift, 1);
  assert.equal(work?.normalized, "1.00101");
  assert.equal(result.decimal, "9.25");
  assert.equal(result.hex, "0x41140000");
  const diff = calculate("FSUB.S", input(".5"), input(".4375"));
  assert.equal(diff.work?.shift, -3);
  assert.equal(diff.result.decimal, "0.0625");
});

test("products and repeating quotients use the exact significands before rounding", () => {
  const product = calculate("FMUL.S", input("-1.5"), input("2.5"));
  assert.equal(product.result.decimal, "-3.75");
  const third = calculate("FDIV.S", input("1"), input("3"));
  assert.equal(third.work?.rounded.exact, false);
  assert.equal(third.result.hex, "0x3EAAAAAB");
  assert.equal(third.work?.normalized, "1." + "01".repeat(16) + "…");
});

test("ties to even, adjacent decimals, overflow and subnormal results", () => {
  const tie = calculate("FADD.S", input("1"), input("0x33800000"));
  assert.equal(tie.work?.rounded.tie, true);
  assert.equal(tie.result.decimal, "1");
  assert.equal(parseInput("1.00000005960464477539062500001"), 0x3f800001);
  assert.equal(calculate("FMUL.S", input("0x7f7fffff"), input("2")).result.kind, "Infinity");
  assert.equal(calculate("FDIV.S", input("0x00800000"), input("2")).result.word, 0x00400000);
  assert.equal(calculate("FDIV.S", input("0"), input("0")).result.hex, "0x7FC00000");
});

test("computed words match binary32 storage over a range of operand magnitudes", () => {
  const view = new DataView(new ArrayBuffer(4));
  let seed = 1207;
  function sample() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    view.setUint32(0, seed);
    return { data: decode(seed), value: view.getFloat32(0) };
  }
  for (let i = 0; i < 1000; i++) {
    const { data: a, value: x } = sample();
    const { data: b, value: y } = sample();
    const expected = [x + y, x - y, x * y, x / y];
    Object.keys(operators).forEach((op, index) => {
      view.setFloat32(0, expected[index]);
      const word = Number.isNaN(expected[index]) ? 0x7fc00000 : view.getUint32(0);
      assert.equal(calculate(op as Operation, a, b).result.word, word);
    });
  }
});
