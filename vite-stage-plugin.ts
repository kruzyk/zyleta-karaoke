import { rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Plugin } from 'vite';

export const STAGE_AI_CRAWLERS: readonly string[] = [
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
];

const STAGE_TITLE_PREFIX = '[STAGE] ';
const STAGE_ROBOTS_META =
  '<meta name="robots" content="noindex, nofollow, noarchive, noai, noimageai" />';
const STAGE_GOOGLEBOT_META = '<meta name="googlebot" content="noindex, nofollow" />';
const PRODUCTION_CNAME = 'zyletakaraoke.pl';

export interface StagePluginOptions {
  outDir?: string;
  stageCname?: string;
}

function validateStageCname(stageCname: string): void {
  const normalized = stageCname.toLowerCase().replace(/\.+$/, '');
  if (normalized === PRODUCTION_CNAME) {
    throw new Error(
      `Invalid VITE_STAGE_CNAME: do not use production domain "${PRODUCTION_CNAME}".`,
    );
  }

  if (/\s/.test(stageCname) || stageCname.includes('://') || stageCname.includes('/')) {
    throw new Error(
      `Invalid VITE_STAGE_CNAME: "${stageCname}" must be a plain hostname without spaces or slashes.`,
    );
  }
}

export function resolveBasePath(raw?: string): string {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed) {
    return '/';
  }

  const stripped = trimmed.replace(/^\/+|\/+$/g, '');
  if (!stripped) {
    return '/';
  }

  return `/${stripped}/`;
}

export function buildStageRobotsTxt(): string {
  const agents = ['*', ...STAGE_AI_CRAWLERS];
  return `${agents.map((agent) => `User-agent: ${agent}\nDisallow: /`).join('\n\n')}\n`;
}

const STAGE_HTML_REMOVAL_PATTERNS: readonly RegExp[] = [
  /[ \t]*<link\b[^>]*\brel\s*=\s*(?:"(?:[^"]*\s)?canonical(?:\s[^"]*)?"|'(?:[^']*\s)?canonical(?:\s[^']*)?'|canonical(?=[\s/>]))[^>]*\/?>[ \t]*\r?\n?/gi,
  /[ \t]*<script\b[^>]*\btype\s*=\s*(?:"application\/ld\+json"|'application\/ld\+json'|application\/ld\+json(?=[\s/>]))[^>]*>[\s\S]*?<\/script\s*>[ \t]*\r?\n?/gi,
  /[ \t]*<meta\b[^>]*\bproperty\s*=\s*(?:"og:[^"]*"|'og:[^']*'|og:[^\s/>]+)[^>]*\/?>[ \t]*\r?\n?/gi,
  /[ \t]*<meta\b[^>]*\bname\s*=\s*(?:"twitter:[^"]*"|'twitter:[^']*'|twitter:[^\s/>]+)[^>]*\/?>[ \t]*\r?\n?/gi,
  /[ \t]*<meta\b[^>]*\bname\s*=\s*(?:"(?:robots|googlebot)"|'(?:robots|googlebot)'|(?:robots|googlebot)(?=[\s/>]))[^>]*\/?>[ \t]*\r?\n?/gi,
];

export function transformStageHtml(html: string): string {
  let output = html.replace(
    /<title([^>]*)>([\s\S]*?)<\/title>/i,
    (match, attrs: string, content: string) => {
      if (content.trimStart().startsWith(STAGE_TITLE_PREFIX)) {
        return match;
      }
      return `<title${attrs}>${STAGE_TITLE_PREFIX}${content}</title>`;
    },
  );

  for (const pattern of STAGE_HTML_REMOVAL_PATTERNS) {
    output = output.replace(pattern, '');
  }

  output = output.replace(/(\r?\n){3,}/g, '\n\n');

  const metaTags = [STAGE_ROBOTS_META, STAGE_GOOGLEBOT_META];
  output = output.replace(/([ \t]*)(<\/head>)/i, (_, indent: string, closingTag: string) => {
    const block = metaTags.map((tag) => `${indent}  ${tag}`).join('\n');
    return `${block}\n${indent}${closingTag}`;
  });

  return output;
}

export async function applyStageBundleFiles(
  outDir: string,
  rawStageCname?: string,
): Promise<void> {
  const stageCname = rawStageCname?.trim() ?? '';
  const cnamePath = path.join(outDir, 'CNAME');
  if (stageCname) {
    await rm(cnamePath, { force: true });
    validateStageCname(stageCname);
  }

  await writeFile(path.join(outDir, 'robots.txt'), buildStageRobotsTxt(), 'utf8');
  await writeFile(path.join(outDir, '.nojekyll'), '', 'utf8');
  await rm(path.join(outDir, 'sitemap.xml'), { force: true });

  if (stageCname) {
    await writeFile(cnamePath, `${stageCname}\n`, 'utf8');
  } else {
    await rm(cnamePath, { force: true });
  }
}

export function createStagePlugin(options: StagePluginOptions = {}): Plugin {
  let command: 'build' | 'serve' | undefined;
  let resolvedOutDir = options.outDir?.trim() || undefined;

  return {
    name: 'zyleta-stage-environment',
    configResolved(config) {
      command = config.command;
      if (!options.outDir?.trim()) {
        resolvedOutDir = path.resolve(config.root, config.build.outDir);
      }
    },
    transformIndexHtml(html) {
      return transformStageHtml(html);
    },
    async closeBundle() {
      if (command !== 'build' || !resolvedOutDir) {
        return;
      }
      await applyStageBundleFiles(resolvedOutDir, options.stageCname);
    },
  };
}
