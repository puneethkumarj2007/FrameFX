/**
 * Quadrilateral geometry and perspective homography utilities for FrameFX.
 * Zero-allocation helpers write directly into preallocated output buffers.
 */

export function dist2D(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * Signed 2D cross product (b - a) x (c - a) in screen coords (y-down).
 */
function cross2D(a, b, c) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

/**
 * Orders 4 arbitrary 2D points into a consistent clockwise quadrilateral [TL, TR, BR, BL]
 * around their centroid, writing into `outQuad` (length 4).
 *
 * Returns { valid, area } where `valid` checks convexity and minimum area.
 */
export function orderQuadCorners(pA, pB, pC, pD, outQuad, minArea = 0.004) {
  const pts = [pA, pB, pC, pD];
  const cx = (pA.x + pB.x + pC.x + pD.x) * 0.25;
  const cy = (pA.y + pB.y + pC.y + pD.y) * 0.25;

  // Sort by polar angle around centroid (in y-down screen space, ascending atan2 goes clockwise)
  pts.sort((u, v) => Math.atan2(u.y - cy, u.x - cx) - Math.atan2(v.y - cy, v.x - cx));

  // Rotate array so index 0 is top-leftmost (smallest x + y) for consistent UV orientation
  let tlIdx = 0;
  let bestScore = pts[0].x + pts[0].y;
  for (let i = 1; i < 4; i++) {
    const score = pts[i].x + pts[i].y;
    if (score < bestScore) {
      bestScore = score;
      tlIdx = i;
    }
  }

  for (let i = 0; i < 4; i++) {
    const src = pts[(tlIdx + i) & 3];
    outQuad[i].x = src.x;
    outQuad[i].y = src.y;
  }

  // Verify strict convexity (all 4 turns have the same positive sign in y-down CW order)
  const c0 = cross2D(outQuad[0], outQuad[1], outQuad[2]);
  const c1 = cross2D(outQuad[1], outQuad[2], outQuad[3]);
  const c2 = cross2D(outQuad[2], outQuad[3], outQuad[0]);
  const c3 = cross2D(outQuad[3], outQuad[0], outQuad[1]);

  if (c0 <= 1e-6 || c1 <= 1e-6 || c2 <= 1e-6 || c3 <= 1e-6) {
    return { valid: false, area: 0 };
  }

  // Shoelace area
  const area =
    0.5 *
    Math.abs(
      outQuad[0].x * outQuad[1].y - outQuad[1].x * outQuad[0].y +
      outQuad[1].x * outQuad[2].y - outQuad[2].x * outQuad[1].y +
      outQuad[2].x * outQuad[3].y - outQuad[3].x * outQuad[2].y +
      outQuad[3].x * outQuad[0].y - outQuad[0].x * outQuad[3].y
    );

  return { valid: area >= minArea, area };
}

/**
 * Computes the column-major 3x3 inverse homography matrix mapping screen UV (x, y, 1)
 * to canonical quad UV (u, v, 1) in [0, 1]^2 for quad [TL, TR, BR, BL].
 *
 * Uses Heckbert's closed-form unit-square-to-quad projective mapping followed by
 * exact 3x3 matrix inversion.
 *
 * @param {Array<{x:number,y:number}>} quad [p0(TL), p1(TR), p2(BR), p3(BL)]
 * @param {Float32Array} outColMajor9 Preallocated Float32Array(9)
 * @returns {boolean} true if invertible
 */
export function computeInverseHomography(quad, outColMajor9) {
  const x0 = quad[0].x, y0 = quad[0].y;
  const x1 = quad[1].x, y1 = quad[1].y;
  const x2 = quad[2].x, y2 = quad[2].y;
  const x3 = quad[3].x, y3 = quad[3].y;

  const dx1 = x1 - x2;
  const dx2 = x3 - x2;
  const sx = x0 - x1 + x2 - x3;

  const dy1 = y1 - y2;
  const dy2 = y3 - y2;
  const sy = y0 - y1 + y2 - y3;

  const denom = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(denom) < 1e-8) {
    return false;
  }

  const g = (sx * dy2 - sy * dx2) / denom;
  const h = (dx1 * sy - dy1 * sx) / denom;

  // Forward homography H (row-major):
  // [ a  b  c ]
  // [ d  e  f ]
  // [ g  h  1 ]
  const a = x1 - x0 + g * x1;
  const b = x3 - x0 + h * x3;
  const c = x0;
  const d = y1 - y0 + g * y1;
  const e = y3 - y0 + h * y3;
  const f = y0;

  // Adjugate of H
  const A = e - f * h;
  const B = c * h - b;
  const C = b * f - c * e;
  const D = f * g - d;
  const E = a - c * g;
  const F = c * d - a * f;
  const G = d * h - e * g;
  const H = b * g - a * h;
  const I = a * e - b * d;

  const det = a * A + b * D + c * G;
  if (Math.abs(det) < 1e-10) {
    return false;
  }

  const invDet = 1.0 / det;

  // Store column-major for WebGL uniformMatrix3fv(..., false, outColMajor9)
  outColMajor9[0] = A * invDet;
  outColMajor9[1] = D * invDet;
  outColMajor9[2] = G * invDet;

  outColMajor9[3] = B * invDet;
  outColMajor9[4] = E * invDet;
  outColMajor9[5] = H * invDet;

  outColMajor9[6] = C * invDet;
  outColMajor9[7] = F * invDet;
  outColMajor9[8] = I * invDet;

  return true;
}
