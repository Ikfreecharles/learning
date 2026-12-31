import { candidate, explain } from "./explain.ts";
import { fields } from "./fields.ts";

import test from "node:test";
import assert from "node:assert/strict";
import { parseProgram, simulate, examples } from "./model.ts";

test("default RAW sequence forwards each producer and stores using the new base", () => {
  const t = simulate(parseProgram(examples.Forwarding));
  assert.equal(t.length, 9);
  assert.equal(t[3].sourceA, "EX/MEM");
  assert.equal(t[4].sourceB, "MEM/WB");
  assert.deepEqual([t[5].a, t[5].b], [52, 52]);
  assert.equal(t[8].memory.get(152), 60);
  assert.deepEqual(t[8].regs.slice(12, 15), [20, 60, 104]);
});
test("load-use bubble holds fetch and enables WB forwarding", () => {
  const t = simulate(parseProgram(examples["Load-use stall"]));
  assert.equal(t.length, 7);
  assert.equal(t[2].pc, t[3].pc);
  assert.equal(t[3].slots[2], null);
  assert.equal(t[4].sourceA, "MEM/WB");
  assert.equal(t.at(-1)?.regs[11], 54);
});
test("decode branch waits for its producer and squashes the sequential fetch", () => {
  const t = simulate(parseProgram(examples["Branch dependency"]));
  assert.equal(t.filter((f) => f.stall).length, 2);
  const flushed = t.findIndex((f) => f.ifFlush);
  assert.equal(t.filter((f) => f.ifFlush).length, 1);
  assert.equal(t[flushed].taken, true);
  assert.equal(t[flushed + 1].ifIdWord, 0);
  assert.equal(t[flushed + 1].slots[1], null);
  assert.equal(t[flushed + 1].slots[0]?.i.rd, 4);
  assert.equal(t.at(-1)?.regs[3], 12);
  assert.equal(t.at(-1)?.regs[4], 7);
});
test("newest writer wins, zero ignores writes, and malformed source is rejected", () => {
  const t = simulate(
    parseProgram("addi x2,x0,1\naddi x2,x0,2\nadd x3,x2,x2\naddi x0,x0,99"),
  );
  assert.equal(t.at(-1)?.regs[3], 4);
  assert.equal(t.at(-1)?.regs[0], 0);
  assert.throws(() => parseProgram("lw x32, 0(x1)"));
});

test("marked junctions have three wire directions and the revised routes clear memories and pipeline registers", async () => {
  const {
    decodeJunctions,
    decodeRoutes,
    fetchJunctions,
    fetchRoutes,
    resultJunctions,
    resultRoutes,
    executionControlRoutes,
    memoryControlJunctions,
  } = await import("./geometry.ts");
  for (const [x, y] of [
    ...fetchJunctions,
    ...decodeJunctions,
    ...resultJunctions,
    ...memoryControlJunctions,
  ]) {
    const directions = new Set<string>();
    for (const points of [
      ...Object.values(fetchRoutes),
      ...Object.values(decodeRoutes),
      ...Object.values(resultRoutes),
      ...Object.values(executionControlRoutes),
    ]) {
      for (let n = 1; n < points.length; n++) {
        const [ax, ay] = points[n - 1],
          [bx, by] = points[n];
        if (
          x < Math.min(ax, bx) ||
          x > Math.max(ax, bx) ||
          y < Math.min(ay, by) ||
          y > Math.max(ay, by)
        )
          continue;
        for (const [px, py] of [points[n - 1], points[n]]) {
          if (px !== x || py !== y)
            directions.add([Math.sign(px - x), Math.sign(py - y)].join(","));
        }
      }
    }
    assert.ok(directions.size >= 3, `Expected a shared branch at ${x},${y}`);
  }
  const obstacles = [
    [155, 360, 254, 490], // Instruction memory
    [379, 607, 444, 675], // Immediate generator
    [646, 206, 680, 730], // ID/EX
    [1080, 248, 1114, 710], // EX/MEM
    [1200, 374, 1310, 536], // Data memory
    [1390, 289, 1424, 714], // MEM/WB
  ];
  for (const [name, points] of [
    ...Object.entries(fetchRoutes),
    ...Object.entries(decodeRoutes),
    ...Object.entries(resultRoutes),
    ...Object.entries(executionControlRoutes),
  ]) {
    for (let n = 1; n < points.length; n++) {
      const [ax, ay] = points[n - 1],
        [bx, by] = points[n];
      assert.ok(ax === bx || ay === by);
      for (const [left, top, right, bottom] of obstacles) {
        assert.ok(
          Math.max(ax, bx) <= left ||
            Math.min(ax, bx) >= right ||
            Math.max(ay, by) <= top ||
            Math.min(ay, by) >= bottom,
          `${name} intersects the component at ${left},${top}`,
        );
      }
    }
  }
});

test("each Equal input taps its corresponding ID/EX operand and write-back paths stay separate", async () => {
  const { operandRoutes, resultRoutes } = await import("./geometry.ts");
  for (const [source, capture, compare] of [
    [operandRoutes.r1, operandRoutes.captureR1, operandRoutes.compareR1],
    [operandRoutes.r2, operandRoutes.captureR2, operandRoutes.compareR2],
  ] as const) {
    assert.deepEqual(source[1], capture[0]);
    assert.deepEqual(source[1], compare[0]);
    assert.equal(source[0][0], 513);
    assert.equal(capture[1][0], 646);
    assert.equal(capture[1][1], source[0][1]);
    assert.equal(compare[1][0], source[1][0]);
    assert.equal(compare[1][1], compare[2][1]);
    assert.ok(compare[2][0] > compare[1][0]);
  }
  assert.ok(operandRoutes.r1[0][1] < 426 && operandRoutes.r2[0][1] > 472);
  const [dataTurn, registerTurn, enableTurn] = [
    resultRoutes.writeData[1],
    resultRoutes.writeRegister[3],
    resultRoutes.writeEnable[3],
  ];
  assert.equal(registerTurn[0] - dataTurn[0], enableTurn[0] - registerTurn[0]);
  assert.equal(dataTurn[1] - registerTurn[1], registerTurn[1] - enableTurn[1]);
  const data = [...resultRoutes.writeBus, ...resultRoutes.writeData.slice(1)];
  const address = resultRoutes.writeRegister;
  for (let i = 1; i < data.length; i++) {
    for (let j = 1; j < address.length; j++) {
      const [a, b] = [data[i - 1], data[i]],
        [c, d] = [address[j - 1], address[j]];
      const separated = [0, 1].some(
        (k) =>
          Math.max(a[k], b[k]) < Math.min(c[k], d[k]) ||
          Math.max(c[k], d[k]) < Math.min(a[k], b[k]),
      );
      assert.ok(separated, "Write data and destination paths intersect");
    }
  }
});

test("cycle notes follow each source of x2 and separate the store payload from the offset", () => {
  const t = simulate(parseProgram(examples.Forwarding));
  const notes = t.map((f, n) => explain(f, t[n - 1]));
  assert.equal(notes[2].equation, "64 − 12 = 52");
  assert.deepEqual(
    notes[3].inputs.map((i) => [i.register, i.code, i.original, i.value]),
    [
      [2, "10", 8, 52],
      [5, "00", 20, 20],
    ],
  );
  assert.equal(notes[4].inputs[1].producer?.i.operation, "sub");
  assert.equal(notes[4].inputs[1].code, "01");
  assert.match(notes[5].detail, /before decode/);
  assert.equal(notes[6].equation, "52 + 100 = 152");
  assert.equal(notes[6].inputs[1].value, 60);
  assert.equal(fields(t[3].slots[2], null)["Read data 1"], "8");
  assert.equal(fields(t[4].slots[2], null)["Read data 1"], "24");
});

test("bubble origin follows the pipeline and load addresses cannot appear as forwarded words", () => {
  const load = simulate(parseProgram(examples["Load-use stall"]));
  assert.equal(load[2].bubbles[2], null);
  for (let n = 2; n <= 4; n++)
    assert.equal(load[n + 1].bubbles[n], "Stall bubble");
  assert.equal(candidate(load[3].slots[3], "EX/MEM"), undefined);
  assert.equal(candidate(load[4].slots[4], "MEM/WB"), 42);
  assert.match(explain(load[2]).detail, /x10 from LW/);
  const t = simulate(parseProgram(examples["Branch dependency"]));
  assert.equal(t[4].bubbles[2], "Stall bubble");
  assert.equal(t[5].bubbles[1], "Flushed bubble");
  assert.equal(fields(null, t[5].bubbles[1]).Word, "0x00000000");
  assert.equal(t[6].bubbles[2], "Flushed bubble");
  assert.match(explain(t[4]).detail, /0x0000100C/);
  assert.equal(explain(t[5]).inputs.length, 0);
});

test("nonwriters, x0 and pending loads never supply a MUX value", () => {
  const t = simulate(
    parseProgram("addi x0,x0,1\nsw x1,0(x1)\nlw x2,0(x1)\nadd x4,x1,x3"),
  );
  assert.equal(candidate(t[3].slots[3], "EX/MEM"), undefined);
  assert.equal(candidate(t[4].slots[3], "EX/MEM"), undefined);
  assert.equal(candidate(t[5].slots[3], "EX/MEM"), undefined);
  assert.equal(candidate(t[6].slots[4], "MEM/WB"), 64);
});

test("branch target alignment matters only on a taken branch, with distinct flush scopes", () => {
  const branch = simulate(parseProgram(examples["Branch dependency"])).find(
    (f) => f.ifFlush,
  )!;
  assert.deepEqual(
    [branch.idFlush, branch.exFlush, branch.trap],
    [false, false, undefined],
  );
  const t = simulate(parseProgram(examples["Branch target fault"]));
  const f = t.find((f) => f.trap)!;
  assert.deepEqual(
    [f.ifFlush, f.idFlush, f.exFlush, f.taken],
    [true, true, false, false],
  );
  assert.equal(f.trap?.cause, 0);
  assert.equal(f.trap?.value, 0x1006);
  assert.equal(t.at(-1)?.regs[7], 9);
  assert.equal(t.at(-1)?.memory.get(64), 42);
  assert.ok(
    simulate(parseProgram("beq x1,x0,2")).every((f) => !f.trap && !f.ifFlush),
  );
});

test("EX clears three younger boundaries while older writes complete", () => {
  const load = simulate(parseProgram(examples["Misaligned load"]));
  const at = load.findIndex((f) => f.trap);
  const f = load[at],
    next = load[at + 1];
  assert.equal(f.trap?.cause, 4);
  assert.equal(f.trap?.value, 66);
  assert.equal(f.trap?.pc, 0x1008);
  assert.equal(f.saved, undefined);
  assert.ok(f.ifFlush && f.idFlush && f.exFlush);
  assert.deepEqual(next.saved, { scause: 4, sepc: 0x1008 });
  assert.equal(next.ifIdWord, 0);
  assert.deepEqual(next.slots.slice(0, 4), [null, null, null, null]);
  for (const stage of [1, 2, 3]) {
    const values = fields(next.slots[stage], next.bubbles[stage]);
    assert.equal(values.WB, "RegWrite 0");
    assert.equal(values.M, "MemRead 0 - MemWrite 0");
  }
  assert.equal(next.pc, 0x1c090000);
  assert.equal(next.regs[9], 42);
  assert.equal(next.regs[10], 40);
  assert.equal(next.regs[11], 44);
  assert.equal(next.memory.get(64), 42);
  const store = simulate(parseProgram(examples["Misaligned store"])).at(-1)!;
  assert.equal(store.saved?.scause, 6);
  assert.equal(store.memory.get(64), 11);
  assert.equal(store.memory.has(66), false);
  assert.equal(store.regs[9], 36);
});

test("oldest MEM fault wins and suppresses faulting loads, stores, redirects and stalls", () => {
  const t = simulate(parseProgram(examples["Exception priority"]));
  const f = t.find((f) => f.trap)!;
  assert.deepEqual(
    f.requests.map((r) => r.stage),
    ["MEM", "EX", "ID"],
  );
  assert.equal(f.trap?.cause, 5);
  assert.equal(f.trap?.value, 0xfffffffc);
  assert.equal(f.trap?.pc, 0x1004);
  assert.equal(t.at(-1)?.regs[7], 9);
  assert.equal(t.at(-1)?.regs[8], 32);
  assert.equal(t.at(-1)?.regs[9], 36);
  const s = simulate(parseProgram("sw x2,-4(x0)\nlw x3,0(x1)\nadd x4,x3,x2"));
  assert.equal(s.find((f) => f.trap)?.stall, "");
  assert.equal(s.at(-1)?.saved?.scause, 7);
  assert.equal(s.at(-1)?.memory.has(0xfffffffc), false);
  assert.equal(s.at(-1)?.regs[3], 12);
});

test("a pending bad target waits for the older memory check before saving the exception", () => {
  for (const [address, cause] of [
    ["-4(x0)", 5],
    ["0(x1)", 0],
  ] as const) {
    const t = simulate(
      parseProgram("lw x2," + address + "\nbeq x0,x0,2\nsw x1,0(x1)"),
    );
    assert.equal(t[2].stall, "Older memory access pending");
    assert.equal(t[2].trap, undefined);
    assert.equal(t[2].ifFlush, false);
    assert.equal(t[2].pc, t[3].pc);
    assert.equal(t.filter((f) => f.trap).length, 1);
    assert.equal(t[3].saved, undefined);
    assert.deepEqual(t[4].saved, {
      sepc: cause ? 0x1000 : 0x1004,
      scause: cause,
    });
    assert.equal(t.at(-1)?.regs[2], cause ? 8 : 42);
  }
});
