import test from "node:test";
import assert from "node:assert/strict";
import { defaults, execution, policies, randomArrivals, simulate } from "./model.ts";
import { allocate, changeSpace, createSpace, gaps, placements, type Arena } from "./memory.ts";

test("every policy gives one CPU to ready processes and accounts for all service and I/O", () => {
  for (const policy of policies) {
    const inline = policy === "FIFO" || policy === "SJF" || policy === "STCF";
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
        const io = job.every ? Math.floor((job.cpu - 1) / job.every) * job.wait : 0;
        assert.equal(run.filter(t => !t.running?.inlineIO).length, job.cpu);
        assert.equal(run.filter(t => t.running?.inlineIO).length, inline ? io : 0);
        assert.equal(blocked.length, inline ? 0 : io);
        if (policy === "FIFO" || policy === "SJF") {
          assert.equal(metrics[i].completion - metrics[i].first, job.cpu + io);
        }
        assert.equal(ticks.at(-1)!.processes[i].remaining, 0);
        assert.equal(ticks.at(-1)!.processes[i].used, job.cpu);
        assert.equal(metrics[i].response, run[0].time - job.arrival);
        assert.equal(metrics[i].turnaround, run.at(-1)!.time + 1 - job.arrival);
      }
    }
  }
});

const pair = {
  ...defaults, quantum: 2,
  jobs: [{ ...defaults.jobs[0], cpu: 5 }, { ...defaults.jobs[1], cpu: 2, every: 0 }],
};
test("FIFO and SJF finish the current job, STCF preempts and RR rotates", () => {
  for (const [policy, order] of [["FIFO", "1111122"], ["SJF", "1111122"], ["STCF", "1221111"], ["Round Robin", "1122111"]] as const) {
    const { ticks } = simulate(pair, policy);
    assert.equal(ticks.map(t => t.running?.id.slice(1)).join(""), order);
  }
  const fifo = simulate(pair, "FIFO");
  assert.equal(fifo.response, 2);
  assert.equal(fifo.turnaround, 5.5);
});

test("FIFO includes P2’s two I/O intervals without a switch or extra CPU work", () => {
  const { ticks, metrics } = simulate(defaults, "FIFO");
  assert.deepEqual(metrics[1], { id: "P2", arrival: 1, first: 11, completion: 24, turnaround: 23, response: 10 });
  const job = ticks.slice(11, 24);
  assert.ok(job.every(t => t.running?.id === "P2" && t.reason !== "io"));
  assert.equal(job.map(t => t.running?.inlineIO ? "I" : "C").join(""), "CCIIIICCIIIIC");
  assert.equal(ticks.at(-1)!.time, 41);
});

test("SJF and STCF rank by CPU plus I/O and exclude requests after the last CPU tick", () => {
  const jobs = [
    pair.jobs[0],
    { ...pair.jobs[1], every: 1, wait: 2 }, // 2 CPU + 2 I/O ties P1 at arrival.
    { ...defaults.jobs[2], arrival: 2, cpu: 3 },
  ];
  for (const policy of ["SJF", "STCF"] as const) {
    const { ticks } = simulate({ ...defaults, jobs }, policy);
    assert.equal(ticks.map(t => t.running?.id.slice(1)).join(""), "111113332222");
  }
});

test("STCF can preempt during I/O and preserves the interrupted interval", () => {
  const jobs = [
    { ...pair.jobs[0], cpu: 2, every: 1, wait: 4 },
    { ...pair.jobs[1], arrival: 2 },
  ];
  const { ticks, metrics } = simulate({ ...defaults, jobs }, "STCF");
  assert.equal(ticks[2].reason, "preempt");
  assert.equal(ticks[2].ready[0].remaining, 4);
  assert.equal(ticks[2].ready[0].inlineIO, 3);
  assert.equal(ticks.map(t => t.running?.id.slice(1)).join(""), "11221111");
  assert.deepEqual(ticks.slice(4, 8).map(t => t.running?.inlineIO), [3, 2, 1, 0]);
  assert.equal(metrics[0].completion, 8);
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
