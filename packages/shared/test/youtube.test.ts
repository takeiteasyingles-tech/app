import { describe, expect, it } from 'vitest';
import { adminContentApi } from '../src/contracts/admin';
import { YOUTUBE_EMBED_ORIGIN, youtubeEmbedUrl, youtubeId, youtubeWatchUrl } from '../src/domain/youtube';

const ID = 'dQw4w9WgXcQ';

describe('youtubeId (0020, spec 05 "Scene video from YouTube")', () => {
  it('reads the id from every accepted link form', () => {
    for (const link of [
      ID,
      `https://www.youtube.com/watch?v=${ID}`,
      `https://youtube.com/watch?feature=share&v=${ID}&t=42s`,
      `http://m.youtube.com/watch?v=${ID}`,
      `www.youtube.com/watch?v=${ID}`,
      `youtube.com/watch?v=${ID}#t=10`,
      `https://youtu.be/${ID}`,
      `https://youtu.be/${ID}?si=abc123&t=5`,
      `youtu.be/${ID}`,
      `https://www.youtube.com/shorts/${ID}`,
      `https://youtube.com/shorts/${ID}?feature=share`,
      `https://www.youtube.com/embed/${ID}`,
      `https://www.youtube-nocookie.com/embed/${ID}?rel=0`,
      `https://www.youtube.com/live/${ID}`,
      `  https://youtu.be/${ID}  `,
    ]) {
      expect(youtubeId(link), link).toBe(ID);
    }
  });

  it('refuses anything else', () => {
    for (const bad of [
      '',
      'hello',
      'dQw4w9WgXc',
      'dQw4w9WgXcQQ',
      `https://vimeo.com/${ID}`,
      `https://evil.com/watch?v=${ID}`,
      `https://youtube.com.evil.com/watch?v=${ID}`,
      `https://www.youtube.com/watch?v=${ID}x`,
      `https://www.youtube.com/watch/other?v=${ID}`,
      `https://www.youtube.com/playlist?list=${ID}`,
      `https://www.youtube.com/@channel`,
      `javascript:alert(1)//youtu.be/${ID}`,
      `ftp://youtu.be/${ID}`,
      `https://youtu.be/${ID} trailing`,
    ]) {
      expect(youtubeId(bad), bad).toBeNull();
    }
  });

  it('builds the privacy-enhanced embed and the watch link', () => {
    expect(youtubeEmbedUrl(ID)).toBe(
      `${YOUTUBE_EMBED_ORIGIN}/embed/${ID}?rel=0&playsinline=1&modestbranding=1&enablejsapi=1`,
    );
    expect(youtubeEmbedUrl(ID, 'https://app.example')).toContain('&origin=https%3A%2F%2Fapp.example');
    expect(youtubeEmbedUrl(ID, undefined, { fullscreen: false })).toContain('&fs=0');
    expect(youtubeWatchUrl(ID)).toBe(`https://www.youtube.com/watch?v=${ID}`);
  });

  it('the episode contract stores the id and rejects a bad link', () => {
    const update = adminContentApi.episodes.update.body;
    expect(update.parse({ sceneYoutube: `https://youtu.be/${ID}` })).toEqual({ sceneYoutube: ID });
    expect(update.parse({ sceneYoutube: null })).toEqual({ sceneYoutube: null });
    // Left out, an update never touches it (no default applied).
    expect(update.parse({ title: 'x' })).toEqual({ title: 'x' });
    const bad = update.safeParse({ sceneYoutube: 'https://vimeo.com/1' });
    expect(bad.success).toBe(false);
    expect(bad.error?.issues[0]?.message).toMatch(/link do YouTube/);
  });
});
