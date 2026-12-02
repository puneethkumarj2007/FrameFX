import { PACKS, getStylesForPack } from './styles/styles.js';
import { CameraManager } from './vision/camera.js';
import { HandTracker } from './vision/handTracker.js';
import { OneEuroPointArray } from './vision/smoothing.js';
import { computeInverseHomography } from './gestures/geometry.js';
import { GestureStateMachine } from './gestures/gestureMachine.js';
import { AudioSnapDetector } from './gestures/audioSnap.js';
import { WebGLRenderer } from './render/webglRenderer.js';
import { DebugOverlay } from './render/debugOverlay.js';
import { HudController } from './ui/hud.js';
import { SettingsDrawer } from './ui/settingsDrawer.js';
import { OnboardingScreen } from './ui/onboarding.js';
import { CaptureGallery } from './ui/gallery.js';
import { CanvasRecorder } from './ui/recorder.js';
import { SoundFx } from './ui/soundFx.js';

const TRANSITION_MS = 250;

const settings = {
  mirror: true,
  smoothing: 0.6,
  sound: true,
  debug: false,
  pack: 'all',
  deviceId: '',
};

const videoEl = document.getElementById('webcam');
const glCanvas = document.getElementById('gl-canvas');
const debugCanvas = document.getElementById('debug-canvas');

const camera = new CameraManager(videoEl);
const handTracker = new HandTracker();
const renderer = new WebGLRenderer(glCanvas);
const debugOverlay = new DebugOverlay(debugCanvas);
const gestures = new GestureStateMachine();
const audioSnap = new AudioSnapDetector({ cooldownMs: 600 });
const smoother = new OneEuroPointArray(4);
smoother.setStrength(settings.smoothing);
const soundFx = new SoundFx();

const hud = new HudController({
  styleNameEl: document.getElementById('hud-style-name'),
  stylePackEl: document.getElementById('hud-style-pack'),
  hintEl: document.getElementById('hud-hint'),
  statusPillEl: document.getElementById('status-pill'),
  statusTextEl: document.getElementById('status-text'),
  fpsEl: document.getElementById('hud-fps'),
  flashEl: document.getElementById('shutter-flash'),
  fistMeterEl: document.getElementById('fist-meter'),
  toastEl: document.getElementById('toast'),
});

const gallery = new CaptureGallery({
  stripEl: document.getElementById('gallery-strip'),
  listEl: document.getElementById('gallery-list'),
  countEl: document.getElementById('gallery-count'),
  lightboxEl: document.getElementById('gallery-lightbox'),
  lightboxImgEl: document.getElementById('lightbox-img'),
  lightboxMetaEl: document.getElementById('lightbox-meta'),
});

document.getElementById('gallery-clear-btn').addEventListener('click', () => gallery.clear());
document.getElementById('lightbox-dl-btn').addEventListener('click', () => {
  const id = document.getElementById('gallery-lightbox').dataset.currentId;
  const item = gallery.items.find((i) => i.id === id);
  if (item) gallery.downloadItem(item);
});

const recordBtn = document.getElementById('record-btn');
const recordLabel = document.getElementById('record-label');
const recorder = new CanvasRecorder(glCanvas, {
  onStateChange: ({ isRecording, elapsedSec, saved }) => {
    recordBtn.classList.toggle('is-recording', isRecording);
    recordLabel.textContent = isRecording ? `Stop ${elapsedSec}s` : 'Rec';
    if (saved) hud.showToast('Saved WebM demo video');
  },
});
recordBtn.addEventListener('click', () => recorder.toggle());

// Style state & zero-alloc render state
let activePackStyles = getStylesForPack(settings.pack);
let styleIndex = 0;
let prevStyle = activePackStyles[0];
let currStyle = activePackStyles[0];
let transitionStartMs = -1000;

const renderState = {
  mirror: settings.mirror,
  timeSec: 0,
  invHomography: new Float32Array(9),
  maskEnabled: true,
  frameActive: false,
  effectsEnabled: true,
  prevStyle,
  currStyle,
  transition: 1.0,
};

function getPackLabel(packId) {
  return PACKS.find((p) => p.id === packId)?.label || packId;
}

function applyStyleChange(nextIdx, nowMs = performance.now()) {
  prevStyle = currStyle;
  styleIndex = ((nextIdx % activePackStyles.length) + activePackStyles.length) % activePackStyles.length;
  currStyle = activePackStyles[styleIndex];
  transitionStartMs = nowMs;
  renderState.prevStyle = prevStyle;
  renderState.currStyle = currStyle;
  hud.setStyle(currStyle, getPackLabel(currStyle.pack));
}

function cycleStyle(delta = 1, nowMs = performance.now(), playSound = true) {
  applyStyleChange(styleIndex + delta, nowMs);
  if (playSound) soundFx.playSnap();
}

hud.setStyle(currStyle, getPackLabel(currStyle.pack));
document.getElementById('next-style-btn').addEventListener('click', () => cycleStyle(1));
document.getElementById('prev-style-btn').addEventListener('click', () => cycleStyle(-1));

const settingsDrawer = new SettingsDrawer(
  {
    drawerEl: document.getElementById('settings-drawer'),
    backdropEl: document.getElementById('settings-backdrop'),
    openBtn: document.getElementById('settings-open-btn'),
    closeBtn: document.getElementById('settings-close-btn'),
    mirrorInput: document.getElementById('setting-mirror'),
    smoothingInput: document.getElementById('setting-smoothing'),
    smoothingValEl: document.getElementById('setting-smoothing-val'),
    soundInput: document.getElementById('setting-sound'),
    debugInput: document.getElementById('setting-debug'),
    cameraSelect: document.getElementById('setting-camera'),
    packSelect: document.getElementById('setting-pack'),
  },
  settings,
  {
    onChange: (updated, key) => {
      Object.assign(settings, updated);
      if (key === 'mirror') renderState.mirror = settings.mirror;
      if (key === 'smoothing') smoother.setStrength(settings.smoothing);
      if (key === 'sound') soundFx.setEnabled(settings.sound);
      if (key === 'debug') debugOverlay.setEnabled(settings.debug);
      if (key === 'pack') {
        activePackStyles = getStylesForPack(settings.pack);
        applyStyleChange(0);
        hud.showToast(`Pack: ${getPackLabel(settings.pack)}`);
      }
    },
    onCameraChange: async (deviceId) => {
      try {
        const info = await camera.start({ deviceId, withAudio: true });
        if (info.micGranted) {
          await audioSnap.attachStream(camera.stream);
        }
        handTracker.setSyntheticHands(null);
        hud.showToast('Switched camera');
      } catch (err) {
        hud.showToast(err.message, 3000);
      }
    },
  }
);

// Synthetic two-hand L-frame helper for Studio Demo Mode (and test automation)
function buildSyntheticFrameHands(tSec) {
  const driftX = Math.sin(tSec * 0.7) * 0.035;
  const driftY = Math.cos(tSec * 0.5) * 0.025;
  const tilt = Math.sin(tSec * 0.8) * 0.03;

  // Left upright L (forms bottom-left corner + top-left & bottom-right tips)
  const left = makeSyntheticLHand(0.28 + driftX, 0.54 + driftY + tilt, 0.19, false, false);
  // Right inverted 7/L (forms top-right corner + top-left & bottom-right tips)
  const right = makeSyntheticLHand(0.72 + driftX, 0.38 + driftY - tilt, 0.19, true, true);
  return [
    { landmarks: left, handedness: 'Left' },
    { landmarks: right, handedness: 'Right' },
  ];
}

function makeSyntheticLHand(cx, cy, scale, mirrorX, flipY) {
  const dx = mirrorX ? -1 : 1;
  const dy = flipY ? -1 : 1;
  const lm = Array.from({ length: 21 }, () => ({ x: cx, y: cy, z: 0 }));
  lm[0] = { x: cx, y: cy + dy * scale * 0.85, z: 0 };
  lm[2] = { x: cx + dx * scale * 0.35, y: cy + dy * scale * 0.35, z: 0 };
  lm[3] = { x: cx + dx * scale * 0.72, y: cy + dy * scale * 0.38, z: 0 };
  lm[4] = { x: cx + dx * scale * 1.15, y: cy + dy * scale * 0.42, z: 0 };
  lm[5] = { x: cx - dx * scale * 0.12, y: cy + dy * scale * 0.12, z: 0 };
  lm[6] = { x: cx - dx * scale * 0.12, y: cy - dy * scale * 0.38, z: 0 };
  lm[7] = { x: cx - dx * scale * 0.12, y: cy - dy * scale * 0.76, z: 0 };
  lm[8] = { x: cx - dx * scale * 0.12, y: cy - dy * scale * 1.15, z: 0 };
  lm[9] = { x: cx + dx * scale * 0.06, y: cy + dy * scale * 0.05, z: 0 };
  lm[10] = { x: cx + dx * scale * 0.06, y: cy + dy * scale * 0.18, z: 0 };
  lm[12] = { x: cx + dx * scale * 0.06, y: cy + dy * scale * 0.38, z: 0 };
  lm[13] = { x: cx + dx * scale * 0.2, y: cy + dy * scale * 0.1, z: 0 };
  lm[14] = { x: cx + dx * scale * 0.2, y: cy + dy * scale * 0.22, z: 0 };
  lm[16] = { x: cx + dx * scale * 0.2, y: cy + dy * scale * 0.4, z: 0 };
  lm[17] = { x: cx + dx * scale * 0.34, y: cy + dy * scale * 0.18, z: 0 };
  lm[18] = { x: cx + dx * scale * 0.34, y: cy + dy * scale * 0.26, z: 0 };
  lm[20] = { x: cx + dx * scale * 0.34, y: cy + dy * scale * 0.42, z: 0 };
  return lm;
}

// Viewport sizing
function syncCanvasSizes() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.floor(window.innerWidth * dpr));
  const h = Math.max(1, Math.floor(window.innerHeight * dpr));
  renderer.resize(w, h);
  debugOverlay.resize(w, h);
}
window.addEventListener('resize', syncCanvasSizes);
syncCanvasSizes();

let running = false;
let pendingCapture = false;
let demoHandsEnabled = false;
let demoOverrideHands = null;
let prevEffectsEnabled = true;
let lastFrameTime = performance.now();
let smoothedFps = 30;

document.getElementById('capture-btn').addEventListener('click', () => {
  pendingCapture = true;
});

function processFrame(nowMs) {
  if (!running) return;

  const dt = Math.max(1, nowMs - lastFrameTime);
  lastFrameTime = nowMs;
  smoothedFps = smoothedFps * 0.9 + (1000 / dt) * 0.1;

  if (videoEl.readyState >= 2) {
    const viewMetrics = renderer.computeViewMetrics(
      videoEl.videoWidth,
      videoEl.videoHeight,
      settings.mirror
    );
    renderer.uploadVideoFrame(videoEl);

    if (demoHandsEnabled) {
      handTracker.setSyntheticHands(
        demoOverrideHands || buildSyntheticFrameHands(nowMs * 0.001)
      );
    }

    const tracking = handTracker.detect(videoEl, nowMs, viewMetrics);
    const micSnap = audioSnap.poll(nowMs);
    const gState = gestures.update(tracking.hands, nowMs, { audioSnap: micSnap });

    if (gState.snapTriggered) {
      cycleStyle(1, nowMs, true);
      hud.showToast(
        gState.snapSource === 'audio' ? 'Snap detected · next style' : 'Pinch snap · next style',
        1200
      );
    }

    if (gState.effectsEnabled !== prevEffectsEnabled) {
      prevEffectsEnabled = gState.effectsEnabled;
      soundFx.playToggle(gState.effectsEnabled);
      hud.showToast(gState.effectsEnabled ? 'Effects ON' : 'Effects OFF (Fist)', 1400);
    }

    if (gState.frameActive && gState.effectsEnabled) {
      smoother.filterInPlace(gState.quad, nowMs);
      const ok = computeInverseHomography(gState.quad, renderState.invHomography);
      renderState.frameActive = ok;
    } else {
      if (!gState.frameActive) smoother.reset();
      renderState.frameActive = false;
    }

    renderState.effectsEnabled = gState.effectsEnabled;
    renderState.timeSec = nowMs * 0.001;
    renderState.transition = Math.min(1.0, (nowMs - transitionStartMs) / TRANSITION_MS);

    renderer.render(renderState);

    if (gState.captureTriggered || pendingCapture) {
      pendingCapture = false;
      const capQuad = gState.frameActive ? gState.quad : gState.captureQuad;
      const png = renderer.captureFramedQuadPng(capQuad);
      if (png) {
        gallery.addCapture(png, currStyle.name);
        soundFx.playCapture();
        hud.triggerFlash();
        hud.showToast(`Captured ${currStyle.name} frame`, 1400);
      }
    }

    debugOverlay.draw(tracking.hands, gState.quad, gState);

    const lowLight = camera.checkLowLight(nowMs);
    hud.updateStatus({
      message: gState.statusMessage,
      lowLight,
      effectsEnabled: gState.effectsEnabled,
      frameActive: gState.frameActive,
      fistProgress: gState.fistProgress,
      fps: smoothedFps,
      nowMs,
    });
  }

  scheduleNextFrame();
}

function scheduleNextFrame() {
  if (!running) return;
  if ('requestVideoFrameCallback' in videoEl) {
    videoEl.requestVideoFrameCallback((now) => processFrame(now));
  } else {
    requestAnimationFrame((now) => processFrame(now));
  }
}

async function ensureHandTrackerReady() {
  if (!handTracker.ready) {
    await handTracker.init();
  }
}

const onboarding = new OnboardingScreen(
  {
    rootEl: document.getElementById('onboarding'),
    startBtn: document.getElementById('start-camera-btn'),
    demoBtn: document.getElementById('start-demo-btn'),
    errorBox: document.getElementById('onboarding-error'),
    loadingEl: document.getElementById('onboarding-loading'),
  },
  {
    onStartCamera: async () => {
      demoHandsEnabled = false;
      handTracker.setSyntheticHands(null);
      await ensureHandTrackerReady();
      const info = await camera.start({ deviceId: settings.deviceId, withAudio: true });
      if (info.micGranted) {
        await audioSnap.attachStream(camera.stream);
      } else {
        hud.showToast('Mic unavailable · use thumb-middle pinch snap', 2800);
      }
      const devices = await camera.listVideoDevices();
      settingsDrawer.setCameras(devices, info.deviceId);
      running = true;
      scheduleNextFrame();
    },
    onStartDemo: async () => {
      demoHandsEnabled = true;
      await ensureHandTrackerReady();
      await camera.startDemoFeed();
      settingsDrawer.setCameras([], 'demo');
      running = true;
      hud.showToast('Studio Demo active · simulated finger-frame tracking', 2600);
      scheduleNextFrame();
    },
  }
);

// Keyboard shortcuts
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.code === 'Space' || e.code === 'ArrowRight') {
    e.preventDefault();
    cycleStyle(1);
  } else if (e.code === 'ArrowLeft') {
    e.preventDefault();
    cycleStyle(-1);
  } else if (e.key === 'c' || e.key === 'C') {
    pendingCapture = true;
  } else if (e.key === 'r' || e.key === 'R') {
    recorder.toggle();
  } else if (e.key === 'd' || e.key === 'D') {
    settings.debug = !settings.debug;
    debugOverlay.setEnabled(settings.debug);
    document.getElementById('setting-debug').checked = settings.debug;
  } else if (e.key === 'f' || e.key === 'F') {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }
});

// Clean inspection & demo hook
window.__framefx = {
  getState: () => ({
    style: currStyle.id,
    styleName: currStyle.name,
    pack: settings.pack,
    frameActive: renderState.frameActive,
    effectsEnabled: renderState.effectsEnabled,
    galleryCount: gallery.items.length,
    delegate: handTracker.delegate,
    isDemoMode: camera.isDemoMode,
    fps: Math.round(smoothedFps),
  }),
  cycleStyle: (d = 1) => cycleStyle(d),
  capture: () => {
    pendingCapture = true;
  },
  setDemoOverrideHands: (hands) => {
    demoOverrideHands = hands;
  },
  getPackStyles: (packId) => getStylesForPack(packId).map((s) => s.id),
  toggleDebug: (val) => {
    settings.debug = val;
    debugOverlay.setEnabled(val);
    document.getElementById('setting-debug').checked = val;
  },
};
