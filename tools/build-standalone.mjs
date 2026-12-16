#!/usr/bin/env node
// Bundles the entire zero-dependency ATLAS Map-Generator Studio into a single
// self-contained, double-clickable HTML file (dist/atlas-standalone.html) that runs
// locally in any browser without needing a local HTTP server!

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Strict topological module order (matches exact ES import graph)
const MODULES = [
  'src/core/rng.js',
  'src/core/spec.js',
  'src/styles/themes.js',
  'src/core/parser.js',
  'src/core/presets.js',
  'src/core/terrain.js',
  'src/core/geopolitics.js',
  'src/core/allsim-adapter.js',
  'src/renderer/camera.js',
  'src/renderer/textures.js',
  'src/renderer/shaders.js',
  'src/renderer/air.js',
  'src/renderer/webgl-renderer.js',
  'src/renderer/canvas-renderer.js',
  'src/renderer/assets.js',
  'src/renderer/overlay-2d.js',
  'src/engine/map-engine.js',
  'src/ui/studio.js',
];

function stripModuleSyntax(code, filePath) {
  let out = code
    // Remove multi-line and single-line ES imports
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    // Strip leading `export ` keyword on declarations
    .replace(/^export\s+(?=(?:async\s+)?(?:function|class|const|let|var)\b)/gm, '');

  // Rename file-private duplicate helper symbols safely if any exist across modules
  if (filePath.endsWith('textures.js')) {
    out = out.replace(/\bcreateTex2D\b/g, '__tex_createTex2D');
  }
  return `\n// ======== ${filePath} ========\n${out}\n`;
}

const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'styles/studio.css'), 'utf8');

const bundledJs = `(() => {\n'use strict';\n${MODULES.map((m) => stripModuleSyntax(fs.readFileSync(path.join(root, m), 'utf8'), m)).join('\n')}\n})();`
  .replace(/<\/script/gi, '<\\/script');

// Replace external stylesheets & module script with inline equivalents
const standaloneHtml = html
  .replace(/<link\s+rel="stylesheet"\s+href="\.\/styles\/fonts\.css"\s*\/?>/i, '')
  .replace(/<link\s+rel="stylesheet"\s+href="\.\/styles\/studio\.css"\s*\/?>/i, `<style>\n${css}\n</style>`)
  .replace(/<script\s+type="module"\s+src="\.\/src\/ui\/studio\.js"><\/script>/i, () => `<script>\n${bundledJs}\n</script>`);

const distDir = path.join(root, 'dist');
fs.mkdirSync(distDir, { recursive: true });
const outPath = path.join(distDir, 'atlas-standalone.html');
fs.writeFileSync(outPath, standaloneHtml, 'utf8');

console.log(`Built standalone single-file studio: ${outPath} (${(standaloneHtml.length / 1024).toFixed(1)} KB)`);
