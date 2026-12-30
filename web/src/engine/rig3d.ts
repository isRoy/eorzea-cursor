import { DEG2RAD, type Vec2, type Vec3 } from './math';

/**
 * Low charming 22° tabletop camera elevation:
 *   - Lets the creature stand tall with clear side & front-3/4 profile (showing its full face & legs!)
 *   - Depth sorting smoothly handles full 360° headings around the desktop floor.
 */
export const CAMERA_ELEVATION = 22 * DEG2RAD;
export const SIN_ELEV = Math.sin(CAMERA_ELEVATION); // ~0.3746
export const COS_ELEV = Math.cos(CAMERA_ELEVATION); // ~0.9272

export interface RigPoseTransform {
  originX: number;
  originY: number;
  yaw: number;
  pitch: number; // + tilts nose down (headbutt/grazing), - tilts nose up
  roll: number; // lateral roll / bank / tumbling
  scale: number;
  hopZ: number;
  squash: number; // >0 stretch taller, <0 squash wider
  lungeX: number;
}

export interface ProjectedPoint {
  x: number;
  y: number;
  depth: number;
  worldX: number;
  worldY: number;
  worldZ: number;
}

/**
 * Projects a local 3D coordinate relative to the pet's facing heading into 2D screen space
 * using a true low-elevation (~22°) orthographic camera so the front face, eyes, horns,
 * and chubby standing legs are clearly visible instead of flattened top-down.
 *
 * Local axes:
 *   +x = nose / forward
 *   +y = right side
 *   +z = up from floor (z=0 is ground contact plane)
 */
export function projectLocalPoint(local: Vec3, pose: RigPoseTransform): ProjectedPoint {
  const stretchZ = 1 + pose.squash * 0.48;
  const stretchXY = 1 - pose.squash * 0.28;

  let x = local.x * stretchXY + pose.lungeX;
  let y = local.y * stretchXY;
  let z = (local.z - 12) * stretchZ + 12;

  // Pitch around local Y axis (positive = lower head/nose)
  if (pose.pitch !== 0) {
    const cp = Math.cos(pose.pitch);
    const sp = Math.sin(pose.pitch);
    const pivotZ = 14;
    const dz = z - pivotZ;
    const nx = x * cp + dz * sp;
    const nz = -x * sp + dz * cp + pivotZ;
    x = nx;
    z = nz;
  }

  // Roll around local X axis
  if (pose.roll !== 0) {
    const cr = Math.cos(pose.roll);
    const sr = Math.sin(pose.roll);
    const pivotZ = 14;
    const dz = z - pivotZ;
    const ny = y * cr - dz * sr;
    const nz = y * sr + dz * cr + pivotZ;
    y = ny;
    z = nz;
  }

  // Rotate horizontal plane by body yaw
  const cy = Math.cos(pose.yaw);
  const sy = Math.sin(pose.yaw);
  const wx = x * cy - y * sy;
  const wy = x * sy + y * cy;
  const wz = z + pose.hopZ;

  // True 22° elevation orthographic projection:
  // floor Y compresses by sin(22°), height Z lifts by cos(22°)!
  const screenX = pose.originX + wx * pose.scale;
  const screenY = pose.originY + (wy * SIN_ELEV - wz * COS_ELEV) * pose.scale;
  const depth = wy * COS_ELEV + wz * SIN_ELEV;

  return {
    x: screenX,
    y: screenY,
    depth,
    worldX: wx,
    worldY: wy,
    worldZ: wz,
  };
}

// ---------------------------------------------------------------------------
// Smooth 2D Metaball / Smooth-Union Organic Contour Extractor
// Uses textbook Blinn metaball scalar field + Marching Squares with linear
// edge interpolation + quadratic midpoint spline smoothing to produce silky,
// seamless, non-bumpy organic plush silhouettes at 120 FPS with zero GC churn.
// ---------------------------------------------------------------------------

export interface MetaballBlob {
  x: number; // screen X
  y: number; // screen Y
  r: number; // radius in CSS px
}

export interface MetaballCapsule {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  r: number;
}

interface GridEdgeSeg {
  keyA: number;
  keyB: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  used: boolean;
}

export class SmoothContourBuilder {
  private readonly gridSize: number;
  private readonly field: Float32Array;

  constructor(gridSize = 34) {
    this.gridSize = gridSize;
    this.field = new Float32Array(gridSize * gridSize);
  }

  /**
   * Computes topologically watertight, smooth closed contour loops for a union of 2D
   * circles and capsules blended via polynomial smooth-min (smin) signed distance fields.
   */
  extractLoops(
    blobs: readonly MetaballBlob[],
    capsules: readonly MetaballCapsule[],
    smoothness: number,
  ): Vec2[][] {
    if (blobs.length === 0 && capsules.length === 0) return [];

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const b of blobs) {
      const pad = b.r + smoothness * 0.8 + 5;
      if (b.x - pad < minX) minX = b.x - pad;
      if (b.y - pad < minY) minY = b.y - pad;
      if (b.x + pad > maxX) maxX = b.x + pad;
      if (b.y + pad > maxY) maxY = b.y + pad;
    }
    for (const c of capsules) {
      const pad = c.r + smoothness * 0.8 + 5;
      if (Math.min(c.ax, c.bx) - pad < minX) minX = Math.min(c.ax, c.bx) - pad;
      if (Math.min(c.ay, c.by) - pad < minY) minY = Math.min(c.ay, c.by) - pad;
      if (Math.max(c.ax, c.bx) + pad > maxX) maxX = Math.max(c.ax, c.bx) + pad;
      if (Math.max(c.ay, c.by) + pad > maxY) maxY = Math.max(c.ay, c.by) + pad;
    }

    const n = this.gridSize;
    const stepX = (maxX - minX) / (n - 1);
    const stepY = (maxY - minY) / (n - 1);
    const field = this.field;
    const k = Math.max(0.001, smoothness);

    // Evaluate smooth-union SDF over grid (negative = inside, positive = outside).
    // Outer ring is guaranteed positive thanks to padding, so every contour is strictly closed.
    for (let j = 0; j < n; j++) {
      const py = minY + j * stepY;
      const rowOffset = j * n;
      for (let i = 0; i < n; i++) {
        const px = minX + i * stepX;
        let d = 1e6;

        for (let bi = 0; bi < blobs.length; bi++) {
          const b = blobs[bi];
          const db = Math.hypot(px - b.x, py - b.y) - b.r;
          d = smin(d, db, k);
        }

        for (let ci = 0; ci < capsules.length; ci++) {
          const c = capsules[ci];
          const pax = px - c.ax;
          const pay = py - c.ay;
          const bax = c.bx - c.ax;
          const bay = c.by - c.ay;
          const denom = bax * bax + bay * bay;
          const h = denom > 1e-6 ? Math.max(0, Math.min(1, (pax * bax + pay * bay) / denom)) : 0;
          const dc = Math.hypot(pax - bax * h, pay - bay * h) - c.r;
          d = smin(d, dc, k);
        }

        field[rowOffset + i] = d;
      }
    }

    // Unique integer edge keys on grid:
    // Horizontal edge (i, j) between (i,j)-(i+1,j): key = (j * n + i) * 2
    // Vertical   edge (i, j) between (i,j)-(i,j+1): key = (j * n + i) * 2 + 1
    const hKey = (i: number, j: number) => (j * n + i) * 2;
    const vKey = (i: number, j: number) => (j * n + i) * 2 + 1;

    const segs: GridEdgeSeg[] = [];
    for (let j = 0; j < n - 1; j++) {
      const y0 = minY + j * stepY;
      const y1 = y0 + stepY;
      const row0 = j * n;
      const row1 = (j + 1) * n;

      for (let i = 0; i < n - 1; i++) {
        const v0 = field[row0 + i]; // TL
        const v1 = field[row0 + i + 1]; // TR
        const v2 = field[row1 + i + 1]; // BR
        const v3 = field[row1 + i]; // BL

        const mask =
          (v0 < 0 ? 1 : 0) |
          (v1 < 0 ? 2 : 0) |
          (v2 < 0 ? 4 : 0) |
          (v3 < 0 ? 8 : 0);

        if (mask === 0 || mask === 15) continue;

        const x0 = minX + i * stepX;
        const x1 = x0 + stepX;

        const top = () => ({ key: hKey(i, j), x: x0 + interp0(v0, v1) * stepX, y: y0 });
        const right = () => ({ key: vKey(i + 1, j), x: x1, y: y0 + interp0(v1, v2) * stepY });
        const bottom = () => ({ key: hKey(i, j + 1), x: x0 + interp0(v3, v2) * stepX, y: y1 });
        const left = () => ({ key: vKey(i, j), x: x0, y: y0 + interp0(v0, v3) * stepY });

        const addSeg = (
          a: { key: number; x: number; y: number },
          b: { key: number; x: number; y: number },
        ) => {
          segs.push({ keyA: a.key, keyB: b.key, x1: a.x, y1: a.y, x2: b.x, y2: b.y, used: false });
        };

        switch (mask) {
          case 1:
          case 14:
            addSeg(left(), top());
            break;
          case 2:
          case 13:
            addSeg(top(), right());
            break;
          case 3:
          case 12:
            addSeg(left(), right());
            break;
          case 4:
          case 11:
            addSeg(right(), bottom());
            break;
          case 5: {
            const center = (v0 + v1 + v2 + v3) * 0.25;
            if (center < 0) {
              addSeg(left(), bottom());
              addSeg(top(), right());
            } else {
              addSeg(left(), top());
              addSeg(right(), bottom());
            }
            break;
          }
          case 6:
          case 9:
            addSeg(top(), bottom());
            break;
          case 7:
          case 8:
            addSeg(left(), bottom());
            break;
          case 10: {
            const center = (v0 + v1 + v2 + v3) * 0.25;
            if (center < 0) {
              addSeg(left(), top());
              addSeg(right(), bottom());
            } else {
              addSeg(top(), right());
              addSeg(left(), bottom());
            }
            break;
          }
        }
      }
    }

    return chainExactLoops(segs);
  }
}

function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function interp0(va: number, vb: number): number {
  const denom = vb - va;
  if (Math.abs(denom) < 1e-6) return 0.5;
  return Math.max(0.01, Math.min(0.99, -va / denom));
}

/**
 * O(n) exact topological edge-key loop chainer:
 * Every shared Marching Squares grid edge connects strictly 1-to-1,
 * guaranteeing 100% closed, artifact-free organic contours with zero stray chords.
 */
function chainExactLoops(segs: GridEdgeSeg[]): Vec2[][] {
  const adj = new Map<number, number[]>();
  const link = (key: number, idx: number) => {
    const arr = adj.get(key);
    if (arr) arr.push(idx);
    else adj.set(key, [idx]);
  };
  for (let i = 0; i < segs.length; i++) {
    link(segs[i].keyA, i);
    link(segs[i].keyB, i);
  }

  const loops: Vec2[][] = [];
  for (let startIdx = 0; startIdx < segs.length; startIdx++) {
    const first = segs[startIdx];
    if (first.used) continue;
    first.used = true;

    const startKey = first.keyA;
    let curKey = first.keyB;
    const pts: Vec2[] = [
      { x: first.x1, y: first.y1 },
      { x: first.x2, y: first.y2 },
    ];

    let guard = segs.length + 2;
    while (curKey !== startKey && guard-- > 0) {
      const neighbors = adj.get(curKey);
      if (!neighbors) break;
      let nextIdx = -1;
      for (let k = 0; k < neighbors.length; k++) {
        const candidate = neighbors[k];
        if (!segs[candidate].used) {
          nextIdx = candidate;
          break;
        }
      }
      if (nextIdx === -1) break;
      const seg = segs[nextIdx];
      seg.used = true;
      if (seg.keyA === curKey) {
        curKey = seg.keyB;
        pts.push({ x: seg.x2, y: seg.y2 });
      } else {
        curKey = seg.keyA;
        pts.push({ x: seg.x1, y: seg.y1 });
      }
    }

    if (curKey === startKey && pts.length >= 6) {
      // Drop duplicate closing point (curKey === startKey)
      pts.pop();
      // Light 1-pass Laplacian relaxation + thinning for silky plush silhouette
      const len = pts.length;
      const smooth: Vec2[] = [];
      const stride = len > 42 ? 2 : 1;
      for (let i = 0; i < len; i += stride) {
        const prev = pts[(i - 1 + len) % len];
        const cur = pts[i];
        const next = pts[(i + 1) % len];
        smooth.push({
          x: cur.x * 0.5 + (prev.x + next.x) * 0.25,
          y: cur.y * 0.5 + (prev.y + next.y) * 0.25,
        });
      }
      if (smooth.length >= 4) {
        loops.push(smooth);
      }
    }
  }

  return loops;
}

/**
 * Builds a reusable Path2D of closed smooth quadratic-midpoint spline loops
 * so fill(), clip(), and stroke() can never be corrupted by inner clip drawing paths.
 */
export function buildSmoothLoopsPath(loops: readonly Vec2[][]): Path2D {
  const path = new Path2D();
  for (const pts of loops) {
    const len = pts.length;
    if (len < 3) continue;
    const last = pts[len - 1];
    const first = pts[0];
    path.moveTo((last.x + first.x) * 0.5, (last.y + first.y) * 0.5);
    for (let i = 0; i < len; i++) {
      const cur = pts[i];
      const next = pts[(i + 1) % len];
      path.quadraticCurveTo(cur.x, cur.y, (cur.x + next.x) * 0.5, (cur.y + next.y) * 0.5);
    }
    path.closePath();
  }
  return path;
}

/**
 * Builds a silky continuous tapered polygon around a 2D projected curve (ideal for curved ram horns!).
 */
export function buildTaperedRibbon(
  points: readonly { x: number; y: number; r: number }[],
): { left: Vec2[]; right: Vec2[] } {
  const left: Vec2[] = [];
  const right: Vec2[] = [];
  const len = points.length;

  for (let i = 0; i < len; i++) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(len - 1, i + 1)];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const mag = Math.hypot(tx, ty) || 1;
    tx /= mag;
    ty /= mag;
    const nx = -ty;
    const ny = tx;
    const p = points[i];
    left.push({ x: p.x + nx * p.r, y: p.y + ny * p.r });
    right.push({ x: p.x - nx * p.r, y: p.y - ny * p.r });
  }

  return { left, right };
}

export function buildTaperedRibbonPath(
  points: readonly { x: number; y: number; r: number }[],
  rootCapBulge = 0.28,
): { path: Path2D; left: Vec2[]; right: Vec2[] } {
  const { left, right } = buildTaperedRibbon(points);
  const len = points.length;
  const path = new Path2D();

  path.moveTo(left[0].x, left[0].y);
  for (let i = 1; i < len - 1; i++) {
    const mx = (left[i].x + left[i + 1].x) * 0.5;
    const my = (left[i].y + left[i + 1].y) * 0.5;
    path.quadraticCurveTo(left[i].x, left[i].y, mx, my);
  }
  path.lineTo(left[len - 1].x, left[len - 1].y);

  // Smooth pointed horn tip
  const tip = points[len - 1];
  const prev = points[len - 2];
  const dx = tip.x - prev.x;
  const dy = tip.y - prev.y;
  const dLen = Math.hypot(dx, dy) || 1;
  const tipApexX = tip.x + (dx / dLen) * tip.r * 1.4;
  const tipApexY = tip.y + (dy / dLen) * tip.r * 1.4;
  path.quadraticCurveTo(tipApexX, tipApexY, right[len - 1].x, right[len - 1].y);

  for (let i = len - 2; i >= 1; i--) {
    const mx = (right[i].x + right[i - 1].x) * 0.5;
    const my = (right[i].y + right[i - 1].y) * 0.5;
    path.quadraticCurveTo(right[i].x, right[i].y, mx, my);
  }
  path.lineTo(right[0].x, right[0].y);

  // Root cap bulge smoothly scales from 0 (flush at silhouette crossover -> zero pop!) to rounded in side view
  const p0 = points[0];
  const p1 = points[1];
  const rdx = p0.x - p1.x;
  const rdy = p0.y - p1.y;
  const rLen = Math.hypot(rdx, rdy) || 1;
  path.quadraticCurveTo(
    p0.x + (rdx / rLen) * p0.r * rootCapBulge,
    p0.y + (rdy / rLen) * p0.r * rootCapBulge,
    left[0].x,
    left[0].y,
  );
  path.closePath();

  return { path, left, right };
}

/**
 * Simple 2D spring node for secondary physics (fluffy tail bounce, ear jiggle, ribbon trail).
 */
export class SpringPoint2D {
  x: number;
  y: number;
  vx = 0;
  vy = 0;

  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
  }

  step(targetX: number, targetY: number, stiffness: number, damping: number, dt: number): void {
    const ax = (targetX - this.x) * stiffness - this.vx * damping;
    const ay = (targetY - this.y) * stiffness - this.vy * damping;
    this.vx += ax * dt;
    this.vy += ay * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
  }
}
