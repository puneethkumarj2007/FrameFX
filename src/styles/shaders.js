/**
 * Shared WebGL2 vertex and fragment shader builders for FrameFX.
 *
 * Coordinate convention:
 *  - Screen UV `v_uv` is top-left origin: (0,0) = top-left, (1,1) = bottom-right.
 *  - Video sampling goes through `sampleVideo(screenUv)`, which handles selfie
 *    mirroring (`u_mirror`) and aspect-cover crop (`u_uvTransform`) transparently.
 *  - `u_invHomography` maps screen `v_uv` -> canonical quad space `quadUv` in [0,1]^2,
 *    allowing perspective-correct masking and tilted effect grids.
 */

export const FULLSCREEN_VERTEX_SHADER = `#version 300 es
precision highp float;

layout(location = 0) in vec2 a_pos;
out vec2 v_uv;

void main() {
  // Map NDC [-1, 1] (y-up) to top-left screen UV [0, 1] (y-down)
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

export const PASSTHROUGH_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 outColor;

uniform sampler2D u_video;
uniform float u_mirror;
uniform vec4 u_uvScaleOffset; // xy = scale, zw = offset for object-fit: cover

vec2 toVideoUv(vec2 screenUv) {
  vec2 uv = screenUv * u_uvScaleOffset.xy + u_uvScaleOffset.zw;
  if (u_mirror > 0.5) {
    uv.x = 1.0 - uv.x;
  }
  return clamp(uv, 0.0, 1.0);
}

void main() {
  outColor = texture(u_video, toVideoUv(v_uv));
}
`;

export const TRANSITION_COMPOSITE_SHADER = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 outColor;

uniform sampler2D u_video;
uniform sampler2D u_prevTex;
uniform sampler2D u_currTex;
uniform float u_mirror;
uniform vec4 u_uvScaleOffset;
uniform mat3 u_invHomography;
uniform float u_frameActive;
uniform float u_effectsEnabled;
uniform float u_transition; // 0 -> 1 over ~250ms
uniform vec3 u_accentColor;
uniform vec2 u_resolution;

vec2 toVideoUv(vec2 screenUv) {
  vec2 uv = screenUv * u_uvScaleOffset.xy + u_uvScaleOffset.zw;
  if (u_mirror > 0.5) {
    uv.x = 1.0 - uv.x;
  }
  return clamp(uv, 0.0, 1.0);
}

void main() {
  vec3 baseCol = texture(u_video, toVideoUv(v_uv)).rgb;

  if (u_frameActive < 0.5 || u_effectsEnabled < 0.5) {
    outColor = vec4(baseCol, 1.0);
    return;
  }

  vec3 p = u_invHomography * vec3(v_uv, 1.0);
  if (p.z <= 0.0001) {
    outColor = vec4(baseCol, 1.0);
    return;
  }

  vec2 q = p.xy / p.z;
  vec2 fw = max(fwidth(q), vec2(0.002));
  float inX = smoothstep(-fw.x, fw.x, q.x) * (1.0 - smoothstep(1.0 - fw.x, 1.0 + fw.x, q.x));
  float inY = smoothstep(-fw.y, fw.y, q.y) * (1.0 - smoothstep(1.0 - fw.y, 1.0 + fw.y, q.y));
  float mask = inX * inY;

  if (mask <= 0.001) {
    outColor = vec4(baseCol, 1.0);
    return;
  }

  // Note: FBO textures use standard OpenGL bottom-left origin, so sample with (v_uv.x, 1.0 - v_uv.y)
  vec2 fboUv = vec2(v_uv.x, 1.0 - v_uv.y);
  vec3 prevCol = texture(u_prevTex, fboUv).rgb;
  vec3 currCol = texture(u_currTex, fboUv).rgb;

  // Smooth diagonal wipe + crossfade inside the quad
  float wipeCoord = (q.x * 0.7 + q.y * 0.3);
  float wipe = smoothstep(u_transition * 1.25 - 0.25, u_transition * 1.25, wipeCoord);
  float blend = mix(1.0 - wipe, u_transition, 0.45);
  vec3 fxCol = mix(prevCol, currCol, clamp(blend, 0.0, 1.0));

  // Crisp subtle viewfinder border along quad edges
  float edgeDist = min(min(q.x, 1.0 - q.x), min(q.y, 1.0 - q.y));
  float border = 1.0 - smoothstep(0.0, 0.012, edgeDist);
  vec3 finalInside = mix(fxCol, u_accentColor, border * 0.65);

  outColor = vec4(mix(baseCol, finalInside, mask), 1.0);
}
`;

/**
 * Wraps a per-style GLSL `applyStyle(vec2 uv, vec2 quadUv, vec3 baseColor)` function
 * into a full WebGL2 fragment shader with quad masking and shared helpers.
 */
export function buildStyleFragmentShader(styleGlslBody) {
  return `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 outColor;

uniform sampler2D u_video;
uniform float u_mirror;
uniform vec4 u_uvScaleOffset;
uniform vec2 u_resolution;
uniform vec2 u_texelSize;
uniform float u_time;
uniform mat3 u_invHomography;
uniform float u_maskEnabled;
uniform float u_frameActive;
uniform float u_effectsEnabled;
uniform vec4 u_params;
uniform vec3 u_accentColor;

vec2 toVideoUv(vec2 screenUv) {
  vec2 uv = screenUv * u_uvScaleOffset.xy + u_uvScaleOffset.zw;
  if (u_mirror > 0.5) {
    uv.x = 1.0 - uv.x;
  }
  return clamp(uv, 0.0, 1.0);
}

vec3 sampleScreen(vec2 screenUv) {
  return texture(u_video, toVideoUv(screenUv)).rgb;
}

float luma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float sobelEdge(vec2 uv, float radius) {
  vec2 d = u_texelSize * radius;
  float tl = luma(sampleScreen(uv + vec2(-d.x, -d.y)));
  float tc = luma(sampleScreen(uv + vec2( 0.0, -d.y)));
  float tr = luma(sampleScreen(uv + vec2( d.x, -d.y)));
  float ml = luma(sampleScreen(uv + vec2(-d.x,  0.0)));
  float mr = luma(sampleScreen(uv + vec2( d.x,  0.0)));
  float bl = luma(sampleScreen(uv + vec2(-d.x,  d.y)));
  float bc = luma(sampleScreen(uv + vec2( 0.0,  d.y)));
  float br = luma(sampleScreen(uv + vec2( d.x,  d.y)));

  float gx = -tl - 2.0 * ml - bl + tr + 2.0 * mr + br;
  float gy = -tl - 2.0 * tc - tr + bl + 2.0 * bc + br;
  return clamp(sqrt(gx * gx + gy * gy), 0.0, 1.0);
}

${styleGlslBody}

void main() {
  vec3 baseCol = sampleScreen(v_uv);

  if (u_maskEnabled < 0.5) {
    // Unmasked render (used into offscreen FBOs during transitions)
    vec3 p = u_invHomography * vec3(v_uv, 1.0);
    vec2 q = (p.z > 0.0001) ? (p.xy / p.z) : v_uv;
    outColor = vec4(applyStyle(v_uv, q, baseCol), 1.0);
    return;
  }

  if (u_frameActive < 0.5 || u_effectsEnabled < 0.5) {
    outColor = vec4(baseCol, 1.0);
    return;
  }

  vec3 p = u_invHomography * vec3(v_uv, 1.0);
  if (p.z <= 0.0001) {
    outColor = vec4(baseCol, 1.0);
    return;
  }

  vec2 q = p.xy / p.z;
  vec2 fw = max(fwidth(q), vec2(0.002));
  float inX = smoothstep(-fw.x, fw.x, q.x) * (1.0 - smoothstep(1.0 - fw.x, 1.0 + fw.x, q.x));
  float inY = smoothstep(-fw.y, fw.y, q.y) * (1.0 - smoothstep(1.0 - fw.y, 1.0 + fw.y, q.y));
  float mask = inX * inY;

  if (mask <= 0.001) {
    outColor = vec4(baseCol, 1.0);
    return;
  }

  vec3 fxCol = applyStyle(v_uv, q, baseCol);

  // Subtle glass viewfinder border inside quad edge
  float edgeDist = min(min(q.x, 1.0 - q.x), min(q.y, 1.0 - q.y));
  float border = 1.0 - smoothstep(0.0, 0.012, edgeDist);
  vec3 finalInside = mix(fxCol, u_accentColor, border * 0.65);

  outColor = vec4(mix(baseCol, finalInside, mask), 1.0);
}
`;
}
