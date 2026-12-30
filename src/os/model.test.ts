import test from "node:test";
import assert from "node:assert/strict";
import { defaults, execution, policies, randomArrivals, simulate } from "./model.ts";
import { allocate, changeSpace, createSpace, gaps, placements, type Arena } from "./memory.ts";

test("every policy gives one CPU to ready processes and accounts for all service and I/O", () => {
  for (const policy of policies) {
    for (const seed of [1, 23, 315]) {
      const jobs = randomArrivals(defaults.jobs, seed);
      assert.equal(new Set(jobs.map(p => p.arrival)).size, 4);
      const { ticks, metrics } = simulate({ ...defaults, jobs, seed }, policy);
      for (const t of ticks) {
        assert.equal(t.processes.filter(p => p.state === "Running").length, t.running ? 1 : 0);
        assert.equal(t.ready.length, t.processes.filter(p => p.state === "Ready").length);
        if (!t.running) assert.equal(t.ready.length, 0);
        if (policy === "MLFQ" && t.running) {
          for (const p of t.ready) assert.ok(p.level >= t.running.level);
        }
      }
      for (const [i, job] of jobs.entries()) {
        const run = ticks.filter(t => t.running?.id === job.id);
        const blocked = ticks.filter(t => t.processes[i].state === "Blocked");
        assert.equal(run.length, job.cpu);
        assert.equal(blocked.length, job.every ? Math.floor((job.cpu - 1) / job.every) * job.wait : 0);
        assert.equal(metrics[i].response, run[0].time - job.arrival);
        assert.equal(metrics[i].turnaround, run.at(-1)!.time + 1 - job.arrival);
      }
    }
  }
});

const pair = {
  ...defaults, quantum: 2,
  jobs: [{ ...defaults.jobs[0], cpu: 5, estimate: 5 }, { ...defaults.jobs[1], cpu: 2, every: 0, estimate: 1 }],
};
test("FIFO and SJF finish the current burst, STCF preempts and RR rotates", () => {
  for (const [policy, order] of [["FIFO", "1111122"], ["SJF", "1111122"], ["STCF", "1221111"], ["Round Robin", "1122111"]] as const) {
    const { ticks } = simulate(pair, policy);
    assert.equal(ticks.map(t => t.running?.id.slice(1)).join(""), order);
  }
  const fifo = simulate(pair, "FIFO");
  assert.equal(fifo.response, 2);
  assert.equal(fifo.turnaround, 5.5);
});

test("estimates can reverse the ideal burst ordering for both shortest policies", () => {
  const jobs = [...pair.jobs, { ...defaults.jobs[2], arrival: 2, cpu: 1, estimate: 9 }];
  assert.equal(simulate({ ...pair, jobs }, "SJF").ticks[5].running?.id, "P2");
  assert.equal(simulate({ ...pair, jobs, ideal: true }, "SJF").ticks[5].running?.id, "P3");
  const wrong = { ...pair, jobs: [pair.jobs[0], { ...pair.jobs[1], estimate: 10 }] };
  assert.equal(simulate(wrong, "STCF").ticks[1].running?.id, "P1");
  assert.equal(simulate({ ...wrong, ideal: true }, "STCF").ticks[1].running?.id, "P2");
});

test("MLFQ charges across I/O and boosts blocked jobs without waking them", () => {
  const jobs = [{ ...pair.jobs[0], every: 1, wait: 2 }];
  const { ticks } = simulate({ ...pair, jobs, allotments: [2, 2], boost: 5 }, "MLFQ");
  assert.equal(ticks[3].running?.spent, 1);
  assert.equal(ticks[4].processes[0].level, 1);
  assert.equal(ticks[5].processes[0].level, 0);
  assert.equal(ticks[5].processes[0].state, "Blocked");
  assert.equal(ticks[6].running?.spent, 0);
});

test("MLFQ interrupts a lower queue for an arrival and preserves its unused slice", () => {
  const jobs = [pair.jobs[0], { ...pair.jobs[1], arrival: 2 }];
  const { ticks } = simulate({ ...pair, jobs, allotments: [1, 4] }, "MLFQ");
  assert.equal(ticks[2].reason, "preempt");
  assert.equal(ticks[2].running?.id, "P2");
  assert.equal(ticks[3].running?.slice, 1);
  assert.equal(ticks[4].running?.id, "P2");
});

test("lottery is reproducible and only runnable tickets can win", () => {
  const { ticks } = simulate(defaults, "Lottery");
  assert.deepEqual(ticks, simulate(defaults, "Lottery").ticks);
  for (const { draw, running, ready } of ticks) {
    if (!draw || !running) continue;
    assert.equal(draw.total, ready.reduce((sum, p) => sum + p.tickets, running.tickets));
    assert.equal(draw.ranges.find(r => r.start <= draw.ticket && draw.ticket <= r.end)?.id, running.id);
  }
});

test("kernel steps preserve the RR clock and restore the saved user registers", () => {
  const ticks = simulate(defaults, "Round Robin").ticks;
  const frames = execution(ticks);
  assert.equal(frames.filter(f => f.phase === "user").length, 27);
  assert.equal(frames.at(-1)?.tick.time, ticks.length - 1);
  const event = frames.findIndex(f => f.phase === "timer");
  assert.deepEqual(frames.slice(event, event + 4).map(f => f.phase), ["timer", "save", "dispatch", "restore"]);
  assert.equal(frames[event].saved[0].pc, "0x1000");
  assert.equal(frames[event + 1].saved[0].pc, "0x100C");
  const resume = frames.find(f => f.phase === "restore" && f.owner?.id === "P1" && f.tick.time > 0);
  assert.deepEqual(resume?.live, frames[event].live);
  for (const phase of ["fault", "syscall", "wake", "idle", "done"]) assert.ok(frames.some(f => f.phase === phase));
});

test("the three 16 KB regions fit without overlap and each stack can grow independently", () => {
  let end = 64;
  for (const p of placements) {
    assert.ok(p.base >= end && p.base + 16 <= 512);
    end = p.base + 16;
    const initial = createSpace(p);
    const call = changeSpace(initial, { op: "call" });
    const withBlock = changeSpace(call, { op: "malloc", size: 2 });
    const popped = changeSpace(withBlock, { op: "return" });
    assert.equal(popped.depth, initial.depth);
    assert.equal(popped.arena.blocks.length, 2);
    const freed = changeSpace(popped, { op: "free", name: "p1" });
    const reuse = changeSpace(freed, { op: "malloc", size: 1 });
    assert.equal(reuse.arena.blocks[0].start, p.code);
    assert.equal(reuse.arena.top, popped.arena.top);
    const full = changeSpace(initial, { op: "malloc", size: 16 - initial.depth - initial.arena.top });
    assert.equal(changeSpace(full, { op: "call" }).depth, full.depth);
    assert.match(changeSpace(full, { op: "malloc", size: 1 }).result, /NULL/);
  }
});

test("only whole unused top chunks can lower the break and failed growth keeps the old heap", () => {
  const empty: Arena = { start: 16, top: 16, blocks: [], serial: 1 };
  const a = allocate(empty, { op: "malloc", size: 2 }, 48, 4).after;
  assert.equal(a.top, 20);
  const b = allocate(a, { op: "malloc", size: 1 }, 48, 4).after;
  assert.equal(b.top, a.top);
  const c = allocate(b, { op: "free", name: "p1" }, 48, 4).after;
  assert.equal(c.top, b.top);
  assert.deepEqual(gaps(c).map(h => h.size), [2, 1]);
  const d = allocate(c, { op: "malloc", size: 32 }, 48, 4);
  assert.ok(d.failed);
  assert.deepEqual(d.after, c);
  assert.equal(allocate(c, { op: "free", name: "p2" }, 48, 4).after.top, 16);
});
