import assert from "node:assert/strict";
import test from "node:test";
import {
  cacheFields,
  l1Sets,
  l1Ways,
  l2Ways,
  l2Sets,
  lineSize,
  emptyStorage,
  examples,
  fetchTrace,
  scenario,
  startPC,
} from "./model.ts";

test("cold fetch translates through physical PTEs and fills each level in order", () => {
  const { rootAddress, leafAddress, frames } = scenario(0);
  assert.equal(rootAddress, 0x100004);
  assert.equal(leafAddress, 0x10100c);
  assert.deepEqual(
    frames.map((f) => f.action),
    [
      "pc",
      "lookup",
      "miss",
      "rootRequest",
      "rootReply",
      "leafRequest",
      "leafReply",
      "translationFill",
      "address",
      "l1Index",
      "l1",
      "l2Index",
      "l2",
      "memory",
      "fillL2",
      "fillL1",
      "selectWord",
      "word",
    ],
  );
  assert.equal(frames[6].storage.tlb.length, 0);
  assert.equal(frames[7].storage.tlb.length, 1);
  assert.equal(frames[13].storage.l2.size, 0);
  assert.equal(frames[14].storage.l2.size, 1);
  assert.equal(frames[14].storage.l1.size, 0);
  assert.equal(frames[15].storage.l1.size, 1);
  assert.equal(frames[17].pa, 0x80002000);
  assert.equal(frames[17].assembly, "add x5, x6, x7");
});

test("repeated, sequential and L2-hit fetches skip unnecessary transfers", () => {
  const warm = scenario(1).frames;
  assert.deepEqual(
    warm.map((f) => f.action),
    ["pc", "lookup", "address", "l1Index", "l1", "selectWord", "word"],
  );
  assert.equal(warm.at(-1)?.l1, "Hit");
  const next = scenario(3).frames.at(-1)!;
  assert.equal(next.word, 0x00128293);
  assert.equal(next.pa, 0x80002004);
  assert.equal(next.l1, "Hit");
  const l2 = scenario(2).frames;
  assert.deepEqual(
    l2.map((f) => f.action),
    [
      "pc",
      "lookup",
      "address",
      "l1Index",
      "l1",
      "l2Index",
      "l2",
      "fillL1",
      "selectWord",
      "word",
    ],
  );
  assert.equal(l2.at(-1)?.l2, "Hit");
  const fifth = fetchTrace(startPC + 16, next.storage).frames.at(-1)!;
  assert.equal(fifth.assembly, "lw x10, 4(x8)");
  assert.equal(fifth.l1, "Hit");
  const nextLine = fetchTrace(startPC + 64, next.storage).frames.at(-1)!;
  assert.equal(nextLine.tlb, "Hit");
  assert.equal(nextLine.l1, "Miss");
});

test("two same-set lines coexist in L1 before the third evicts the oldest to leave an L2 hit", () => {
  const first = scenario(0).frames.at(-1)!;
  const second = fetchTrace(0x00407000, first.storage).frames.at(-1)!;
  assert.equal(first.storage.l1.get(128)?.lines.length, 1);
  assert.deepEqual(
    second.storage.l1.get(128)?.lines.map((l) => l.base),
    [0x80002000, 0x8000a000],
  );
  assert.equal(fetchTrace(startPC, second.storage).frames.at(-1)?.l1, "Hit");
  assert.equal(scenario(8).frames.at(-1)?.word, 0x407302b3);
  assert.match(
    scenario(8).frames.find((f) => f.action === "l1")!.title,
    /way 1$/,
  );
  const third = scenario(10).frames.at(-1)!;
  const replay = fetchTrace(startPC, third.storage).frames.at(-1)!;
  assert.equal(replay.l1, "Miss");
  assert.equal(replay.l2, "Hit");
  assert.equal(replay.word, first.word);
});
test("all eight L2 tags are addressable and only the ninth line needs replacement", () => {
  const hit = scenario(9).frames;
  assert.match(hit.find((f) => f.action === "l2")!.title, /way 7$/);
  assert.equal(hit.at(-1)?.l1, "Miss");
  assert.equal(hit.at(-1)?.l2, "Hit");
  assert.equal(hit.at(-1)?.assembly, "addi x5, x0, 7");
  const ninth = scenario(11).frames;
  const before = ninth.find((f) => f.action === "memory")!.storage;
  const after = ninth.at(-1)!.storage;
  assert.equal(before.l2.get(128)?.lines.length, 8);
  assert.equal(after.l2.get(128)?.lines.length, 8);
  assert.equal(before.l2.get(128)?.lines[0].base, 0x80002000);
  assert.equal(after.l2.get(128)?.lines[0].base, 0x80042000);
  assert.equal(fetchTrace(startPC, after).frames.at(-1)?.l2, "Miss");
});
test("execution denied and invalid PTEs trap before cache access", () => {
  for (const pc of [examples[4][1], examples[5][1], 0xffff_fffc]) {
    const initial = emptyStorage();
    const frames = fetchTrace(pc, initial).frames;
    const fault = frames.at(-1)!;
    assert.equal(fault.action, "fault");
    assert.equal(fault.storage, initial);
    assert.equal(fault.pa, undefined);
    assert.equal(fault.word, undefined);
  }
  assert.throws(() => fetchTrace(2, emptyStorage()), RangeError);
});

test("64-byte lines select all 16 words before the index advances", () => {
  assert.equal(lineSize * l1Ways * l1Sets, 32768);
  assert.equal(lineSize * l2Ways * l2Sets, 262144);
  const warm = scenario(0).frames.at(-1)!.storage;
  const words = warm.l1.get(128)!.lines[0].words;
  assert.equal(words.length, 16);
  for (let n = 0; n < 16; n++) {
    const frame = fetchTrace(startPC + n * 4, warm).frames.at(-1)!;
    assert.equal(frame.word, words[n]);
    assert.equal(frame.l1, "Hit");
    assert.equal(cacheFields(frame.pa!, l1Sets).word, n);
  }
  assert.equal(cacheFields(0x80002040, l1Sets).index, 129);
  assert.deepEqual(cacheFields(0x3fffffffc, l1Sets), {
    tag: 0xfffff,
    index: 255,
    offset: 60,
    word: 15,
    base: 0x3ffffffc0,
  });
  assert.equal(cacheFields(0x3fffffffc, l2Sets).tag, 0x7ffff);
  assert.equal(cacheFields(0x3fffffffc, l2Sets).index, 511);
});
