import { spawnSync } from 'node:child_process';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '..');

export const LAYOUT_TESTS = {
  'menus.test.js': ['the home screen fits the windows of small laptops in both languages, camera included'],
  'game-camera-start.test.js': [
    'every page of the camera setup keeps its buttons in reach in a low window, in both languages',
  ],
  'drive-screens.test.js': [
    'the pause screen fits into a low window',
    'a wide window shows the menus larger, and a click on the larger map hits the same street',
    'a fault card leaves the inside mirror free in a small window',
  ],
  'start-screen.test.js': ['the map of the places is large, and the buttons fit into every window'],
};

function main() {
  const titles = Object.values(LAYOUT_TESTS).flat();
  const { status } = spawnSync(
    process.execPath,
    [
      '--test',
      '--test-concurrency=2',
      '--test-timeout=600000',
      ...titles.map((title) => `--test-name-pattern=^${title}$`),
      ...Object.keys(LAYOUT_TESTS).map((file) => path.join('test', 'e2e', file)),
    ],
    { cwd: ROOT, stdio: 'inherit', env: { ...process.env, NO_PICTURE: '1' } },
  );
  process.exitCode = status ?? 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) main();
