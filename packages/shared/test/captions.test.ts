import { describe, expect, it } from 'vitest';
import { EpisodeEdit } from '../src/contracts/admin';
import {
  captionAt,
  captionSeconds,
  captionsMatch,
  castNameOf,
  cleanCaptions,
  defaultCaptionStyle,
  shiftCaptions,
} from '../src/domain/captions';

describe('manual caption edits', () => {
  const schema = EpisodeEdit.update;
  it('keeps corrected lines and independent styles, including reset', () => {
    const sceneCaptions = [{ t: 0, end: 2, en: 'Hello!', pt: 'Olá!' }];
    const sceneCaptionStyle = {
      ...defaultCaptionStyle,
      pt: { ...defaultCaptionStyle.pt, color: '#224499', strength: 0 },
    };
    expect(schema.parse({ sceneCaptions, sceneCaptionStyle })).toEqual({ sceneCaptions, sceneCaptionStyle });
    expect(schema.parse({ sceneCaptionStyle: null })).toEqual({ sceneCaptionStyle: null });
    expect(schema.parse({ sceneCaptions })).not.toHaveProperty('sceneCaptionStyle');
  });
  it('rejects invalid colors, fonts and size', () => {
    for (const patch of [{ color: 'red;' }, { font: 'url(x)' }, { size: 999 }]) {
      const sceneCaptionStyle = { ...defaultCaptionStyle, en: { ...defaultCaptionStyle.en, ...patch } };
      expect(schema.safeParse({ sceneCaptionStyle }).success).toBe(false);
    }
  });
});

describe('captionSeconds', () => {
  it('reads seconds and clock times', () => {
    expect([12.5, '12.5', '00:12', '01:02.5', '1:02:03', '0:05,5'].map(captionSeconds)).toEqual([
      12.5, 12.5, 12, 62.5, 3723, 5.5,
    ]);
  });
  it('refuses what is not a time', () => {
    expect([-1, Number.NaN, '', 'soon', '1:2:3:4', null].map(captionSeconds)).toEqual([
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
  });
});

describe('cleanCaptions', () => {
  it('orders lines, drops the useless ones and never overlaps', () => {
    const out = cleanCaptions([
      { start: '00:05', end: '00:09', en: ' How are  you? ', pt: 'Como vai?' },
      { start: '00:01', end: '00:06', en: 'Hi!', pt: 'Oi!' },
      { start: 'x', end: '00:06', en: 'No time' },
      { start: '00:10', end: '00:12', en: '' },
      null,
    ]);
    expect(out).toEqual([
      { t: 1, end: 5, en: 'Hi!', pt: 'Oi!' },
      { t: 5, end: 9, en: 'How are you?', pt: 'Como vai?' },
    ]);
  });
  it('repairs an end before its start and caps a line that stays too long', () => {
    expect(cleanCaptions([{ t: 3, end: 2, en: 'a' }])[0]?.end).toBe(5.5);
    expect(cleanCaptions([{ t: 3, end: 90, en: 'a' }])[0]?.end).toBe(15);
  });
  it('shares the time between lines given the same start', () => {
    const out = cleanCaptions([
      { t: 2, end: 4, en: 'a' },
      { t: 2, end: 4, en: 'b' },
      { t: 4, end: 6, en: 'c' },
    ]);
    expect(out.map((l) => [l.t, l.end])).toEqual([
      [2, 3],
      [3, 4],
      [4, 6],
    ]);
  });
  it('every end is after its start, in order, whatever comes in', () => {
    const raw = Array.from({ length: 60 }, (_, i) => ({ t: Math.floor(i / 4), end: Math.floor(i / 4), en: `l${i}` }));
    const out = cleanCaptions(raw);
    expect(out).toHaveLength(60);
    out.forEach((l, i) => {
      expect(l.end).toBeGreaterThan(l.t);
      if (i) expect(l.t).toBeGreaterThanOrEqual((out[i - 1] as { t: number }).t);
    });
  });
  it('is not fooled by something that is not a list', () => {
    expect(cleanCaptions('x')).toEqual([]);
  });
});

describe('captionAt', () => {
  const lines = [
    { t: 1, end: 3, en: 'a', pt: '' },
    { t: 5, end: 8, en: 'b', pt: '' },
  ];
  it('finds the line of the moment, and nothing between lines', () => {
    expect([0, 1, 2.9, 3, 5, 8].map((s) => captionAt(lines, s)?.en ?? null)).toEqual([null, 'a', 'a', null, 'b', null]);
  });
});

it('shiftCaptions moves every line and never below zero', () => {
  expect(
    shiftCaptions(
      [
        { t: 0.3, end: 2 },
        { t: undefined, end: 4 },
      ],
      -0.5,
    ),
  ).toEqual([
    { t: 0, end: 1.5 },
    { t: undefined, end: 3.5 },
  ]);
});

it('captionsMatch ties captions to their video', () => {
  expect(captionsMatch('a', 'a')).toBe(true);
  expect(captionsMatch(null, 'a')).toBe(true);
  expect(captionsMatch('a', 'b')).toBe(false);
  expect(captionsMatch('a', null)).toBe(false);
});

describe('Extra lines with who speaks (0028)', () => {
  it('keeps the speaker through cleaning', () => {
    expect(
      cleanCaptions([
        { start: '00:03', end: '00:04', en: 'Got it.', pt: 'Entendi.', who: ' Lucas ' },
        { start: '00:01', end: '00:02', en: 'Lucas!', pt: 'Lucas!', who: 'Maggie' },
        { start: '00:05', end: '00:06', en: 'Hmm.', pt: 'Hum.' },
      ]),
    ).toEqual([
      { t: 1, end: 2, en: 'Lucas!', pt: 'Lucas!', who: 'Maggie' },
      { t: 3, end: 4, en: 'Got it.', pt: 'Entendi.', who: 'Lucas' },
      { t: 5, end: 6, en: 'Hmm.', pt: 'Hum.' },
    ]);
  });

  it('spells the speaker as the cast does', () => {
    const cast = ['Maggie', 'Dona Barbara', 'Lucas'];
    expect(castNameOf('Maggie', cast)).toBe('Maggie');
    expect(castNameOf('MAGGIE', cast)).toBe('Maggie');
    expect(castNameOf('Bárbara', cast)).toBe('Dona Barbara');
    expect(castNameOf('Lucas Woods', cast)).toBe('Lucas');
    expect(castNameOf('Waiter', cast)).toBe('Waiter');
    expect(castNameOf('', cast)).toBe('');
    expect(castNameOf(undefined, cast)).toBe('');
  });
});
