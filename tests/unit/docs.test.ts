import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '../..');
const files = [
  ...readdirSync(root).filter((f) => f.endsWith('.md')),
  ...readdirSync(join(root, 'docs'))
    .filter((f) => f.endsWith('.md'))
    .map((f) => `docs/${f}`),
];
const text = (f: string) => readFileSync(join(root, f), 'utf8');
const sections = (s: string, start: RegExp) => s.split(start).slice(1);

describe('documentation matches the repository', () => {
  it.each(files)('%s: source paths and links exist', (f) => {
    const s = text(f).replace(/^```[\s\S]*?^```/gm, '');
    const code = [
      ...s.matchAll(
        /`((?:src|tests|docs|scripts|benchmarks|experiments)\/[\w./-]+)`/g,
      ),
    ].map((m) => join(root, m[1]));
    const links = [
      ...s.matchAll(/\]\((?!https?:|#|mailto:)([^)#\s]+)(?:#[^)]*)?\)/g),
    ].map((m) => join(root, dirname(f), m[1]));
    expect([...code, ...links].filter((p) => !existsSync(p))).toEqual([]);
  });

  it('npm scripts mentioned anywhere exist', () => {
    const scripts = Object.keys(JSON.parse(text('package.json')).scripts);
    const used = files.flatMap((f) =>
      [...text(f).matchAll(/npm run ([\w:]+)/g)].map((m) => m[1]),
    );
    expect(used.filter((x) => !scripts.includes(x))).toEqual([]);
  });

  it('the course has thirty complete days', () => {
    const days = sections(text('docs/LEARN.md'), /^## Day \d+: /m);
    expect(days).toHaveLength(30);
    for (const d of days)
      for (const part of [
        'Learning objectives',
        'Intuitive theory',
        'Real-life analogy',
        'Relevant mathematics',
        'Important formulas',
        'Source files to inspect',
        'Interactive experiment',
        'Coding exercise',
        'Expected observations',
        'Common mistakes',
        'Self-assessment',
        'Relevant GATE topics',
        'University-style questions',
      ])
        expect(d, d.split('\n')[0]).toContain(`**${part}`);
  });

  it('there are at least 35 coding challenges, each with every part and no solution', () => {
    const all = sections(text('docs/CHALLENGES.md'), /^### \d+\. /m);
    expect(all.length).toBeGreaterThanOrEqual(35);
    for (const c of all) {
      for (const part of [
        'Problem',
        'Concepts',
        'Source files',
        'Expected behaviour',
        'Edge cases',
        'Acceptance criteria',
        'Suggested tests',
        'Hints',
      ])
        expect(c, c.split('\n')[0]).toContain(`**${part}.**`);
      expect(c).not.toContain('```');
    }
  });

  it('there are at least 60 interview questions', () => {
    expect(
      text('docs/INTERVIEW_PREP.md').match(/^\*\*\d+\. .+\?.*\*\*$/gm)?.length,
    ).toBeGreaterThanOrEqual(60);
  });
});
