import { esc } from './html';

/** What changed in this version. Shown under the version line in 設定. */
export const RELEASE_NOTES = [
  '見る画面で、ふりかえりを暦の右に移した',
  'カテゴリの色を、アイコンと同じように変えるときだけ開くようにした',
  'カテゴリを直す画面で、アイコンの次に項目の編集が来るようにした',
  '見るの日付に年を付け、年と月でたためるようにした',
  '上の設定歯車を大きくして、押しやすくした',
  '米城さんの空きで、調べたい週をカレンダーから選べるようにした',
  'Day Oneのショートカットのダウンロードを設定に移した',
  '設定のバージョンの下に、この版の変更を出した',
];

export function releaseNotesHtml(): string {
  return `<ul class="release-notes" data-testid="release-notes">${RELEASE_NOTES.map((note) => `<li>${esc(note)}</li>`).join('')}</ul>`;
}

export function versionLabel(version = __APP_VERSION__, commit = __APP_COMMIT__, builtAt = __APP_BUILT_AT__): string {
  const rev = commit && commit !== 'unknown' ? commit : '';
  const when = builtAt || '';
  const extra = [rev, when].filter(Boolean).join('・');
  return extra ? `バージョン ${version}（${extra}）` : `バージョン ${version}`;
}
