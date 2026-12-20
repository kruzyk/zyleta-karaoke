const fs = require('node:fs');
const path = require('node:path');

const PRODUCTION_CNAME = 'zyletakaraoke.pl';
const CANONICAL_PATTERN =
  /\brel\s*=\s*(?:"(?:[^"]*\s)?canonical(?:\s[^"]*)?"|'(?:[^']*\s)?canonical(?:\s[^']*)?'|canonical(?=[\s/>]))/i;
const JSON_LD_PATTERN = /application\/ld\+json/i;
const PRODUCTION_DOMAIN_PATTERN = /zyletakaraoke\.pl/i;
const ROBOTS_USER_AGENT_PATTERN = /^\s*user-agent\s*:\s*(.*?)\s*$/i;
const ROBOTS_DISALLOW_ALL_PATTERN = /^\s*disallow\s*:\s*\/\s*$/im;
const ROBOTS_ALLOW_PATTERN = /^\s*allow\s*:\s*\//im;
const ROBOTS_SITEMAP_PATTERN = /^\s*sitemap\s*:/im;

function hasWildcardDisallowAll(robots) {
  let inWildcardGroup = false;
  let sawRuleInGroup = false;

  for (const rawLine of robots.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (rawLine.trim() === '') {
      inWildcardGroup = false;
      sawRuleInGroup = false;
      continue;
    }

    const line = rawLine.replace(/#.*$/, '');
    if (!line.trim()) {
      continue;
    }

    const userAgentMatch = line.match(ROBOTS_USER_AGENT_PATTERN);
    if (userAgentMatch) {
      if (sawRuleInGroup) {
        inWildcardGroup = false;
        sawRuleInGroup = false;
      }
      if (userAgentMatch[1] === '*') {
        inWildcardGroup = true;
      }
      continue;
    }

    sawRuleInGroup = true;
    if (inWildcardGroup && ROBOTS_DISALLOW_ALL_PATTERN.test(line)) {
      return true;
    }
  }

  return false;
}

function checkStageDist(distDir, expectedCname) {
  const errors = [];

  if (typeof distDir !== 'string' || !distDir.trim()) {
    errors.push('distDir must be a non-empty directory path.');
    return errors;
  }

  if (!fs.existsSync(distDir) || !fs.statSync(distDir).isDirectory()) {
    errors.push(`Stage dist directory does not exist: ${distDir}.`);
    return errors;
  }

  const trimmedCname = typeof expectedCname === 'string' ? expectedCname.trim() : '';
  const normalizedCname = trimmedCname.toLowerCase().replace(/\.+$/, '');
  if (!trimmedCname) {
    errors.push('expectedCname must be a non-empty stage hostname.');
  } else if (normalizedCname === PRODUCTION_CNAME) {
    errors.push(`expectedCname must not use production domain "${PRODUCTION_CNAME}".`);
  }

  const cnamePath = path.join(distDir, 'CNAME');
  if (!fs.existsSync(cnamePath)) {
    errors.push('Missing required stage file: CNAME.');
  } else {
    const actualCname = fs.readFileSync(cnamePath, 'utf8').trim();
    if (trimmedCname && actualCname !== trimmedCname) {
      errors.push(`CNAME must equal "${trimmedCname}", found "${actualCname}".`);
    }
  }

  const nojekyllPath = path.join(distDir, '.nojekyll');
  if (!fs.existsSync(nojekyllPath)) {
    errors.push('Missing required stage file: .nojekyll.');
  }

  const sitemapPath = path.join(distDir, 'sitemap.xml');
  if (fs.existsSync(sitemapPath)) {
    errors.push('Stage dist must not contain sitemap.xml.');
  }

  const robotsPath = path.join(distDir, 'robots.txt');
  if (!fs.existsSync(robotsPath)) {
    errors.push('Missing required stage file: robots.txt.');
  } else {
    const robots = fs.readFileSync(robotsPath, 'utf8');
    if (!hasWildcardDisallowAll(robots)) {
      errors.push('robots.txt must contain a "User-agent: *" block with "Disallow: /".');
    }
    if (ROBOTS_ALLOW_PATTERN.test(robots)) {
      errors.push('robots.txt must not contain "Allow: /".');
    }
    if (ROBOTS_SITEMAP_PATTERN.test(robots)) {
      errors.push('robots.txt must not contain "Sitemap:".');
    }
  }

  const indexPath = path.join(distDir, 'index.html');
  if (!fs.existsSync(indexPath)) {
    errors.push('Missing required stage file: index.html.');
  } else {
    const html = fs.readFileSync(indexPath, 'utf8');
    if (!html.includes('[STAGE] ')) {
      errors.push('index.html must contain "[STAGE] ".');
    }
    if (!html.includes('noindex')) {
      errors.push('index.html must contain "noindex".');
    }
    if (CANONICAL_PATTERN.test(html)) {
      errors.push('index.html must not contain rel="canonical".');
    }
    if (JSON_LD_PATTERN.test(html)) {
      errors.push('index.html must not contain "application/ld+json".');
    }
    if (PRODUCTION_DOMAIN_PATTERN.test(html)) {
      errors.push('index.html must not contain "zyletakaraoke.pl".');
    }
  }

  return errors;
}

if (require.main === module) {
  const [, , distDir, expectedCname] = process.argv;
  if (!distDir || !expectedCname) {
    process.stderr.write(
      'Usage: node .github/scripts/verify-stage-dist.cjs <distDir> <expectedCname>\n',
    );
    process.exit(1);
  }

  const errors = checkStageDist(distDir, expectedCname);
  if (errors.length > 0) {
    for (const error of errors) {
      process.stderr.write(`ERROR: ${error}\n`);
    }
    process.exit(1);
  }

  process.stdout.write(`Stage dist checks passed for ${distDir} (${expectedCname.trim()}).\n`);
}

module.exports = { checkStageDist };
