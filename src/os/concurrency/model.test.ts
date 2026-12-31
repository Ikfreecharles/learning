import test from "node:test";
import assert from "node:assert/strict";
import { ioDelay, processes, simulate, threshold } from "./model.ts";
import { replay } from "./problems.ts";

for (const n of [1, 4] as const) {
  const run = simulate(n);
  const { clock } = run;
  const events = clock.flatMap(f => f.cores.flatMap(e => e ? [{ ...e, ...f }] : []));

  test(`${n} CPU(s) - every dispatched thread is runnable and assigned to just one core`, () => {
    assert.deepEqual(processes.map(p => p.roles.length), [3, 4, 4]);
    let ready = 0, blocked = 0, processSwitch = false, threadSwitch = false;
    for (const [i, f] of clock.entries()) {
      const prev = clock[i - 1];
      assert.equal(f.cores.length, n);
      const ids = f.cores.flatMap(e => e ? [e.pid + e.tid] : []);
      assert.equal(new Set(ids).size, ids.length);
      const before = prev && Object.values(prev.spaces).flatMap(p => p.threads);
      const available = before ? before.filter(t => t.state === "Ready" || t.wake === f.tick) : [];
      const runnable = i ? available.length : 3;
      assert.equal(ids.length, Math.min(n, runnable));
      ready += runnable - ids.length;
      if (before) blocked += before.filter(t => !["New", "Joined", "Exited"].includes(t.state)).length - runnable;
      f.cores.forEach((e, core) => {
        if (!e || !prev) return;
        assert.ok(available.some(t => t.pid === e.pid && t.tid === e.tid));
        const last = prev.cores[core];
        if (last && last.pid !== e.pid) processSwitch = true;
        if (last && last.pid === e.pid && last.tid !== e.tid) threadSwitch = true;
      });
    }
    assert.ok(threadSwitch && processSwitch);
    assert.equal(run.ready, ready);
    assert.equal(run.blocked, blocked);
    assert.equal(run.busy, events.length);
    assert.equal(run.utilization, events.length / (n * clock.length));
  });

  test(`${n} CPU(s) - every worker exits once and is joined before main returns`, () => {
    for (const { id, roles } of processes) {
      const local = events.filter(f => f.pid === id);
      for (let tid = 1; tid < roles.length; tid++) {
        const created = local.filter(f => f.action === "create" && f.child === tid);
        const exits = local.filter(f => f.action === "exit" && f.tid === tid);
        const joined = local.filter(f => f.action === "join" && f.child === tid && f.spaces[id].threads[tid].state === "Joined");
        assert.deepEqual([created.length, exits.length, joined.length], [1, 1, 1]);
        assert.equal(created[0].spaces[id].threads[tid].state, "Ready");
        assert.ok(created[0].tick < exits[0].tick && exits[0].tick <= joined[0].tick);
        assert.equal(local.at(-1)!.spaces[id].threads[tid].state, "Joined");
      }
      assert.equal(local.at(-1)!.spaces[id].threads[0].state, "Exited");
    }
  });

  test(`${n} CPU(s) - each worker counts privately to S before merging under the mutex`, () => {
    const local = [0, 0, 0];
    const increments = [0, 0, 0];
    let global = 0;
    for (const f of clock) {
      const p = f.spaces.P1;
      for (const e of f.cores) {
        if (e?.pid !== "P1" || !e.tid) continue;
        const tid = e.tid;
        if (e.action === "increment") {
          assert.notEqual(p.owner, tid);
          assert.ok(local[tid] < threshold);
          local[tid]++;
          increments[tid]++;
        }
        if (e.action === "lock") assert.equal(local[tid], threshold);
        if (e.action === "merge") {
          assert.equal(p.owner, tid);
          assert.equal(local[tid], threshold);
          global += local[tid];
          local[tid] = 0;
        }
        if (e.action === "unlock") assert.equal(local[tid], 0);
      }
      assert.equal(f.counter, global);
      assert.deepEqual(p.threads.map(t => t.local), local);
      assert.equal(f.counter + local[1] + local[2], increments[1] + increments[2]);
    }
    assert.deepEqual(increments.slice(1), [50, 50]);
    assert.deepEqual(events.filter(e => e.action === "merge").map(e => e.counter), [10,20,30,40,50,60,70,80,90,100]);
    assert.equal(clock.at(-1)!.counter, 100);
  });

  test(`${n} CPU(s) - a writer holds its mutex for the full I/O delay while other processes run`, () => {
    for (const { tick, tid } of events.filter(f => f.action === "write")) {
      const during = clock.slice(tick - 1, tick + ioDelay);
      for (const f of during) {
        assert.equal(f.spaces.P2.owner, tid);
        assert.equal(f.spaces.P2.threads[tid].state, "I/O wait");
        assert.equal(f.file, clock[tick - 2].file);
      }
      assert.equal(clock[tick + ioDelay].file.length, clock[tick - 2].file.length + 1);
    }
    assert.ok(events.some(f => f.pending && f.pid !== "P2"));
    assert.deepEqual(events.filter(f => f.action === "complete").map(f => f.file), ["A", "AB", "ABC"]);
  });

  test(`${n} CPU(s) - wait releases the mutex and consumers reacquire it before taking an item`, () => {
    const waits = events.filter(f => f.action === "wait");
    assert.equal(waits.length, 2);
    for (const f of waits) {
      assert.equal(clock[f.tick - 2].spaces.P3.owner, f.tid);
      assert.notEqual(f.spaces.P3.owner, f.tid);
      assert.equal(f.spaces.P3.threads[f.tid].state, "CV wait");
      const signal = events.find(e => e.action === "signal" && e.spaces.P3.threads[f.tid].state === "Reacquire")!;
      const resume = events.find(e => e.action === "resume" && e.tid === f.tid)!;
      const take = events.find(e => e.action === "take" && e.tid === f.tid)!;
      assert.ok(f.tick < signal.tick && signal.tick < resume.tick && resume.tick < take.tick);
      assert.equal(signal.spaces.P3.owner, 1);
      assert.equal(resume.spaces.P3.owner, f.tid);
      assert.equal(take.spaces.P3.owner, f.tid);
      assert.ok(resume.buffer);
      assert.equal(take.buffer, "");
    }
    assert.equal(clock.at(-1)!.consumed, "AB");
  });
}

test("four cores overlap private counting while serializing global updates", () => {
  const single = simulate(1), multi = simulate(4);
  assert.ok(multi.clock.some(f => f.cores.every(Boolean)));
  assert.ok(multi.clock.some(f => f.cores.filter(e => e?.pid === "P1").length === 2));
  assert.ok(multi.clock.some(f => f.cores.filter(e => e?.action === "increment").length === 2));
  assert.ok(multi.clock.some(f => f.cores.some(e => e?.action === "merge") && f.cores.some(e => e?.action === "increment")));
  assert.ok(multi.clock.every(f => f.cores.filter(e => e?.action === "merge").length <= 1));
  assert.ok(single.clock.length > multi.clock.length && multi.clock.length > single.clock.length / 4);
  assert.deepEqual(multi, simulate(4));
});

test("Atomicity - both workers load 0 before either store, but the mutex serializes both updates", () => {
  const bug = replay("atomicity", false);
  assert.deepEqual(bug[1].local, { T1: 0, T2: 0 });
  assert.deepEqual(bug.filter(f => f.op === "store").map(f => f.counter), [1, 1]);
  assert.equal(bug.find(f => f.failure)?.step, 6);
  assert.equal(bug.at(-1)?.failure, "Lost update");

  const fix = replay("atomicity", true);
  assert.deepEqual(fix[1].blocked, ["T2"]);
  for (const f of fix) {
    if (["load", "add", "store"].includes(f.op)) assert.equal(f.owners.A, f.thread);
  }
  assert.deepEqual(fix.filter(f => f.op === "store").map(f => f.counter), [1, 2]);
});

test("Order - mutex alone permits an early read, condition wait releases and reacquires the lock", () => {
  const bug = replay("order", false);
  const early = bug.find(f => f.failure);
  assert.equal(early?.step, 2);
  assert.equal(early?.owners.A, "T2");
  assert.equal(early?.ready, false);
  assert.equal(bug.at(-1)?.ready, true);
  assert.equal(bug.at(-1)?.local.T2, null);

  const fix = replay("order", true);
  const wait = fix.find(f => f.op === "wait")!;
  assert.equal(wait.owners.A, null);
  assert.equal(wait.waiting.T2, "CV");
  assert.deepEqual(wait.blocked, ["T2"]);
  const signal = fix.find(f => f.op === "signal")!;
  assert.equal(signal.ready, true);
  assert.equal(signal.owners.A, "T1");
  assert.equal(signal.waiting.T2, "A");
  assert.deepEqual(signal.blocked, ["T2"]);
  const resume = fix.find(f => f.op === "resume")!;
  assert.equal(resume.owners.A, "T2");
  assert.equal(resume.used, false);
  assert.equal(fix.find(f => f.used)?.local.T2, 42);
});

test("Deadlock - the second wait closes the cycle, consistent acquisition order prevents it", () => {
  const bug = replay("deadlock", false);
  assert.equal(bug.find(f => f.failure)?.step, 4);
  assert.deepEqual(bug[3].owners, { A: "T1", B: "T2" });
  assert.deepEqual(bug[3].waiting, { T1: "B", T2: "A" });
  assert.deepEqual(bug[3].blocked, ["T1", "T2"]);
  const fix = replay("deadlock", true);
  assert.deepEqual(fix.filter(f => f.owners.B).map(f => f.owners.A), ["T1", "T2"]);
  for (const f of fix) {
    if (f.owners.B) assert.equal(f.owners.A, f.owners.B);
  }
});

test("Every repaired schedule completes without a failure, pending wait or held lock", () => {
  for (const problem of ["atomicity", "order", "deadlock"] as const) {
    const fix = replay(problem, true);
    assert.ok(fix.every(f => !f.failure && f.blocked.length < 2));
    assert.deepEqual(fix.at(-1)?.owners, { A: null, B: null });
    assert.deepEqual(fix.at(-1)?.waiting, { T1: null, T2: null });
  }
});
