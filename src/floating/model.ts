import { bits, hex } from "../riscv/model.ts";

export const operators = {
  "FADD.S": "+", "FSUB.S": "−", "FMUL.S": "×", "FDIV.S": "÷",
};
export type Operation = keyof typeof operators;

const view = new DataView(new ArrayBuffer(4));
const infinity = 0x7f800000;
const nan = 0x7fc00000;
const signBit = 0x80000000;

// Place the binary point in an exact ratio. Only the displayed digits are clipped.
export function binary(n: bigint, d = 1n, shift = 0) {
  n <<= BigInt(Math.max(0, shift));
  d <<= BigInt(Math.max(0, -shift));
  const integer = (n / d).toString(2);
  let tail = "";
  for (n %= d; n && tail.length < 32; n %= d) {
    n *= 2n;
    tail += n / d;
  }
  return integer + "." + (tail || "0") + (n ? "…" : "");
}

// Round n/d directly to binary32, including halfway values between adjacent words.
function encode(n: bigint, d: bigint, negative: boolean) {
  const sign = negative ? signBit : 0;
  let power = n.toString(2).length - d.toString(2).length;
  if ((n << BigInt(Math.max(0, -power))) < (d << BigInt(Math.max(0, power)))) power--;
  if (!n) power = 0;
  const exponent = Math.max(power, -126);
  const top = n << BigInt(Math.max(0, 23 - exponent));
  const bottom = d << BigInt(Math.max(0, exponent - 23));
  const kept = top / bottom;
  const twice = 2n * (top % bottom);
  const tie = twice === bottom;
  const up = twice > bottom || (tie && kept % 2n === 1n);
  const magnitude = n ? (exponent + 126) * 0x800000 + Number(kept) + Number(up) : 0;
  return { word: sign + Math.min(infinity, magnitude), exponent, tie, up,
    exact: !twice && magnitude < infinity };
}

export function parseInput(input: string): number | null {
  const value = input.trim();
  if (/^0x[0-9a-f]{1,8}$/i.test(value)) return Number(value);
  const negative = value.startsWith("-");
  if (/^[+-]?inf(inity)?$/i.test(value)) return negative ? signBit + infinity : infinity;
  if (/^nan$/i.test(value)) return nan;
  if (value.length > 180 || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) return null;
  const [digits, power = "0"] = value.replace(/^[+-]/, "").split(/e/i);
  const [whole, fraction = ""] = digits.split(".");
  const n = BigInt(whole + fraction);
  const scale = Number(power) - fraction.length;
  if (!n || scale < -230) return negative ? signBit : 0;
  if (scale > 40) return negative ? signBit + infinity : infinity;
  return encode(n * 10n ** BigInt(Math.max(0, scale)), 10n ** BigInt(Math.max(0, -scale)), negative).word;
}

export function decode(word: number) {
  const sign = word >>> 31;
  const field = (word >>> 23) & 255;
  const fraction = word & 0x7fffff;
  const special = field === 255;
  const zero = !field && !fraction;
  const kind = special ? (fraction ? "NaN" : "Infinity") :
    zero ? "Zero" : field ? "Normal" : "Subnormal";
  const exponent = (field || 1) - 127;
  const mantissa = BigInt(fraction + (field ? 0x800000 : 0));
  const significand = binary(mantissa, 1n, -23);
  view.setUint32(0, word);
  const value = view.getFloat32(0);
  const decimal = zero && sign ? "-0" : String(value);
  return { word, sign, field, fraction, kind, exponent, special, zero, mantissa,
    significand, decimal, digits: bits(word, 32), hex: hex(word) };
}
export type Word = ReturnType<typeof decode>;

export function calculate(op: Operation, a: Word, b: Word) {
  const add = op === "FADD.S" || op === "FSUB.S";
  const multiply = op === "FMUL.S";
  const bSign = b.sign ^ Number(op === "FSUB.S");
  const opposite = a.sign !== bSign;
  if (a.special || b.special || (op === "FDIV.S" && b.zero)) {
    const x = Number(a.decimal), y = Number(b.decimal);
    const value = op === "FADD.S" ? x + y : op === "FSUB.S" ? x - y : multiply ? x * y : x / y;
    view.setFloat32(0, value);
    return { result: decode(Number.isNaN(value) ? nan : view.getUint32(0)), work: null };
  }

  // Express both significands with a shared denominator before adding.
  const base = add ? Math.max(a.exponent, b.exponent) :
    multiply ? a.exponent + b.exponent : a.exponent - b.exponent;
  const delta = Math.abs(a.exponent - b.exponent);
  let n: bigint, d: bigint, negative: boolean;
  if (add) {
    const low = Math.min(a.exponent, b.exponent);
    const first = a.mantissa << BigInt(a.exponent - low);
    const second = b.mantissa << BigInt(b.exponent - low);
    const sum = (a.sign ? -first : first) + (bSign ? -second : second);
    negative = sum < 0n || (sum === 0n && !!a.sign && !!bSign);
    n = sum < 0n ? -sum : sum;
    d = 1n << BigInt(23 + delta);
  } else {
    n = multiply ? a.mantissa * b.mantissa : a.mantissa;
    d = multiply ? 1n << 46n : b.mantissa;
    negative = opposite;
  }
  const rounded = encode(n << BigInt(Math.max(0, base)), d << BigInt(Math.max(0, -base)), negative);
  const shift = n ? rounded.exponent - base : 0;
  return {
    result: decode(rounded.word),
    work: {
      add, base, delta, negative, shift, rounded, zero: !n,
      first: binary(a.mantissa, 1n, -23 + (add ? a.exponent - base : 0)),
      second: binary(b.mantissa, 1n, -23 + (add ? b.exponent - base : 0)),
      raw: binary(n, d),
      normalized: binary(n, d, -shift),
    },
  };
}
