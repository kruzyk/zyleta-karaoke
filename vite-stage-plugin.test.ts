// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { mkdtemp, writeFile, readFile, access, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  STAGE_AI_CRAWLERS,
  resolveBasePath,
  buildStageRobotsTxt,
  transformStageHtml,
  applyStageBundleFiles,
} from './vite-stage-plugin';

describe('resolveBasePath', () => {
  it('defaults undefined, empty, and whitespace values to root slash', () => {
    expect(resolveBasePath(undefined)).toBe('/');
    expect(resolveBasePath('')).toBe('/');
    expect(resolveBasePath('   ')).toBe('/');
  });

  it('normalizes leading and trailing slashes', () => {
    expect(resolveBasePath('stage')).toBe('/stage/');
    expect(resolveBasePath('/stage')).toBe('/stage/');
    expect(resolveBasePath('/stage/')).toBe('/stage/');
  });
});

describe('buildStageRobotsTxt', () => {
  it('blocks all crawlers and lists required AI bots without Sitemap', () => {
    const robots = buildStageRobotsTxt();
    expect(robots).toContain('User-agent: *\nDisallow: /');
    expect(robots).not.toContain('Sitemap:');
    for (const bot of [
      'GPTBot',
      'ChatGPT-User',
      'OAI-SearchBot',
      'ClaudeBot',
      'Claude-Web',
      'anthropic-ai',
      'Google-Extended',
      'CCBot',
      'PerplexityBot',
      'Bytespider',
      'Meta-ExternalAgent',
      'Applebot-Extended',
      'Diffbot',
      'Amazonbot',
      'cohere-ai',
    ]) {
      expect(STAGE_AI_CRAWLERS).toContain(bot);
      expect(robots).toContain(`User-agent: ${bot}\nDisallow: /`);
    }
  });
});

describe('transformStageHtml', () => {
  const sampleHtml = '<html><head><title>Żyleta Karaoke</title></head><body></body></html>';

  it('prefixes title and injects robots and googlebot meta tags', () => {
    const result = transformStageHtml(sampleHtml);
    expect(result).toContain('<title>[STAGE] Żyleta Karaoke</title>');
    expect(result).toContain(
      '<meta name="robots" content="noindex, nofollow, noarchive, noai, noimageai" />',
    );
    expect(result).toContain('<meta name="googlebot" content="noindex, nofollow" />');
  });

  it('does not double-prefix title when already marked', () => {
    const once = transformStageHtml(sampleHtml);
    const twice = transformStageHtml(once);
    expect(twice).toContain('<title>[STAGE] Żyleta Karaoke</title>');
    expect(twice).not.toContain('[STAGE] [STAGE]');
  });
});

describe('applyStageBundleFiles', () => {
  it('overwrites robots.txt, deletes sitemap.xml, and removes CNAME when blank', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'stage-plugin-'));
    try {
      await writeFile(path.join(dir, 'robots.txt'), 'Allow: /\n');
      await writeFile(path.join(dir, 'sitemap.xml'), '<urlset/>');
      await writeFile(path.join(dir, 'CNAME'), 'zyletakaraoke.pl\n');

      await applyStageBundleFiles(dir, '   ');

      const robots = await readFile(path.join(dir, 'robots.txt'), 'utf8');
      expect(robots).toBe(buildStageRobotsTxt());
      await expect(access(path.join(dir, 'sitemap.xml'))).rejects.toThrow();
      await expect(access(path.join(dir, 'CNAME'))).rejects.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('writes trimmed CNAME when set and tolerates missing optional files', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'stage-plugin-'));
    try {
      await applyStageBundleFiles(dir, '  stage.zyletakaraoke.pl  ');
      const cname = await readFile(path.join(dir, 'CNAME'), 'utf8');
      expect(cname).toBe('stage.zyletakaraoke.pl\n');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
