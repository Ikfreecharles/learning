import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "./model.ts";

const bits = [0, 1] as const;
for (const operation of ["AND", "OR", "ADD"] as const) {
  test("1-bit " + operation + " selects the correct output for every input combination", () => {
    for (const a of bits) for (const b of bits) for (const carry of bits) {
      const t = evaluate(a, b, carry, operation);
      const total = a + b + carry;
      assert.equal(t.partial, Number(a !== b));
      assert.equal(t.bCarryIn, b * carry);
      assert.equal(t.aCarryIn, a * carry);
      assert.equal(t.ab, a * b);
      assert.equal(t.sum, total % 2);
      assert.equal(t.carryOut, Math.floor(total / 2));
      assert.equal(t.result, operation === "AND" ? a * b :
        operation === "OR" ? Math.max(a, b) : total % 2);
      assert.equal(t.selector, { AND: "00", OR: "01", ADD: "10" }[operation]);
    }
  });
}

test("input MUXes drive both the logic gates and every full-adder term", () => {
  for (const op of ["AND", "OR", "ADD"] as const) {
    for (const a of bits) for (const b of bits) for (const carry of bits) {
      for (const ai of bits) for (const bi of bits) {
        const t = evaluate(a, b, carry, op, ai, bi);
        const x = ai ? 1 - a : a;
        const y = bi ? 1 - b : b;
        const total = x + y + carry;
        assert.deepEqual([t.a, t.b, t.bCarryIn, t.aCarryIn, t.ab], [x, y, y * carry, x * carry, x * y]);
        assert.equal(t.result, op === "AND" ? x * y : op === "OR" ? Math.max(x, y) : total % 2);
        assert.equal(t.carryOut, Math.floor(total / 2));
        const signedSum = -x - y + carry;
        assert.equal(t.overflow, Number(signedSum < -1 || signedSum > 0));
      }
    }
  }
});

test("SUB and Less override manual controls and correct the sign on overflow", () => {
  for (const op of ["SUB", "Less"] as const) {
    for (const a of bits) for (const b of bits) for (const carry of bits) {
      for (const ai of bits) for (const bi of bits) {
        const t = evaluate(a, b, carry, op, ai, bi);
        const difference = -a - (-b);
        assert.deepEqual([t.ainvert, t.binvert, t.carryIn], [0, 1, 1]);
        assert.equal(t.selector, op === "SUB" ? "10" : "11");
        assert.equal(t.sum, difference & 1);
        assert.equal(t.carryOut, Number(a >= b));
        assert.equal(t.overflow, Number(difference < -1 || difference > 0));
        assert.equal(t.set, Number(-a < -b));
        assert.equal(t.result, op === "SUB" ? difference & 1 : Number(-a < -b));
      }
    }
  }
});
