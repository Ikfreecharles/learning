import {
  extrude,
  iso,
  pathOf,
  type Flat,
  type Plane,
  type Projection,
  type SolidPaths,
} from "../../kit/iso-kit.ts";
import type { PartId, Trace } from "./model.ts";
import { routeGrid } from "./routing.ts";
export const P: Projection = {
  origin: [0, 0],
  scale: 1,
  azimuth: 45,
  elevation: 30,
};
const ex = iso([1, 0, 0], P);
const ey = iso([0, 1, 0], P);
const determinant = ex[0] * ey[1] - ey[0] * ex[1];
export function planeAt([x, y]: Flat, z: number): Plane {
  const lifted = y - iso([0, 0, z], P)[1];
  return [
    (x * ey[1] - ey[0] * lifted) / determinant,
    (ex[0] * lifted - x * ex[1]) / determinant,
  ];
}
export interface Block {
  id: PartId;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  shape: "square" | "mux" | "alu" | "and";
  stage: number;
}
const BASE_BLOCKS: Block[] = [
  {
    id: "pc",
    x: 75,
    y: 530,
    w: 86,
    h: 86,
    label: "PC",
    shape: "square",
    stage: 0,
  },
  {
    id: "instruction",
    x: 265,
    y: 530,
    w: 140,
    h: 140,
    label: "Instruction",
    shape: "square",
    stage: 0,
  },
  {
    id: "registers",
    x: 515,
    y: 530,
    w: 158,
    h: 158,
    label: "Registers",
    shape: "square",
    stage: 2,
  },
  {
    id: "control",
    x: 515,
    y: 300,
    w: 130,
    h: 130,
    label: "Control",
    shape: "square",
    stage: 1,
  },
  {
    id: "immediate",
    x: 515,
    y: 790,
    w: 120,
    h: 120,
    label: "Imm Gen",
    shape: "square",
    stage: 1,
  },
  {
    id: "alu-src",
    x: 755,
    y: 555,
    w: 44,
    h: 120,
    label: "MUX",
    shape: "mux",
    stage: 2,
  },
  {
    id: "alu-control",
    x: 915,
    y: 790,
    w: 120,
    h: 120,
    label: "ALU Control",
    shape: "square",
    stage: 2,
  },
  {
    id: "alu",
    x: 915,
    y: 530,
    w: 120,
    h: 150,
    label: "ALU",
    shape: "alu",
    stage: 3,
  },
  {
    id: "memory",
    x: 1155,
    y: 530,
    w: 156,
    h: 156,
    label: "Data memory",
    shape: "square",
    stage: 4,
  },
  {
    id: "writeback",
    x: 1320,
    y: 530,
    w: 44,
    h: 126,
    label: "MUX",
    shape: "mux",
    stage: 4,
  },
  {
    id: "plus4",
    x: 400,
    y: 110,
    w: 105,
    h: 115,
    label: "ALUi",
    shape: "alu",
    stage: 0,
  },
  {
    id: "branch-add",
    x: 915,
    y: 210,
    w: 120,
    h: 120,
    label: "ALUo",
    shape: "alu",
    stage: 3,
  },
  {
    id: "branch-and",
    x: 1155,
    y: 350,
    w: 86,
    h: 86,
    label: "AND",
    shape: "and",
    stage: 3,
  },
  {
    id: "pc-mux",
    x: 1320,
    y: 135,
    w: 44,
    h: 110,
    label: "MUX",
    shape: "mux",
    stage: 4,
  },
];
export interface BlockArt {
  block: Block;
  ring: Flat[];
  paths: SolidPaths;
}
export interface Port {
  id: string;
  part: PartId;
  at: Flat;
}
const BASE_PORTS: Port[] = [
  { id: "pc-out", part: "pc", at: [118, 530] },
  { id: "pc-in", part: "pc", at: [32, 530] },
  { id: "im-address", part: "instruction", at: [195, 530] },
  { id: "im-word", part: "instruction", at: [335, 530] },
  { id: "control-in", part: "control", at: [450, 300] },
  { id: "c-reg", part: "control", at: [475, 365] },
  { id: "c-src", part: "control", at: [515, 365] },
  { id: "c-alu", part: "control", at: [555, 365] },
  { id: "c-memread", part: "control", at: [580, 325] },
  { id: "c-memwrite", part: "control", at: [580, 350] },
  { id: "c-wb", part: "control", at: [580, 275] },
  { id: "c-branch", part: "control", at: [580, 300] },
  { id: "reg-select", part: "registers", at: [436, 466] },
  { id: "reg-rs2", part: "registers", at: [436, 498] },
  { id: "reg-rd", part: "registers", at: [436, 566] },
  { id: "reg-enable", part: "registers", at: [475, 451] },
  { id: "reg-write", part: "registers", at: [436, 590] },
  { id: "reg-a", part: "registers", at: [594, 492.5] },
  { id: "reg-b", part: "registers", at: [594, 555] },
  { id: "imm-in", part: "immediate", at: [455, 790] },
  { id: "imm-out", part: "immediate", at: [575, 790] },
  { id: "ac-in", part: "alu-control", at: [855, 790] },
  { id: "ac-op", part: "alu-control", at: [890, 730] },
  { id: "ac-out", part: "alu-control", at: [940, 730] },
  { id: "src-zero", part: "alu-src", at: [733, 525] },
  { id: "src-one", part: "alu-src", at: [733, 585] },
  { id: "src-out", part: "alu-src", at: [777, 555] },
  { id: "src-sel", part: "alu-src", at: [755, 505] },
  { id: "alu-a", part: "alu", at: [855, 492.5] },
  { id: "alu-b", part: "alu", at: [855, 555] },
  { id: "alu-fn", part: "alu", at: [940, 578.4375] },
  { id: "alu-out", part: "alu", at: [975, 530] },
  { id: "alu-zero", part: "alu", at: [975, 500] },
  { id: "mem-address", part: "memory", at: [1077, 500] },
  { id: "mem-data", part: "memory", at: [1155, 608] },
  { id: "mem-read-enable", part: "memory", at: [1130, 452] },
  { id: "mem-write-enable", part: "memory", at: [1180, 452] },
  { id: "mem-read", part: "memory", at: [1233, 500] },
  { id: "wb-zero", part: "writeback", at: [1298, 500] },
  { id: "wb-one", part: "writeback", at: [1298, 560] },
  { id: "wb-out", part: "writeback", at: [1342, 530] },
  { id: "wb-sel", part: "writeback", at: [1320, 477.5] },
  { id: "add4-pc", part: "plus4", at: [347.5, 81.25] },
  { id: "add4-four", part: "plus4", at: [347.5, 138.75] },
  { id: "add4-out", part: "plus4", at: [452.5, 110] },
  { id: "ba-pc", part: "branch-add", at: [855, 180] },
  { id: "ba-imm", part: "branch-add", at: [855, 240] },
  { id: "ba-out", part: "branch-add", at: [975, 210] },
  { id: "and-branch", part: "branch-and", at: [1112, 330] },
  { id: "and-zero", part: "branch-and", at: [1112, 370] },
  { id: "and-out", part: "branch-and", at: [1198, 350] },
  { id: "pm-zero", part: "pc-mux", at: [1298, 110] },
  { id: "pm-one", part: "pc-mux", at: [1298, 160] },
  { id: "pm-out", part: "pc-mux", at: [1342, 135] },
  { id: "pm-sel", part: "pc-mux", at: [1320, 180.833333] },
];
export type NetId =
  | "fetch"
  | "pc-add4"
  | "pc-branch"
  | "opcode"
  | "indices"
  | "indices-rs2"
  | "index-rd"
  | "whole"
  | "functions"
  | "regwrite"
  | "alusrc"
  | "aluop"
  | "memread"
  | "memwrite"
  | "memtoreg"
  | "branch"
  | "read-a"
  | "read-b"
  | "operand-b"
  | "store"
  | "imm-alu"
  | "imm-branch"
  | "function"
  | "result"
  | "address"
  | "read-data"
  | "write-data"
  | "zero"
  | "pcsrc"
  | "sequential"
  | "target"
  | "next-pc";
export interface Net {
  id: NetId;
  from: string;
  to: string;
  via: Flat[];
  stage: number;
  kind: "data" | "control";
  label: string;
  at: Flat;
  when:
    | "always"
    | "rs2"
    | "rs2-field"
    | "immediate"
    | "r"
    | "load"
    | "store"
    | "write"
    | "alu-write"
    | "branch"
    | "branch-taken"
    | "sequential"
    | "address";
}
const BASE_NETS: Net[] = [
  {
    id: "fetch",
    from: "pc-out",
    to: "im-address",
    via: [],
    stage: 0,
    kind: "data",
    label: "PC",
    at: [149, 518],
    when: "always",
  },
  {
    id: "pc-add4",
    from: "pc-out",
    to: "add4-pc",
    via: [
      [150, 530],
      [150, 81.25],
    ],
    stage: 0,
    kind: "data",
    label: "PC",
    at: [240, 76],
    when: "always",
  },
  {
    id: "pc-branch",
    from: "pc-out",
    to: "ba-pc",
    via: [
      [150, 530],
      [150, 180],
    ],
    stage: 0,
    kind: "data",
    label: "PC",
    at: [620, 168],
    when: "branch",
  },
  {
    id: "opcode",
    from: "im-word",
    to: "control-in",
    via: [
      [360, 530],
      [360, 300],
    ],
    stage: 1,
    kind: "data",
    label: "[6:0]",
    at: [383, 295],
    when: "always",
  },
  {
    id: "indices",
    from: "im-word",
    to: "reg-select",
    via: [
      [360, 530],
      [360, 466],
    ],
    stage: 1,
    kind: "data",
    label: "[19:15]",
    at: [365, 461],
    when: "always",
  },
  {
    id: "indices-rs2",
    from: "im-word",
    to: "reg-rs2",
    via: [
      [360, 530],
      [360, 498],
    ],
    stage: 1,
    kind: "data",
    label: "[24:20]",
    at: [365, 493],
    when: "rs2-field",
  },
  {
    id: "index-rd",
    from: "im-word",
    to: "reg-rd",
    via: [
      [360, 530],
      [360, 566],
    ],
    stage: 1,
    kind: "data",
    label: "[11:7]",
    at: [365, 561],
    when: "write",
  },
  {
    id: "whole",
    from: "im-word",
    to: "imm-in",
    via: [
      [360, 530],
      [360, 790],
    ],
    stage: 1,
    kind: "data",
    label: "[31:0]",
    at: [383, 785],
    when: "always",
  },
  {
    id: "functions",
    from: "im-word",
    to: "ac-in",
    via: [
      [360, 530],
      [360, 900],
      [810, 900],
      [810, 790],
    ],
    stage: 1,
    kind: "data",
    label: "funct7 [31:25] + funct3 [14:12]",
    at: [493, 886],
    when: "r",
  },
  {
    id: "regwrite",
    from: "c-reg",
    to: "reg-enable",
    via: [],
    stage: 1,
    kind: "control",
    label: "RegWrite",
    at: [466, 399],
    when: "always",
  },
  {
    id: "alusrc",
    from: "c-src",
    to: "src-sel",
    via: [
      [515, 410],
      [755, 410],
    ],
    stage: 1,
    kind: "control",
    label: "ALUSrc",
    at: [688, 396],
    when: "always",
  },
  {
    id: "aluop",
    from: "c-alu",
    to: "ac-op",
    via: [
      [660, 365],
      [660, 705],
      [890, 705],
    ],
    stage: 1,
    kind: "control",
    label: "ALUOp",
    at: [770, 693],
    when: "always",
  },
  {
    id: "memread",
    from: "c-memread",
    to: "mem-read-enable",
    via: [
      [1060, 325],
      [1060, 425],
      [1130, 425],
    ],
    stage: 1,
    kind: "control",
    label: "MemRead",
    at: [790, 320],
    when: "always",
  },
  {
    id: "memwrite",
    from: "c-memwrite",
    to: "mem-write-enable",
    via: [
      [1080, 350],
      [1080, 438],
      [1180, 438],
    ],
    stage: 1,
    kind: "control",
    label: "MemWrite",
    at: [790, 345],
    when: "always",
  },
  {
    id: "memtoreg",
    from: "c-wb",
    to: "wb-sel",
    via: [
      [1258, 275],
      [1258, 440],
      [1320, 440],
    ],
    stage: 1,
    kind: "control",
    label: "MemtoReg",
    at: [1130, 270],
    when: "write",
  },
  {
    id: "branch",
    from: "c-branch",
    to: "and-branch",
    via: [
      [1090, 300],
      [1090, 330],
    ],
    stage: 1,
    kind: "control",
    label: "Branch",
    at: [1049, 318],
    when: "always",
  },
  {
    id: "read-a",
    from: "reg-a",
    to: "alu-a",
    via: [],
    stage: 2,
    kind: "data",
    label: "A · rs1",
    at: [788, 480],
    when: "always",
  },
  {
    id: "read-b",
    from: "reg-b",
    to: "src-zero",
    via: [
      [628, 555],
      [628, 525],
    ],
    stage: 2,
    kind: "data",
    label: "rs2",
    at: [674, 513],
    when: "rs2",
  },
  {
    id: "operand-b",
    from: "src-out",
    to: "alu-b",
    via: [],
    stage: 2,
    kind: "data",
    label: "B",
    at: [805, 543],
    when: "always",
  },
  {
    id: "store",
    from: "reg-b",
    to: "mem-data",
    via: [
      [628, 555],
      [628, 650],
      [1155, 650],
    ],
    stage: 2,
    kind: "data",
    label: "store data · rs2",
    at: [990, 675],
    when: "store",
  },
  {
    id: "imm-alu",
    from: "imm-out",
    to: "src-one",
    via: [
      [700, 790],
      [700, 585],
    ],
    stage: 2,
    kind: "data",
    label: "immediate",
    at: [585, 784],
    when: "immediate",
  },
  {
    id: "imm-branch",
    from: "imm-out",
    to: "ba-imm",
    via: [
      [700, 790],
      [700, 240],
    ],
    stage: 2,
    kind: "data",
    label: "B byte offset",
    at: [729, 235],
    when: "branch",
  },
  {
    id: "function",
    from: "ac-out",
    to: "alu-fn",
    via: [],
    stage: 2,
    kind: "control",
    label: "ALUControl",
    at: [950, 600],
    when: "always",
  },
  {
    id: "zero",
    from: "alu-zero",
    to: "and-zero",
    via: [
      [1030, 500],
      [1030, 370],
    ],
    stage: 3,
    kind: "control",
    label: "Zero",
    at: [984, 495],
    when: "branch",
  },
  {
    id: "result",
    from: "alu-out",
    to: "wb-one",
    via: [
      [1010, 530],
      [1010, 705],
      [1280, 705],
      [1280, 560],
    ],
    stage: 3,
    kind: "data",
    label: "ALU result",
    at: [1164, 693],
    when: "alu-write",
  },
  {
    id: "address",
    from: "alu-out",
    to: "mem-address",
    via: [
      [1010, 530],
      [1050, 530],
      [1050, 500],
    ],
    stage: 3,
    kind: "data",
    label: "Address",
    at: [1056, 487],
    when: "address",
  },
  {
    id: "read-data",
    from: "mem-read",
    to: "wb-zero",
    via: [],
    stage: 4,
    kind: "data",
    label: "read data",
    at: [1238, 495],
    when: "load",
  },
  {
    id: "write-data",
    from: "wb-out",
    to: "reg-write",
    via: [
      [1360, 530],
      [1360, 944],
      [390, 944],
      [390, 590],
    ],
    stage: 4,
    kind: "data",
    label: "write-back → rd",
    at: [993, 931],
    when: "write",
  },
  {
    id: "pcsrc",
    from: "and-out",
    to: "pm-sel",
    via: [[1320, 350]],
    stage: 3,
    kind: "control",
    label: "PCSrc",
    at: [1264, 345],
    when: "always",
  },
  {
    id: "sequential",
    from: "add4-out",
    to: "pm-zero",
    via: [],
    stage: 0,
    kind: "data",
    label: "PC + 4",
    at: [1040, 105],
    when: "sequential",
  },
  {
    id: "target",
    from: "ba-out",
    to: "pm-one",
    via: [
      [1234, 210],
      [1234, 160],
    ],
    stage: 3,
    kind: "data",
    label: "branch target",
    at: [1100, 205],
    when: "branch-taken",
  },
  {
    id: "next-pc",
    from: "pm-out",
    to: "pc-in",
    via: [
      [1372, 135],
      [1372, 35],
      [23, 35],
      [23, 530],
    ],
    stage: 4,
    kind: "data",
    label: "next PC",
    at: [745, 24],
    when: "always",
  },
];
export function port(id: string): Port {
  return PORTS.find((item) => item.id === id)!;
}
export function netLabel(net: Net, trace: Trace): string {
  if (net.id === "function")
    return `${trace.aluControl} · ${trace.aluOperation.toUpperCase()}`;
  if (net.id === "memread") return `MemRead (${trace.controls.memRead})`;
  if (net.id === "memwrite") return `MemWrite (${trace.controls.memWrite})`;
  if (net.id === "read-a") return `A · x${trace.instruction.rs1}`;
  if (net.id === "read-b")
    return trace.format === "I" ? "rs2 unused" : `x${trace.instruction.rs2}`;
  if (net.id === "store")
    return trace.format === "I"
      ? "store data unused"
      : `store data · x${trace.instruction.rs2}`;
  return net.label;
}
export function netUsed(net: Net, t: Trace): boolean {
  const c = t.controls;
  switch (net.when) {
    case "always":
      return true;
    case "rs2":
      return t.format !== "I" && t.instruction.operation !== "sw";
    case "rs2-field":
      return t.format !== "I";
    case "immediate":
      return c.aluSrc === 1;
    case "r":
      return t.format === "R";
    case "load":
      return c.memRead === 1;
    case "store":
      return c.memWrite === 1;
    case "write":
      return c.regWrite === 1;
    case "alu-write":
      return c.regWrite === 1 && c.memRead === 0;
    case "branch":
      return c.branch === 1;
    case "branch-taken":
      return t.branchTaken;
    case "sequential":
      return !t.branchTaken;
    case "address":
      return t.address !== null;
  }
}

export interface Scene {
  view: { width: number; height: number };
  narrow: boolean;
  blocks: Block[];
  art: BlockArt[];
  ports: Port[];
  routes: Array<Net & { points: Flat[]; d: string }>;
  board: SolidPaths;
  constant: { from: Flat; to: Flat; label: Flat };
  junctions: Flat[];
}

// Keep each component face square while closing the empty vertical routing bands.
function compactY(y: number): number {
  if (y <= 395) return y;
  if (y < 451) return 395 + ((y - 395) * 25) / 56;
  if (y <= 615) return y - 31;
  if (y < 730) return 584 + ((y - 615) * 37.5) / 115;
  if (y <= 850) return y - 108.5;
  return 741.5 + (y - 850) * 0.625;
}

export function createScene(frameWidth: number): Scene {
  const width = Math.max(280, frameWidth);
  const narrow = width < 900;
  const factor = Math.min(0.8, width / 1400);
  const view = { width, height: narrow ? 760 : compactY(1010) * factor };
  // Put extra frame width into empty routing columns, preserving symbol shapes
  // and the diagram's height rather than enlarging the complete SVG.
  const openColumns = [
    [118, 195],
    [594, 733],
    [777, 855],
    [975, 1077],
    [1233, 1298],
  ] as const;
  const openWidth = openColumns.reduce(
    (sum, [left, right]) => sum + right - left,
    0,
  );
  const extraWidth = width - 1400 * factor;
  const wideX = (x: number): number =>
    x * factor +
    (extraWidth *
      openColumns.reduce(
        (sum, [left, right]) => sum + Math.max(0, Math.min(x, right) - left),
        0,
      )) /
      openWidth;
  const places: Record<PartId, [number, number]> = {
    pc: [0, 0],
    plus4: [1, 0],
    "pc-mux": [2, 0],
    instruction: [0, 1],
    control: [1, 1],
    "branch-add": [2, 1],
    registers: [0, 2],
    immediate: [1, 2],
    "branch-and": [2, 2],
    "alu-src": [0, 3],
    alu: [1, 3],
    "alu-control": [2, 3],
    memory: [0, 4],
    writeback: [1, 4],
  };
  const square = Math.min(112, width / 3 - 30);
  const blocks = BASE_BLOCKS.map((block): Block => {
    if (!narrow)
      return {
        ...block,
        x: wideX(block.x),
        y: compactY(block.y) * factor,
        w: block.w * factor,
        h: block.h * factor,
      };
    const [column, row] = places[block.id];
    const w =
      block.shape === "mux"
        ? 34
        : block.shape === "alu"
          ? Math.min(96, width / 3 - 20)
          : block.shape === "and"
            ? Math.min(92, width / 3 - 20)
            : block.id === "pc"
              ? Math.min(70, square)
              : square;
    const h =
      block.shape === "mux"
        ? 96
        : block.shape === "alu"
          ? block.id === "alu"
            ? 108
            : 90
          : block.shape === "and"
            ? 68
            : w;
    return {
      ...block,
      x: (width * (column + 0.5)) / 3,
      y: 70 + row * 140,
      w,
      h,
    };
  });
  const art = blocks.map((block): BlockArt => {
    const { x, y, w, h, shape } = block;
    const ring: Flat[] =
      shape === "alu"
        ? [
            [x - w / 2, y - h / 2],
            [x + w / 2, y - h / 4],
            [x + w / 2, y + h / 4],
            [x - w / 2, y + h / 2],
            [x - w / 2, y + h / 9],
            [x - w / 2 + w / 7, y],
            [x - w / 2, y - h / 9],
          ]
        : shape === "mux"
          ? [
              [x - w / 2, y - h / 2],
              [x + w / 2, y - h / 3],
              [x + w / 2, y + h / 3],
              [x - w / 2, y + h / 2],
            ]
          : shape === "and"
            ? [
                [x - w / 2, y - h / 2],
                ...Array.from({ length: 25 }, (_, at): Flat => {
                  const angle = -Math.PI / 2 + (at * Math.PI) / 24;
                  return [
                    x + w / 2 - h / 2 + (h / 2) * Math.cos(angle),
                    y + (h / 2) * Math.sin(angle),
                  ];
                }),
                [x - w / 2, y + h / 2],
              ]
            : [
                [x - w / 2, y - h / 2],
                [x + w / 2, y - h / 2],
                [x + w / 2, y + h / 2],
                [x - w / 2, y + h / 2],
              ];
    return {
      block,
      ring,
      paths: extrude(
        ring.map((point) => planeAt(point, 5)),
        2,
        3,
        P,
        { convex: shape !== "alu" },
      ),
    };
  });
  const ports = BASE_PORTS.map((pin): Port => {
    if (!narrow)
      return { ...pin, at: [wideX(pin.at[0]), compactY(pin.at[1]) * factor] };
    const old = BASE_BLOCKS.find((block) => block.id === pin.part)!;
    const block = blocks.find((item) => item.id === pin.part)!;
    return {
      ...pin,
      at: [
        block.x + ((pin.at[0] - old.x) / old.w) * block.w,
        block.y + ((pin.at[1] - old.y) / old.h) * block.h,
      ],
    };
  });
  const edges = new Map<string, string>();
  const nodes = new Map<number, Set<string>>();
  const routes = BASE_NETS.map((net) => {
    const from = ports.find((pin) => pin.id === net.from)!;
    const to = ports.find((pin) => pin.id === net.to)!;
    const points = narrow
      ? routeGrid(
          from.at,
          to.at,
          blocks.find((block) => block.id === from.part)!,
          blocks.find((block) => block.id === to.part)!,
          blocks,
          view.width,
          view.height,
          net.from,
          edges,
          nodes,
        )
      : [
          from.at,
          ...net.via.map(([x, y]): Flat => [wideX(x), compactY(y) * factor]),
          to.at,
        ];
    const at: Flat =
      net.id === "store" && !narrow
        ? [wideX(1020), compactY(650) * factor - 8]
        : [wideX(net.at[0]), compactY(net.at[1]) * factor];
    return { ...net, via: points.slice(1, -1), at, points, d: pathOf(points) };
  });
  const board = extrude(
    [
      [2, 2],
      [view.width - 2, 2],
      [view.width - 2, view.height - 5],
      [2, view.height - 5],
    ].map((point) => planeAt(point as Flat, 0)),
    -2,
    2,
    P,
  );
  const constantPort = ports.find((pin) => pin.id === "add4-four")!.at;
  const constant = {
    from: [constantPort[0] - 22, constantPort[1]] as Flat,
    to: constantPort,
    label: [
      constantPort[0] - (narrow ? 12 : 36),
      constantPort[1] + (narrow ? -8 : 4),
    ] as Flat,
  };
  const junctions: Flat[] = [...new Set(routes.map((net) => net.from))].flatMap(
    (source): Flat[] => {
      const branches = routes.filter((net) => net.from === source);
      if (branches.length < 2) return [];
      const candidates = new Map<string, Flat>();
      for (const branch of branches)
        for (const point of branch.points)
          candidates.set(
            `${point[0].toFixed(6)}:${point[1].toFixed(6)}`,
            point,
          );
      return [...candidates.values()].filter(([x, y]) => {
        const directions = new Set<string>();
        for (const branch of branches)
          for (let at = 1; at < branch.points.length; at++) {
            const a = branch.points[at - 1];
            const b = branch.points[at];
            if (
              Math.abs(a[1] - y) < 1e-9 &&
              Math.abs(b[1] - y) < 1e-9 &&
              x >= Math.min(a[0], b[0]) - 1e-9 &&
              x <= Math.max(a[0], b[0]) + 1e-9
            ) {
              if (Math.min(a[0], b[0]) < x - 1e-9) directions.add("left");
              if (Math.max(a[0], b[0]) > x + 1e-9) directions.add("right");
            }
            if (
              Math.abs(a[0] - x) < 1e-9 &&
              Math.abs(b[0] - x) < 1e-9 &&
              y >= Math.min(a[1], b[1]) - 1e-9 &&
              y <= Math.max(a[1], b[1]) + 1e-9
            ) {
              if (Math.min(a[1], b[1]) < y - 1e-9) directions.add("up");
              if (Math.max(a[1], b[1]) > y + 1e-9) directions.add("down");
            }
          }
        return directions.size > 2;
      });
    },
  );
  return {
    view,
    narrow,
    blocks,
    art,
    ports,
    routes,
    board,
    constant,
    junctions,
  };
}
const DEFAULT = createScene(1120);
export const VIEW = DEFAULT.view;
export const BLOCKS = DEFAULT.blocks;
export const ART = DEFAULT.art;
export const PORTS = DEFAULT.ports;
export const NETS = DEFAULT.routes;
export const ROUTES = DEFAULT.routes;
export const BOARD = DEFAULT.board;
