import type { Flat, Plane, Point3, Projection, SolidPaths } from "./iso-kit.ts";

export interface Frame { o: Point3; a: Point3; u: Point3; v: Point3 }
export type Meridian = [number, number] | [number, number, number];
export interface LatheOptions {
  steps?: number;
  fill?: "auto" | "surface" | "hull" | "facets";
  hole?: [number, number] | null;
  bevel?: number;
  rims?: "all" | "none" | "first" | "last" | "ends";
  smooth?: boolean | "auto";
}
export function frameAlong(origin: Point3, axis: Point3): Frame;
export function frameOf(origin: Point3, axis: Point3, u: Point3, v: Point3): Frame;
export function pointOf(frame: Frame, along: number, radius: number, angle: number): Point3;
export function add3(a: Point3, b: Point3): Point3;
export function sub3(a: Point3, b: Point3): Point3;
export function mul3(a: Point3, scale: number): Point3;
export function unit3(a: Point3): Point3;
export function len3(a: Point3): number;
export function lerp3(a: Point3, b: Point3, amount: number): Point3;
export function dot3(a: Point3, b: Point3): number;
export function cross3(a: Point3, b: Point3): Point3;
export function toneOf(normal: Point3, projection: Projection): number;
export function viewOf(projection: Projection): Point3;
export function lightOf(projection: Projection): Point3;
export function hullOf(points: Flat[]): Flat[];
export function lathe(meridian: Meridian[], frame: Frame, projection: Projection, options?: LatheOptions): SolidPaths;
export function disc(from: number, to: number, radius: number, frame: Frame, projection: Projection, options?: LatheOptions): SolidPaths;
export function ringBand(from: number, to: number, innerRadius: number, outerRadius: number, frame: Frame, projection: Projection, options?: LatheOptions): SolidPaths;
export function prismOf(frame: Frame, polygon: Plane[], from: number, to: number, projection: Projection): SolidPaths;
export function sphereOf(center: Point3, radius: number, projection: Projection, options?: { steps?: number }): SolidPaths;
export function circleOf(frame: Frame, along: number, radius: number, projection: Projection, steps?: number): string;
export function spokesOf(frame: Frame, along: number, innerRadius: number, outerRadius: number, count: number, projection: Projection, options?: { phase?: number; sweep?: number }): string;
export function fillet(points: Point3[], radius: number, perArc?: number, options?: { P?: Projection; tube?: number; margin?: number }): Point3[];
