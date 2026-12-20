// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { mkdir, mkdtemp, writeFile, readFile, access, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { IndexHtmlTransformContext, Plugin, ResolvedConfig } from 'vite';
import {
  STAGE_AI_CRAWLERS,
  resolveBasePath,
  buildStageRobotsTxt,
  transformStageHtml,
  applyStageBundleFiles,
  createStagePlugin,
} from './vite-stage-plugin';

async function callConfigResolved(
  plugin: Plugin,
  config: Pick<ResolvedConfig, 'command' | 'root'> & { build: { outDir: string } },
): Promise<void> {
  const hook = plugin.configResolved;
  if (!hook) {
    throw new Error('configResolved hook is missing');
  }
  const fn = typeof hook === 'function' ? hook : hook.handler;
  await fn.call({} as never, config as ResolvedConfig);
}

function callTransformIndexHtml(plugin: Plugin, html: string): string {
  const hook = plugin.transformIndexHtml;
  if (!hook) {
    throw new Error('transformIndexHtml hook is missing');
  }
  const fn = typeof hook === 'function' ? hook : hook.handler;
  const result = fn.call({} as never, html, {} as IndexHtmlTransformContext);
  if (typeof result !== 'string') {
    throw new Error('Expected string HTML result');
  }
  return result;
}

async function callCloseBundle(plugin: Plugin): Promise<void> {
  const hook = plugin.closeBundle;
  if (!hook) {
    throw new Error('closeBundle hook is missing');
  }
  const fn = typeof hook === 'function' ? hook : hook.handler;
  await fn.call({} as never);
}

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

  it('does not double-prefix title or duplicate meta tags when already marked', () => {
    const once = transformStageHtml(sampleHtml);
    const twice = transformStageHtml(once);
    expect(twice).toContain('<title>[STAGE] Żyleta Karaoke</title>');
    expect(twice).not.toContain('[STAGE] [STAGE]');
    expect(twice.match(/<meta name="robots"/g)).toHaveLength(1);
    expect(twice.match(/<meta name="googlebot"/g)).toHaveLength(1);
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

  it('completes without ENOENT on an empty directory when CNAME is undefined', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'stage-plugin-'));
    try {
      await applyStageBundleFiles(dir, undefined);

      const robots = await readFile(path.join(dir, 'robots.txt'), 'utf8');
      expect(robots).toBe(buildStageRobotsTxt());
      await expect(access(path.join(dir, 'sitemap.xml'))).rejects.toThrow();
      await expect(access(path.join(dir, 'CNAME'))).rejects.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it.each([
    'zyletakaraoke.pl',
    'ZYLETAKARAOKE.PL.',
    'https://stage.zyletakaraoke.pl',
    'stage .zyletakaraoke.pl',
  ])('rejects invalid VITE_STAGE_CNAME "%s" without writing CNAME', async (invalidCname) => {
    const dir = await mkdtemp(path.join(tmpdir(), 'stage-plugin-'));
    try {
      await expect(applyStageBundleFiles(dir, invalidCname)).rejects.toThrow();
      await expect(access(path.join(dir, 'CNAME'))).rejects.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('createStagePlugin', () => {
  const sampleHtml = '<html><head><title>Żyleta Karaoke</title></head><body></body></html>';

  it('skips closeBundle during serve and runs it during build', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'stage-plugin-'));
    try {
      await writeFile(path.join(dir, 'robots.txt'), 'Allow: /\n');
      await writeFile(path.join(dir, 'sitemap.xml'), '<urlset/>');
      await writeFile(path.join(dir, 'CNAME'), 'zyletakaraoke.pl\n');

      const plugin = createStagePlugin({ outDir: dir });

      await callConfigResolved(plugin, {
        command: 'serve',
        root: dir,
        build: { outDir: 'dist' },
      });

      expect(callTransformIndexHtml(plugin, sampleHtml)).toContain(
        '<title>[STAGE] Żyleta Karaoke</title>',
      );

      await callCloseBundle(plugin);

      expect(await readFile(path.join(dir, 'robots.txt'), 'utf8')).toBe('Allow: /\n');
      expect(await readFile(path.join(dir, 'sitemap.xml'), 'utf8')).toBe('<urlset/>');
      expect(await readFile(path.join(dir, 'CNAME'), 'utf8')).toBe('zyletakaraoke.pl\n');

      await callConfigResolved(plugin, {
        command: 'build',
        root: dir,
        build: { outDir: 'dist' },
      });
      await callCloseBundle(plugin);

      expect(await readFile(path.join(dir, 'robots.txt'), 'utf8')).toBe(buildStageRobotsTxt());
      await expect(access(path.join(dir, 'sitemap.xml'))).rejects.toThrow();
      await expect(access(path.join(dir, 'CNAME'))).rejects.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('resolves outDir from Vite config when options.outDir is omitted', async () => {
    const rootDir = await mkdtemp(path.join(tmpdir(), 'stage-plugin-root-'));
    const customOutDir = path.join(rootDir, 'dist-stage');
    try {
      await mkdir(customOutDir, { recursive: true });
      await writeFile(path.join(customOutDir, 'robots.txt'), 'Allow: /\n');
      await writeFile(path.join(customOutDir, 'sitemap.xml'), '<urlset/>');
      await writeFile(path.join(customOutDir, 'CNAME'), 'zyletakaraoke.pl\n');

      const plugin = createStagePlugin({});
      await callConfigResolved(plugin, {
        command: 'build',
        root: rootDir,
        build: { outDir: 'dist-stage' },
      });
      await callCloseBundle(plugin);

      expect(await readFile(path.join(customOutDir, 'robots.txt'), 'utf8')).toBe(
        buildStageRobotsTxt(),
      );
      await expect(access(path.join(customOutDir, 'sitemap.xml'))).rejects.toThrow();
      await expect(access(path.join(customOutDir, 'CNAME'))).rejects.toThrow();
    } finally {
      await rm(rootDir, { recursive: true, force: true });
    }
  });
});
