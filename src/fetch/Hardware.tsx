import { circleRing, roundedPlan } from "../../kit/iso-kit";
import { Solid } from "../../kit/react/draw";
import { extrudeBlock } from "../datapathArt";

function box(w: number, h: number, r = 0) {
  return extrudeBlock(roundedPlan({ x: 0, y: 0, w, d: h, r }, 12));
}

// Each outline is fixed. The fetch steps only change which faces are highlighted.
const bodies = {
  pc: box(126, 72),
  tlb: box(254, 133),
  tlbComparator: extrudeBlock(circleRing(0, 0, 12)),
  walker: box(152, 148, 26),
  memory: box(208, 709),
  cache: box(312, 288),
  // Leave room for the lower edge between the 20-unit L2 rows.
  tagComparator: extrudeBlock(circleRing(0, 0, 7.8)),
  encoder: box(134, 24),
  wayMux: extrudeBlock([
    [0, 25],
    [18, 0],
    [18, 182],
    [0, 157],
  ]),
  wordMux: extrudeBlock([
    [0, 30],
    [62, 0],
    [62, 296],
    [0, 266],
  ]),
  instructionRegister: box(157, 100),
};

export function Hardware({
  unit,
  x = 0,
  y = 0,
}: {
  unit: keyof typeof bodies;
  x?: number;
  y?: number;
}) {
  return (
    <g className="chip" transform={`translate(${x} ${y})`}>
      <Solid paths={bodies[unit]} tone="mid" crease="lo" />
    </g>
  );
}
