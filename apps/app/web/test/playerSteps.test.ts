// screens/player: the step a finished scene or dialogue completes. Since 0013 the player marked the old
// step numbers (the scene's end marked 4, the dialogue's end 5), so need() never cleared Take a Look or
// Take It In and learners were stuck there. The e2e U2 full flow watches both steps end to end.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { STEP } from '@tie/shared/constants';
import { type GateEpisode, type GateState, need } from '@tie/shared/domain/gating';
import { stepKey } from '@tie/shared/state';
import { describe, expect, it } from 'vitest';

const src = (f: string) => readFileSync(fileURLToPath(new URL(`../src/screens/player/${f}`, import.meta.url)), 'utf8');

const ep: GateEpisode = { num: 1, ebook: 1, sceneVideo: '/m/scene.mp4', mic: [], ex: [], testCount: 0 };
const at = (step: number, ok: number[] = []): GateState => ({
  ebooks: {},
  epsDone: {},
  prog: { 1: step },
  stepOk: Object.fromEntries(ok.map((n) => [stepKey(1, n), true])),
  scores: {},
  exAns: {},
});

describe('player step marks', () => {
  it('names steps with STEP, never a literal number', () => {
    for (const f of ['Player.tsx', 'steps.tsx']) {
      expect(src(f), f).not.toMatch(/\bmark\(\s*\d/);
      expect(src(f), f).not.toMatch(/\bmarkStep\([^,)]*,\s*\d/);
    }
    expect(src('Player.tsx')).toMatch(/\bmark\(STEP\.LOOK\)/);
    expect(src('Player.tsx')).toMatch(/\bmark\(STEP\.DIALOG\)/);
  });

  it('the scene completes Take a Look and the dialogue Take It In', () => {
    expect(need(ep, at(STEP.LOOK), STEP.LOOK)).toBe('Assista à cena até o fim');
    expect(need(ep, at(STEP.LOOK, [STEP.LOOK]), STEP.LOOK)).toBe('');
    expect(need(ep, at(STEP.DIALOG), STEP.DIALOG)).toBe('Ouça o diálogo até o fim');
    expect(need(ep, at(STEP.DIALOG, [STEP.DIALOG]), STEP.DIALOG)).toBe('');
    // The numbers the player used to mark (the prototype's 4 and 5) unlock neither.
    expect(need(ep, at(STEP.LOOK, [4]), STEP.LOOK)).not.toBe('');
    expect(need(ep, at(STEP.DIALOG, [5]), STEP.DIALOG)).not.toBe('');
  });
});
