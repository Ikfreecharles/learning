import { assemblyOf, decode, hex } from "../riscv/model.ts";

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

export type Action =
  | "pc"
  | "lookup"
  | "miss"
  | "rootRequest"
  | "rootReply"
  | "leafRequest"
  | "leafReply"
  | "fault"
  | "translationFill"
  | "address"
  | "l1Index"
  | "l1"
  | "l2Index"
  | "l2"
  | "memory"
  | "fillL2"
  | "fillL1"
  | "selectWord"
  | "word";

type Result = "Hit" | "Miss" | "—";
export interface Frame {
  action: Action;
  title: string;
  detail: string;
  storage: Storage;
  tlb: Result;
  l1: Result;
  l2: Result;
  pa?: number;
  word?: number;
  assembly?: string;
}

export function fetchTrace(pc: number, initial: Storage) {
  if (!Number.isInteger(pc) || pc < 0 || pc > 0xffffffff || pc % 4 !== 0)
    throw new RangeError("Choose a four-byte-aligned RV32 address.");
  const vpn = pc >>> 12;
  const vpn1 = pc >>> 22;
  const vpn0 = vpn & 1023;
  const offset = pc & 4095;
  const rootAddress = root + 4 * vpn1;
  const pointer = memory.get(rootAddress) ?? 0;
  const table = (pointer >>> 10) * pageSize;
  const leafAddress = table + 4 * vpn0;
  const leaf = memory.get(leafAddress) ?? 0;
  const frames: Frame[] = [];
  const trace = {
    pc,
    vpn,
    vpn1,
    vpn0,
    offset,
    rootAddress,
    pointer,
    leafAddress,
    leaf,
    frames,
  };
  let storage = initial;
  let tlb: Result = "—";
  let l1: Result = "—";
  let l2: Result = "—";
  let pa: number | undefined;
  function step(action: Action, title: string, detail: string, word?: number) {
    const decoded = word === undefined ? null : decode(word);
    frames.push({
      action,
      title,
      detail,
      storage,
      tlb,
      l1,
      l2,
      pa,
      word,
      assembly: decoded ? assemblyOf(decoded) : undefined,
    });
  }

  step(
    "pc",
    "The PC supplies a virtual address",
    hex(pc) +
      " splits into two 10-bit page indices and a 12-bit offset. The offset identifies a byte within a 4 KiB page.",
  );
  const match = storage.tlb.find((entry) => entry.vpn === vpn);
  tlb = match ? "Hit" : "Miss";
  step(
    "lookup",
    "I-TLB " + tlb.toLowerCase(),
    match
      ? "A valid entry matches the virtual page. Its cached page number and permissions let the processor skip the page-table walk."
      : "Both comparators check the virtual page number against the instruction translation lookaside buffer. Neither entry matches.",
  );
  if (!match) {
    step(
      "miss",
      "Start the page-table walk",
      "Both tables reside in main memory. The hardware walker uses satp.PPN to locate the root at " +
        hex(root) +
        " in physical memory.",
    );
    step(
      "rootRequest",
      "Index the root page table",
      hex(root) +
        " + 4 × " +
        vpn1 +
        " = " +
        hex(rootAddress) +
        ". VPN[1] indexes the root table. Each page-table entry (PTE) occupies four bytes.",
    );
    step(
      "rootReply",
      "Read the level 1 entry",
      pointer
        ? hex(pointer) +
            " returns to the walker. V = 1 and R/W/X = 0 identify a pointer to the next table at " +
            hex(table) +
            "."
        : "V = 0. This virtual address has no valid root entry.",
    );
    if (!pointer) {
      step(
        "fault",
        "Instruction page fault",
        "The root entry is invalid. The processor traps before accessing the instruction cache.",
      );
      return trace;
    }
    step(
      "leafRequest",
      "Index the level 0 table",
      hex(table) +
        " + 4 × " +
        vpn0 +
        " = " +
        hex(leafAddress) +
        ". VPN[0] selects the leaf entry.",
    );
    step(
      "leafReply",
      "Read the leaf and check access",
      hex(leaf) +
        " gives V = " +
        (leaf & 1) +
        ", U = " +
        ((leaf >>> 4) & 1) +
        ", X = " +
        ((leaf >>> 3) & 1) +
        ". User-mode fetch requires a valid executable user page.",
    );
  }
  const pte = match?.pte ?? leaf;
  if ((pte & 0x19) !== 0x19) {
    step(
      "fault",
      "Instruction page fault",
      (pte & 1
        ? "The mapping is valid but execution is disabled (X = 0)."
        : "This page is unmapped (V = 0).") +
        " The processor traps before requesting instruction bytes.",
    );
    return trace;
  }
  if (!match) {
    storage = { ...storage, tlb: [...storage.tlb.slice(-1), { vpn, pte }] };
    step(
      "translationFill",
      "Fill the I-TLB",
      "Store the virtual page, physical page and permissions. Later fetches within this page can reuse this entry.",
    );
  }
  pa = (pte >>> 10) * pageSize + offset;
  step(
    "address",
    "Form the physical address",
    "Join the 22-bit physical page number to the original 12-bit offset. The resulting 34-bit address is " +
      physical(pa) +
      ".",
  );
  const l1Address = cacheFields(pa, l1Sets);
  const l2Address = cacheFields(pa, l2Sets);
  const { base, offset: lineOffset, word: index } = l1Address;
  let line: Line | undefined;
  for (const level of ["l1", "l2"] as const) {
    const first = level === "l1";
    const name = first ? "L1" : "L2";
    const sets = first ? l1Sets : l2Sets;
    const address = first ? l1Address : l2Address;
    const ways = first ? l1Ways : l2Ways;
    const lines = storage[level].get(address.index)?.lines ?? [];
    step(
      first ? "l1Index" : "l2Index",
      "Select " + name + " set " + address.index,
      "Bits " +
        (first ? "[13:6]" : "[14:6]") +
        " select one of " +
        sets +
        " sets. Read the valid bit, tag and 64-byte line of all " +
        ways +
        " ways in parallel.",
    );
    const way = lines.findIndex(
      (item) => cacheFields(item.base, sets).tag === address.tag,
    );
    line = lines[way];
    const result = line ? "Hit" : "Miss";
    if (first) l1 = result;
    else l2 = result;
    const tag = "0x" + address.tag.toString(16).toUpperCase();
    step(
      level,
      name + (line ? " hit · way " + way : " miss"),
      line
        ? "Way " +
            way +
            " is valid and matches tag " +
            tag +
            ". The " +
            ways +
            "-to-1 MUX selects its 64-byte line " +
            (first ? "for word selection." : "to refill L1.")
        : "No valid way matches tag " +
            tag +
            ". " +
            (first
              ? "Try the same physical address in L2."
              : "Request the aligned 64-byte line from main memory."),
    );
    if (line) break;
  }
  if (!line) {
    line = { base, words: instructionLine(base) };
    step(
      "memory",
      "Read the instruction line",
      "Main memory supplies 16 words starting at " +
        physical(base) +
        ". The page tables and instruction bytes occupy different locations in the same memory.",
    );
  }
  // Fill an unused way first, then replace in FIFO order. Never mutate a prior step.
  for (const level of ["l2", "l1"] as const) {
    const first = level === "l1";
    if ((first ? l1 : l2) !== "Miss") continue;
    const address = first ? l1Address : l2Address;
    const ways = first ? l1Ways : l2Ways;
    const set = storage[level].get(address.index);
    const way = set?.next ?? 0;
    const lines = set?.lines.slice() ?? [];
    const victim = lines[way];
    lines[way] = line;
    storage = {
      ...storage,
      [level]: new Map(storage[level]).set(address.index, {
        lines,
        next: (way + 1) % ways,
      }),
    };
    step(
      first ? "fillL1" : "fillL2",
      "Fill " + (first ? "L1" : "L2") + " · way " + way,
      (victim
        ? "The set is full. Replace the oldest line at " +
          physical(victim.base) +
          ". "
        : "Use an empty way. ") +
        "Write the 64-byte line and tag into set " +
        address.index +
        ", way " +
        way +
        " and set its valid bit.",
    );
  }
  const word = line.words[index];
  step(
    "selectWord",
    "Select MUX input " + index,
    "The line offset [5:0] is " +
      lineOffset +
      " bytes. Bits [5:2] = " +
      index.toString(2).padStart(4, "0") +
      " select input " +
      index +
      " of the 16-to-1 MUX. Bits [1:0] are 00 for an aligned RV32I instruction.",
  );
  step(
    "word",
    "Latch the instruction",
    "The instruction register captures " +
      hex(word) +
      " from MUX input " +
      index +
      ". PC + 4 " +
      (index === wordsPerLine - 1
        ? "crosses into the next cache line."
        : "selects the next word in this line."),
    word,
  );
  return trace;
}

export type Trace = ReturnType<typeof fetchTrace>;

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

export function scenario(index: number) {
  const [, pc, warmLines, clearL1] = examples[index];
  let storage = emptyStorage();
  for (const address of [startPC, ...aliases].slice(0, warmLines)) {
    storage = fetchTrace(address, storage).frames.at(-1)!.storage;
  }
  if (clearL1) storage = { ...storage, l1: new Map() };
  return fetchTrace(pc, storage);
}
