/**
 * FrameFX Style Packs Config
 *
 * Adding a new style takes ~10 lines: add an entry with { id, name, pack, accent, uniforms, shader }.
 * Each `shader` implements `vec3 applyStyle(vec2 uv, vec2 quadUv, vec3 baseColor)` in GLSL ES 3.00.
 */

export const STYLE_PACKS = [
  { id: 'all', label: 'All Styles' },
  { id: 'art', label: 'Art & Print' },
  { id: 'scifi', label: 'Sci-Fi & Cyber' },
  { id: 'retro', label: 'Retro & Thermal' },
];

export const STYLE_DEFINITIONS = [
  {
    id: 'pencil',
    name: 'Pencil Sketch',
    pack: 'art',
    accent: [0.92, 0.88, 0.78],
    uniforms: [1.4, 0.22, 0.85, 0.0], // edgeRadius, threshold, paperWarmth
    shader: `vec3 applyStyle(vec2 uv, vec2 quadUv, vec3 baseColor) {
      float edge = sobelEdge(uv, u_params.x);
      float lum = luma(baseColor);
      float hatch = step(0.45, fract((quadUv.x + quadUv.y) * 90.0)) * (1.0 - smoothstep(0.15, 0.55, lum)) * 0.25;
      float ink = clamp(smoothstep(u_params.y, 0.72, edge) + hatch, 0.0, 1.0);
      float grain = (hash12(uv * u_resolution) - 0.5) * 0.06;
      vec3 paper = vec3(0.95, 0.92, 0.85) * (0.94 + 0.06 * lum) + grain;
      return mix(paper, vec3(0.11, 0.11, 0.14), ink);
    }`,
  },
  {
    id: 'comic',
    name: 'Comic Halftone',
    pack: 'art',
    accent: [1.0, 0.82, 0.2],
    uniforms: [5.0, 68.0, 1.6, 0.0], // colorLevels, dotDensity, edgeThickness
    shader: `vec3 applyStyle(vec2 uv, vec2 quadUv, vec3 baseColor) {
      vec3 quant = floor(baseColor * u_params.x + 0.5) / u_params.x;
      float lum = luma(baseColor);
      vec2 cell = fract(quadUv * u_params.y) - 0.5;
      float dotMask = smoothstep(0.48, 0.34, length(cell) + lum * 0.38);
      vec3 inkColor = mix(quant * 1.18, quant * 0.42, dotMask * 0.55);
      float edge = smoothstep(0.24, 0.52, sobelEdge(uv, u_params.z));
      return mix(inkColor, vec3(0.05, 0.05, 0.07), edge);
    }`,
  },
  {
    id: 'anime',
    name: 'Anime Cel',
    pack: 'art',
    accent: [1.0, 0.52, 0.72],
    uniforms: [4.0, 1.35, 1.25, 0.0], // celBands, saturation, edgeRadius
    shader: `vec3 applyStyle(vec2 uv, vec2 quadUv, vec3 baseColor) {
      vec3 smoothCol = (baseColor + sampleScreen(uv + u_texelSize * 2.0) + sampleScreen(uv - u_texelSize * 2.0)) / 3.0;
      float lum = luma(smoothCol);
      float celLum = floor(lum * u_params.x + 0.35) / u_params.x;
      vec3 saturated = mix(vec3(lum), smoothCol, u_params.y);
      vec3 cel = saturated * (celLum / max(lum, 0.05));
      float rim = smoothstep(0.18, 0.46, sobelEdge(uv, u_params.z));
      return mix(clamp(cel + vec3(0.06, 0.03, 0.08), 0.0, 1.0), vec3(0.09, 0.06, 0.14), rim * 0.85);
    }`,
  },
  {
    id: 'cyberpunk',
    name: 'Cyberpunk Neon',
    pack: 'scifi',
    accent: [0.0, 0.95, 0.9],
    uniforms: [1.8, 0.35, 0.0, 0.0], // bloomRadius, scanlineStrength
    shader: `vec3 applyStyle(vec2 uv, vec2 quadUv, vec3 baseColor) {
      float lum = luma(baseColor);
      vec3 shadowTint = vec3(0.04, 0.72, 0.86);
      vec3 highTint = vec3(0.98, 0.18, 0.74);
      vec3 graded = mix(shadowTint * lum * 1.4, highTint * (0.4 + lum), smoothstep(0.25, 0.82, lum));
      float edge = sobelEdge(uv, u_params.x);
      vec3 bloom = mix(vec3(0.0, 1.0, 0.95), vec3(1.0, 0.15, 0.85), sin(quadUv.x * 3.14159)) * smoothstep(0.18, 0.65, edge);
      float scan = 1.0 - u_params.y * 0.18 * (0.5 + 0.5 * sin(quadUv.y * 240.0 + u_time * 4.0));
      return clamp((graded + bloom * 0.95) * scan, 0.0, 1.0);
    }`,
  },
  {
    id: 'glitch',
    name: 'Glitch',
    pack: 'scifi',
    accent: [0.35, 1.0, 0.55],
    uniforms: [0.018, 18.0, 0.0, 0.0], // shiftScale, sliceCount
    shader: `vec3 applyStyle(vec2 uv, vec2 quadUv, vec3 baseColor) {
      float t = floor(u_time * 12.0);
      float slice = floor(quadUv.y * u_params.y);
      float rnd = hash12(vec2(slice, t));
      float jitter = (rnd > 0.74) ? (rnd - 0.85) * 0.14 : 0.0;
      float split = u_params.x * (0.6 + 0.8 * hash12(vec2(t, 7.0)));
      float r = sampleScreen(uv + vec2(split + jitter, 0.0)).r;
      float g = sampleScreen(uv + vec2(jitter * 0.5, 0.0)).g;
      float b = sampleScreen(uv + vec2(-split + jitter, 0.0)).b;
      vec3 col = vec3(r, g, b);
      float bar = step(0.92, hash12(vec2(floor(quadUv.y * 90.0), t)));
      return mix(col, vec3(0.15, 1.0, 0.65) * luma(col), bar * 0.45);
    }`,
  },
  {
    id: 'xray',
    name: 'X-Ray',
    pack: 'scifi',
    accent: [0.42, 0.86, 1.0],
    uniforms: [1.6, 0.75, 0.0, 0.0], // edgeRadius, contrast
    shader: `vec3 applyStyle(vec2 uv, vec2 quadUv, vec3 baseColor) {
      float invLum = pow(clamp(1.0 - luma(baseColor), 0.0, 1.0), 1.35);
      float edge = sobelEdge(uv, u_params.x);
      vec3 bone = mix(vec3(0.02, 0.07, 0.13), vec3(0.75, 0.96, 1.0), invLum);
      vec3 glow = vec3(0.35, 0.85, 1.0) * smoothstep(0.15, 0.6, edge) * 0.55;
      float vig = 1.0 - 0.35 * dot(quadUv - 0.5, quadUv - 0.5);
      return clamp((bone + glow) * vig, 0.0, 1.0);
    }`,
  },
  {
    id: 'pixel',
    name: 'Pixel Art 8-Bit',
    pack: 'retro',
    accent: [0.98, 0.45, 0.32],
    uniforms: [42.0, 5.0, 0.0, 0.0], // gridSize, paletteSteps
    shader: `vec3 applyStyle(vec2 uv, vec2 quadUv, vec3 baseColor) {
      vec2 stepUv = floor(uv * u_params.x) / u_params.x;
      vec3 px = sampleScreen(stepUv);
      float bayer = (hash12(floor(quadUv * u_params.x)) - 0.5) * (0.65 / u_params.y);
      vec3 quant = floor((px + bayer) * u_params.y + 0.5) / u_params.y;
      return clamp(quant, 0.0, 1.0);
    }`,
  },
  {
    id: 'crt',
    name: 'Retro CRT',
    pack: 'retro',
    accent: [0.45, 0.95, 0.45],
    uniforms: [0.18, 220.0, 0.0, 0.0], // curvature, scanFreq
    shader: `vec3 applyStyle(vec2 uv, vec2 quadUv, vec3 baseColor) {
      vec2 c = quadUv - 0.5;
      vec2 warp = c * (dot(c, c) * u_params.x);
      vec2 uvw = uv + warp * 0.25;
      float r = sampleScreen(uvw + vec2(u_texelSize.x * 2.0, 0.0)).r;
      float g = sampleScreen(uvw).g;
      float b = sampleScreen(uvw - vec2(u_texelSize.x * 2.0, 0.0)).b;
      float scan = 0.78 + 0.22 * sin(quadUv.y * u_params.y + u_time * 8.0);
      vec3 grille = vec3(0.88 + 0.12 * sin(quadUv.x * 360.0), 0.92, 0.88 + 0.12 * cos(quadUv.x * 360.0));
      float vig = 1.0 - 0.85 * dot(c, c);
      return clamp(vec3(r, g, b) * scan * grille * vig * 1.12, 0.0, 1.0);
    }`,
  },
  {
    id: 'thermal',
    name: 'Thermal Infrared',
    pack: 'retro',
    accent: [1.0, 0.42, 0.1],
    uniforms: [1.15, 0.0, 0.0, 0.0], // contrast
    shader: `vec3 applyStyle(vec2 uv, vec2 quadUv, vec3 baseColor) {
      float t = clamp((luma(baseColor) - 0.12) * u_params.x, 0.0, 1.0);
      vec3 c0 = vec3(0.05, 0.04, 0.24);
      vec3 c1 = vec3(0.46, 0.05, 0.56);
      vec3 c2 = vec3(0.95, 0.25, 0.08);
      vec3 c3 = vec3(1.00, 0.84, 0.12);
      vec3 c4 = vec3(1.00, 0.98, 0.92);
      vec3 heat = mix(c0, c1, smoothstep(0.0, 0.28, t));
      heat = mix(heat, c2, smoothstep(0.28, 0.55, t));
      heat = mix(heat, c3, smoothstep(0.55, 0.82, t));
      return mix(heat, c4, smoothstep(0.82, 1.0, t));
    }`,
  },
  {
    id: 'vintage',
    name: 'Vintage Film',
    pack: 'retro',
    accent: [0.94, 0.72, 0.42],
    uniforms: [0.09, 0.48, 0.0, 0.0], // grainAmount, vignetteStrength
    shader: `vec3 applyStyle(vec2 uv, vec2 quadUv, vec3 baseColor) {
      vec3 sepia = vec3(
        dot(baseColor, vec3(0.393, 0.769, 0.189)),
        dot(baseColor, vec3(0.349, 0.686, 0.168)),
        dot(baseColor, vec3(0.272, 0.534, 0.131))
      );
      vec3 col = mix(baseColor, sepia, 0.72);
      float grain = (hash12(uv * u_resolution + fract(u_time) * 100.0) - 0.5) * u_params.x;
      float leak = smoothstep(0.9, 0.0, length(quadUv - vec2(0.12, 0.18))) * 0.24;
      float vig = 1.0 - u_params.y * dot(quadUv - 0.5, quadUv - 0.5) * 2.2;
      return clamp((col + vec3(1.0, 0.42, 0.12) * leak + grain) * vig, 0.0, 1.0);
    }`,
  },
];
