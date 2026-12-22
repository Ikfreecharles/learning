import test from "node:test";
import assert from "node:assert/strict";
import { decode, parseInput } from "./model.ts";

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
