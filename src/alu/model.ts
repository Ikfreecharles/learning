export type Bit = 0 | 1;
export const select = { AND: "00", OR: "01", ADD: "10", SUB: "10", Less: "11" } as const;
export type Operation = keyof typeof select;

export function evaluate(inputA: Bit, inputB: Bit, carry: Bit, operation: Operation,
  invertA: Bit = 0, invertB: Bit = 0) {
  // Subtraction and signed comparison both use A + ~B + 1.
  const subtracting = operation === "SUB" || operation === "Less";
  const ainvert = subtracting ? 0 : invertA;
  const binvert = subtracting ? 1 : invertB;
  const carryIn = subtracting ? 1 : carry;
  const slice = evaluateSlice(inputA, inputB, carryIn, ainvert, binvert);
  const selector = select[operation];
  // This single bit is both the sign bit and the low bit, so Set feeds Less directly.
  const result = { "00": slice.and, "01": slice.or, "10": slice.sum, "11": slice.set }[selector];
  return { ...slice, operation, subtracting, result, selector };
}

export type Signals = ReturnType<typeof evaluate>;

// Only the low slice of a multi-bit subtraction receives a forced carry of 1.
export function evaluateSlice(inputA: Bit, inputB: Bit, carryIn: Bit, ainvert: Bit, binvert: Bit) {
  const a = (inputA ^ ainvert) as Bit;
  const b = (inputB ^ binvert) as Bit;
  const and = (a & b) as Bit;
  const or = (a | b) as Bit;

  // The full adder keeps running regardless of which MUX input is selected.
  const partial = (a ^ b) as Bit;
  const sum = (partial ^ carryIn) as Bit;
  const bCarryIn = (b & carryIn) as Bit;
  const aCarryIn = (a & carryIn) as Bit;
  const ab = (a & b) as Bit;
  const carryOut = (bCarryIn | aCarryIn | ab) as Bit;

  // Recover B's original sign from the MUX output for the add/subtract sign test.
  // When the effective signs match, CarryOut is their shared sign.
  const bSign = b ^ binvert;
  const canOverflow = binvert ? a !== bSign : a === bSign;
  const overflow: Bit = canOverflow && sum !== carryOut ? 1 : 0;

  const set = (sum ^ overflow) as Bit;
  return { inputA, inputB, ainvert, binvert, a, b, carryIn, and, or, partial, sum,
    bCarryIn, aCarryIn, ab, carryOut, overflow, set };
}
