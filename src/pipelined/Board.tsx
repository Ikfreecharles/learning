import {
  muxBJunctions,
  operandRoutes,
  decodeJunctions,
  decodeRoutes,
  fetchJunctions,
  fetchRoutes,
  executionControlRoutes,
  memoryControlJunctions,
  resultRoutes,
  resultJunctions,
  wirePath,
} from "./geometry";
import { fields } from "./fields";
import { candidate, selectBits } from "./explain";
import { memo } from "react";
import { roundedPlan, type Flat } from "../../kit/iso-kit.ts";
import { Line, Solid } from "../../kit/react/draw";
import { blockDepth, extrudeBlock } from "../datapathArt";
import { encode, hex } from "../riscv/model";
import { handlerAddress, type Frame } from "./model";

type Shape = "box" | "oval" | "rounded" | "alu" | "mux" | "or" | "section";
interface Part {
  name: string;
  lines: string[];
  x: number;
  y: number;
  w: number;
  h: number;
  shape: Shape;
  value: string;
}
interface Signal {
  name: string;
  from: string;
  to: string;
  path: string;
  value: string;
  active: boolean;
  control: boolean;
}

// The silhouette stays fixed as values and signal highlights change each cycle.
const UnitBody = memo(function UnitBody({
  shape,
  x,
  y,
  w,
  h,
}: Pick<Part, "shape" | "x" | "y" | "w" | "h">) {
  if (shape === "section") {
    return <rect x={x} y={y} width={w} height={h} />;
  }

  let ring: Flat[];
  if (shape === "alu") {
    ring = [
      [x, y],
      [x + w, y + h * 0.25],
      [x + w, y + h * 0.75],
      [x, y + h],
      [x, y + h * 0.6],
      [x + 8, y + h * 0.5],
      [x, y + h * 0.4],
    ];
  } else if (shape === "or") {
    // Sample the original gate's three quadratic curves, including its concave input.
    ring = [];
    const curves = [
      [x, y, x + 23, y, x + w, y + h / 2],
      [x + w, y + h / 2, x + 23, y + h, x, y + h],
      [x, y + h, x + 10, y + h / 2, x, y],
    ];
    for (const [ax, ay, cx, cy, bx, by] of curves) {
      for (let i = 0; i < 12; i++) {
        const t = i / 12;
        const u = 1 - t;
        ring.push([
          u * u * ax + 2 * u * t * cx + t * t * bx,
          u * u * ay + 2 * u * t * cy + t * t * by,
        ]);
      }
    }
  } else if (shape === "oval") {
    ring = Array.from({ length: 64 }, (_, i): Flat => {
      const angle = (i * Math.PI) / 32;
      return [
        x + (w / 2) * (1 + Math.cos(angle)),
        y + (h / 2) * (1 + Math.sin(angle)),
      ];
    });
  } else {
    const r = shape === "mux" ? w / 2 : shape === "rounded" ? 20 : 0;
    ring = roundedPlan({ x, y, w, d: h, r }, 12);
    if (shape === "mux") {
      // The two rounded corners meet at each end. A repeated point adds a seam.
      ring = ring.filter(([px, py], i) => {
        const [prevX, prevY] = ring.at(i - 1)!;
        return Math.hypot(px - prevX, py - prevY) > 1e-6;
      });
    }
  }
  return (
    <Solid
      paths={extrudeBlock(ring, shape !== "alu" && shape !== "or")}
      tone="mid"
      crease="lo"
    />
  );
});

export function Board({
  f,
  picked,
  select,
  focus,
}: {
  f: Frame;
  picked: string;
  select: (name: string) => void;
  focus: number | null;
}) {
  const [fetch, id, ex, mem, wb] = f.slots;
  const [fi, dx, xm, mw] = [id, ex, mem, wb].map((slot, n) =>
    fields(slot, f.bubbles[n + 1]),
  );
  if (f.ifIdWord !== null) fi.Word = hex(f.ifIdWord);

  const blockMemory = f.trap?.stage === "MEM";
  const zero = !!f.stall || f.idFlush;

  const target = id ? hex(id.i.pc + id.i.immediate) : "—";
  const branch = id?.i.operation === "beq";
  const comparing = branch && (!f.stall || !!f.requests.length);
  const operating = !!ex && ex.i.operation !== "beq";
  const immediate = ["lw", "sw", "addi"].includes(ex?.i.operation ?? "");
  const store = ex?.i.operation === "sw";
  const useB = operating && (!immediate || store);
  const loadM = mem?.i.operation === "lw",
    storeM = mem?.i.operation === "sw";
  const write = !!wb?.i.rd,
    loadW = wb?.i.operation === "lw";
  const readsSecond =
    !!id && id.i.operation !== "lw" && id.i.operation !== "addi";
  const firstRead = id ? "x" + id.i.rs1 : "—";
  const secondRead = readsSecond ? "x" + id.i.rs2 : "—";
  const r1 = id ? firstRead + " · " + String(f.regs[id.i.rs1] | 0) : "—";
  const r2 = readsSecond
    ? secondRead + " · " + String(f.regs[id.i.rs2] | 0)
    : "—";
  const destination = write ? "x" + wb!.i.rd : "—";
  const writtenData = write ? String(f.write | 0) : "—";
  const rf = `r1 ${firstRead} · r2 ${secondRead} · wr ${destination} · wd ${writtenData}`;
  const aluCode = ex
    ? ((
        {
          and: "0000 · AND",
          or: "0001 · OR",
          sub: "0110 · SUB",
          beq: "Resolved in ID",
        } as Record<string, string>
      )[ex.i.operation] ?? "0010 · ADD")
    : (f.bubbles[2] ?? "Empty");
  const parts: Part[] = [];
  function part(
    name: string,
    lines: string[],
    x: number,
    y: number,
    w: number,
    h: number,
    shape: Shape,
    value: string,
  ) {
    parts.push({ name, lines, x, y, w, h, shape, value });
  }
  part(
    "PC MUX",
    ["M", "U", "X"],
    14,
    383,
    27,
    84,
    "mux",
    f.trap || f.saved
      ? hex(handlerAddress)
      : f.stall
        ? "Hold"
        : f.taken
          ? target
          : hex(f.pc + 4),
  );
  part("PC", ["PC"], 58, 394, 48, 62, "box", hex(f.pc));
  part("ALUi", ["+"], 156, 206, 32, 82, "alu", hex(f.pc + 4));
  part(
    "Instruction memory",
    ["Instruction", "memory"],
    155,
    360,
    99,
    130,
    "box",
    fetch ? hex(encode(fetch.i)) : "Empty",
  );
  part(
    "Hazard detection",
    ["Hazard detection", "unit"],
    383,
    85,
    157,
    60,
    "rounded",
    f.stall || "No stall",
  );
  part(
    "Control",
    ["Control"],
    389,
    210,
    88,
    70,
    "oval",
    fi.WB + " · " + fi.M + " · " + fi.EX,
  );
  part(
    "Control MUX",
    ["M", "U", "X"],
    552,
    205,
    28,
    92,
    "mux",
    zero ? "Zero controls" : "Decoded controls",
  );
  part("ALUo", ["+"], 490, 301, 33, 68, "alu", target);
  part("Registers", [], 405, 405, 108, 153, "box", rf);
  part(
    "Equal",
    ["="],
    550,
    426,
    45,
    46,
    "oval",
    branch
      ? !comparing
        ? "Waiting for operands"
        : String(Number(f.taken || f.requests.some((r) => r.stage === "ID")))
      : "Unused",
  );
  part("Imm Gen", ["Imm", "Gen"], 379, 607, 65, 68, "oval", fi.Immediate);
  part(
    "A MUX",
    ["M", "U", "X"],
    831,
    352,
    29,
    100,
    "mux",
    operating ? f.sourceA + " · " + String(f.a | 0) : "Unused",
  );
  part(
    "B MUX",
    ["M", "U", "X"],
    831,
    480,
    29,
    100,
    "mux",
    useB ? f.sourceB + " · " + String(f.b | 0) : "Unused",
  );
  part("ALUSrc", ["M", "U", "X"], 915, 474, 28, 103, "mux", dx.EX);
  part(
    "ALU",
    ["ALU"],
    971,
    365,
    62,
    164,
    "alu",
    operating ? String(f.result | 0) : "Unused",
  );
  part("ALU Ctrl", ["ALU control"], 929, 612, 103, 54, "oval", aluCode);
  part(
    "Forwarding unit",
    ["Forwarding", "unit"],
    851,
    753,
    140,
    62,
    "rounded",
    operating
      ? "A ← " + f.sourceA + (useB ? " · B ← " + f.sourceB : "")
      : "No register operands in execution",
  );
  part(
    "Data memory",
    ["Data", "memory"],
    1200,
    374,
    110,
    162,
    "box",
    loadM
      ? "Read " + String(f.read | 0)
      : storeM
        ? "Store " + String(mem!.b | 0)
        : "Idle",
  );
  part(
    "WB MUX",
    ["M", "U", "X"],
    1504,
    394,
    30,
    98,
    "mux",
    write ? String(f.write | 0) : "No write",
  );
  part(
    "Exception unit",
    [
      "Exception unit",
      f.trap
        ? f.trap.stage + " · " + f.trap.cause
        : f.requests.length
          ? "Pending"
          : "Idle",
    ],
    814,
    80,
    178,
    62,
    "rounded",
    f.trap?.reason ??
      (f.requests.length ? "Waiting for memory" : "No exception"),
  );
  const scause = f.saved ? String(f.saved.scause) : "—";
  const sepc = f.saved ? hex(f.saved.sepc) : "—";
  part("SCAUSE", ["SCAUSE", scause], 1250, 45, 146, 52, "box", scause);
  part("SEPC", ["SEPC", sepc], 1250, 124, 146, 52, "box", sepc);
  part(
    "Stall OR flush",
    [],
    508,
    181,
    34,
    28,
    "or",
    "Stall " +
      Number(!!f.stall) +
      " OR ID.Flush " +
      Number(f.idFlush) +
      " → " +
      Number(zero),
  );
  part(
    "EX write-back MUX",
    ["M", "U", "X"],
    846,
    185,
    28,
    63,
    "mux",
    f.exFlush ? "Zero controls" : dx.WB,
  );
  part(
    "EX memory MUX",
    ["M", "U", "X"],
    948,
    234,
    28,
    65,
    "mux",
    f.exFlush ? "Zero controls" : dx.M,
  );
  const latchWidth = 34;
  const latches = [
    {
      name: "IF/ID",
      size: 96,
      x: 293,
      top: 298,
      heights: [95, 95, 242],
      sections: ["PC", "PC + 4", "Word"] as const,
      values: fi,
    },
    {
      name: "ID/EX",
      size: 256,
      x: 646,
      top: 206,
      heights: [30, 30, 30, 45, 171, 108, 110],
      sections: ["WB", "M", "EX", "PC", "Operands", "Decode", "rd"] as const,
      values: dx,
    },
    {
      name: "EX/MEM",
      size: 193,
      x: 1080,
      top: 248,
      heights: [30, 30, 40, 122, 150, 90],
      sections: ["WB", "M", "PC", "Result", "Store", "rd"] as const,
      values: xm,
    },
    {
      name: "MEM/WB",
      size: 128,
      x: 1390,
      top: 289,
      heights: [30, 128, 157, 110],
      sections: ["WB", "Load", "Result", "rd"] as const,
      values: mw,
    },
  ];
  for (const latch of latches) {
    let y = latch.top;
    latch.sections.forEach((section, index) => {
      const height = latch.heights[index];
      const isControl = section === "WB" || section === "M" || section === "EX";
      part(
        latch.name + " · " + section,
        isControl || (section === "PC" && latch.name !== "IF/ID")
          ? [section]
          : [],
        latch.x,
        y,
        latchWidth,
        height,
        // Only the bottom section exposes the register's lower edge.
        index === latch.sections.length - 1 ? "box" : "section",
        latch.values[section],
      );
      y += height;
    });
  }
  const signals: Signal[] = [];
  const forwardingM =
    operating && (f.sourceA === "EX/MEM" || (useB && f.sourceB === "EX/MEM"));
  const forwardingW =
    operating && (f.sourceA === "MEM/WB" || (useB && f.sourceB === "MEM/WB"));
  const fromMemory = candidate(mem, "EX/MEM");
  const fromWriteBack = candidate(wb, "MEM/WB");
  // Coordinates describe electrical terminals. Shared trunks end at named junctions.
  const redirectStage = blockMemory ? 3 : f.trap?.stage === "EX" ? 2 : 1;
  let stage = 0;
  function net(
    name: string,
    from: string,
    to: string,
    path: string,
    value: string,
    used = true,
    control = false,
  ) {
    // Clearing controls remains active even when the discarded slot is empty.
    const clearDecode =
      f.idFlush &&
      (name === "Zero controls" ||
        from === "Control MUX" ||
        from === "Stall OR flush");
    const clearExecute =
      f.exFlush &&
      (name === "Zero WB" ||
        name === "Zero M" ||
        from === "EX write-back MUX" ||
        from === "EX memory MUX");
    const clearing = clearDecode || clearExecute;
    signals.push({
      name,
      from,
      to,
      path,
      value,
      active:
        (!!f.slots[stage] || clearing) &&
        used &&
        (focus === null ||
          focus === stage ||
          (clearing && focus === redirectStage)),
      control,
    });
  }
  const pc = hex(f.pc),
    pc4 = hex(f.pc + 4);
  net("PC output", "PC", "PC bus", wirePath(fetchRoutes.pcOutput), pc);
  net(
    "Fetch address",
    "PC bus",
    "Instruction memory",
    wirePath(fetchRoutes.fetchAddress),
    pc,
  );
  net("PC to ALUi", "PC bus", "ALUi", wirePath(fetchRoutes.pcToAdder), pc);
  net("Constant four", "4", "ALUi", "M137 268H156", "4");
  net(
    "Sequential address",
    "ALUi",
    "PC+4 bus",
    wirePath(fetchRoutes.increment),
    pc4,
  );
  net(
    "Sequential MUX input",
    "PC+4 bus",
    "PC MUX",
    wirePath(fetchRoutes.sequentialInput),
    pc4,
    !f.ifFlush && !f.stall,
  );
  net(
    "Next PC",
    "PC MUX",
    "PC",
    "M41 425H58",
    f.trap || f.saved
      ? hex(handlerAddress)
      : f.stall
        ? pc
        : f.taken
          ? target
          : pc4,
    !f.stall && !f.ifFlush,
  );
  const capture = !f.stall && !f.ifFlush;
  net(
    "Capture fetch PC",
    "PC bus",
    "IF/ID · PC",
    wirePath(fetchRoutes.capturePC),
    pc,
    capture,
  );
  net(
    "Capture PC + 4",
    "PC+4 bus",
    "IF/ID · PC + 4",
    wirePath(fetchRoutes.captureIncrement),
    pc4,
    capture,
  );
  net(
    "Fetched word",
    "Instruction memory",
    "IF/ID · Word",
    "M254 460H272V530H293",
    fetch?.i.text ?? "Empty",
    capture,
  );
  stage = 1;
  net(
    "Decode opcode",
    "IF/ID · Word",
    "Control",
    wirePath(decodeRoutes.opcode),
    f.ifIdWord === null
      ? "—"
      : "[6:0] · " + (f.ifIdWord & 127).toString(2).padStart(7, "0"),
  );
  net(
    "Read register 1",
    "IF/ID · Word",
    "Registers",
    wirePath(decodeRoutes.readOne),
    "[19:15] · " + firstRead,
  );
  net(
    "Read register 2",
    "IF/ID · Word",
    "Registers",
    wirePath(decodeRoutes.readTwo),
    "[24:20] · " + secondRead,
    readsSecond,
  );
  net(
    "Check sources",
    "IF/ID · Word",
    "Hazard detection",
    wirePath(decodeRoutes.hazardSources),
    fi.Decode,
  );
  net(
    "PC enable",
    "Hazard detection",
    "PC",
    "M383 97H82V394",
    f.stall || f.saved
      ? "PCWrite 0 · Hold"
      : f.ifFlush
        ? "PCWrite 1 · Redirect"
        : "PCWrite 1 · Advance",
    !!f.stall,
    true,
  );
  net(
    "IF/ID enable",
    "Hazard detection",
    "IF/ID",
    "M383 124H278V381H293",
    f.stall || f.saved
      ? "IF/IDWrite 0 · Hold"
      : f.ifFlush
        ? "IF/IDWrite 1 · Clear"
        : "IF/IDWrite 1 · Capture",
    !!f.stall,
    true,
  );
  net(
    "Interlock",
    "Hazard detection",
    "Stall OR flush",
    "M497 145V188H512",
    f.stall ? "Bubble" : "Pass",
    !!f.stall,
    true,
  );
  net(
    "Decode MUX select",
    "Stall OR flush",
    "Control MUX",
    "M542 195H566V205",
    String(Number(zero)),
    true,
    true,
  );
  net(
    "Decoded controls",
    "Control",
    "Control MUX",
    "M477 245H552",
    fi.WB + " · " + fi.M + " · " + fi.EX,
    !zero,
    true,
  );
  net("Zero controls", "0", "Control MUX", "M535 276H552", "0", zero);
  for (const [k, y, rail] of [
    ["WB", 221, 624],
    ["M", 251, 624],
    ["EX", 281, 624],
  ] as const)
    net(
      "Capture " + k,
      "Control MUX",
      "ID/EX · " + k,
      `M580 251H${rail}V${y}H646`,
      zero ? "Zero controls" : fi[k],
      true,
      true,
    );
  const advance = !zero;
  net(
    "r1 output",
    "Registers",
    "r1 junction",
    wirePath(operandRoutes.r1),
    r1,
    advance || comparing,
  );
  net(
    "r2 output",
    "Registers",
    "r2 junction",
    wirePath(operandRoutes.r2),
    r2,
    (advance || comparing) && readsSecond,
  );
  net(
    "Capture r1",
    "r1 junction",
    "ID/EX · Operands",
    wirePath(operandRoutes.captureR1),
    r1,
    advance && !branch,
  );
  net(
    "Capture r2",
    "r2 junction",
    "ID/EX · Operands",
    wirePath(operandRoutes.captureR2),
    r2,
    advance && !branch && readsSecond,
  );
  net(
    "Decode immediate",
    "IF/ID · Word",
    "Imm Gen",
    wirePath(decodeRoutes.immediate),
    "[31:0] · " + fi.Word,
    !!id && ["beq", "lw", "sw", "addi"].includes(id.i.operation),
  );
  net(
    "Capture immediate",
    "Imm Gen",
    "ID/EX · Decode",
    "M444 641H612V600H646",
    String(id?.i.immediate ?? 0),
    advance && !!id && ["lw", "sw", "addi"].includes(id.i.operation),
  );
  net(
    "Capture register and function fields",
    "IF/ID · Word",
    "ID/EX · Decode",
    "M327 585H646",
    fi.Decode,
    advance && !branch,
  );
  net(
    "Capture destination",
    "IF/ID · Word",
    "ID/EX · rd",
    wirePath(decodeRoutes.destination),
    fi.rd,
    advance && !!id?.i.rd,
  );
  net("Branch PC", "IF/ID · PC", "ALUo", "M327 325H490", fi.PC, branch);
  net(
    "Branch displacement",
    "Imm Gen",
    "ALUo",
    "M389 616V353H490",
    String(id?.i.immediate ?? 0),
    branch,
  );
  net(
    "Compare r1",
    "r1 junction",
    "Equal",
    wirePath(operandRoutes.compareR1),
    r1,
    comparing,
  );
  net(
    "Compare r2",
    "r2 junction",
    "Equal",
    wirePath(operandRoutes.compareR2),
    r2,
    comparing,
  );
  net(
    "Branch enable",
    "Control",
    "Equal",
    "M425 279V299H572V426",
    String(Number(branch)),
    branch,
    true,
  );
  net(
    "Branch interlock",
    "Hazard detection",
    "Equal",
    "M540 126H610V410H582V430",
    comparing ? "Ready" : "Wait",
    branch,
    true,
  );
  net(
    "Branch target",
    "ALUo",
    "PC MUX",
    "M523 335H589V161H-15V446H14",
    target,
    f.taken,
  );
  net(
    "Branch outcome",
    "Equal",
    "Control",
    `M595 449H600V289H451V${277 + blockDepth}`,
    String(Number(f.taken || f.requests.some((r) => r.stage === "ID"))),
    comparing,
    true,
  );
  net(
    "Branch target check",
    "ALUo",
    "Exception unit",
    "M523 335H589V99H814",
    target,
    comparing,
  );
  net(
    "Decode PC",
    "IF/ID · PC",
    "Exception unit",
    "M327 325H366V31H837V80",
    fi.PC,
    comparing,
  );
  net(
    "Latch decoded PC",
    "IF/ID · PC",
    "ID/EX · PC",
    "M327 383H630V318H646",
    fi.PC,
    advance,
  );
  stage = 2;
  const checkWord = store || ex?.i.operation === "lw";
  net(
    "Latch executed PC",
    "ID/EX · PC",
    "EX/MEM · PC",
    "M680 309H1040V328H1080",
    dx.PC,
    operating && !f.exFlush,
  );
  net(
    "Execution PC",
    "ID/EX · PC",
    "Exception unit",
    "M680 309H772V123H814",
    dx.PC,
    checkWord,
  );
  net(
    "Effective address",
    "ALU",
    "Exception unit",
    "M1033 447H1058V99H992",
    hex(f.result),
    checkWord,
  );
  net(
    "Execution access type",
    "ID/EX · M",
    "Exception unit",
    wirePath(executionControlRoutes.accessType),
    dx.M,
    checkWord,
    true,
  );
  stage = 3;
  net(
    "Memory PC",
    "EX/MEM · PC",
    "Exception unit",
    "M1114 328H1200V15H962V80",
    xm.PC,
    loadM || storeM,
  );
  net(
    "Memory fault",
    "Data memory",
    "Exception unit",
    "M1215 374V125H992",
    blockMemory ? f.trap!.reason : "No fault",
    loadM || storeM,
    true,
  );
  // A fault can redirect the PC even with no instruction in fetch or decode.
  stage = redirectStage;
  net(
    "Exception request",
    "Exception unit",
    "Control",
    "M856 142V152H377V228H394",
    f.trap?.reason ?? "No exception",
    !!f.trap,
    true,
  );
  net(
    "Save cause",
    "Exception unit",
    "SCAUSE",
    "M992 111H1023V71H1250",
    f.trap ? String(f.trap.cause) : "Idle",
    !!f.trap,
  );
  net(
    "Save faulting PC",
    "Exception unit",
    "SEPC",
    "M973 142V150H1250",
    f.trap ? hex(f.trap.pc) : "Idle",
    !!f.trap,
  );
  net(
    "PC select",
    "Control",
    "PC MUX",
    "M407 217V184H356V72H28V383",
    f.trap ? "Handler" : f.taken ? "Branch target" : "PC + 4",
    f.ifFlush,
    true,
  );
  net(
    "Redirect PC",
    "PC MUX",
    "PC",
    "M41 425H58",
    f.trap ? hex(handlerAddress) : f.taken ? target : "Idle",
    f.ifFlush,
  );
  net(
    "Handler address",
    "Handler entry",
    "PC MUX",
    "M61 519H-7V426H14",
    hex(handlerAddress),
    !!f.trap,
  );
  net(
    "IF.Flush",
    "Control",
    "IF/ID · Word",
    "M391 254H356V198H-31V565H293",
    String(Number(f.ifFlush)),
    f.ifFlush,
    true,
  );
  net(
    "ID.Flush",
    "Control",
    "Stall OR flush",
    "M466 222H486V202H512",
    String(Number(f.idFlush)),
    f.idFlush,
    true,
  );
  net(
    "EX.Flush",
    "Control",
    "EX write-back MUX",
    "M450 213V173H860V185",
    String(Number(f.exFlush)),
    f.exFlush,
    true,
  );
  net(
    "EX.Flush to memory MUX",
    "Control",
    "EX memory MUX",
    "M450 213V173H962V234",
    String(Number(f.exFlush)),
    f.exFlush,
    true,
  );
  stage = 1;
  net(
    "Wait for older access",
    "Exception unit",
    "Hazard detection",
    "M870 80V22H410V85",
    f.stall && f.requests.length ? "Wait" : "Ready",
    !!f.stall && !!f.requests.length,
    true,
  );
  net(
    "Check pending load",
    "ID/EX · M",
    "Hazard detection",
    wirePath(executionControlRoutes.pendingLoad),
    dx.M,
    !!ex,
    true,
  );
  net(
    "Check EX destination",
    "ID/EX · rd",
    "Hazard detection",
    "M680 698H694V51H478V85",
    dx.rd,
    !!ex?.i.rd,
    true,
  );
  net(
    "Check MEM branch dependency",
    "EX/MEM · rd",
    "Hazard detection",
    wirePath(resultRoutes.hazard),
    xm.rd,
    branch && !!mem?.i.rd,
    true,
  );
  stage = 2;
  net(
    "WB controls",
    "ID/EX · WB",
    "EX write-back MUX",
    "M680 215H818V201H846",
    dx.WB,
    operating && !f.exFlush,
    true,
  );
  net(
    "Memory controls",
    "ID/EX · M",
    "EX memory MUX",
    wirePath(executionControlRoutes.memory),
    dx.M,
    operating && !f.exFlush,
    true,
  );
  net(
    "Zero WB",
    "0",
    "EX write-back MUX",
    "M825 232H846",
    "0",
    f.exFlush,
    true,
  );
  net("Zero M", "0", "EX memory MUX", "M920 281H948", "0", f.exFlush, true);
  net(
    "Propagate WB controls",
    "EX write-back MUX",
    "EX/MEM · WB",
    "M874 216H1049V263H1080",
    f.exFlush ? "Zero controls" : dx.WB,
    operating || f.exFlush,
    true,
  );
  net(
    "Propagate memory controls",
    "EX memory MUX",
    "EX/MEM · M",
    "M976 267H1018V293H1080",
    f.exFlush ? "Zero controls" : dx.M,
    operating || f.exFlush,
    true,
  );
  net(
    "Propagate destination",
    "ID/EX · rd",
    "EX/MEM · rd",
    "M680 683H1080",
    dx.rd,
    operating && !!ex?.i.rd && !f.exFlush,
  );
  net(
    "Source tags",
    "ID/EX · Decode",
    "Forwarding unit",
    wirePath(executionControlRoutes.sourceTags),
    dx.Decode,
    operating,
    true,
  );

  net(
    "Newest destination",
    "EX/MEM · rd",
    "Forwarding unit",
    "M1114 696H1164V784H991",
    xm.rd,
    operating && !!mem?.i.rd,
    true,
  );
  net(
    "Newest write enable",
    "EX/MEM · WB",
    "Forwarding unit",
    "M1114 260H1130V771H991",
    xm.WB,
    operating && !!mem?.i.rd,
    true,
  );
  net(
    "Older destination",
    "MEM/WB · rd",
    "Forwarding unit",
    wirePath(resultRoutes.olderDestination),
    mw.rd,
    operating && write,
    true,
  );
  net(
    "Older write enable",
    "MEM/WB · WB",
    "Forwarding unit",
    wirePath(resultRoutes.olderEnable),
    mw.WB,
    operating && write,
    true,
  );
  net(
    "Forward A select",
    "Forwarding unit",
    "A MUX",
    `M898 753V721H774V466H845V${452 + blockDepth}`,
    operating ? selectBits[f.sourceA] + " · " + f.sourceA : "Unused",
    operating,
    true,
  );
  net(
    "Forward B select",
    "Forwarding unit",
    "B MUX",
    `M922 753V702H846V${580 + blockDepth}`,
    useB ? selectBits[f.sourceB] + " · " + f.sourceB : "Unused",
    useB,
    true,
  );
  net(
    "EX/MEM result bus",
    "EX/MEM · Result",
    "Newest bus",
    wirePath(resultRoutes.forward),
    fromMemory === undefined
      ? loadM
        ? "Load address only"
        : "Unavailable"
      : String(fromMemory | 0),
    forwardingM,
  );
  net(
    "WB source for bypass",
    loadW ? "MEM/WB · Load" : "MEM/WB · Result",
    "WB MUX",
    loadW ? "M1424 438H1504" : "M1424 470H1504",
    fromWriteBack === undefined ? "Unavailable" : String(fromWriteBack | 0),
    forwardingW,
  );
  const writeBackBusOn =
    write && (focus === null || focus === 4 || (focus === 2 && forwardingW));
  signals.push({
    name: "Write-back data bus",
    from: "WB MUX",
    to: "Write-back junction",
    path: wirePath(resultRoutes.writeBus),
    value: String(f.write | 0),
    active: writeBackBusOn,
    control: false,
  });
  net(
    "Forwarded write-back data",
    "Write-back junction",
    "Older bus",
    "M813 872V558",
    fromWriteBack === undefined ? "Unavailable" : String(fromWriteBack | 0),
    forwardingW,
  );
  for (const [operand, y, source, used] of [
    ["A", 374, f.sourceA, operating],
    ["B", 502, f.sourceB, useB],
  ] as const) {
    const mux = operand + " MUX";
    net(
      "Latched " + operand,
      "ID/EX · Operands",
      mux,
      `M680 ${y}H831`,
      used ? String((operand === "A" ? ex!.a : ex!.b) | 0) : "Unused",
      used && source === "ID/EX",
    );
    net(
      "EX/MEM to " + operand,
      "Newest bus",
      mux,
      `M789 739V${y + 28}H831`,
      fromMemory === undefined
        ? loadM
          ? "Load address only"
          : "Unavailable"
        : String(fromMemory | 0),
      used && source === "EX/MEM",
    );
    net(
      "MEM/WB to " + operand,
      "Older bus",
      mux,
      `M813 558V${y + 56}H831`,
      fromWriteBack === undefined ? "Unavailable" : String(fromWriteBack | 0),
      used && source === "MEM/WB",
    );
  }
  net(
    "ALU operand A",
    "A MUX",
    "ALU",
    "M860 402H971",
    String(f.a | 0),
    operating,
  );
  net(
    "Register operand B",
    "B MUX",
    "ALUSrc",
    "M860 530H915",
    String(f.b | 0),
    operating && !immediate,
  );
  net(
    "Immediate operand",
    "ID/EX · Decode",
    "ALUSrc",
    "M680 562H758V617H895V550H915",
    String(ex?.i.immediate ?? 0),
    operating && immediate,
  );
  net(
    "Store payload",
    "B MUX",
    "EX/MEM · Store",
    "M860 530H872V593H1080",
    String(f.b | 0),
    store && !f.exFlush,
  );
  net(
    "ALUSrc select",
    "ID/EX · EX",
    "ALUSrc",
    "M680 277H800V320H929V474",
    dx.EX,
    operating,
    true,
  );
  net(
    "ALU operation",
    "ID/EX · EX",
    "ALU Ctrl",
    wirePath(executionControlRoutes.operation),
    dx.EX,
    operating,
    true,
  );
  net(
    "Function fields",
    "ID/EX · Decode",
    "ALU Ctrl",
    wirePath(executionControlRoutes.functionFields),
    dx.Decode,
    operating && !immediate,
    true,
  );
  net(
    "ALU control output",
    "ALU Ctrl",
    "ALU",
    `M987 612V${518.4 + blockDepth}`,
    aluCode,
    operating,
    true,
  );
  net(
    "ALU operand B",
    "ALUSrc",
    "ALU",
    "M943 497H971",
    String((immediate ? ex!.i.immediate : f.b) | 0),
    operating,
  );
  net(
    "Execute result",
    "ALU",
    "EX/MEM · Result",
    "M1033 447H1080",
    String(f.result | 0),
    operating && !f.exFlush,
  );
  stage = 3;
  net(
    "WB control transfer",
    "EX/MEM · WB",
    "MEM/WB · WB",
    "M1114 272H1343V304H1390",
    xm.WB,
    !!mem?.i.rd && !blockMemory,
    true,
  );
  net(
    "Memory enables",
    "EX/MEM · M",
    "Data memory",
    "M1114 293H1252V374",
    xm.M,
    (loadM || storeM) && !blockMemory,
    true,
  );
  net(
    "Data address",
    "EX/MEM · Result",
    "Data memory",
    wirePath(resultRoutes.address),
    xm.Result,
    loadM || storeM,
  );
  net(
    "Write data",
    "EX/MEM · Store",
    "Data memory",
    "M1114 593H1164V502H1200",
    xm.Store,
    storeM && !blockMemory,
  );
  net(
    "Loaded word",
    "Data memory",
    "MEM/WB · Load",
    "M1310 438H1390",
    blockMemory ? "No transfer" : String(f.read | 0),
    loadM && !blockMemory,
  );
  net(
    "ALU result bypass",
    "EX/MEM · Result",
    "MEM/WB · Result",
    wirePath(resultRoutes.bypass),
    xm.Result,
    !loadM && !!mem?.i.rd,
  );
  net(
    "WB destination tag",
    "EX/MEM · rd",
    "MEM/WB · rd",
    wirePath(resultRoutes.destination),
    xm.rd,
    !!mem?.i.rd && !blockMemory,
  );
  stage = 4;
  net(
    "MemtoReg",
    "MEM/WB · WB",
    "WB MUX",
    "M1424 294H1519V394",
    mw.WB,
    write,
    true,
  );
  net(
    "Memory MUX input",
    "MEM/WB · Load",
    "WB MUX",
    "M1424 438H1504",
    mw.Load,
    write && loadW,
  );
  net(
    "Arithmetic MUX input",
    "MEM/WB · Result",
    "WB MUX",
    "M1424 470H1504",
    mw.Result,
    write && !loadW,
  );
  net(
    "Register write enable",
    "MEM/WB · WB",
    "Registers",
    wirePath(resultRoutes.writeEnable),
    mw.WB,
    write,
    true,
  );
  net(
    "Write register",
    "MEM/WB · rd",
    "Registers",
    wirePath(resultRoutes.writeRegister),
    mw.rd,
    write,
  );
  net(
    "Register write data",
    "Write-back junction",
    "Registers",
    wirePath(resultRoutes.writeData),
    String(f.write | 0),
    write,
  );

  // Trace only the path that carries a forwarded operand, including the shared bus.
  const traced = new Set<string>();
  for (const [port, source] of [
    ["A", f.sourceA],
    ["B", f.sourceB],
  ] as const) {
    if (!operating || (port === "B" && !useB) || source === "ID/EX") continue;
    if (source === "EX/MEM") traced.add("EX/MEM result bus");
    else {
      traced.add("WB source for bypass");
      traced.add("Write-back data bus");
      traced.add("Forwarded write-back data");
    }
    traced.add(source + " to " + port);
    traced.add("Forward " + port + " select");
    if (port === "A") traced.add("ALU operand A");
    else if (store) traced.add("Store payload");
    else {
      traced.add("Register operand B");
      traced.add("ALU operand B");
    }
  }
  const active = new Set(
    signals.filter((s) => s.active).flatMap((s) => [s.from, s.to]),
  );
  const selectedPart = parts.find((p) => p.name === picked);
  const selectedSignal = signals.find((s) => s.name === picked);
  const detail = selectedPart?.value ?? selectedSignal?.value;
  const longResult = String(f.result | 0).length > 5;
  const longB = String(f.b | 0).length > 4;
  const priority = (s: Signal) =>
    s.name === picked ? 3 : s.active ? (traced.has(s.name) ? 2 : 1) : 0;
  return (
    <section className="pd-board">
      <div className="pd-scroll">
        <svg
          viewBox="-40 0 1616 888"
          aria-label="Five-stage pipelined datapath"
        >
          <defs>
            {["on", "off"].map((state) => (
              <marker
                key={state}
                id={"pd-" + state}
                viewBox="0 0 6 6"
                refX="6"
                refY="3"
                markerUnits="userSpaceOnUse"
                markerWidth="7"
                markerHeight="7"
                orient="auto"
              >
                <path
                  d="M0 0L6 3L0 6Z"
                  fill={state === "on" ? "#000" : "#ddd"}
                />
              </marker>
            ))}
          </defs>
          {latches.map((l) => (
            <line
              key={l.name}
              className="pd-divider"
              x1={l.x + latchWidth / 2}
              x2={l.x + latchWidth / 2}
              y1="8"
              y2="876"
            />
          ))}
          {signals
            .slice()
            .sort((a, b) => priority(a) - priority(b))
            .map((s) => (
              <g
                key={s.name}
                className="pd-wire"
                data-junction={[
                  "r1 junction",
                  "r2 junction",
                  "PC bus",
                  "PC+4 bus",
                  "Write-back junction",
                  "Older bus",
                  "Newest bus",
                ].includes(s.to)}
                data-highlight={
                  picked === s.name ||
                  (s.active && (s.from === picked || s.to === picked))
                }
                data-traced={s.active && traced.has(s.name)}
                data-on={s.active}
                data-control={s.control}
                onClick={() => select(s.name)}
              >
                <title>{s.name + " · " + s.value}</title>
                {s.active && traced.has(s.name) && (
                  <path className="pd-trace" d={s.path} />
                )}
                <Line d={s.path} />
                <path className="pd-hit" d={s.path} />
              </g>
            ))}
          {[
            ...fetchJunctions,
            ...decodeJunctions,
            ...resultJunctions,
            operandRoutes.r1[1],
            operandRoutes.r2[1],
            ...muxBJunctions,
            [813, 872],
            [624, 251],
            [589, 161],
            [366, 325],
            [772, 309],
            ...memoryControlJunctions,
            [1058, 447],
            [860, 173],
          ].map(([x, y]) => (
            <circle
              key={x + "," + y}
              cx={x}
              cy={y}
              r={4.3}
              fill="#111"
              pointerEvents="none"
            />
          ))}
          <text x="127" y="273">
            4
          </text>
          <text x="523" y="281">
            0
          </text>
          <g className="pd-values" aria-label="Connector values">
            <g className="pd-field-bits">
              <text x="385" y="239" textAnchor="end">
                [6:0]
              </text>
              <text x="401" y="439" textAnchor="end">
                [19:15]
              </text>
              <text x="401" y="463" textAnchor="end">
                [24:20]
              </text>
              <text x="363" y="633" textAnchor="middle">
                [31:0]
              </text>
            </g>
            <text x="66" y="524">
              {hex(handlerAddress)}
            </text>
            <text x="44" y="66">
              PC select
            </text>
            <text x="43" y="217">
              IF.Flush {Number(f.ifFlush)}
            </text>
            <text
              x="514"
              y="236"
              textLength="67"
              lengthAdjust="spacingAndGlyphs"
              textAnchor="middle"
              className="pd-code"
            >
              ID.Flush {Number(f.idFlush)}
            </text>
            <text x="765" y="190" textAnchor="middle">
              EX.Flush {Number(f.exFlush)}
            </text>
            <text x="810" y="237">
              0
            </text>
            <text x="906" y="286">
              0
            </text>
            {f.trap && (
              <>
                <text x="1120" y="65" textAnchor="middle">
                  Cause {f.trap.cause}
                </text>
                <text x="1106" y="165" textAnchor="middle">
                  {hex(f.trap.pc)}
                </text>
              </>
            )}
            {(focus === null || focus === 2) && operating && (
              <>
                <text x="823" y="716" className="pd-code">
                  A sel {selectBits[f.sourceA]}
                </text>
                {useB && (
                  <text x="854" y="697" className="pd-code">
                    B sel {selectBits[f.sourceB]}
                  </text>
                )}
                <text x="865" y="395" className="pd-code">
                  A {f.a | 0}
                </text>
                {useB && (
                  <text
                    x={longB ? 919 : 887}
                    y={longB ? 455 : 523}
                    textAnchor="middle"
                    className="pd-code"
                  >
                    B {f.b | 0}
                  </text>
                )}
                <text
                  x={longResult ? 997 : 1049}
                  textAnchor="middle"
                  y={longResult ? 354 : 441}
                  className="pd-code"
                >
                  {f.result | 0}
                </text>
                <text x="999" y="573" className="pd-code">
                  {aluCode.split(" · ")[0]}
                </text>
                {immediate && (
                  <text x="878" y="612" textAnchor="end">
                    Imm {ex.i.immediate}
                  </text>
                )}
                {focus === 2 &&
                  (["A", "B"] as const).map((operand, index) => {
                    if (operand === "B" && !useB) return null;
                    const source = index === 0 ? f.sourceA : f.sourceB;
                    const candidates = [
                      ["ID/EX", index === 0 ? ex?.a : ex?.b],
                      ["EX/MEM", fromMemory],
                      ["MEM/WB", fromWriteBack],
                    ] as const;
                    return candidates.map(([input, word], n) => (
                      <text
                        key={operand + input}
                        x="768"
                        y={369 + index * 128 + n * 28}
                        textAnchor="end"
                        lengthAdjust="spacingAndGlyphs"
                        textLength={
                          word !== undefined && String(word | 0).length > 5
                            ? 80
                            : undefined
                        }
                        className="pd-mux-value"
                        data-selected={source === input}
                      >
                        <title>
                          {input +
                            " input to " +
                            operand +
                            " MUX · " +
                            (word === undefined
                              ? "No usable result"
                              : String(word | 0))}
                        </title>
                        {selectBits[input]} ·{" "}
                        {word === undefined ? "—" : word | 0}
                      </text>
                    ));
                  })}
              </>
            )}
            {(focus === null || focus === 1) && f.stall && (
              <>
                <text x="96" y="90">
                  PCWrite 0
                </text>
                <text x="288" y="118" className="pd-code">
                  IF/IDWrite 0
                </text>
              </>
            )}
            {(focus === null || focus === 0) && fetch && (
              <text x="132" y="332">
                {hex(f.pc)}
              </text>
            )}
            {(focus === null || focus === 3) && (loadM || storeM) && (
              <text x="1157" y="438" className="pd-code" textAnchor="middle">
                {hex(mem!.result)}
              </text>
            )}
            {(focus === null || focus === 3) && loadM && !blockMemory && (
              <text x="1350" y="431" textAnchor="middle" className="pd-code">
                {f.read | 0}
              </text>
            )}
            {(focus === null || focus === 3) && storeM && !blockMemory && (
              <text x="1255" y="579" textAnchor="middle">
                Store {mem.b | 0}
              </text>
            )}
            {(focus === null || focus === 4) && write && (
              <text x="1195" y="867">
                x{wb!.i.rd} ← {f.write | 0}
              </text>
            )}
          </g>
          {parts.map((p) => {
            const { x, y, w, h } = p;
            const latch = latches.find((l) =>
              p.name.startsWith(l.name + " · "),
            );
            return (
              <g
                key={p.name}
                className="pd-unit"
                data-highlight={
                  picked === p.name ||
                  selectedSignal?.from === p.name ||
                  selectedSignal?.to === p.name
                }
                data-register={latch?.name === picked.split(" · ")[0]}
                data-on={
                  active.has(p.name) || !!(latch && active.has(latch.name))
                }
                onClick={() => select(p.name)}
              >
                <title>{p.name + " · " + p.value}</title>
                <UnitBody shape={p.shape} x={x} y={y} w={w} h={h} />
                {p.name === "Registers" && (
                  <g className="pd-register-labels">
                    <text x={x + 7} y={y + 23}>
                      Register file
                    </text>
                    <text x={x + 7} y={y + 48}>
                      r1 · {firstRead}
                    </text>
                    <text x={x + 7} y={y + 69}>
                      r2 · {secondRead}
                    </text>
                    <text x={x + 7} y={y + 98}>
                      wr · {destination}
                    </text>
                    <text x={x + 7} y={y + 120}>
                      wd
                    </text>
                    <text x={x + 7} y={y + 140}>
                      {writtenData}
                    </text>
                  </g>
                )}
                <text textAnchor="middle">
                  {p.lines.map((line, n) => (
                    <tspan
                      key={n}
                      x={x + w / 2}
                      y={y + h / 2 + 5 + (n - (p.lines.length - 1) / 2) * 17}
                    >
                      {line}
                    </tspan>
                  ))}
                </text>
              </g>
            );
          })}
          {latches.map((l) => (
            <text
              className="pd-latch-label"
              key={l.name}
              x={l.x + latchWidth / 2}
              y={l.top - 32}
              textAnchor="middle"
            >
              {l.name}
              <tspan x={l.x + latchWidth / 2} dy="18">
                {l.size} bits
              </tspan>
            </text>
          ))}
        </svg>
      </div>
      <div className="pd-inspect">
        <label>
          Inspect{" "}
          <select value={picked} onChange={(e) => select(e.target.value)}>
            <option value="">Select a component or wire</option>
            {[...parts.map((p) => p.name), ...signals.map((s) => s.name)].map(
              (n) => (
                <option key={n}>{n}</option>
              ),
            )}
          </select>
        </label>{" "}
        <output>
          {selectedSignal && (
            <b>
              {selectedSignal.from} → {selectedSignal.to} ·{" "}
            </b>
          )}
          {detail ||
            "Select a stage above to isolate its paths. Click a wire to see its source, destination and value."}
        </output>
        {picked && <button onClick={() => select("")}>Clear</button>}
      </div>
    </section>
  );
}
