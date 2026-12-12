import {
  extrude,
  iso,
  type Flat,
  type Plane,
  type Projection,
} from "../kit/iso-kit.ts";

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

const height = 3;
export const blockDepth = -iso([0, 0, height], P)[1];

// Project the top face onto the existing diagram coordinates so ports stay aligned.
export function extrudeBlock(ring: Flat[], convex = true) {
  return extrude(
    ring.map((point) => planeAt(point, 2 + height)),
    2,
    height,
    P,
    { convex },
  );
}
