// SPDX-License-Identifier: AGPL-3.0-or-later — see ADDITIONAL-TERMS
// Shared data model. 2D coordinates are in model units (mm), x to the right, y UP.
// The SVG renderer flips y; nothing else should.

export type Vec2 = [number, number]
/** Unit shown on the drawing; geometry is always stored in mm. */
export type Unit = 'mm' | 'in'
export type Vec3 = [number, number, number]

/** Camera looks along `dir` (from the eye toward the part); `up` is screen-up. */
export interface ViewSpec {
  dir: Vec3
  up: Vec3
}

/** Circle or arc found on the visible edges, in projected 2D coords. */
export interface Circle2 {
  c: Vec2
  r: number
  /** true = full circle, false = arc */
  full: boolean
}

export interface Bounds2 {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export interface Projection {
  /** Visible edges as polylines (a closed loop repeats its first point at the end). */
  visible: Vec2[][]
  /** Hidden edges (drawn dashed), same format. Never overlaps visible ones. */
  hidden: Vec2[][]
  circles: Circle2[]
  bounds: Bounds2
}

export type Dimension =
  | {
      id: string
      kind: 'linear'
      a: Vec2
      b: Vec2
      /** 'x' = horizontal distance, 'y' = vertical distance, 'aligned' = true distance a→b */
      axis: 'x' | 'y' | 'aligned'
      /** axis 'x': y of the dimension line. axis 'y': x of the line. 'aligned': signed offset along the left normal of a→b. */
      offset: number
      label?: string
    }
  | {
      id: string
      kind: 'diameter' | 'radius'
      c: Vec2
      r: number
      /** direction of the leader, radians, CCW from +x */
      angle: number
      /** identical circles covered by this dimension (shown as "2× Ø8") */
      count?: number
      label?: string
    }
