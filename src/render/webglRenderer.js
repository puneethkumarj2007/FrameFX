import {
  FULLSCREEN_VERTEX_SHADER,
  PASSTHROUGH_FRAGMENT_SHADER,
  TRANSITION_COMPOSITE_SHADER,
} from '../styles/shaders.js';
import { STYLES } from '../styles/styles.js';

/**
 * WebGL2 Renderer for FrameFX.
 *
 * - Uploads live `<video>` frames to a persistent GPU texture with zero per-frame JS allocations.
 * - Compiles one WebGL2 program per style from the `STYLES` registry.
 * - Renders normal video outside the finger-frame quad and stylized shader inside
 *   using a perspective-correct inverse homography mask.
 * - Uses dual offscreen FBOs only during ~250ms style-change wipe/crossfade transitions.
 */
export class WebGLRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });

    if (!this.gl) {
      throw new Error('WebGL2 is required for FrameFX but is not supported by this browser.');
    }

    const gl = this.gl;
    this.programs = new Map();
    this.uniformCache = new Map();

    // Shared fullscreen quad VAO
    this.vao = gl.createVertexArray();
    this.vbo = gl.createBuffer();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    // Video texture
    this.videoTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.videoTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this._videoTexW = 0;
    this._videoTexH = 0;

    // Compile helper programs & all registered style programs
    this.passthroughProgram = this._compileProgram('passthrough', PASSTHROUGH_FRAGMENT_SHADER);
    this.compositeProgram = this._compileProgram('composite', TRANSITION_COMPOSITE_SHADER);
    for (const style of STYLES) {
      this.programs.set(style.id, this._compileProgram(style.id, style.shader));
    }

    // Offscreen FBOs for 250ms transitions
    this.fboWidth = 0;
    this.fboHeight = 0;
    this.prevTarget = this._createRenderTarget();
    this.currTarget = this._createRenderTarget();

    // Preallocated uniform scratch values (zero per-frame allocations)
    this._uvScaleOffset = new Float32Array([1, 1, 0, 0]);
    this._viewMetrics = { scaleX: 1, scaleY: 1, offsetX: 0, offsetY: 0, mirror: true };
  }

  _compileShader(type, source, label) {
    const gl = this.gl;
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`Shader compile error (${label}): ${log}`);
    }
    return shader;
  }

  _compileProgram(label, fragSource) {
    const gl = this.gl;
    const vs = this._compileShader(gl.VERTEX_SHADER, FULLSCREEN_VERTEX_SHADER, `${label}:vs`);
    const fs = this._compileShader(gl.FRAGMENT_SHADER, fragSource, `${label}:fs`);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog);
      gl.deleteProgram(prog);
      throw new Error(`Program link error (${label}): ${log}`);
    }

    this.uniformCache.set(prog, {
      u_video: gl.getUniformLocation(prog, 'u_video'),
      u_prevTex: gl.getUniformLocation(prog, 'u_prevTex'),
      u_currTex: gl.getUniformLocation(prog, 'u_currTex'),
      u_mirror: gl.getUniformLocation(prog, 'u_mirror'),
      u_uvScaleOffset: gl.getUniformLocation(prog, 'u_uvScaleOffset'),
      u_resolution: gl.getUniformLocation(prog, 'u_resolution'),
      u_texelSize: gl.getUniformLocation(prog, 'u_texelSize'),
      u_time: gl.getUniformLocation(prog, 'u_time'),
      u_invHomography: gl.getUniformLocation(prog, 'u_invHomography'),
      u_maskEnabled: gl.getUniformLocation(prog, 'u_maskEnabled'),
      u_frameActive: gl.getUniformLocation(prog, 'u_frameActive'),
      u_effectsEnabled: gl.getUniformLocation(prog, 'u_effectsEnabled'),
      u_params: gl.getUniformLocation(prog, 'u_params'),
      u_accentColor: gl.getUniformLocation(prog, 'u_accentColor'),
      u_transition: gl.getUniformLocation(prog, 'u_transition'),
    });

    return prog;
  }

  _createRenderTarget() {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    const fbo = gl.createFramebuffer();
    return { fbo, tex };
  }

  _ensureFboSize(w, h) {
    if (this.fboWidth === w && this.fboHeight === h) return;
    const gl = this.gl;
    this.fboWidth = w;
    this.fboHeight = h;

    for (const target of [this.prevTarget, this.currTarget]) {
      gl.bindTexture(gl.TEXTURE_2D, target.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.tex, 0);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  resize(width, height) {
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
  }

  /**
   * Computes `object-fit: cover` UV transform so video fills viewport without stretching,
   * and returns the exact metrics so hand landmarks align pixel-for-pixel.
   */
  computeViewMetrics(videoWidth, videoHeight, mirror) {
    const cw = this.canvas.width || 1;
    const ch = this.canvas.height || 1;
    const vw = videoWidth || cw;
    const vh = videoHeight || ch;

    const canvasAspect = cw / ch;
    const videoAspect = vw / vh;

    let scaleX = 1;
    let scaleY = 1;
    let offsetX = 0;
    let offsetY = 0;

    if (canvasAspect > videoAspect) {
      scaleY = videoAspect / canvasAspect;
      offsetY = (1 - scaleY) * 0.5;
    } else if (canvasAspect < videoAspect) {
      scaleX = canvasAspect / videoAspect;
      offsetX = (1 - scaleX) * 0.5;
    }

    this._uvScaleOffset[0] = scaleX;
    this._uvScaleOffset[1] = scaleY;
    this._uvScaleOffset[2] = offsetX;
    this._uvScaleOffset[3] = offsetY;

    this._viewMetrics.scaleX = scaleX;
    this._viewMetrics.scaleY = scaleY;
    this._viewMetrics.offsetX = offsetX;
    this._viewMetrics.offsetY = offsetY;
    this._viewMetrics.mirror = mirror;
    return this._viewMetrics;
  }

  uploadVideoFrame(video) {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) return false;

    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.videoTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);

    if (this._videoTexW !== vw || this._videoTexH !== vh) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, vw, vh, 0, gl.RGBA, gl.UNSIGNED_BYTE, video);
      this._videoTexW = vw;
      this._videoTexH = vh;
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, video);
    }
    return true;
  }

  _bindStyleUniforms(prog, style, state) {
    const gl = this.gl;
    const u = this.uniformCache.get(prog);
    const w = this.canvas.width;
    const h = this.canvas.height;

    gl.useProgram(prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.videoTex);
    if (u.u_video) gl.uniform1i(u.u_video, 0);
    if (u.u_mirror) gl.uniform1f(u.u_mirror, state.mirror ? 1.0 : 0.0);
    if (u.u_uvScaleOffset) gl.uniform4fv(u.u_uvScaleOffset, this._uvScaleOffset);
    if (u.u_resolution) gl.uniform2f(u.u_resolution, w, h);
    if (u.u_texelSize) gl.uniform2f(u.u_texelSize, 1.0 / Math.max(1, this._videoTexW || w), 1.0 / Math.max(1, this._videoTexH || h));
    if (u.u_time) gl.uniform1f(u.u_time, state.timeSec);
    if (u.u_invHomography) gl.uniformMatrix3fv(u.u_invHomography, false, state.invHomography);
    if (u.u_maskEnabled) gl.uniform1f(u.u_maskEnabled, state.maskEnabled ? 1.0 : 0.0);
    if (u.u_frameActive) gl.uniform1f(u.u_frameActive, state.frameActive ? 1.0 : 0.0);
    if (u.u_effectsEnabled) gl.uniform1f(u.u_effectsEnabled, state.effectsEnabled ? 1.0 : 0.0);
    if (u.u_params) gl.uniform4fv(u.u_params, style.uniforms);
    if (u.u_accentColor) gl.uniform3fv(u.u_accentColor, style.accent);
  }

  render(state) {
    const gl = this.gl;
    const w = this.canvas.width;
    const h = this.canvas.height;
    gl.bindVertexArray(this.vao);

    // Fast path when frame is inactive or effects are toggled off
    if (!state.frameActive || !state.effectsEnabled) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      const u = this.uniformCache.get(this.passthroughProgram);
      gl.useProgram(this.passthroughProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.videoTex);
      if (u.u_video) gl.uniform1i(u.u_video, 0);
      if (u.u_mirror) gl.uniform1f(u.u_mirror, state.mirror ? 1.0 : 0.0);
      if (u.u_uvScaleOffset) gl.uniform4fv(u.u_uvScaleOffset, this._uvScaleOffset);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindVertexArray(null);
      return;
    }

    const currProg = this.programs.get(state.currStyle.id);
    const transitioning =
      state.prevStyle &&
      state.prevStyle.id !== state.currStyle.id &&
      state.transition < 1.0;

    if (!transitioning) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      state.maskEnabled = true;
      this._bindStyleUniforms(currProg, state.currStyle, state);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindVertexArray(null);
      return;
    }

    // 250ms wipe/crossfade transition: render prev and curr unmasked into FBOs, then composite
    this._ensureFboSize(w, h);
    const prevProg = this.programs.get(state.prevStyle.id);

    state.maskEnabled = false;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.prevTarget.fbo);
    gl.viewport(0, 0, w, h);
    this._bindStyleUniforms(prevProg, state.prevStyle, state);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.currTarget.fbo);
    gl.viewport(0, 0, w, h);
    this._bindStyleUniforms(currProg, state.currStyle, state);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Composite to screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    const cu = this.uniformCache.get(this.compositeProgram);
    gl.useProgram(this.compositeProgram);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.videoTex);
    if (cu.u_video) gl.uniform1i(cu.u_video, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.prevTarget.tex);
    if (cu.u_prevTex) gl.uniform1i(cu.u_prevTex, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.currTarget.tex);
    if (cu.u_currTex) gl.uniform1i(cu.u_currTex, 2);

    if (cu.u_mirror) gl.uniform1f(cu.u_mirror, state.mirror ? 1.0 : 0.0);
    if (cu.u_uvScaleOffset) gl.uniform4fv(cu.u_uvScaleOffset, this._uvScaleOffset);
    if (cu.u_invHomography) gl.uniformMatrix3fv(cu.u_invHomography, false, state.invHomography);
    if (cu.u_frameActive) gl.uniform1f(cu.u_frameActive, 1.0);
    if (cu.u_effectsEnabled) gl.uniform1f(cu.u_effectsEnabled, 1.0);
    if (cu.u_transition) gl.uniform1f(cu.u_transition, state.transition);
    if (cu.u_accentColor) gl.uniform3fv(cu.u_accentColor, state.currStyle.accent);
    if (cu.u_resolution) gl.uniform2f(cu.u_resolution, w, h);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }

  /**
   * Captures ONLY the quadrilateral-framed region as a tight PNG data URL.
   * Must be called right after `render(state)` while the WebGL backbuffer holds the frame.
   */
  captureFramedQuadPng(quad) {
    const w = this.canvas.width;
    const h = this.canvas.height;
    if (!w || !h || !quad) return null;

    let minX = 1, minY = 1, maxX = 0, maxY = 0;
    for (let i = 0; i < 4; i++) {
      if (quad[i].x < minX) minX = quad[i].x;
      if (quad[i].y < minY) minY = quad[i].y;
      if (quad[i].x > maxX) maxX = quad[i].x;
      if (quad[i].y > maxY) maxY = quad[i].y;
    }

    const sx = Math.max(0, Math.floor(minX * w));
    const sy = Math.max(0, Math.floor(minY * h));
    const ex = Math.min(w, Math.ceil(maxX * w));
    const ey = Math.min(h, Math.ceil(maxY * h));
    const cw = Math.max(16, ex - sx);
    const ch = Math.max(16, ey - sy);

    const out = document.createElement('canvas');
    out.width = cw;
    out.height = ch;
    const ctx = out.getContext('2d');

    // Clip to exact quad polygon in cropped coordinates
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(quad[0].x * w - sx, quad[0].y * h - sy);
    ctx.lineTo(quad[1].x * w - sx, quad[1].y * h - sy);
    ctx.lineTo(quad[2].x * w - sx, quad[2].y * h - sy);
    ctx.lineTo(quad[3].x * w - sx, quad[3].y * h - sy);
    ctx.closePath();
    ctx.clip();

    ctx.drawImage(this.canvas, sx, sy, cw, ch, 0, 0, cw, ch);
    ctx.restore();

    return out.toDataURL('image/png');
  }

  dispose() {
    const gl = this.gl;
    for (const prog of this.programs.values()) gl.deleteProgram(prog);
    gl.deleteProgram(this.passthroughProgram);
    gl.deleteProgram(this.compositeProgram);
    gl.deleteTexture(this.videoTex);
    gl.deleteTexture(this.prevTarget.tex);
    gl.deleteTexture(this.currTarget.tex);
    gl.deleteFramebuffer(this.prevTarget.fbo);
    gl.deleteFramebuffer(this.currTarget.fbo);
    gl.deleteBuffer(this.vbo);
    gl.deleteVertexArray(this.vao);
  }
}
