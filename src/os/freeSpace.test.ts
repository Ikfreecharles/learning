import test from "node:test";
import assert from "node:assert/strict";
import { empty, example, rover, statistics, strategies, trace, type Heap } from "./freeSpace.ts";

test("the four searches choose distinct 7 KB placements and show each inspection", () => {
  for (const [strategy, start, inspected] of [
    ["First fit", 0, [0]],
    ["Best fit", 18, [0, 18, 32, 54]],
    ["Worst fit", 32, [0, 18, 32, 54]],
    ["Next fit", 54, [54]],
  ] as const) {
    const steps = trace(example, strategy, { op: "malloc", size: 7 });
    assert.deepEqual(steps.filter(s => s.kind === "Inspect").flatMap(s => s.focus), inspected);
    assert.deepEqual(steps.at(-1)?.focus, [start]);
    assert.equal(steps.at(-2)?.kind, "Split");
    const result = steps.at(-1)!.heap;
    assert.equal(result.blocks.find(b => b.start === start)?.allocation?.requested, 7);
    assert.equal(statistics(result).free, 39);
    assert.deepEqual(steps[0].heap, example);
  }
});

test("next fit continues at the remainder, wraps, and follows a coalesced node", () => {
  const first = trace(example, "Next fit", { op: "malloc", size: 7 }).at(-1)!.heap;
  assert.equal(rover(first)?.start, 61);
  const wrapped = trace(first, "Next fit", { op: "malloc", size: 12 });
  assert.deepEqual(wrapped.filter(s => s.kind === "Inspect").flatMap(s => s.focus), [61, 0]);
  assert.equal(rover(wrapped.at(-1)!.heap)?.start, 18);
  const released = trace(first, "Next fit", { op: "free", name: "p4" }).at(-1)!.heap;
  assert.equal(rover(released)?.start, 54);
});

test("releasing p2 shows both merges and restores a 30 KB contiguous range", () => {
  const steps = trace(example, "First fit", { op: "free", name: "p2" });
  assert.deepEqual(steps.filter(s => s.kind === "Coalesce").map(s => s.heap.blocks[2].size), [14, 30]);
  const result = steps.at(-1)!.heap;
  assert.equal(statistics(result).largest, 30);
  const exact = trace(result, "Best fit", { op: "malloc", size: 30 });
  assert.ok(!exact.some(s => s.kind === "Split"));
  assert.equal(exact.at(-1)?.kind, "Allocate");
});

test("a fragmented allocation failure and invalid requests leave the heap intact", () => {
  for (const size of [17, 47]) {
    const fail = trace(example, "Next fit", { op: "malloc", size }).at(-1)!;
    assert.equal(fail.kind, "Failed");
    assert.deepEqual(fail.heap, example);
    assert.match(fail.detail, size === 17 ? /split/ : /Insufficient/);
  }
  for (const size of [0, -1, 1.5, 65, NaN]) assert.throws(() => trace(empty, "First fit", { op: "malloc", size }));
  assert.throws(() => trace(empty, "First fit", { op: "free", name: "p1" }));
});

test("buddy splits 64 → 32 → 16 → 8, accounts for padding, and merges back up", () => {
  const steps = trace(empty, "Buddy allocation", { op: "malloc", size: 7 });
  assert.deepEqual(steps.filter(s => s.kind === "Split").map(s => s.heap.blocks[0].size), [32, 16, 8]);
  const after = steps.at(-1)!.heap;
  assert.deepEqual(statistics(after), { free: 56, largest: 32, allocated: 8, internal: 1, external: 100 * (1 - 32 / 56) });
  const freed = trace(after, "Buddy allocation", { op: "free", name: "p1" });
  assert.deepEqual(freed.filter(s => s.kind === "Coalesce").map(s => s.heap.blocks[0].size), [16, 32, 64]);
  assert.deepEqual(freed.at(-1)?.heap.blocks, empty.blocks);
});

test("adjacent equal-sized blocks from different parents cannot merge", () => {
  let heap = empty;
  for (let i = 0; i < 4; i++) heap = trace(heap, "Buddy allocation", { op: "malloc", size: 16 }).at(-1)!.heap;
  for (const name of ["p2", "p3"]) heap = trace(heap, "Buddy allocation", { op: "free", name }).at(-1)!.heap;
  assert.equal(statistics(heap).largest, 16);
  assert.equal(statistics(heap).free, 32);
  assert.equal(trace(heap, "Buddy allocation", { op: "malloc", size: 17 }).at(-1)?.kind, "Failed");
});

test("all algorithms cover exactly 64 KB in every frame under mixed requests", () => {
  for (const strategy of strategies) {
    let heap: Heap = empty;
    for (let i = 0; i < 160; i++) {
      const live = heap.blocks.filter(b => b.allocation);
      const release = i % 3 === 2 || statistics(heap).free === 0;
      const steps = release && live.length
        ? trace(heap, strategy, { op: "free", name: live[(i * 7) % live.length].allocation!.name })
        : trace(heap, strategy, { op: "malloc", size: 1 + (i * 17) % 13 });
      for (const step of steps) {
        let start = 0;
        for (const b of step.heap.blocks) {
          assert.equal(b.start, start);
          assert.ok(b.size > 0);
          if (strategy === "Buddy allocation") {
            assert.equal(b.start % b.size, 0);
            assert.ok(Number.isInteger(Math.log2(b.size)));
          }
          start += b.size;
        }
        assert.equal(start, 64);
      }
      heap = steps.at(-1)!.heap;
      if (strategy !== "Buddy allocation") {
        assert.ok(!heap.blocks.some((b, j) => j > 0 && !b.allocation && !heap.blocks[j - 1].allocation));
      }
    }
    const full = trace(empty, strategy, { op: "malloc", size: 64 }).at(-1)!.heap;
    assert.equal(statistics(full).external, 0);
    assert.equal(trace(full, strategy, { op: "malloc", size: 1 }).at(-1)?.kind, "Failed");
  }
});
