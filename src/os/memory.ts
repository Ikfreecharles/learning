export type Block = { name: string; start: number; size: number };
export type Arena = {
  start: number;
  top: number;
  blocks: Block[];
  serial: number;
};
export type Request = { op: "malloc"; size: number } | { op: "free"; name: string };
export const address = (kb: number) => "0x" + (kb * 1024).toString(16).padStart(4, "0").toUpperCase();

export function gaps(arena: Arena) {
  const holes: Block[] = [];
  let start = arena.start;
  for (const block of arena.blocks) {
    if (block.start > start) holes.push({ start, size: block.start - start, name: "Reusable" });
    start = block.start + block.size;
  }
  if (start < arena.top) holes.push({ start, size: arena.top - start, name: "Reusable" });
  return holes;
}

// Sizes and addresses are in KB. The playground uses 1 KB chunks and omits metadata.
export function allocate(arena: Arena, request: Request, limit: number, chunk: number) {
  const { start, top, blocks, serial } = arena;
  const round = (end: number) => start + Math.ceil((end - start) / chunk) * chunk;
  if (request.op === "free") {
    const block = blocks.find(b => b.name === request.name);
    if (!block) throw new Error("Select a live block.");
    const remaining = blocks.filter(b => b !== block);
    const last = remaining.at(-1);
    const next = last ? round(last.start + last.size) : start;
    return {
      after: { ...arena, top: next, blocks: remaining }, target: next, block,
      statement: `free(${block.name});`, failed: false,
      result: next < top ? `Freed ${block.name}. The unused top shrinks by ${top - next} KB.`
        : `Freed ${block.name}. Its ${block.size} KB can be reused inside the heap.`,
    };
  }
  const { size } = request;
  let position = start;
  for (const b of blocks) {
    if (position + size <= b.start) break;
    position = b.start + b.size;
  }
  const target = Math.max(top, round(position + size));
  const block = { name: "p" + serial, size, start: position };
  const failed = target > limit;
  const after = failed ? arena : {
    start, top: target, serial: serial + 1,
    blocks: [...blocks, block].sort((a, b) => a.start - b.start),
  };
  return {
    after, target, block, failed,
    statement: `${block.name} = malloc(${size * 1024});`,
    result: failed ? "malloc returns NULL. No contiguous range fits before the limit." :
      `${block.name} points to ${address(position)}. ${target > top ? "The heap grows by " + (target - top) + " KB." : "The allocator reuses available space."}`,
  };
}

export const placements = [
  { id: "P1", base: 96, code: 2, heap: 3, stack: 2 },
  { id: "P2", base: 224, code: 3, heap: 5, stack: 3 },
  { id: "P3", base: 416, code: 4, heap: 2, stack: 4 },
];
export function createSpace({ code, heap, stack }: typeof placements[number]) {
  const arena = { start: code, top: code + heap, serial: 2, blocks: [{ name: "p1", start: code, size: heap }] };
  return {
    arena, depth: stack, selected: "p1", statement: `p1 = malloc(${heap * 1024});`,
    result: "Select a block to free it, or call a function to push a stack frame.",
  };
}
export type Space = ReturnType<typeof createSpace>;
export type MemoryAction = Request | { op: "call" } | { op: "return" };
export function changeSpace(space: Space, request: MemoryAction): Space {
  const { depth, arena } = space;
  if (request.op === "call") {
    if (16 - depth <= arena.top) return { ...space, statement: `fn${depth}();`, result: "No room for another stack frame. The simulator stops the call." };
    return { ...space, depth: depth + 1, statement: `fn${depth}();`, result: `Pushed fn${depth}’s frame. The stack pointer moves to ${address(15 - depth)}.` };
  }
  if (request.op === "return") {
    if (depth === 1) return space;
    return { ...space, depth: depth - 1, statement: "return;", result: `Popped fn${depth - 1}’s frame. Heap allocations stay live.` };
  }
  const { after, statement, result, failed, block } = allocate(arena, request, 16 - depth, 1);
  const selected = failed ? space.selected : request.op === "malloc" ? block.name : after.blocks.at(-1)?.name ?? "";
  return { ...space, arena: after, statement, result, selected };
}
