import * as fs from 'node:fs';
import * as path from 'node:path';

function readVersion(): string {
  try {
    // dist/core/version.js and src/core/version.ts both sit two levels below the package root.
    const pkg = path.join(__dirname, '..', '..', 'package.json');
    return JSON.parse(fs.readFileSync(pkg, 'utf8')).version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

export const GENERATOR_VERSION = readVersion();
