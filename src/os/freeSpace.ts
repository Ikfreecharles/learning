import { address, type Request } from "./memory.ts";

export const strategies = ["First fit", "Best fit", "Worst fit", "Next fit", "Buddy allocation"] as const;
export type Strategy = typeof strategies[number];

export type Segment = {
  start: number;
  size: number;
  allocation?: { name: string; requested: number };
};
export type Heap = { blocks: Segment[]; cursor: number; serial: number };
export type Step = {
  heap: Heap;
  kind: "Start" | "Inspect" | "Choose" | "Split" | "Allocate" | "Release" | "Coalesce" | "Failed";
  detail: string;
  focus: number[];
  candidate?: number;
};

export const empty: Heap = { blocks: [{ start: 0, size: 64 }], cursor: 0, serial: 1 };
export const example: Heap = {
  blocks: [
    { start: 0, size: 12 },
    { start: 12, size: 6, allocation: { name: "p1", requested: 6 } },
    { start: 18, size: 8 },
    { start: 26, size: 6, allocation: { name: "p2", requested: 6 } },
    { start: 32, size: 16 },
    { start: 48, size: 6, allocation: { name: "p3", requested: 6 } },
    { start: 54, size: 10 },
  ],
  cursor: 54, serial: 4,
};

export function statistics(heap: Heap) {
  let free = 0, largest = 0, internal = 0;
  for (const b of heap.blocks) {
    if (b.allocation) internal += b.size - b.allocation.requested;
    else {
      free += b.size;
      largest = Math.max(largest, b.size);
    }
  }
  return { allocated: 64 - free, free, largest, internal, external: free ? 100 * (1 - largest / free) : 0 };
}

// Follow the node containing the saved position if coalescing has changed
// its start. If there is no free successor, wrap to the head.
export function rover(heap: Heap) {
  const free = heap.blocks.filter(b => !b.allocation);
  return free.find(b => b.start + b.size > heap.cursor) ?? free[0];
}

// Snapshots are immutable. Replaying a split or merge never repeats the call.
export function trace(heap: Heap, strategy: Strategy, request: Request) {
  const buddy = strategy === "Buddy allocation";
  let blocks = heap.blocks;
  const steps: Step[] = [];
  function record(kind: Step["kind"], detail: string, focus: number[], candidate?: number) {
    steps.push({ kind, detail, focus, candidate, heap: { ...heap, blocks } });
  }
  if (request.op === "free") {
    const index = blocks.findIndex(b => b.allocation?.name === request.name);
    if (index < 0) throw new Error("Select an allocated block.");
    const { start, size } = blocks[index];
    record("Start", `free(${request.name}) returns the block at ${address(start)}.`, [start]);
    let current: Segment = { start, size };
    blocks = blocks.with(index, current);
    record("Release", `Return ${size} KB to the allocator. Check ${buddy ? "the matching buddy" : "both neighbors"} for free space.`, [start]);
    while (true) {
      const i = blocks.indexOf(current);
      const left = blocks[i - 1], right = blocks[i + 1];
      // In KB units, toggling the size bit identifies the unique sibling.
      const neighbor = buddy
        ? blocks.find(b => b.start === (current.start ^ current.size) && b.size === current.size)
        : left && !left.allocation ? left : right;
      if (!neighbor || neighbor.allocation) {
        const stop = current.size === 64 ? "The whole address space is free."
          : buddy ? "No free sibling of the same size remains." : "No adjacent free block remains.";
        const last = steps[steps.length - 1];
        last.detail = steps.length === 2 ? `Released ${size} KB. ${stop}` : last.detail + " " + stop;
        break;
      }
      record("Inspect", buddy ? `These ${current.size} KB siblings share one parent. They can merge.`
        : `The ${neighbor.size} KB block at ${address(neighbor.start)} is free and adjacent.`, [current.start, neighbor.start]);
      const merged = { start: Math.min(current.start, neighbor.start), size: current.size + neighbor.size };
      blocks = blocks.toSpliced(Math.min(i, blocks.indexOf(neighbor)), 2, merged);
      record("Coalesce", `${current.size} KB + ${neighbor.size} KB → ${merged.size} KB at ${address(merged.start)}.`, [merged.start]);
      current = merged;
    }
    return steps;
  }

  const size = request.size;
  if (!Number.isInteger(size) || size < 1 || size > 64) throw new RangeError("Choose 1–64 KB.");
  const need = buddy ? 2 ** Math.ceil(Math.log2(size)) : size;
  const name = "p" + heap.serial;
  record("Start", buddy ? `A ${size} KB request needs a ${need} KB power-of-two block.`
    : `malloc(${size * 1024}) needs a contiguous ${size} KB. Start at the ${strategy === "Next fit" ? "rover" : "head"}.`, []);
  let free = blocks.filter(b => !b.allocation);
  if (strategy === "Next fit" && free.length) {
    const start = free.indexOf(rover(heap));
    free = [...free.slice(start), ...free.slice(0, start)];
  }
  // The buddy allocator checks available sizes from smallest to largest.
  if (buddy) free.sort((a, b) => a.size - b.size);
  let choice: Segment | undefined;
  for (const b of free) {
    const enough = b.size >= need;
    const better = enough && (!choice || (strategy === "Worst fit" ? b.size > choice.size : b.size < choice.size));
    if (better) choice = b;
    const reason = !enough ? "Too small." : better ? "Current choice." : "Keep the earlier choice.";
    record("Inspect", `${address(b.start)} holds ${b.size} KB. ${reason}`, [b.start], choice?.start);
    if (choice && strategy !== "Best fit" && strategy !== "Worst fit") break;
  }
  if (!choice) {
    const { free: total, largest } = statistics(heap);
    record("Failed", `malloc returned NULL. ${total} KB free, largest block ${largest} KB. ${total >= need ? "The free space is split across blocks." : "Insufficient space."}`, []);
    return steps;
  }
  const start = choice.start;
  const index = blocks.indexOf(choice);
  record("Choose", `${strategy} selects ${choice.size} KB at ${address(start)}.`, [start], start);
  let remaining = choice.size;
  while (remaining > need) {
    const part = buddy ? remaining / 2 : need;
    const rest = remaining - part;
    blocks = blocks.toSpliced(index, 1, { start, size: part }, { start: start + part, size: rest });
    record("Split", `${remaining} KB → ${part} KB + ${rest} KB. ${part > need ? "Split the left half again." : "Reserve the left block next."}`, [start, start + part], start);
    remaining = part;
  }
  blocks = blocks.with(index, { start, size: need, allocation: { name, requested: size } });
  heap = { blocks, cursor: (start + need) % 64, serial: heap.serial + 1 };
  const waste = need - size;
  record("Allocate", `${name} starts at offset ${address(start)}. ${size} KB requested, ${need} KB allocated.${waste ? " " + waste + " KB of internal fragmentation." : ""}`, [start]);
  return steps;
}
