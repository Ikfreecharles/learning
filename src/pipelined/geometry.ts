import { blockDepth } from "../datapathArt.ts";

type Point = readonly [number, number];

export const fetchRoutes = {
  pcOutput: [
    [106, 425],
    [119, 425],
  ],
  fetchAddress: [
    [119, 425],
    [155, 425],
  ],
  pcToAdder: [
    [119, 425],
    [119, 226],
    [156, 226],
  ],
  capturePC: [
    [119, 337],
    [293, 337],
  ],
  increment: [
    [188, 247],
    [242, 247],
  ],
  sequentialInput: [
    [242, 247],
    [242, 177],
    [-1, 177],
    [-1, 407],
    [14, 407],
  ],
  captureIncrement: [
    [242, 247],
    [263, 247],
    [263, 438],
    [293, 438],
  ],
} as const satisfies Record<string, readonly Point[]>;

export const fetchJunctions = [
  [119, 425],
  [119, 337],
  [242, 247],
] as const;

export function wirePath(points: readonly Point[]) {
  return points
    .map(([x, y], index) => (index === 0 ? "M" : "L") + x + " " + y)
    .join("");
}

export const resultRoutes = {
  hazard: [
    [1114, 683],
    [1181, 683],
    [1181, 41],
    [460, 41],
    [460, 85],
  ],
  olderDestination: [
    [1424, 683],
    [1450, 683],
    [1450, 796],
    [991, 796],
  ],
  olderEnable: [
    [1424, 310],
    [1473, 310],
    [1473, 808],
    [991, 808],
  ],
  forward: [
    [1114, 447],
    [1146, 447],
    [1146, 739],
    [789, 739],
  ],
  address: [
    [1114, 447],
    [1200, 447],
  ],
  bypass: [
    [1114, 447],
    [1146, 447],
    [1146, 559],
    [1360, 559],
    [1360, 470],
    [1390, 470],
  ],
  destination: [
    [1114, 683],
    [1390, 683],
  ],
  writeEnable: [
    [1424, 310],
    [1473, 310],
    [1473, 832],
    [494, 832],
    [494, 558 + blockDepth],
  ],
  writeBus: [
    [1534, 443],
    [1566, 443],
    [1566, 872],
    [813, 872],
  ],
  writeData: [
    [813, 872],
    [454, 872],
    [454, 558 + blockDepth],
  ],
  writeRegister: [
    [1424, 683],
    [1450, 683],
    [1450, 852],
    [474, 852],
    [474, 558 + blockDepth],
  ],
} as const satisfies Record<string, readonly Point[]>;

export const resultJunctions = [
  [1146, 447],
  [1146, 559],
  [1181, 683],
  [1450, 796],
  [1473, 808],
] as const;

// All three paths leave ID/EX on the same memory-control bus.
const memoryOutput = [680, 255] as const;
export const memoryControlJunctions = [
  [738, 255],
  [795, 255],
] as const;
const [loadTap, exceptionTap] = memoryControlJunctions;

export const executionControlRoutes = {
  memory: [memoryOutput, loadTap, exceptionTap, [948, 255]],
  pendingLoad: [memoryOutput, loadTap, [738, 62], [493, 62], [493, 85]],
  accessType: [
    memoryOutput,
    loadTap,
    exceptionTap,
    [795, 155],
    [894, 155],
    [894, 142 + blockDepth],
  ],
  operation: [
    [680, 287],
    [710, 287],
    [710, 634],
    [929, 634],
  ],
  functionFields: [
    [680, 578],
    [742, 578],
    [742, 655],
    [939, 655],
  ],
  sourceTags: [
    [680, 610],
    [726, 610],
    [726, 781],
    [851, 781],
  ],
} as const satisfies Record<string, readonly Point[]>;

export const decodeRoutes = {
  hazardSources: [
    [327, 683],
    [343, 683],
    [343, 112],
    [383, 112],
  ],
  opcode: [
    [327, 683],
    [343, 683],
    [343, 245],
    [389, 245],
  ],
  readOne: [
    [327, 683],
    [343, 683],
    [343, 445],
    [405, 445],
  ],
  readTwo: [
    [327, 683],
    [343, 683],
    [343, 469],
    [405, 469],
  ],
  immediate: [
    [327, 683],
    [343, 683],
    [343, 641],
    [379, 641],
  ],
  destination: [
    [327, 683],
    [646, 683],
  ],
} as const satisfies Record<string, readonly Point[]>;

export const decodeJunctions = [
  [343, 245],
  [343, 445],
  [343, 469],
  [343, 641],
  [343, 683],
] as const;

export const operandRoutes = {
  r1: [
    [513, 415],
    [534, 415],
  ],
  captureR1: [
    [534, 415],
    [646, 415],
  ],
  compareR1: [
    [534, 415],
    [534, 443],
    [550.8, 443],
  ],
  r2: [
    [513, 492],
    [532, 492],
  ],
  captureR2: [
    [532, 492],
    [646, 492],
  ],
  compareR2: [
    [532, 492],
    [532, 455],
    [550.8, 455],
  ],
} as const satisfies Record<string, readonly Point[]>;

// EX/MEM and MEM/WB taps into MUX B, then its store-data output tap.
export const muxBJunctions = [
  [789, 530],
  [813, 558],
  [872, 530],
] as const;
