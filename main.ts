// TUMBLEWORKS entrypoint (TypeScript).
//
// The game itself is implemented in game/main.js as a plain ES module
// with no external dependencies. This file is the typed entrypoint for
// the project: it imports the game's start function, exposes a typed
// start() for hosts that load the TypeScript build, and starts the
// game when this module is used as the entrypoint.
//
// The browser page (game/index.html) loads game/main.js directly as a
// module, so the game also runs without a TypeScript build step.

// @ts-ignore — game/main.js is a plain JavaScript ES module and has no
// .d.ts; the import is resolved at runtime by the browser / bundler.
import { startGame } from './game/main.js';

let started = false;

export function start(): void {
  if (started) return;
  started = true;
  // Plain Node has no browser DOM, so starting the game would crash
  // on document access. Only start where a DOM exists; otherwise just
  // confirm the game module loaded and exit cleanly.
  if (typeof document === 'undefined') {
    if (typeof startGame === 'function') {
      console.log('[tumbleworks] headless: game module loaded, no DOM — skipping start.');
    }
    return;
  }
  startGame();
}

export function isStarted(): boolean {
  return started;
}

// Start the game when this module is used as the entrypoint.
start();
