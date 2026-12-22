import type { LineTone, Point3, Projection } from "./iso-kit.ts";

export interface TubePiece {
  body: string;
  shine: string;
  shade: string;
  edges: string;
  mid: Point3;
  points: Point3[];
  radii: number[];
  wide: boolean;
  from: number;
  to: number;
  ends: [boolean, boolean];
  rings: { d: string; alpha: number }[];
  ringTone: LineTone;
}
export function tubePieces(points: Point3[], radius: number, projection: Projection, options?: {
  maxLength?: number;
  spacing?: number;
  closed?: boolean;
  caps?: boolean | [boolean, boolean];
  stripes?: boolean | "auto";
}): TubePiece[];
