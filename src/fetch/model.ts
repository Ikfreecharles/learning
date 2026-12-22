export const startPC = 0x00403000;
export const root = 0x00100000;
const nextTable = 0x00101000;
const code = 0x80002000;
const pageSize = 4096;
export const lineSize = 64;
export const wordsPerLine = lineSize / 4;
export const l1Ways = 2;
export const l2Ways = 8;
export const l1Sets = (32 * 1024) / (lineSize * l1Ways);
export const l2Sets = (256 * 1024) / (lineSize * l2Ways);
const aliases = Array.from({ length: 8 }, (_, n) => 0x00407000 + n * pageSize);

// Arithmetic preserves all 34 bits of an Sv32 physical address.
export function cacheFields(pa: number, sets: number) {
  const block = Math.floor(pa / lineSize);
  const offset = pa % lineSize;
  return {
    base: block * lineSize,
    tag: Math.floor(block / sets),
    index: block % sets,
    offset,
    word: Math.floor(offset / 4),
  };
}

// Warm a set with distinct tags before the requested fetch. The L2 hit
// examples discard L1 only, keeping the translation and L2 contents.
type Example = readonly [
  name: string,
  pc: number,
  warmLines: number,
  clearL1?: boolean,
];
export const examples: readonly Example[] = [
  ["Cold fetch", startPC, 0],
  ["Warm fetch", startPC, 1],
  ["L2 hit", startPC, 1, true],
  ["Next word", startPC + 4, 1],
  ["Execute denied", 0x00404000, 0],
  ["Unmapped page", 0x00405000, 0],
  ["Second tag", aliases[0], 1],
  ["Last word", startPC + 60, 1],
  ["L1 way 1 hit", aliases[0], 2],
  ["L2 way 7 hit", aliases[6], 8, true],
  ["L1 replacement", aliases[1], 2],
  ["L2 replacement", aliases[7], 8],
];

// A single address space. All valid leaves are 4 KiB user pages with A set.
// Root V, code V/R/X/U/A, data V/R/U/A. Uninitialized entries read as zero.
const memory = new Map<number, number>([
  [root + 4, (nextTable / pageSize) * 1024 + 0x01],
  [nextTable + 12, (code / pageSize) * 1024 + 0x5b],
  [nextTable + 16, ((code + pageSize) / pageSize) * 1024 + 0x53],
  [nextTable + 24, ((code + 2 * pageSize) / pageSize) * 1024 + 0x5b],

  [code, 0x007302b3],
  [code + 4, 0x00128293],
  [code + 8, 0x405303b3],
  [code + 12, 0x007362b3],
  [code + 16, 0x00442503],
  [code + 20, 0x00150513],
  [code + 24, 0x00a42423],
  [code + 28, 0x00000013],
  [code + 2 * pageSize, 0x407302b3],
]);

// Stride by a whole L2 way. Each page starts in set 128 at both levels.
aliases.forEach((pc, n) => {
  const page = code + (n + 1) * l2Sets * lineSize;
  // Distinct first words make the selected tag visible at instruction delivery.
  memory.set(page, n === 0 ? 0x407302b3 : ((n + 1) << 20) | 0x00000293);
  memory.set(
    nextTable + 4 * ((pc >>> 12) & 1023),
    (page / pageSize) * 1024 + 0x5b,
  );
});

interface Entry {
  vpn: number;
  pte: number;
}
interface Line {
  base: number;
  words: number[];
}
interface CacheSet {
  lines: Line[];
  next: number;
}
export interface Storage {
  tlb: Entry[];
  l1: Map<number, CacheSet>;
  l2: Map<number, CacheSet>;
}
export function emptyStorage(): Storage {
  return { tlb: [], l1: new Map(), l2: new Map() };
}

export function physical(address: number) {
  return "0x" + address.toString(16).toUpperCase().padStart(9, "0");
}

export function instructionLine(base: number) {
  // Unspecified executable words in this teaching image are ADDI x0, x0, 0.
  return Array.from(
    { length: wordsPerLine },
    (_, i) => memory.get(base + 4 * i) ?? 0x00000013,
  );
}
