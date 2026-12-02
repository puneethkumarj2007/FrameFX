import { describe, it, expect } from 'vitest';
import {
  GestureStateMachine,
  isHandLShape,
  isHandClosedFist,
} from '../src/gestures/gestureMachine.js';

function makeBaseHand(cx, cy, scale = 0.14) {
  const lm = Array.from({ length: 21 }, () => ({ x: cx, y: cy, z: 0 }));
  // Wrist at bottom
  lm[0] = { x: cx, y: cy + scale * 0.8, z: 0 };
  // Thumb MCP/IP/TIP
  lm[2] = { x: cx + scale * 0.25, y: cy + scale * 0.3, z: 0 };
  lm[3] = { x: cx + scale * 0.55, y: cy + scale * 0.25, z: 0 };
  lm[4] = { x: cx + scale * 0.85, y: cy + scale * 0.2, z: 0 };
  // Index MCP/PIP/TIP (pointing up)
  lm[5] = { x: cx - scale * 0.15, y: cy + scale * 0.1, z: 0 };
  lm[6] = { x: cx - scale * 0.15, y: cy - scale * 0.4, z: 0 };
  lm[7] = { x: cx - scale * 0.15, y: cy - scale * 0.7, z: 0 };
  lm[8] = { x: cx - scale * 0.15, y: cy - scale * 1.0, z: 0 };
  // Middle/Ring/Pinky curled
  lm[9] = { x: cx + scale * 0.05, y: cy + scale * 0.0, z: 0 };
  lm[10] = { x: cx + scale * 0.05, y: cy + scale * 0.1, z: 0 };
  lm[12] = { x: cx + scale * 0.05, y: cy + scale * 0.35, z: 0 };
  lm[13] = { x: cx + scale * 0.2, y: cy + scale * 0.05, z: 0 };
  lm[14] = { x: cx + scale * 0.2, y: cy + scale * 0.15, z: 0 };
  lm[16] = { x: cx + scale * 0.2, y: cy + scale * 0.38, z: 0 };
  lm[17] = { x: cx + scale * 0.35, y: cy + scale * 0.15, z: 0 };
  lm[18] = { x: cx + scale * 0.35, y: cy + scale * 0.22, z: 0 };
  lm[20] = { x: cx + scale * 0.35, y: cy + scale * 0.4, z: 0 };
  return lm;
}

function makeLHandRight(cx, cy, scale = 0.14) {
  const lm = makeBaseHand(cx, cy, scale);
  // Mirror thumb inward (left) and index upward on right edge
  lm[2].x = cx - scale * 0.25;
  lm[3].x = cx - scale * 0.55;
  lm[4].x = cx - scale * 0.85;
  lm[5].x = cx + scale * 0.15;
  lm[6].x = cx + scale * 0.15;
  lm[7].x = cx + scale * 0.15;
  lm[8].x = cx + scale * 0.15;
  return lm;
}

function makeFistHand(cx, cy, scale = 0.14) {
  const lm = makeBaseHand(cx, cy, scale);
  const palmY = (lm[0].y + lm[9].y) * 0.5;
  lm[4] = { x: cx + scale * 0.1, y: palmY, z: 0 };
  lm[6] = { x: cx - scale * 0.15, y: cy, z: 0 };
  lm[8] = { x: cx - scale * 0.15, y: palmY + scale * 0.05, z: 0 };
  lm[10] = { x: cx + scale * 0.05, y: cy, z: 0 };
  lm[12] = { x: cx + scale * 0.05, y: palmY + scale * 0.05, z: 0 };
  lm[14] = { x: cx + scale * 0.2, y: cy + scale * 0.05, z: 0 };
  lm[16] = { x: cx + scale * 0.2, y: palmY + scale * 0.05, z: 0 };
  lm[18] = { x: cx + scale * 0.35, y: cy + scale * 0.1, z: 0 };
  lm[20] = { x: cx + scale * 0.35, y: palmY + scale * 0.08, z: 0 };
  return lm;
}

describe('GestureStateMachine', () => {
  it('detects L-shape and closed fist hand shapes accurately', () => {
    const leftL = makeBaseHand(0.25, 0.55);
    const rightL = makeLHandRight(0.75, 0.55);
    const fist = makeFistHand(0.5, 0.5);

    expect(isHandLShape(leftL)).toBe(true);
    expect(isHandLShape(rightL)).toBe(true);
    expect(isHandClosedFist(leftL)).toBe(false);
    expect(isHandClosedFist(fist)).toBe(true);
    expect(isHandLShape(fist)).toBe(false);
  });

  it('activates finger-frame quad when two L-hands are visible', () => {
    const sm = new GestureStateMachine();
    const h0 = makeBaseHand(0.25, 0.55);
    const h1 = makeLHandRight(0.75, 0.55);

    const state = sm.update([h0, h1], 100);
    expect(state.frameActive).toBe(true);
    expect(state.effectsEnabled).toBe(true);
    expect(state.statusMessage).toBe('');
  });

  it('turns effects OFF after holding fist >= 400ms and turns ON when frame reopens', () => {
    const sm = new GestureStateMachine();
    const h0 = makeBaseHand(0.25, 0.55);
    const h1 = makeLHandRight(0.75, 0.55);

    expect(sm.update([h0, h1], 0).effectsEnabled).toBe(true);

    const fist = makeFistHand(0.5, 0.5);
    expect(sm.update([fist], 100).effectsEnabled).toBe(true);
    expect(sm.update([fist], 400).effectsEnabled).toBe(true); // only 300ms held
    const offState = sm.update([fist], 520); // 420ms held
    expect(offState.effectsEnabled).toBe(false);
    expect(offState.fistJustTriggered).toBe(true);

    // Opening frame again re-enables effects
    const reopen = sm.update([h0, h1], 650);
    expect(reopen.frameActive).toBe(true);
    expect(reopen.effectsEnabled).toBe(true);
  });

  it('triggers snap via audio OR thumb-middle pinch-release with 600ms cooldown', () => {
    const sm = new GestureStateMachine();
    const h0 = makeBaseHand(0.25, 0.55);
    const h1 = makeLHandRight(0.75, 0.55);

    // Audio snap triggers once, blocked during 600ms cooldown
    expect(sm.update([h0, h1], 1000, { audioSnap: true }).snapTriggered).toBe(true);
    expect(sm.update([h0, h1], 1250, { audioSnap: true }).snapTriggered).toBe(false);
    expect(sm.update([h0, h1], 1650, { audioSnap: true }).snapTriggered).toBe(true);

    // Landmark fallback: pinch thumb(4) and middle(12), then release
    const pinched = makeBaseHand(0.25, 0.55);
    pinched[4] = { ...pinched[12] };
    expect(sm.update([pinched, h1], 2300).snapTriggered).toBe(false);

    const released = makeBaseHand(0.25, 0.55);
    const snapRes = sm.update([released, h1], 2450);
    expect(snapRes.snapTriggered).toBe(true);
    expect(snapRes.snapSource).toBe('landmark');
  });

  it('triggers capture when both index fingertips pinch together and preserves stable quad', () => {
    const sm = new GestureStateMachine();
    const h0 = makeBaseHand(0.25, 0.55);
    const h1 = makeLHandRight(0.75, 0.55);

    // First establish stable open frame
    sm.update([h0, h1], 100);
    const stableBeforePinch = sm.lastStableQuad.map((p) => ({ ...p }));

    // Bring both index tips together at (0.5, 0.35)
    const p0 = makeBaseHand(0.38, 0.55);
    const p1 = makeLHandRight(0.62, 0.55);
    p0[8] = { x: 0.49, y: 0.35, z: 0 };
    p1[8] = { x: 0.51, y: 0.35, z: 0 };

    const cap1 = sm.update([p0, p1], 300);
    expect(cap1.captureTriggered).toBe(true);
    expect(cap1.captureQuad[0].x).toBeCloseTo(stableBeforePinch[0].x, 4);

    // Holding pinch does not re-trigger
    const cap2 = sm.update([p0, p1], 1500);
    expect(cap2.captureTriggered).toBe(false);

    // Releasing and pinching again re-arms capture
    sm.update([h0, h1], 1600);
    const cap3 = sm.update([p0, p1], 2000);
    expect(cap3.captureTriggered).toBe(true);
  });
});
