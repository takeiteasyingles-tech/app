// When an open app may reload into a new version (spec 05 "New versions reach the phone").
import { describe, expect, it } from 'vitest';
import { maySwap, sameBuild } from '../src/core/appUpdate';

describe('maySwap', () => {
  it('a page just opened swaps on any screen', () => {
    expect(maySwap('fresh', 'player', 0)).toBe(true);
    expect(maySwap('fresh', 'inicio', 0)).toBe(true);
  });

  it('in the background everything but forms, the Mic and the season test', () => {
    expect(maySwap('hidden', 'player', 0)).toBe(true);
    for (const r of ['entrar', 'cadastro', 'maggie', 'temporadaTeste'] as const)
      expect(maySwap('hidden', r, 0), r).toBe(false);
  });

  it('in front of the learner never in a lesson', () => {
    expect(maySwap('calm', 'trilha', 0)).toBe(true);
    for (const r of ['player', 'concluido', 'extraPlay', 'maggie'] as const)
      expect(maySwap('calm', r, 0), r).toBe(false);
  });

  it('waits for the writes on their way', () => {
    for (const m of ['fresh', 'hidden', 'calm'] as const) expect(maySwap(m, 'inicio', 1), m).toBe(false);
  });
});

it('sameBuild compares the entry script', () => {
  const html = '<script type="module" crossorigin src="/assets/index-AAAA.js"></script>';
  expect(sameBuild(html, '/assets/index-AAAA.js')).toBe(true);
  expect(sameBuild(html, '/assets/index-BBBB.js')).toBe(false);
  expect(sameBuild(html, null)).toBe(false);
});
