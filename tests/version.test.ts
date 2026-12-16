import { describe, expect, it } from 'vitest';
import { versionLabel } from '../src/version';

describe('version label', () => {
  it('shows the version, commit, and build time', () => {
    expect(versionLabel('1.1.0', 'abc1234', '2026/12/16 12:00')).toBe('バージョン 1.1.0（abc1234・2026/12/16 12:00）');
  });
});