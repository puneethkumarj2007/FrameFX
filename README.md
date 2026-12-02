# FrameFX

**Real-time WebGL2 webcam filter studio controlled entirely by hand gestures.**

Form a rectangular viewfinder with both hands (thumb + index finger L-shapes) and **FrameFX** renders stylized GPU shaders **strictly inside the quadrilateral between your fingertips**—following hand movement, scale, rotation, and perspective tilt smoothly in real time while leaving the surrounding video feed untouched.

---

## Key Features & Twists

- **Finger-Frame Viewport**: Two-hand L-shape gesture creates a live, perspective-correct quadrilateral mask from your 4 fingertip landmarks (both thumb tips + both index tips).
- **Capture to Gallery Strip** *(Twist)*: Pinch both index fingertips together to snap a PNG photo of **only the framed region**, saved to a bottom gallery strip with a lightbox viewer and one-click PNG download.
- **Data-Driven Style Packs** *(Twist)*: 10 custom WebGL2 fragment shaders grouped into **Art & Print**, **Sci-Fi & Cyber**, and **Retro & Thermal** packs—loaded from a declarative config file so adding a new style takes ~10 lines.
- **Hybrid Snap Detection**: Cycle styles via **microphone finger-snap transient detection** (1.4 kHz high-pass Web Audio spike detector) **or** a **thumb–middle finger pinch-and-release** landmark fallback, protected by a shared 600 ms cooldown.
- **Fist Toggle & Smooth Transitions**: Hold a closed fist for ~400 ms to turn effects off; open your finger frame again to resume. Style changes animate with a smooth ~250 ms diagonal wipe/crossfade.
- **Built-in Demo Recording**: Record the composite WebGL2 canvas directly to a `.webm` video using `MediaRecorder`.
- **Studio Demo Mode & Edge-Case Handling**: Friendly onboarding screen, low-light luminance warnings, single-hand/no-hand status prompts, camera-denied recovery, and a procedural **Studio Demo** mode for testing without a webcam.

---

## Gesture Controls

| Gesture / Action | Effect |
|---|---|
| **Two L-Hands** *(thumb + index extended on both hands)* | Activates perspective-correct finger-frame viewport |
| **Finger Snap** *(mic transient or thumb–middle pinch-release)* | Cycles to the next style (600 ms cooldown) |
| **Closed Fist** *(held ≥ 400 ms)* | Turns effects OFF |
| **Re-open Finger Frame** | Turns effects back ON |
| **Pinch Both Index Tips Together** | Captures framed region as PNG to the bottom gallery strip |

### Keyboard Shortcuts

| Key | Action |
|---|---|
| `Space` / `→` | Next style |
| `←` | Previous style |
| `C` | Capture framed region PNG |
| `R` | Start / stop `.webm` canvas recording |
| `D` | Toggle debug hand landmark & quad overlay |
| `F` | Toggle fullscreen |

---

## Style Packs & Shaders

All styles are defined in [`src/styles/stylePacks.config.js`](src/styles/stylePacks.config.js) and compiled into independent WebGL2 programs:

| Pack | Style | Visual Effect |
|---|---|---|
| **Art & Print** | **Pencil Sketch** | Sobel edge detection + cross-hatch shading + warm textured paper tint |
| **Art & Print** | **Comic Halftone** | Posterized cel colors + bold ink outlines + perspective-aligned dot halftone |
| **Art & Print** | **Anime Cel** | Smoothed color bands + quantized cel shading + dark rim lineart |
| **Sci-Fi & Cyber** | **Cyberpunk Neon** | Teal/magenta split-tone grade + neon edge bloom + subtle scanlines |
| **Sci-Fi & Cyber** | **Glitch** | Time-stepped horizontal slice displacement + RGB channel split |
| **Sci-Fi & Cyber** | **X-Ray** | Inverted bone-cyan radiograph luminance + Sobel edge glow |
| **Retro & Thermal** | **Pixel Art 8-Bit** | Grid pixelation + Bayer dithering + quantized retro palette |
| **Retro & Thermal** | **Retro CRT** | Micro barrel warp + RGB phosphor aperture grille + rolling scanlines |
| **Retro & Thermal** | **Thermal Infrared** | 5-stop ironbow heatmap palette (indigo → violet → orange → yellow → white) |
| **Retro & Thermal** | **Vintage Film** | Warm sepia grade + animated film grain + vignette + organic light leak |

---

## Tech Stack & Architecture

- **Frontend**: Vanilla ES Modules + Vite (zero framework overhead)
- **Hand Tracking**: `@mediapipe/tasks-vision` `HandLandmarker` (`numHands: 2`, `VIDEO` mode, `GPU` delegate with automatic `CPU` fallback; local WASM & `.task` assets served from `public/`)
- **Rendering**: WebGL2 (`#version 300 es`) with `requestVideoFrameCallback` and zero per-frame JS allocations
- **Audio & Recording**: Web Audio API (`BiquadFilterNode` + `AnalyserNode`) & `MediaRecorder` (`canvas.captureStream(30)`)
- **Testing**: Vitest unit tests for quad geometry, inverse homography, One-Euro smoothing, and the gesture state machine

### Project Structure

```text
framefx/
├── index.html                        # App shell, HUD, settings drawer, gallery, onboarding
├── package.json                      # Dependencies & scripts (dev, build, preview, test)
├── vite.config.js                    # Vite build & dev server configuration
├── public/
│   ├── models/hand_landmarker.task   # Local MediaPipe HandLandmarker model
│   └── wasm/                         # Local MediaPipe Vision WASM runtime
├── src/
│   ├── main.js                       # Frame loop (requestVideoFrameCallback), state wiring
│   ├── styles.css                    # Dark glassmorphism UI & responsive layout
│   ├── styles/
│   │   ├── stylePacks.config.js      # Declarative style & pack definitions (~10 lines/style)
│   │   ├── styles.js                 # Style registry & pack lookup helpers
│   │   └── shaders.js                # Shared WebGL2 quad-masking & transition shaders
│   ├── vision/
│   │   ├── camera.js                 # getUserMedia manager, device switch, low-light & demo mode
│   │   ├── handTracker.js            # HandLandmarker wrapper with preallocated buffers
│   │   └── smoothing.js              # Zero-allocation One-Euro 2D point filter
│   ├── gestures/
│   │   ├── geometry.js               # Clockwise quad sorting & 3x3 inverse homography
│   │   ├── gestureMachine.js         # Pure, unit-testable gesture state machine
│   │   └── audioSnap.js              # High-pass Web Audio transient snap detector
│   ├── render/
│   │   ├── webglRenderer.js          # Multi-program WebGL2 renderer, FBO transitions, PNG crop
│   │   └── debugOverlay.js           # Optional 2D skeleton & quad corner overlay
│   └── ui/
│       ├── hud.js                    # Top-right HUD, status pill, fist meter, flash & toasts
│       ├── onboarding.js             # Animated onboarding & permission recovery
│       ├── settingsDrawer.js         # Mirror, smoothing, sound, camera, pack & debug controls
│       ├── gallery.js                # Captured PNG strip & preview lightbox
│       ├── recorder.js               # Canvas MediaRecorder (.webm export)
│       └── soundFx.js                # Web Audio synth feedback cues
└── tests/
    ├── geometry.test.js              # Quad ordering, homography & One-Euro smoothing tests
    └── gestureMachine.test.js        # Frame, fist hold, hybrid snap & index-pinch capture tests
```

### How Quad → Homography Masking Works

1. [`orderQuadCorners`](src/gestures/geometry.js) orders the 4 active fingertip landmarks clockwise around their centroid (`[TL, TR, BR, BL]`) and validates convexity and minimum area.
2. [`computeInverseHomography`](src/gestures/geometry.js) uses Heckbert's closed-form unit-square projective mapping to compute the 3×3 matrix $H^{-1}$ mapping screen coordinates $(x, y, 1)^T$ into canonical quad coordinates $(u, v, 1)^T \in [0, 1]^2$.
3. Inside [`shaders.js`](src/styles/shaders.js), each fragment evaluates `q = (u_invHomography * vec3(v_uv, 1.0))` and masks with `fwidth`-anti-aliased bounds on `q.xy / q.z`. Effects like halftones, CRT scanlines, and vignettes use `quadUv = q.xy / q.z` so patterns tilt naturally with your hands.

---

## Setup Guide

### Prerequisites

- **Node.js** `>= 18` (tested on Node v24 + npm v11)
- A modern browser with **WebGL2** support (Chrome, Edge, Firefox, Safari 15+)
- Webcam & microphone (optional—**Try Studio Demo** works without hardware)

### 1. Clone & Install

```bash
git clone https://github.com/puneethkumarj2007/FrameFX.git
cd FrameFX
npm install
```

### 2. Run Locally

```bash
npm run dev
```

Open the local URL shown in your terminal (by default `http://localhost:5173/`). Click **Enable Camera & Mic** and allow browser permissions when prompted.

> **Note:** Browsers require a secure context (`localhost` or `https://`) for `getUserMedia` camera/mic access.

### 3. Run Unit Tests & Production Build

```bash
npm test
npm run build
npm run preview
```

---

## Adding a New Style (~10 Lines)

Open [`src/styles/stylePacks.config.js`](src/styles/stylePacks.config.js) and append one object to `STYLE_DEFINITIONS`:

```js
{
  id: 'duotone',
  name: 'Duotone Pop',
  pack: 'art', // 'art' | 'scifi' | 'retro'
  accent: [0.95, 0.35, 0.7],
  uniforms: [1.2, 0.0, 0.0, 0.0], // Exposed in GLSL as vec4 u_params
  shader: `vec3 applyStyle(vec2 uv, vec2 quadUv, vec3 baseColor) {
    float lum = clamp(luma(baseColor) * u_params.x, 0.0, 1.0);
    return mix(vec3(0.08, 0.05, 0.25), vec3(1.0, 0.35, 0.65), lum);
  }`,
}
```

Built-in GLSL helpers available in every `applyStyle`:
- `sampleScreen(vec2 uv)` — samples the mirrored/cover-fitted webcam texture
- `luma(vec3 c)` — perceptual luminance
- `sobelEdge(vec2 uv, float radius)` — normalized Sobel edge magnitude
- `hash12(vec2 p)` — fast 2D procedural hash
- Uniforms: `u_time`, `u_resolution`, `u_texelSize`, `u_params`

---

## Troubleshooting

- **Camera blocked or unavailable**: Click **Try Studio Demo** on the onboarding screen, or enable camera permissions in your browser's site settings and reload.
- **No microphone / noisy room**: FrameFX automatically falls back to video-only mode and supports the **thumb–middle pinch-and-release** snap gesture (or `Space` / `Next Style →`).
- **Jittery edges**: Open **Settings** and raise **Landmark Smoothing** or improve room lighting.
