import { esc } from './html';

/** What changed in this version. Shown under the version line in 設定. */
export const RELEASE_NOTES = [
  '記す画面に「AIおまかせ登録」を足し、カメラ・写真・スクショ・URL・メモからまとめて下書き登録できるようにした',
  '見る画面に「AIに聞く」を足し、うろ覚えの言葉で記録を探せるようにした（シークレットはAI送信対象外）',
  '一覧で完了を切り替えても先頭に戻らず、スクロール位置と年・月の開閉を保つようにした',
  '同じアカウントでログインしている2台の間でも、相手の更新通知が届くようにした',
];

/** Earlier versions, kept collapsed under the latest notes. */
export const PREVIOUS_RELEASES = [
  {
    version: '1.5.0',
    notes: [
      '設定に通知設定を足して、このiPhoneで通知を受け取れるようにした',
      'カテゴリごとに期限リマインド、毎日リマインド、相手の更新通知を選べるようにした',
      'シークレットのカテゴリは通知を常にオフにした',
    ],
  },
  {
    version: '1.4.4',
    notes: [
      'パソコン画面で横幅と本文欄を広くして、書きやすくした',
    ],
  },
  {
    version: '1.4.3',
    notes: [
      'Day Oneのショートカットを差し替えた',
      '設定のバージョン履歴で、最新の変更を出し、過去の変更は閉じて残すようにした',
      '日付から「今日」「昨日」を外し、日付だけにした',
      '見る画面の日付を控えめにし、一覧の時間表示をやめた',
    ],
  },
  {
    version: '1.4.2',
    notes: [
      '見る画面で、ふりかえりを暦の右に移した',
      'カテゴリの色を、アイコンと同じように変えるときだけ開くようにした',
      'カテゴリを直す画面で、アイコンの次に項目の編集が来るようにした',
      '見るの日付に年を付け、年と月でたためるようにした',
      '上の設定歯車を大きくして、押しやすくした',
      '米城さんの空きで、調べたい週をカレンダーから選べるようにした',
      'Day Oneのショートカットのダウンロードを設定に移した',
      '設定のバージョンの下に、この版の変更を出した',
    ],
  },
];

function notesList(notes: string[], testId?: string): string {
  const id = testId ? ` data-testid="${esc(testId)}"` : '';
  return `<ul class="release-notes"${id}>${notes.map((note) => `<li>${esc(note)}</li>`).join('')}</ul>`;
}

export function releaseNotesHtml(): string {
  const previous = PREVIOUS_RELEASES.map(
    (release) =>
      `<details class="past-release"><summary>${esc(release.version)} の変更</summary>${notesList(release.notes)}</details>`,
  ).join('');
  return `${notesList(RELEASE_NOTES, 'release-notes')}${previous}`;
}

export function versionLabel(version = __APP_VERSION__, commit = __APP_COMMIT__, builtAt = __APP_BUILT_AT__): string {
  const rev = commit && commit !== 'unknown' ? commit : '';
  const when = builtAt || '';
  const extra = [rev, when].filter(Boolean).join('・');
  return extra ? `バージョン ${version}（${extra}）` : `バージョン ${version}`;
}
