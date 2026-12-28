import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PREVIOUS_RELEASES, RELEASE_NOTES, releaseNotesHtml, versionLabel } from '../src/version';

describe('version label', () => {
  it('shows the version, commit, and build time', () => {
    expect(versionLabel('1.1.0', 'abc1234', '2026/12/16 12:00')).toBe('バージョン 1.1.0（abc1234・2026/12/16 12:00）');
  });

  it('lists this release under the version text and keeps older notes closed', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
    expect(pkg.version).toBe('1.6.0');
    expect(RELEASE_NOTES).toHaveLength(4);
    expect(PREVIOUS_RELEASES[0]?.version).toBe('1.5.0');
    expect(PREVIOUS_RELEASES[0]?.notes).toHaveLength(3);
    expect(PREVIOUS_RELEASES[1]?.version).toBe('1.4.4');
    expect(PREVIOUS_RELEASES[1]?.notes).toHaveLength(1);
    expect(PREVIOUS_RELEASES[2]?.version).toBe('1.4.3');
    expect(PREVIOUS_RELEASES[2]?.notes).toHaveLength(4);
    expect(PREVIOUS_RELEASES[3]?.version).toBe('1.4.2');
    expect(PREVIOUS_RELEASES[3]?.notes).toHaveLength(8);
    const html = releaseNotesHtml();
    expect(html.startsWith('<ul class="release-notes"')).toBe(true);
    for (const note of RELEASE_NOTES) expect(html).toContain(note);
    expect(html).toContain('<details class="past-release"><summary>1.5.0 の変更</summary>');
    expect(html).toContain('<details class="past-release"><summary>1.4.4 の変更</summary>');
    expect(html).toContain('<details class="past-release"><summary>1.4.3 の変更</summary>');
    expect(html).toContain('<details class="past-release"><summary>1.4.2 の変更</summary>');
    expect(html).not.toContain('<details class="past-release" open>');
    for (const release of PREVIOUS_RELEASES) {
      for (const note of release.notes) expect(html).toContain(note);
    }
  });
});
