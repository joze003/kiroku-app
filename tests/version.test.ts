import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RELEASE_NOTES, releaseNotesHtml, versionLabel } from '../src/version';

describe('version label', () => {
  it('shows the version, commit, and build time', () => {
    expect(versionLabel('1.1.0', 'abc1234', '2026/12/16 12:00')).toBe('バージョン 1.1.0（abc1234・2026/12/16 12:00）');
  });

  it('lists this release under the version text', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
    expect(pkg.version).toBe('1.4.2');
    expect(RELEASE_NOTES).toHaveLength(8);
    const html = releaseNotesHtml();
    expect(html.startsWith('<ul class="release-notes"')).toBe(true);
    for (const note of RELEASE_NOTES) expect(html).toContain(note);
  });
});