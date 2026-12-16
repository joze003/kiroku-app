export function versionLabel(version = __APP_VERSION__, commit = __APP_COMMIT__, builtAt = __APP_BUILT_AT__): string {
  const rev = commit && commit !== 'unknown' ? commit : '';
  const when = builtAt || '';
  const extra = [rev, when].filter(Boolean).join('・');
  return extra ? `バージョン ${version}（${extra}）` : `バージョン ${version}`;
}
