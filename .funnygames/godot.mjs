import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';

// Godot 3.6.2 linux_headless RasterizerDummy emits these exact lines for dummy NULL RIDs
// and 96x96 mipmapped StreamTextures (36864 + 12280 mipmap bytes = 49144).
const ignoredHeadlessDiagnostics = new Set([
  'ERROR: VisualServer attempted to free a NULL RID.',
  'ERROR: Expected Image data size of 96x96x4 (without mipmaps) = 36864 bytes, got 49144 bytes instead.',
]);

function run(godot, project, args, phase, strict) {
  const result = spawnSync(godot, ['--no-window', '--audio-driver', 'Dummy', '--path', project, ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 300000, maxBuffer: 16 * 1024 * 1024,
  });
  const text = stripVTControlCharacters(`${result.stdout ?? ''}\n${result.stderr ?? ''}`);
  const diagnostics = text
    .split(/\r?\n/)
    .filter(line => /^\s*(?:SCRIPT\s+ERROR\b|ERROR\b|Parse\s*Error\b)\s*:?/i.test(line) && !ignoredHeadlessDiagnostics.has(line.trim()));
  if (result.error || result.status !== 0 || (strict && diagnostics.length)) {
    throw new Error(`Godot ${phase} failed${diagnostics.length ? ' with diagnostics' : ''} (exit ${result.status ?? result.signal ?? 'unknown'}):\n${diagnostics.length ? diagnostics.join('\n') : text.trim()}${result.error ? `\n${result.error.message}` : ''}`);
  }
  return diagnostics.length;
}

export function exportWeb(godot, project, output, scratch) {
  // A cold Godot 3 import can report missing .import dependencies (including
  // transitive preload parse errors) before importing them. This unpublished
  // pack run waits for the import/export scan to finish. Its pack is discarded.
  const startupDiagnostics = run(godot, project, ['--export-pack', 'FunnyGames R2 Web', path.join(scratch, 'import-warmup.pck')], 'unpublished import warmup', false);
  console.log(`Godot unpublished import warmup completed (${startupDiagnostics} startup diagnostics); checking a fresh final export`);
  // No errors are suppressed in the final process, even when Godot returns 0
  // and writes all the expected runtime files.
  run(godot, project, ['--export', 'FunnyGames R2 Web', path.join(output, 'index.html')], 'final export', true);
}
