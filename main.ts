/**
 * Make.fun game bundle generator — 月球工坊 MOONFORGE.
 *
 * Copies game/ and screenshots/ into the output directory, then writes
 * dossier.json with the kit library in vendor/makefun-game.ts.
 *
 *   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
 *
 * Node 22+, standard library only, no install, no build step.
 */

import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';

import { join, resolve } from 'node:path';

import { fileURLToPath } from 'node:url';

import { buildDossier } from './vendor/makefun-game.ts';

async function main(): Promise<void> {
  const baseDir = resolve(fileURLToPath(new URL('.', import.meta.url)));
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? 'out';

  console.log(`[makefun] Output directory resolved to: ${outputDir}`);

  // Empty first, so running twice gives the same bytes.
  rmSync(outputDir, { recursive: true, force: true });
  mkdirSync(outputDir, { recursive: true });

  const gameSrc = join(baseDir, 'game');
  if (!existsSync(gameSrc)) throw new Error(`Required game/ directory not found at ${gameSrc}`);
  console.log('[makefun] Copying game/ directory...');
  cpSync(gameSrc, join(outputDir, 'game'), { recursive: true });

  const screenshotsSrc = join(baseDir, 'screenshots');
  if (!existsSync(screenshotsSrc)) throw new Error(`Required screenshots/ directory not found at ${screenshotsSrc}`);
  console.log('[makefun] Copying screenshots/ directory...');
  cpSync(screenshotsSrc, join(outputDir, 'screenshots'), { recursive: true });

  console.log('[makefun] Building dossier.json via makefun-game library...');
  const dossierBytes = buildDossier(outputDir, {
    text_max_bytes: 163840,
    screenshots: { max: 4, max_bytes: 262144 },
    game_max_files: 993,
    game_max_bytes: 50331648,
    game_path_max_bytes: 1000,
  });

  const dossierPath = join(outputDir, 'dossier.json');
  writeFileSync(dossierPath, dossierBytes);
  console.log(`[makefun] Successfully wrote dossier.json to ${dossierPath} (${dossierBytes.length} bytes)`);
}

main().catch((err) => {
  console.error('[makefun] Fatal error during dossier build:', err);
  process.exit(1);
});
