import { STYLE_DEFINITIONS, STYLE_PACKS } from './stylePacks.config.js';
import { buildStyleFragmentShader } from './shaders.js';

/**
 * Data-driven Style Registry.
 * Exposes all styles compiled from `stylePacks.config.js`, plus pack filtering helpers.
 */
export const PACKS = STYLE_PACKS;

export const STYLES = STYLE_DEFINITIONS.map((def) => ({
  id: def.id,
  name: def.name,
  pack: def.pack,
  accent: new Float32Array(def.accent),
  uniforms: new Float32Array(def.uniforms),
  shader: buildStyleFragmentShader(def.shader),
}));

/**
 * Returns styles belonging to `packId` (or all styles when packId === 'all').
 */
export function getStylesForPack(packId = 'all') {
  if (!packId || packId === 'all') return STYLES;
  const filtered = STYLES.filter((s) => s.pack === packId);
  return filtered.length > 0 ? filtered : STYLES;
}

export function getStyleById(id) {
  return STYLES.find((s) => s.id === id) || STYLES[0];
}
