import { describe, it, expect } from 'vitest';
import { orderQuadCorners, computeInverseHomography } from '../src/gestures/geometry.js';
import { OneEuroPointArray } from '../src/vision/smoothing.js';

function applyInvHomography(m, x, y) {
  const px = m[0] * x + m[3] * y + m[6];
  const py = m[1] * x + m[4] * y + m[7];
  const pz = m[2] * x + m[5] * y + m[8];
  return { u: px / pz, v: py / pz, z: pz };
}

describe('Quad Geometry & Inverse Homography', () => {
  it('orders arbitrary 4 points clockwise starting from top-left', () => {
    const out = [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }];
    const res = orderQuadCorners(
      { x: 0.7, y: 0.7 },
      { x: 0.2, y: 0.2 },
      { x: 0.2, y: 0.7 },
      { x: 0.7, y: 0.2 },
      out
    );
    expect(res.valid).toBe(true);
    expect(res.area).toBeCloseTo(0.25, 5);
    expect(out[0]).toEqual({ x: 0.2, y: 0.2 }); // TL
    expect(out[1]).toEqual({ x: 0.7, y: 0.2 }); // TR
    expect(out[2]).toEqual({ x: 0.7, y: 0.7 }); // BR
    expect(out[3]).toEqual({ x: 0.2, y: 0.7 }); // BL
  });

  it('rejects degenerate / concave / tiny quads', () => {
    const out = [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }];
    // Collinear points
    const collinear = orderQuadCorners(
      { x: 0.1, y: 0.1 },
      { x: 0.3, y: 0.3 },
      { x: 0.5, y: 0.5 },
      { x: 0.7, y: 0.7 },
      out
    );
    expect(collinear.valid).toBe(false);

    // Too small area
    const tiny = orderQuadCorners(
      { x: 0.5, y: 0.5 },
      { x: 0.51, y: 0.5 },
      { x: 0.51, y: 0.51 },
      { x: 0.5, y: 0.51 },
      out,
      0.004
    );
    expect(tiny.valid).toBe(false);
  });

  it('computes exact perspective-correct inverse homography for tilted quads', () => {
    const tiltedQuad = [
      { x: 0.22, y: 0.18 }, // TL
      { x: 0.78, y: 0.26 }, // TR
      { x: 0.70, y: 0.82 }, // BR
      { x: 0.14, y: 0.70 }, // BL
    ];
    const invH = new Float32Array(9);
    const ok = computeInverseHomography(tiltedQuad, invH);
    expect(ok).toBe(true);

    const c0 = applyInvHomography(invH, tiltedQuad[0].x, tiltedQuad[0].y);
    const c1 = applyInvHomography(invH, tiltedQuad[1].x, tiltedQuad[1].y);
    const c2 = applyInvHomography(invH, tiltedQuad[2].x, tiltedQuad[2].y);
    const c3 = applyInvHomography(invH, tiltedQuad[3].x, tiltedQuad[3].y);

    expect(c0.u).toBeCloseTo(0, 4);
    expect(c0.v).toBeCloseTo(0, 4);
    expect(c1.u).toBeCloseTo(1, 4);
    expect(c1.v).toBeCloseTo(0, 4);
    expect(c2.u).toBeCloseTo(1, 4);
    expect(c2.v).toBeCloseTo(1, 4);
    expect(c3.u).toBeCloseTo(0, 4);
    expect(c3.v).toBeCloseTo(1, 4);

    // Center point must map strictly inside [0,1]^2 with positive z
    const mid = applyInvHomography(invH, 0.46, 0.49);
    expect(mid.z).toBeGreaterThan(0);
    expect(mid.u).toBeGreaterThan(0);
    expect(mid.u).toBeLessThan(1);
    expect(mid.v).toBeGreaterThan(0);
    expect(mid.v).toBeLessThan(1);
  });

  it('smooths jitter with OneEuroPointArray without NaN or unbounded drift', () => {
    const filter = new OneEuroPointArray(4);
    filter.setStrength(0.6);
    const pts = [
      { x: 0.2, y: 0.2 },
      { x: 0.8, y: 0.2 },
      { x: 0.8, y: 0.8 },
      { x: 0.2, y: 0.8 },
    ];
    filter.filterInPlace(pts, 0);

    // Apply jitter spike at 16ms
    const noisy = [
      { x: 0.24, y: 0.2 },
      { x: 0.8, y: 0.2 },
      { x: 0.8, y: 0.8 },
      { x: 0.2, y: 0.8 },
    ];
    filter.filterInPlace(noisy, 16);
    expect(noisy[0].x).toBeGreaterThan(0.2);
    expect(noisy[0].x).toBeLessThan(0.24);
  });
});
