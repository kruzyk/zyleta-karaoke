const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { checkStageDist } = require('./verify-stage-dist.cjs');

const scriptPath = path.resolve(__dirname, 'verify-stage-dist.cjs');
const workflowPath = path.resolve(__dirname, '..', 'workflows', 'deploy-stage.yml');

async function createValidStageDist(overrides = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'verify-stage-dist-'));
  const files = {
    CNAME: 'stage.zyletakaraoke.pl\n',
    '.nojekyll': '',
    'robots.txt': 'User-agent: *\nDisallow: /\n',
    'index.html':
      '<html><head><title>[STAGE] App</title><meta name="robots" content="noindex, nofollow" /></head><body></body></html>\n',
    ...overrides,
  };

  for (const [name, content] of Object.entries(files)) {
    if (content !== null) {
      await writeFile(path.join(dir, name), content, 'utf8');
    }
  }

  return dir;
}

test('Accepts a valid stage dist directory', async () => {
  const dir = await createValidStageDist();
  try {
    assert.deepEqual(checkStageDist(dir, 'stage.zyletakaraoke.pl'), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Accepts case-insensitive robots.txt wildcard Disallow: / with CRLF', async () => {
  const dir = await createValidStageDist({
    'robots.txt': 'user-agent: *\r\ndisallow: /\r\n',
  });
  try {
    assert.deepEqual(checkStageDist(dir, 'stage.zyletakaraoke.pl'), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Rejects empty or production expectedCname values', async () => {
  const dir = await createValidStageDist();
  try {
    assert.ok(checkStageDist(dir, '').some((msg) => /expectedCname|CNAME/i.test(msg)));
    assert.ok(checkStageDist(dir, '   ').some((msg) => /expectedCname|CNAME/i.test(msg)));
    assert.ok(
      checkStageDist(dir, 'zyletakaraoke.pl').some((msg) => /zyletakaraoke\.pl/i.test(msg)),
    );
    assert.ok(
      checkStageDist(dir, 'ZYLETAKARAOKE.PL.').some((msg) => /zyletakaraoke\.pl/i.test(msg)),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

for (const [description, overrides, pattern] of [
  ['production CNAME', { CNAME: 'zyletakaraoke.pl\n' }, /CNAME/],
  ['missing CNAME', { CNAME: null }, /CNAME/],
  ['missing .nojekyll', { '.nojekyll': null }, /\.nojekyll/],
  ['present sitemap.xml', { 'sitemap.xml': '<urlset/>' }, /sitemap\.xml/],
  ['missing robots.txt', { 'robots.txt': null }, /robots\.txt/],
  ['Allow: / in robots.txt', { 'robots.txt': 'User-agent: *\nAllow: /\nDisallow: /\n' }, /Allow: \//],
  [
    'lowercase allow: / in robots.txt',
    { 'robots.txt': 'User-agent: *\nDisallow: /\nallow: /\n' },
    /Allow: \//,
  ],
  [
    'Allow:  / with extra spaces in robots.txt',
    { 'robots.txt': 'User-agent: *\nDisallow: /\nAllow:  /\n' },
    /Allow: \//,
  ],
  [
    'Sitemap: in robots.txt',
    { 'robots.txt': 'User-agent: *\nDisallow: /\nSitemap: https://stage.zyletakaraoke.pl/sitemap.xml\n' },
    /Sitemap:/,
  ],
  [
    'lowercase sitemap: in robots.txt',
    { 'robots.txt': 'User-agent: *\nDisallow: /\nsitemap: https://zyletakaraoke.pl/sitemap.xml\n' },
    /Sitemap:/,
  ],
  ['missing Disallow: / in robots.txt', { 'robots.txt': 'User-agent: *\n' }, /Disallow: \//],
  [
    'partial Disallow: /admin path in robots.txt',
    { 'robots.txt': 'User-agent: *\nDisallow: /admin\n' },
    /Disallow: \//,
  ],
  [
    'Disallow: / without User-agent: * in robots.txt',
    { 'robots.txt': 'Disallow: /\n' },
    /User-agent: \*/,
  ],
  [
    'Disallow: / under a non-wildcard User-agent in robots.txt',
    { 'robots.txt': 'User-agent: *\nDisallow: /tmp\nUser-agent: Googlebot\nDisallow: /\n' },
    /User-agent: \*/,
  ],
  ['missing index.html', { 'index.html': null }, /index\.html/],
  [
    'index.html without [STAGE] prefix',
    { 'index.html': '<html><head><title>App</title><meta name="robots" content="noindex" /></head></html>' },
    /\[STAGE\] /,
  ],
  [
    'index.html without noindex',
    { 'index.html': '<html><head><title>[STAGE] App</title></head></html>' },
    /noindex/,
  ],
  [
    'index.html with canonical link',
    {
      'index.html':
        '<html><head><title>[STAGE] App</title><meta name="robots" content="noindex" /><link rel="canonical" href="https://example.com" /></head></html>',
    },
    /canonical/i,
  ],
  [
    'index.html with JSON-LD script',
    {
      'index.html':
        '<html><head><title>[STAGE] App</title><meta name="robots" content="noindex" /><script type="application/ld+json">{}</script></head></html>',
    },
    /application\/ld\+json/i,
  ],
  [
    'index.html with production domain reference',
    {
      'index.html':
        '<html><head><title>[STAGE] App</title><meta name="robots" content="noindex" /><meta content="https://zyletakaraoke.pl/og.png" /></head></html>',
    },
    /zyletakaraoke\.pl/i,
  ],
]) {
  test(`Rejects ${description}`, async () => {
    const dir = await createValidStageDist(overrides);
    try {
      const errors = checkStageDist(dir, 'stage.zyletakaraoke.pl');
      assert.ok(errors.length > 0, `Expected an error for ${description}`);
      assert.ok(
        errors.some((message) => pattern.test(message)),
        `Expected error matching ${pattern}, got: ${errors.join(' | ')}`,
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}

test('CLI exits 0 on valid stage dist and exits 1 on production dist', async () => {
  const validDir = await createValidStageDist();
  const prodDir = await createValidStageDist({
    CNAME: 'zyletakaraoke.pl\n',
    '.nojekyll': null,
    'sitemap.xml': '<urlset/>',
    'robots.txt': 'User-agent: *\nAllow: /\nSitemap: https://zyletakaraoke.pl/sitemap.xml\n',
    'index.html':
      '<html><head><title>App</title><link rel="canonical" href="https://zyletakaraoke.pl" /></head></html>',
  });

  try {
    const passRun = spawnSync(process.execPath, [scriptPath, validDir, 'stage.zyletakaraoke.pl'], {
      encoding: 'utf8',
    });
    assert.equal(passRun.status, 0, passRun.stderr);

    const failRun = spawnSync(process.execPath, [scriptPath, prodDir, 'stage.zyletakaraoke.pl'], {
      encoding: 'utf8',
    });
    assert.equal(failRun.status, 1);
    assert.match(failRun.stderr, /CNAME/);
    assert.match(failRun.stderr, /\.nojekyll/);
    assert.match(failRun.stderr, /sitemap\.xml/);
    assert.match(failRun.stderr, /robots\.txt/);
    assert.match(failRun.stderr, /index\.html/);

    const missingArgsRun = spawnSync(process.execPath, [scriptPath], { encoding: 'utf8' });
    assert.equal(missingArgsRun.status, 1);
  } finally {
    await rm(validDir, { recursive: true, force: true });
    await rm(prodDir, { recursive: true, force: true });
  }
});

test('deploy-stage.yml enforces required triggers, fork guard, pinned actions, and SSH safety rules', async () => {
  const workflow = await readFile(workflowPath, 'utf8');

  assert.match(workflow, /^\s*workflow_dispatch:/m);
  assert.match(workflow, /^\s*pull_request:/m);
  assert.match(workflow, /labeled/);
  assert.match(workflow, /synchronize/);
  assert.match(workflow, /reopened/);
  assert.doesNotMatch(workflow, /pull_request_target/);

  assert.ok(workflow.includes('github.event.pull_request.head.repo.full_name == github.repository'));
  assert.ok(workflow.includes("'deploy-stage'"));

  assert.doesNotMatch(workflow, /CONFIGCAT_SDK_KEY/);
  assert.doesNotMatch(workflow, /VITE_CONFIGCAT_SDK_KEY/);

  const usesMatches = [...workflow.matchAll(/^\s*uses:\s*([^\s#]+)/gm)].map((match) => match[1]);
  assert.deepEqual(usesMatches, [
    'actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09',
    'actions/setup-node@a0853c24544627f65ddf259abe73b1d18a591444',
  ]);
  assert.match(workflow, /persist-credentials:\s*false/);

  assert.match(workflow, /STAGE_DEPLOY_KEY/);
  assert.match(workflow, /::error::/);
  assert.ok(workflow.includes('node .github/scripts/verify-stage-dist.cjs dist stage.zyletakaraoke.pl'));

  assert.ok(
    workflow.includes(
      'AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl',
    ),
  );
  assert.ok(workflow.includes('StrictHostKeyChecking=yes'));

  assert.match(workflow, /if:\s*always\(\)/);
  assert.match(workflow, /rm -rf[^\n]*stage_deploy_key/);
});

test('deploy-stage.yml defines concurrency under jobs.deploy-stage and not at workflow root', async () => {
  const workflow = await readFile(workflowPath, 'utf8');

  assert.doesNotMatch(workflow, /^concurrency:/m);

  const jobHeaderMatch = workflow.match(/^  deploy-stage:\n([\s\S]*?)^    steps:/m);
  assert.ok(jobHeaderMatch, 'Expected jobs.deploy-stage block before steps');

  const concurrencyMatch = jobHeaderMatch[1].match(/^    concurrency:\n((?:      .*\n?)+)/m);
  assert.ok(concurrencyMatch, 'Expected concurrency block under jobs.deploy-stage');
  assert.match(concurrencyMatch[1], /^      group:\s*stage-pages$/m);
  assert.match(concurrencyMatch[1], /^      cancel-in-progress:\s*true$/m);
});

test('deploy-stage.yml guards labeled PR events against unrelated labels', async () => {
  const workflow = await readFile(workflowPath, 'utf8');
  const jobHeaderMatch = workflow.match(/^  deploy-stage:\n([\s\S]*?)^    steps:/m);
  assert.ok(jobHeaderMatch, 'Expected jobs.deploy-stage block before steps');

  const ifBlockMatch = jobHeaderMatch[1].match(/^    if:\s*>-\n((?:      .*\n?)+)/m);
  assert.ok(ifBlockMatch, 'Expected jobs.deploy-stage.if expression');

  const normalizedIf = ifBlockMatch[1].replace(/\s+/g, ' ').trim();
  assert.match(
    normalizedIf,
    /\(github\.event_name == 'pull_request' && .*&& \(github\.event\.action != 'labeled' \|\| github\.event\.label\.name == 'deploy-stage'\).*github\.event\.pull_request\.head\.repo\.full_name == github\.repository\)/,
  );
});
