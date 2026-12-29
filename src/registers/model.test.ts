import test from "node:test";
import assert from "node:assert/strict";
import { initialWords, readFile, risingEdge } from "./model.ts";

const ports = { r1: 6, r2: 6, wr: 6, regWrite: true, data: 42 };

test("both read ports follow the stored word until a rising edge", () => {
  const before = readFile(initialWords, ports);
  assert.deepEqual([before.read1, before.read2], [12, 12]);
  const after = readFile(risingEdge(before), ports);
  assert.deepEqual([after.read1, after.read2], [42, 42]);
  assert.equal(before.read1, 12);
  assert.equal(readFile(after.words, { ...ports, r2: 7 }).read2, 7);
});

test("one-hot decoding writes only the selected register and never x0", () => {
  let words = initialWords;
  for (let wr = 0; wr < 32; wr++) {
    const t = readFile(words, { ...ports, wr, data: 0xffffffff - wr });
    assert.equal(t.decoded.filter(Boolean).length, 1);
    assert.ok(t.decoded[wr]);
    assert.equal(t.enable.filter(Boolean).length, Number(wr !== 0));
    const next = risingEdge(t);
    next.forEach((value, i) => assert.equal(value, i === wr && i !== 0 ? t.data : words[i]));
    words = next;
  }
  for (let r1 = 0; r1 < 32; r1++) for (let r2 = 0; r2 < 32; r2++) {
    const t = readFile(words, { ...ports, r1, r2, wr: 24 });
    assert.equal(t.read1, r1 === 0 ? 0 : 0xffffffff - r1);
    assert.equal(t.read2, r2 === 0 ? 0 : 0xffffffff - r2);
    assert.equal(t.rows.length, 5);
    for (const index of [0, r1, r2, 24, 31]) assert.ok(t.rows.includes(index));
  }
});

test("disabled writes and invalid data preserve the entire file", () => {
  const disabled = readFile(initialWords, { ...ports, regWrite: false });
  assert.equal(disabled.enable.some(Boolean), false);
  assert.deepEqual(risingEdge(disabled), initialWords);
  assert.deepEqual(risingEdge(readFile(initialWords, { ...ports, data: null })), initialWords);
});
