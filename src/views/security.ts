import { confirmDialog } from '../dialog';
import { wipeAll } from '../state';
import { toast } from '../toast';

export function renderSecurity(root: HTMLElement): void {
  root.innerHTML = `<div class="callout">
      <p>ひぴノートは暗証番号を聞かないよ。この端末は、スマホのロックで守ってね。</p>
      <p>シークレットのカテゴリは、表示するまで一覧や集計に出さない。</p>
    </div>
    <button type="button" class="text-btn danger-text" data-testid="wipe-all">すべての記録をけす</button>
    <p class="hint">バックアップのあいことばがあれば、けしたあとにファイルからもどせるよ。</p>`;
  root.querySelector('[data-testid="wipe-all"]')?.addEventListener('click', () => {
    void confirmDialog({
      title: 'すべての記録をけす？',
      body: 'バックアップがなければ、記録もアカウント帳ももどせないよ。',
      ok: '全部けす',
      danger: true,
      okTestId: 'wipe-confirm',
    }).then((ok) => {
      if (!ok) return;
      void wipeAll()
        .then(() => toast('記録をけしたよ'))
        .catch(() => toast('けせなかった。もう一度ためしてね'));
    });
  });
}
