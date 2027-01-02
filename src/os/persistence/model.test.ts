import test from "node:test";
import assert from "node:assert/strict";
import { devices, policies, simulate, type Request } from "./model.ts";

const single: Request = { name: "Reader", delay: 2, blocks: 1, transfer: "CPU" };

test("a response on the last poll wins, later responses use one interrupt", () => {
  for (const delay of [1, 2, 3, 10]) {
    const run = simulate([{ ...single, delay }], "Hybrid", 2);
    const final = run.frames.at(-1)!.reads[0];
    assert.equal(run.polls, Math.min(delay, 2));
    assert.equal(final.detection, delay <= 2 ? "Poll" : "IRQ");
    assert.equal(run.irq, delay <= 2 ? 0 : 2);
    assert.equal(run.frames[delay].action, delay <= 2 ? "Poll" : "IRQ");
    if (delay > 2) assert.equal(run.frames[2].reads[0].state, "Waiting");
    assert.equal(final.delivered, 1);
  }
});

test("polling saves CPU work on a quick response and interrupts save it on a slow one", () => {
  for (const delay of [1, 20]) {
    const requests = [{ ...single, delay }];
    const poll = simulate(requests, "Poll only", 2);
    const interrupt = simulate(requests, "Interrupt only", 2);
    assert.equal(poll.polls, delay);
    assert.equal(poll.irq, 0);
    assert.equal(interrupt.polls, 0);
    assert.equal(interrupt.irq, 2);
    assert.equal(poll.busy < interrupt.busy, delay === 1);
  }
});

test("an interrupt returning to the same reader costs no context switch", () => {
  const run = simulate([{ ...single, delay: 1 }], "Interrupt only", 2);
  assert.deepEqual(run.frames.map(f => f.action), ["Issue", "IRQ", "Handle", "Copy", "Finish"]);
  assert.ok(run.frames.every(f => f.process === "P1"));
  assert.equal(run.switching, 0);
  assert.equal(run.irq, 2);
  assert.equal(run.busy, 4);
});

test("switching to background work and resuming a reader each cost one CPU tick", () => {
  const run = simulate([{ ...single, delay: 5 }], "Hybrid", 2);
  assert.deepEqual(run.frames.map(f => f.action),
    ["Issue", "Poll", "Poll", "Switch", "User", "IRQ", "Handle", "Switch", "Copy", "Finish"]);
  assert.deepEqual(run.frames.filter(f => f.switchedFrom).map(f => [f.switchedFrom, f.process]),
    [["P1", "BG"], ["BG", "P1"]]);
  assert.equal(run.switching, 2);
  assert.equal(run.busy, 8);
  assert.equal(run.elapsed, 9);
});

test("the default hybrid run has four outstanding reads and CPU work during DMA", () => {
  const { frames } = simulate(devices, "Hybrid", 2);
  assert.ok(frames.some(f => f.dma !== null && f.cpu !== null &&
    f.reads.every(r => r.state !== "Queued" && r.state !== "Done")));
  assert.ok(frames.some(f => f.dma !== null && f.action === "User"));
  assert.deepEqual(frames.at(-1)!.reads.map(r => r.detection), ["IRQ", "IRQ", "Poll", "Poll"]);
});

test("DMA needs setup, independent transfer ticks and a completion interrupt even after a poll hit", () => {
  const run = simulate([{ ...single, transfer: "DMA", blocks: 4 }], "Hybrid", 2);
  assert.deepEqual(run.frames.map(f => f.action), ["Issue", "Poll", "Poll", "Setup", "Switch", "User", "User", "User", "IRQ", "Handle", "Finish"]);
  assert.equal(run.frames[4].dma, 0);
  assert.equal(run.switching, 1);
  assert.deepEqual(run.frames.filter(f => f.dma === 0).map(f => f.reads[0].delivered), [1, 2, 3, 4]);
  assert.equal(run.frames[7].reads[0].state, "DMA IRQ");
  assert.equal(run.frames[9].reads[0].state, "Done");
  assert.equal(run.busy, 7);
});

test("simultaneous interrupts stay pending across driver operations and share one DMA channel", () => {
  // The issue ticks are 0, 2, 4 and 6 with one switch between readers.
  const requests = devices.map((r, i) => ({ ...r, delay: 8 - 2 * i, transfer: "DMA" as const }));
  const { frames, irq } = simulate(requests, "Interrupt only", 2);
  assert.equal(frames[8].reads.filter(r => r.state === "IRQ pending").length, 3);
  assert.equal(irq, 16);
  assert.ok(frames.every(f => f.reads.filter(r => r.state === "DMA").length <= 1));
  assert.ok(frames.at(-1)!.reads.every(r => r.state === "Done"));
});

test("every transfer combination accounts for all blocks and CPU costs without changing inputs", () => {
  for (const policy of policies) {
    for (let mask = 0; mask < 16; mask++) {
      const requests: Request[] = devices.map((r, i) => ({ ...r, transfer: mask & (1 << i) ? "DMA" : "CPU" }));
      const before = structuredClone(requests);
      const { frames, busy, polls, irq, switching, elapsed } = simulate(requests, policy, 3);
      assert.deepEqual(requests, before);
      assert.equal(elapsed, frames.length - 1);
      const changes = frames.filter((f, i) => i > 0 && f.process !== frames[i - 1].process);
      assert.equal(switching, changes.length);
      assert.ok(changes.every(f => f.action === "Switch" && f.cpu === null && f.switchedFrom === frames[f.time - 1].process));
      assert.equal(busy, requests.length + polls + irq + switching + requests.reduce((n, r) => n + (r.transfer === "CPU" ? r.blocks : 1), 0));
      for (const r of frames.at(-1)!.reads) {
        assert.equal(r.delivered, r.blocks);
        assert.equal(r.state, "Done");
        const transfers = frames.filter(f => f.dma === r.id || (f.cpu === r.id && f.action === "Copy"));
        assert.equal(transfers.length, r.blocks);
        assert.ok(transfers.every(f => f.time > r.readyAt && (r.transfer === "DMA" ? f.dma === r.id : f.action === "Copy")));
      }
    }
  }
});
