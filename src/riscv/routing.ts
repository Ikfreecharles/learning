import type { Flat } from "../../kit/iso-kit.ts";

export interface RouteBox {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Candidate {
  key: number;
  cost: number;
  estimate: number;
}

// The narrow layout needs routes around the actual component bounds. Reuse a
// small Manhattan grid for its nets; unlike nets cannot share wire edges.
export function routeGrid(
  from: Flat,
  to: Flat,
  fromBox: RouteBox,
  toBox: RouteBox,
  boxes: RouteBox[],
  width: number,
  height: number,
  group: string,
  edges: Map<string, string>,
  nodes: Map<number, Set<string>>,
): Flat[] {
  const step = 2;
  const columns = Math.floor(width / step) + 1;
  const rows = Math.floor(height / step) + 1;
  const blocked = new Uint8Array(columns * rows);
  for (const box of boxes) {
    for (
      let y = Math.max(0, Math.floor((box.y - box.h / 2 - 4) / step));
      y <= Math.min(rows - 1, Math.ceil((box.y + box.h / 2 + 4) / step));
      y++
    ) {
      for (
        let x = Math.max(0, Math.floor((box.x - box.w / 2 - 4) / step));
        x <= Math.min(columns - 1, Math.ceil((box.x + box.w / 2 + 4) / step));
        x++
      )
        blocked[y * columns + x] = 1;
    }
  }
  const ends: Flat[][] = [];
  for (const [pin, box] of [
    [from, fromBox],
    [to, toBox],
  ] as const) {
    const distances = [
      Math.abs(pin[0] - (box.x - box.w / 2)),
      Math.abs(pin[0] - (box.x + box.w / 2)),
      Math.abs(pin[1] - (box.y - box.h / 2)),
      Math.abs(pin[1] - (box.y + box.h / 2)),
    ];
    const side = distances.indexOf(Math.min(...distances));
    const x =
      side === 0
        ? Math.floor((box.x - box.w / 2 - 6) / step) * step
        : side === 1
          ? Math.ceil((box.x + box.w / 2 + 6) / step) * step
          : Math.round(pin[0] / step) * step;
    const y =
      side === 2
        ? Math.floor((box.y - box.h / 2 - 6) / step) * step
        : side === 3
          ? Math.ceil((box.y + box.h / 2 + 6) / step) * step
          : Math.round(pin[1] / step) * step;
    const grid: Flat = [
      Math.max(0, Math.min(columns - 1, x / step)) * step,
      Math.max(0, Math.min(rows - 1, y / step)) * step,
    ];
    ends.push([pin, side < 2 ? [grid[0], pin[1]] : [pin[0], grid[1]], grid]);
  }
  const start = (ends[0][2][1] / step) * columns + ends[0][2][0] / step;
  const goal = (ends[1][2][1] / step) * columns + ends[1][2][0] / step;
  blocked[start] = 0;
  blocked[goal] = 0;
  const costs = new Float64Array(blocked.length).fill(Infinity);
  const previous = new Int32Array(blocked.length).fill(-1);
  const heap: Candidate[] = [];
  const goalX = goal % columns;
  const goalY = Math.floor(goal / columns);
  const push = (item: Candidate) => {
    let index = heap.length;
    heap.push(item);
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (heap[parent].estimate <= item.estimate) break;
      heap[index] = heap[parent];
      index = parent;
    }
    heap[index] = item;
  };
  costs[start] = 0;
  push({ key: start, cost: 0, estimate: 0 });
  while (heap.length > 0) {
    const current = heap[0];
    const tail = heap.pop()!;
    if (heap.length > 0) {
      let index = 0;
      while (index * 2 + 1 < heap.length) {
        const left = index * 2 + 1;
        const right = left + 1;
        const child =
          right < heap.length && heap[right].estimate < heap[left].estimate
            ? right
            : left;
        if (heap[child].estimate >= tail.estimate) break;
        heap[index] = heap[child];
        index = child;
      }
      heap[index] = tail;
    }
    if (current.cost !== costs[current.key]) continue;
    if (current.key === goal) break;
    const x = current.key % columns;
    const y = Math.floor(current.key / columns);
    for (const [dx, dy] of [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || nx >= columns || ny < 0 || ny >= rows) continue;
      const key = ny * columns + nx;
      if (blocked[key]) continue;
      const edgeKey = `${Math.min(current.key, key)}:${Math.max(current.key, key)}`;
      const occupied = edges.get(edgeKey);
      if (occupied && occupied !== group) continue;
      const cross = nodes.get(key);
      const turn =
        previous[current.key] !== -1 &&
        current.key - previous[current.key] !== key - current.key
          ? 0.35
          : 0;
      const cost =
        current.cost + 1 + turn + (cross && !cross.has(group) ? 8 : 0);
      if (cost >= costs[key]) continue;
      costs[key] = cost;
      previous[key] = current.key;
      push({
        key,
        cost,
        estimate: cost + Math.abs(goalX - nx) + Math.abs(goalY - ny),
      });
    }
  }
  if (!Number.isFinite(costs[goal]))
    throw new Error(
      `No free schematic route from ${from} to ${to} in the ${width}px frame (${group}).`,
    );
  const grid: number[] = [];
  for (let key = goal; key !== -1; key = previous[key]) {
    grid.push(key);
    if (key === start) break;
  }
  grid.reverse();
  for (let at = 0; at < grid.length; at++) {
    const key = grid[at];
    if (!nodes.has(key)) nodes.set(key, new Set());
    nodes.get(key)!.add(group);
    if (at > 0)
      edges.set(
        `${Math.min(grid[at - 1], key)}:${Math.max(grid[at - 1], key)}`,
        group,
      );
  }
  const points: Flat[] = [
    ...ends[0],
    ...grid.map(
      (key): Flat => [(key % columns) * step, Math.floor(key / columns) * step],
    ),
    ...ends[1].toReversed(),
  ];
  const clean: Flat[] = [];
  for (const point of points) {
    if (
      clean.length &&
      clean[clean.length - 1][0] === point[0] &&
      clean[clean.length - 1][1] === point[1]
    )
      continue;
    while (clean.length > 1) {
      const a = clean[clean.length - 2];
      const b = clean[clean.length - 1];
      if (
        (a[0] === b[0] && b[0] === point[0]) ||
        (a[1] === b[1] && b[1] === point[1])
      )
        clean.pop();
      else break;
    }
    clean.push(point);
  }
  return clean;
}
