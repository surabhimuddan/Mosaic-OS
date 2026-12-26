import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '../..');
const text = (f: string) => readFileSync(join(root, f), 'utf8');
const readme = text('README.md');

describe('the README matches the repository', () => {
  it('links and pictures exist', () => {
    const links = [...readme.matchAll(/\]\((?!https?:|#)([^)\s]+)\)/g)].map(
      (m) => m[1],
    );
    expect(links.length).toBeGreaterThan(0);
    expect(links.filter((p) => !existsSync(join(root, p)))).toEqual([]);
  });

  it('npm scripts exist', () => {
    const scripts = Object.keys(JSON.parse(text('package.json')).scripts);
    const used = [...readme.matchAll(/npm run ([\w:]+)/g)].map((m) => m[1]);
    expect(used.length).toBeGreaterThan(0);
    expect(used.filter((x) => !scripts.includes(x))).toEqual([]);
  });
});
