import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ART,
  BLOCKS,
  BOARD,
  NETS,
  P,
  PORTS,
  VIEW,
  createScene,
  netLabel,
  netUsed,
  planeAt,
  port,
} from "./geometry.ts";
import { iso, type Flat } from "../../kit/iso-kit.ts";
import {
  INITIAL,
  OPERATIONS,
  PARTS,
  REFERENCE,
  controlsOf,
  decode,
  encode,
  fieldsOf,
  hex,
  instructionFor,
  parseWord,
  traceOf,
} from "./model.ts";

test("the eight requested operations use correct R/I/S/B encodings and reject the removed operations", () => {
  assert.deepEqual(
    OPERATIONS.map((op) => op.id),
    ["and", "or", "add", "sub", "lw", "sw", "beq", "addi"],
  );
  const words = {
    and: 0x007372b3,
    or: 0x007362b3,
    add: 0x007302b3,
    sub: 0x407302b3,
    lw: 0x00442283,
    sw: 0x00742223,
    beq: 0x00730863,
    addi: 0x00430293,
  };
  for (const op of OPERATIONS) {
    const instruction = instructionFor(op.id);
    assert.equal(encode(instruction), words[op.id]);
    const immediates =
      op.format === "R"
        ? [0]
        : op.format === "B"
          ? [-4096, -4, 0, 2, 16, 4094]
          : [-2048, -1, 0, 4, 2047];
    for (const immediate of immediates)
      for (const rs1 of [0, 1, 31])
        for (const index of [0, 5, 31]) {
          const input = {
            ...instruction,
            immediate,
            rs1,
            rd: op.format === "S" || op.format === "B" ? 0 : index,
            rs2: op.format === "I" ? 0 : index,
          };
          assert.deepEqual(decode(encode(input)), input);
        }
    const fields = fieldsOf(instruction);
    assert.equal(
      fields.reduce((count, field) => count + field.high - field.low + 1, 0),
      32,
    );
    assert.equal(
      fields.some((field) => field.id === "rd"),
      op.format === "I" || op.format === "R",
    );
  }
  assert.equal(
    encode({ ...instructionFor("beq"), rs1: 1, rs2: 2, immediate: -4 }),
    0xfe208ee3,
  );
  assert.equal(
    encode({ ...instructionFor("sw"), rs1: 2, rs2: 3, immediate: -4 }),
    0xfe312e23,
  );
  for (const word of [
    0x027302b3, 0x007342b3, 0x007312b3, 0x007322b3, 0x007352b3, 0x007332b3, -1,
    0x100000033,
  ])
    assert.equal(decode(word), null);
  assert.throws(() => encode({ ...REFERENCE, rd: 32 }), RangeError);
  assert.throws(
    () => encode({ ...instructionFor("addi"), immediate: 2048 }),
    RangeError,
  );
  assert.throws(
    () => encode({ ...instructionFor("beq"), immediate: 3 }),
    RangeError,
  );
});

test("arithmetic and immediate operations match independent BigInt word arithmetic", () => {
  const words = [
    0, 1, 0x7fffffff, 0x80000000, 0xffffffff, 0xaaaaaaaa, 0x55555555,
  ];
  let random = 0x73192847;
  for (let index = 0; index < 40; index++) {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
    words.push(random);
  }
  for (const a of words)
    for (const b of words) {
      const before = structuredClone(INITIAL);
      before.registers[6] = a;
      before.registers[7] = b;
      for (const operation of ["and", "or", "add", "sub"] as const) {
        const trace = traceOf(instructionFor(operation), before);
        const A = BigInt(a);
        const B = BigInt(b);
        const expected = { and: A & B, or: A | B, add: A + B, sub: A - B }[
          operation
        ];
        assert.equal(trace.result, Number(BigInt.asUintN(32, expected)));
        assert.equal(trace.after.registers[5], trace.result);
      }
      const immediate = (b % 4096) - 2048;
      const addi = traceOf({ ...instructionFor("addi"), immediate }, before);
      assert.equal(
        addi.result,
        Number(BigInt.asUintN(32, BigInt(a) + BigInt(immediate))),
      );
      assert.equal(addi.controls.aluSrc, 1);
    }
  const bit30 = traceOf(
    { ...instructionFor("addi"), immediate: 1024 },
    INITIAL,
  );
  assert.equal(bit30.aluOperation, "add"); // Immediate bit 30 cannot turn ADDI into SUB.
});

test("the 4-bit ALUControl output is decoded separately from the 2-bit ALUOp request", () => {
  const expected = {
    and: "0000",
    or: "0001",
    add: "0010",
    sub: "0110",
    lw: "0010",
    sw: "0010",
    beq: "0110",
    addi: "0010",
  };
  const functionWire = NETS.find((net) => net.id === "function")!;
  assert.equal(functionWire.from, "ac-out");
  assert.equal(functionWire.to, "alu-fn");
  for (const operation of OPERATIONS) {
    const trace = traceOf(instructionFor(operation.id), INITIAL);
    assert.equal(trace.aluControl, expected[operation.id]);
    assert.equal(
      trace.controls.aluOp,
      operation.format === "R" ? "10" : operation.id === "beq" ? "01" : "00",
    );
    assert.equal(
      controlsOf(trace).find((control) => control.name === "ALUControl")!.value,
      expected[operation.id],
    );
    assert.equal(
      netLabel(functionWire, trace),
      `${expected[operation.id]} · ${trace.aluOperation.toUpperCase()}`,
    );
  }
  for (const operation of ["lw", "sw", "addi"] as const)
    for (const immediate of [-2048, -1, 1024, 2047]) {
      assert.equal(
        traceOf({ ...instructionFor(operation), immediate }, INITIAL)
          .aluControl,
        "0010",
        "immediate function-position bits never override an ADD request",
      );
    }
});

test("loads use memory input 0, stores use old rs2, and neither mutates the before-state", () => {
  const before = structuredClone(INITIAL);
  const original = structuredClone(before);
  const load = traceOf(instructionFor("lw"), before);
  assert.equal(load.address, 0x2004);
  assert.equal(load.result, 0x2004);
  assert.equal(load.readData, 42);
  assert.equal(load.writeData, 42);
  assert.equal(load.after.registers[5], 42);
  assert.equal(load.controls.memtoReg, 0);
  assert.equal(load.controls.memRead, 1);
  assert.equal(load.controls.memWrite, 0);
  const store = traceOf(instructionFor("sw"), before);
  assert.equal(store.address, 0x2004);
  assert.equal(store.after.memory[1].value, 7);
  assert.equal(store.controls.regWrite, 0);
  assert.equal(store.controls.memtoReg, null);
  assert.deepEqual(store.after.registers, before.registers);
  assert.deepEqual(before, original);
  const negative = traceOf(
    { ...instructionFor("lw"), immediate: -4 },
    {
      ...before,
      registers: before.registers.map((word, index) =>
        index === 8 ? 0x2008 : word,
      ),
    },
  );
  assert.equal(negative.address, 0x2004);
  assert.equal(negative.writeData, 42);
  const wrapped = traceOf(
    { ...instructionFor("sw"), immediate: 4 },
    {
      pc: 0xfffffffc,
      registers: before.registers.map((word, index) =>
        index === 8 ? 0xfffffffc : word,
      ),
      memory: [{ address: 0, value: 9 }],
    },
  );
  assert.equal(wrapped.address, 0);
  assert.equal(wrapped.after.memory[0].value, 7);
  assert.equal(wrapped.after.pc, 0);
  assert.equal(
    traceOf({ ...instructionFor("lw"), rd: 0 }, before).after.registers[0],
    0,
  );
  const zeroStore = traceOf({ ...instructionFor("sw"), rs2: 0 }, before);
  assert.equal(zeroStore.after.memory[1].value, 0);
});

test("BEQ selects a signed byte offset only on equality, with no double shift and no rd write", () => {
  const before = structuredClone(INITIAL);
  before.registers[7] = before.registers[6];
  const taken = traceOf(instructionFor("beq"), before);
  assert.equal(taken.result, 0);
  assert.equal(taken.controls.pcSrc, 1);
  assert.equal(taken.after.pc, 0x1010);
  assert.deepEqual(taken.after.registers, before.registers);
  assert.deepEqual(taken.after.memory, before.memory);
  const backward = traceOf(
    { ...instructionFor("beq"), immediate: -16 },
    before,
  );
  assert.equal(backward.after.pc, 0xff0);
  const notTaken = traceOf(instructionFor("beq"), INITIAL);
  assert.equal(notTaken.controls.pcSrc, 0);
  assert.equal(notTaken.after.pc, 0x1004);
  const zero = traceOf({ ...REFERENCE, operation: "sub", rs2: 6 }, INITIAL);
  assert.equal(zero.zero, 1);
  assert.equal(zero.controls.pcSrc, 0);
  assert.equal(
    controlsOf(taken).find((control) => control.name === "RegWrite")!.value,
    "0",
  );
});

test("the teaching memory environment stops invalid accesses, including loads into x0", () => {
  for (const operation of ["lw", "sw"] as const)
    for (const immediate of [1, 128]) {
      const trace = traceOf(
        { ...instructionFor(operation), immediate, rd: 0 },
        INITIAL,
      );
      assert.ok(trace.fault);
      assert.deepEqual(trace.after, INITIAL);
    }
  const equal = structuredClone(INITIAL);
  equal.registers[7] = equal.registers[6];
  const taken = traceOf({ ...instructionFor("beq"), immediate: 2 }, equal);
  assert.match(taken.fault!, /Instruction-address-misaligned/);
  assert.deepEqual(taken.after, equal);
  const notTaken = traceOf({ ...instructionFor("beq"), immediate: 2 }, INITIAL);
  assert.equal(notTaken.fault, null);
  assert.equal(notTaken.after.pc, 0x1004);
  assert.throws(
    () => traceOf(REFERENCE, { ...INITIAL, pc: 0x1002 }),
    RangeError,
  );
  assert.throws(() => traceOf(REFERENCE, { ...INITIAL, pc: -4 }), RangeError);
});

test("aliases, x0 and replay preserve discrete old-value reads and arithmetic write-back input 1", () => {
  for (const operation of ["and", "or", "add", "sub", "addi"] as const)
    for (const rd of [0, 5, 6, 7]) {
      const instruction = { ...instructionFor(operation), rd };
      const before = structuredClone(INITIAL);
      const original = structuredClone(before);
      const trace = traceOf(instruction, before);
      assert.equal(trace.a, 12);
      for (let index = 0; index < 32; index++)
        assert.equal(
          trace.after.registers[index],
          index === 0
            ? 0
            : index === rd
              ? trace.result
              : before.registers[index],
        );
      assert.equal(trace.controls.memtoReg, 1);
      assert.deepEqual(before, original);
      assert.deepEqual(traceOf(instruction, before), trace);
    }
});

test("editable words reject invalid text and respect signed/unsigned boundaries", () => {
  for (const [text, word] of [
    ["-2147483648", 0x80000000],
    ["4294967295", 0xffffffff],
    ["-1", 0xffffffff],
    ["0Xffffffff", 0xffffffff],
    [" 12 ", 12],
    ["0", 0],
  ] as const)
    assert.equal(parseWord(text), word);
  for (const text of [
    "",
    "-",
    "0x",
    "1.2",
    "1e3",
    "12x",
    "-2147483649",
    "4294967296",
    "0x100000000",
    "Infinity",
  ])
    assert.equal(parseWord(text), null);
  assert.equal(hex(-1), "0xFFFFFFFF");
});

function distance(point: Flat, a: Flat, b: Flat): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const t = Math.max(
    0,
    Math.min(
      1,
      ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / (dx * dx + dy * dy),
    ),
  );
  return Math.hypot(point[0] - a[0] - t * dx, point[1] - a[1] - t * dy);
}
test("square blocks, conventional ALU/MUX silhouettes and ports agree with the drawn connections", () => {
  assert.equal(new Set(BLOCKS.map((item) => item.id)).size, PARTS.length);
  for (const item of ART) {
    if (item.block.shape === "square") {
      assert.equal(item.block.w, item.block.h);
      assert.equal(item.ring.length, 4);
    }
    if (["alu", "plus4", "branch-add"].includes(item.block.id)) {
      assert.equal(item.block.shape, "alu");
      assert.equal(item.ring.length, 7);
    }
    if (item.block.id === "branch-and") {
      assert.equal(item.block.shape, "and");
      assert.ok(item.ring.length > 20);
    }
    if (["alu-src", "writeback", "pc-mux"].includes(item.block.id))
      assert.equal(item.block.shape, "mux");
    for (const pin of PORTS.filter((pin) => pin.part === item.block.id))
      assert.ok(
        Math.min(
          ...item.ring.map((a, at) =>
            distance(pin.at, a, item.ring[(at + 1) % item.ring.length]),
          ),
        ) < 0.001,
        `${pin.id} must land on its symbol`,
      );
  }
  assert.equal(NETS.find((net) => net.id === "read-data")!.to, "wb-zero");
  assert.equal(NETS.find((net) => net.id === "result")!.to, "wb-one");
  assert.deepEqual(
    NETS.filter((net) => net.from === "im-word").map(
      (net) => port(net.to).part,
    ),
    [
      "control",
      "registers",
      "registers",
      "registers",
      "immediate",
      "alu-control",
    ],
  );
  for (const net of NETS)
    for (const [x, y] of [port(net.from).at, ...net.via, port(net.to).at])
      assert.ok(x >= 0 && y >= 0 && x <= VIEW.width && y <= VIEW.height);
  for (const paths of [BOARD, ...ART.map((item) => item.paths)])
    for (const d of [paths.fill, paths.top, paths.outline, ...paths.shades])
      assert.ok(!/NaN|Infinity|undefined/.test(d));
  const point: Flat = [500, 400];
  const plane = planeAt(point, 8);
  const projected = iso([...plane, 8], P);
  assert.ok(
    Math.hypot(projected[0] - point[0], projected[1] - point[1]) < 1e-10,
  );
  for (const operation of OPERATIONS) {
    const trace = traceOf(instructionFor(operation.id), INITIAL);
    assert.equal(
      netUsed(NETS.find((net) => net.id === "read-data")!, trace),
      operation.id === "lw",
    );
    assert.equal(
      netUsed(NETS.find((net) => net.id === "store")!, trace),
      operation.id === "sw",
    );
    assert.equal(
      netUsed(NETS.find((net) => net.id === "imm-alu")!, trace),
      ["lw", "sw", "addi"].includes(operation.id),
    );
    assert.equal(
      netUsed(NETS.find((net) => net.id === "indices-rs2")!, trace),
      operation.format !== "I",
    );
    assert.equal(
      netUsed(NETS.find((net) => net.id === "index-rd")!, trace),
      !["sw", "beq"].includes(operation.id),
    );
  }
});

test("separate memory control wires carry the selected instruction's independent read/write signals", () => {
  const read = NETS.find((net) => net.id === "memread")!;
  const write = NETS.find((net) => net.id === "memwrite")!;
  assert.notEqual(read.from, write.from);
  assert.notEqual(read.to, write.to);
  for (const net of [read, write]) {
    assert.equal(port(net.from).part, "control");
    assert.equal(port(net.to).part, "memory");
    assert.equal(net.kind, "control");
  }
  for (const operation of OPERATIONS) {
    const trace = traceOf(instructionFor(operation.id), INITIAL);
    const readBit = operation.id === "lw" ? 1 : 0;
    const writeBit = operation.id === "sw" ? 1 : 0;
    assert.equal(netLabel(read, trace), `MemRead (${readBit})`);
    assert.equal(netLabel(write, trace), `MemWrite (${writeBit})`);
    assert.equal(
      controlsOf(trace).find((control) => control.name === "MemRead")!.value,
      String(readBit),
    );
    assert.equal(
      controlsOf(trace).find((control) => control.name === "MemWrite")!.value,
      String(writeBit),
    );
    // A deasserted control is still a driven 0, rather than an unused data path.
    assert.ok(netUsed(read, trace));
    assert.ok(netUsed(write, trace));
  }
  const edited = traceOf({ ...REFERENCE, rs1: 17, rs2: 29 }, INITIAL);
  assert.equal(
    netLabel(NETS.find((net) => net.id === "read-a")!, edited),
    "A · x17",
  );
  assert.equal(
    netLabel(NETS.find((net) => net.id === "read-b")!, edited),
    "x29",
  );
  assert.equal(
    netLabel(
      NETS.find((net) => net.id === "store")!,
      traceOf({ ...instructionFor("sw"), rs2: 29 }, INITIAL),
    ),
    "store data · x29",
  );
});

test("compact layouts preserve every net inside the frame and keep the AND output on its curved face", () => {
  for (const width of [280, 320, 350, 390, 600, 799, 900, 1120, 1320, 1744]) {
    const scene = createScene(width);
    assert.equal(scene.view.width, width);
    assert.ok(scene.view.height <= 808);
    assert.equal(scene.blocks.length, 14);
    if (width > 1120) {
      const reference = createScene(1120);
      assert.equal(scene.view.height, reference.view.height);
      assert.deepEqual(
        scene.blocks.map((block) => [block.id, block.y, block.w, block.h]),
        reference.blocks.map((block) => [block.id, block.y, block.w, block.h]),
      );
    }
    assert.deepEqual(
      scene.routes.map((net) => [net.id, net.from, net.to]),
      NETS.map((net) => [net.id, net.from, net.to]),
    );
    for (const route of scene.routes) {
      assert.deepEqual(
        route.points[0],
        scene.ports.find((pin) => pin.id === route.from)!.at,
      );
      assert.deepEqual(
        route.points[route.points.length - 1],
        scene.ports.find((pin) => pin.id === route.to)!.at,
      );
      for (const [x, y] of route.points)
        assert.ok(
          x >= 0 && y >= 0 && x <= scene.view.width && y <= scene.view.height,
          `${width}: ${route.id}`,
        );
      for (let at = 1; at < route.points.length; at++)
        assert.ok(
          route.points[at][0] === route.points[at - 1][0] ||
            route.points[at][1] === route.points[at - 1][1],
          `${route.id}: orthogonal connection`,
        );
      const source = scene.ports.find((pin) => pin.id === route.from)!.part;
      const target = scene.ports.find((pin) => pin.id === route.to)!.part;
      for (const block of scene.blocks) {
        if (block.id === source || block.id === target) continue;
        const left = block.x - block.w / 2 + 1e-7;
        const right = block.x + block.w / 2 - 1e-7;
        const top = block.y - block.h / 2 + 1e-7;
        const bottom = block.y + block.h / 2 - 1e-7;
        for (let at = 1; at < route.points.length; at++) {
          const a = route.points[at - 1];
          const b = route.points[at];
          const horizontal =
            a[1] === b[1] &&
            a[1] > top &&
            a[1] < bottom &&
            Math.min(a[0], b[0]) < right &&
            Math.max(a[0], b[0]) > left;
          const vertical =
            a[0] === b[0] &&
            a[0] > left &&
            a[0] < right &&
            Math.min(a[1], b[1]) < bottom &&
            Math.max(a[1], b[1]) > top;
          assert.ok(
            !horizontal && !vertical,
            `${width}: ${route.id} must clear ${block.id}`,
          );
        }
      }
    }
    for (let first = 0; first < scene.routes.length; first++)
      for (let second = first + 1; second < scene.routes.length; second++) {
        const a = scene.routes[first];
        const b = scene.routes[second];
        if (a.from === b.from) continue;
        for (let one = 1; one < a.points.length; one++)
          for (let two = 1; two < b.points.length; two++) {
            const p = a.points[one - 1];
            const q = a.points[one];
            const r = b.points[two - 1];
            const s = b.points[two];
            for (const axis of [0, 1]) {
              if (
                Math.abs(p[axis] - q[axis]) > 1e-9 ||
                Math.abs(r[axis] - s[axis]) > 1e-9 ||
                Math.abs(p[axis] - r[axis]) > 1e-9
              )
                continue;
              const other = 1 - axis;
              const overlap =
                Math.min(
                  Math.max(p[other], q[other]),
                  Math.max(r[other], s[other]),
                ) -
                Math.max(
                  Math.min(p[other], q[other]),
                  Math.min(r[other], s[other]),
                );
              // Exact symbol ports can add a subpixel jog when joining the 2px grid.
              assert.ok(
                overlap <= (scene.narrow ? 1 : 0) + 1e-8,
                `${width}: unrelated nets ${a.id}/${b.id} must not share a routed grid edge`,
              );
            }
          }
      }
    const gate = scene.blocks.find((block) => block.id === "branch-and")!;
    const inputA = scene.ports.find((pin) => pin.id === "and-branch")!;
    const inputB = scene.ports.find((pin) => pin.id === "and-zero")!;
    const output = scene.ports.find((pin) => pin.id === "and-out")!;
    assert.ok(Math.abs(inputA.at[0] - (gate.x - gate.w / 2)) < 1e-9);
    assert.ok(Math.abs(inputB.at[0] - (gate.x - gate.w / 2)) < 1e-9);
    assert.ok(Math.abs(output.at[0] - (gate.x + gate.w / 2)) < 1e-9);
    assert.ok(Math.abs(output.at[1] - gate.y) < 1e-9);
  }
});

test("aligned data inputs stay straight, shared buses have junctions, and independent crossings do not", () => {
  for (const width of [900, 1120, 1320, 1744]) {
    const scene = createScene(width);
    for (const id of ["sequential", "read-a", "operand-b"]) {
      const route = scene.routes.find((net) => net.id === id)!;
      assert.equal(route.points.length, 2, `${id} needs no intermediate bend`);
      assert.equal(route.points[0][1], route.points[1][1]);
    }
    for (const id of ["indices", "whole", "imm-alu", "pc-branch"]) {
      const branch = scene.routes.find((net) => net.id === id)!.points[2];
      assert.ok(
        scene.junctions.some(
          (point) =>
            Math.hypot(point[0] - branch[0], point[1] - branch[1]) < 1e-8,
        ),
        `${id} has a connected bus tap`,
      );
    }
    const writeBack = scene.routes.find((net) => net.id === "write-data")!;
    const functions = scene.routes.find((net) => net.id === "functions")!;
    const crossing: Flat = [writeBack.points[3][0], functions.points[2][1]];
    assert.ok(
      !scene.junctions.some(
        (point) =>
          Math.hypot(point[0] - crossing[0], point[1] - crossing[1]) < 1e-8,
      ),
      "instruction bits and register write-back stay electrically separate",
    );
    const result = scene.routes.find((net) => net.id === "result")!;
    const store = scene.routes.find((net) => net.id === "store")!;
    assert.ok(
      Math.max(...result.points.map((point) => point[1])) -
        Math.max(...store.points.map((point) => point[1])) >=
        10,
      "result and store-data lanes have visible clearance",
    );
    const zero = scene.ports.find((pin) => pin.id === "alu-zero")!;
    const alu = scene.blocks.find((block) => block.id === "alu")!;
    assert.equal(zero.at[0], alu.x + alu.w / 2);
    assert.ok(
      zero.at[1] < scene.ports.find((pin) => pin.id === "alu-out")!.at[1],
      "Zero leaves the right face above the result output",
    );
    assert.equal(scene.routes.find((net) => net.id === "zero")!.to, "and-zero");
  }
});
