import { evaluateSlice, select, type Bit } from "../alu/model.ts";

export const operations = ["AND", "OR", "ADD", "SUB", "SLT", "BEQ"] as const;
export type Operation = typeof operations[number];

export function evaluateWord(inputA: number, inputB: number, operation: Operation) {
  const selector = select[operation === "SLT" ? "Less" : operation === "BEQ" ? "SUB" : operation];
  const ainvert = 0;
  const binvert: Bit = operation === "SUB" || operation === "SLT" || operation === "BEQ" ? 1 : 0;
  const branch: Bit = operation === "BEQ" ? 1 : 0;
  const arithmetic = selector === "10" || selector === "11";

  // Ripple the carry through every slice, including those folded into the ellipsis.
  let carry = binvert;
  const slices = Array.from({ length: 32 }, (_, index) => {
    const a = ((inputA >>> index) & 1) as Bit;
    const b = ((inputB >>> index) & 1) as Bit;
    const slice = evaluateSlice(a, b, carry, ainvert, binvert);
    carry = slice.carryOut;
    return slice;
  });

  // Set comes from bit 31. Only bit 0 receives it, and every other Less input is grounded.
  const { set, overflow, carryOut } = slices[31];
  const results = slices.map((slice, index) => {
    const less: Bit = index === 0 ? set : 0;
    return { "00": slice.and, "01": slice.or, "10": slice.sum, "11": less }[selector];
  });
  const result = results.reduce<number>((word, bit, i) => word | (bit << i), 0) >>> 0;
  const zero: Bit = results.some(bit => bit === 1) ? 0 : 1;
  const pcSrc = (branch & zero) as Bit;
  return { inputA, inputB, operation, selector, ainvert, binvert, branch, arithmetic,
    slices, results, result, carryOut, overflow, set, zero, pcSrc };
}

export type WordSignals = ReturnType<typeof evaluateWord>;
