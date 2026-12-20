import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function readScannerFile(name: string): string {
  return fs.readFileSync(path.join(root, 'pipeline/remote-scan', name), 'utf-8');
}

function countMatches(text: string, pattern: RegExp): number {
  return text.match(pattern)?.length ?? 0;
}

describe('scan-and-upload.ps1', () => {
  const script = readScannerFile('scan-and-upload.ps1');

  it('never writes any part of the GitHub token to the log', () => {
    expect(script).not.toMatch(/Substring/);
    expect(script).not.toMatch(/Write-Log[^\n]*(?:\$token\b|\$config\.githubToken)/);
  });

  it('accepts the ForceRefresh switch as its first statement', () => {
    const firstStatement = script
      .split(/\r?\n/)
      .find((line) => line.trim() !== '' && !line.trim().startsWith('#'));

    expect(firstStatement).toMatch(/^param\(\s*\[switch\]\$ForceRefresh\s*\)$/);
  });

  it('adds [skip ci] to the upload commit message only with ForceRefresh', () => {
    expect(countMatches(script, /\[skip ci\]/g)).toBeGreaterThanOrEqual(1);
    expect(script).toMatch(/if \(\$ForceRefresh\)\s*\{[^}]*\$commitMessage = "\$commitMessage \[skip ci\]"/);
    expect(script).toMatch(/message\s*=\s*\$commitMessage/);
  });

  it('dispatches update-songs.yml once, after the upload, with force_refresh', () => {
    const dispatchPath = /actions\/workflows\/update-songs\.yml\/dispatches/g;
    const dispatchIndex = script.search(dispatchPath);
    const uploadIndex = script.search(/-Method Put/);

    expect(countMatches(script, dispatchPath)).toBe(1);
    expect(uploadIndex).toBeGreaterThan(-1);
    expect(dispatchIndex).toBeGreaterThan(uploadIndex);
    expect(script).toMatch(/if \(\$ForceRefresh\)\s*\{[\s\S]*actions\/workflows\/update-songs\.yml\/dispatches/);
    expect(script).toMatch(/ref\s*=\s*"master"/);
    expect(script).toMatch(/force_refresh\s*=\s*"true"/);
    expect(script).toContain('"Bearer $($config.githubToken)"');
  });

  it('keeps uploading to the Contents API path watched by the workflow', () => {
    expect(script).toContain('contents/pipeline/input/raw-filelist.json');
    expect(script).toMatch(/Invoke-RestMethod -Uri \$contentsUrl[^\n]*-Method Put/);
  });

  it('reads the existing file SHA from the Git Trees API, not the 1 MB Contents API', () => {
    expect(script).toContain('git/trees/master:pipeline/input');
    expect(script).toMatch(/Invoke-RestMethod -Uri \$treeUrl[^\n]*-Method Get/);
    expect(script).not.toMatch(/Invoke-RestMethod -Uri \$contentsUrl[^\n]*-Method Get/);
  });

  it('treats only HTTP 404 as a missing file and fails on other errors', () => {
    expect(script).toMatch(/\[int\]\$response\.StatusCode/);
    expect(script).not.toContain('value__');
    expect(script).toMatch(/\$statusCode -eq 404/);

    const lookupCatch = script.slice(script.indexOf('$treeUrl'), script.indexOf('# --- Upload to GitHub'));
    expect(lookupCatch).toMatch(/else\s*\{[\s\S]*"ERROR"[\s\S]*exit 1/);
  });

  it('skips a missing folder with a warning and aborts when no folder or file remains', () => {
    expect(script).toMatch(/Test-Path \$fp\)\)\s*\{\s*Write-Log "Folder '\$fp' nie istnieje[^\n]*"WARN"\s*continue/);
    expect(script).toMatch(/\$validFolders\.Count -eq 0\)\s*\{[\s\S]*?exit 1/);
    expect(script).toMatch(/\$fileCount -eq 0\)\s*\{[\s\S]*?exit 1/);
  });

  it('excludes .mp3 files case-insensitively because a CD+G track pairs with its .mp3', () => {
    expect(script).toMatch(/\$ext = \$f\.Extension\.ToLowerInvariant\(\)/);
    expect(script).toContain("$ext -in $normalizedExtensions -and $ext -ne '.mp3'");
    expect(script).toMatch(/#[^\n]*CD\+G[^\n]*\.mp3/);
  });
});

describe('wymus-pelna-aktualizacje.bat', () => {
  const batch = readScannerFile('wymus-pelna-aktualizacje.bat');

  it('delegates the whole forced update to scan-and-upload.ps1 -ForceRefresh', () => {
    expect(batch).toMatch(
      /powershell -ExecutionPolicy Bypass -File "%~dp0scan-and-upload\.ps1" -ForceRefresh/,
    );
    expect(countMatches(batch, /^\s*powershell\b/gm)).toBe(1);
  });

  it('has no inline auth snippet and no second workflow dispatch', () => {
    expect(batch).not.toContain('******');
    expect(batch).not.toMatch(/dispatches/);
    expect(batch).not.toMatch(/Invoke-RestMethod/);
    expect(batch).not.toMatch(/Authorization/);
  });

  it('describes AI enrichment, not MusicBrainz', () => {
    expect(batch).not.toMatch(/MusicBrainz/i);
    expect(batch).toMatch(/\bAI\b/);
  });
});
