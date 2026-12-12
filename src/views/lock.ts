import { confirmDialog } from '../dialog';
import { esc } from '../html';
import { migrateFromPin, migrateUi, waitText, wipeAll } from '../state';
import { toast } from '../toast';
import { bindPinPad, pinPadHtml } from '../ui';

export function renderMigrate(root: HTMLElement): void {
  const waiting = migrateUi.waitUntil > Date.now();
  const error = waiting ? waitText(migrateUi.waitUntil) : migrateUi.error;
  const dotCount = Math.max(4, migrateUi.pin.length);
  const disabled = migrateUi.busy || waiting || migrateUi.pin.length < 4;
  root.innerHTML = `<div class="screen lock-screen" data-testid="migrate-screen">
    <p class="spine">ひぴノート<small>この端末の中だけ</small></p>
    <div class="lock-inner">
      <div class="lock-copy migrate-copy">
        <h2 class="lock-title" data-testid="migrate-title">むかしの暗証番号</h2>
        <p class="lede">この端末には、暗証番号で守った記録が残っているよ。一度だけ番号を入れると、これからは暗証番号なしで開ける。スマホのロックを使ってね。</p>
        <button type="button" class="text-btn danger-text lock-reset" data-testid="migrate-reset" ${migrateUi.busy ? 'disabled' : ''}>暗証番号を忘れた・初期化してはじめる</button>
      </div>
      <p class="pin-error" data-testid="pin-error" role="status">${esc(error)}</p>
      <div class="dots ${error ? 'shake' : ''}" data-testid="pin-dots">${Array.from({ length: dotCount }, (_, index) => `<i class="${index < migrateUi.pin.length ? 'on' : ''}"></i>`).join('')}</div>
      ${pinPadHtml(`<button type="button" class="key key-ok" data-testid="pin-ok" ${disabled ? 'disabled' : ''}>${migrateUi.busy ? 'ひらいてる…' : 'ひらく'}</button>`)}
    </div>
  </div>`;
  bindPin(root, waiting);
  root.querySelector('[data-testid="migrate-reset"]')?.addEventListener('click', () => {
    void resetDevice(root);
  });
}

function bindPin(root: HTMLElement, waiting: boolean): void {
  const push = (digit: string) => {
    if (migrateUi.busy || waiting || migrateUi.pin.length >= 8) return;
    migrateUi.pin += digit;
    migrateUi.error = '';
    renderMigrate(root);
  };
  bindPinPad(root, {
    digit: push,
    del: () => {
      if (migrateUi.busy) return;
      migrateUi.pin = migrateUi.pin.slice(0, -1);
      renderMigrate(root);
    },
  });
  root.querySelector('[data-testid="pin-ok"]')?.addEventListener('click', () => {
    void submitPin(root);
  });
}

async function submitPin(root: HTMLElement): Promise<void> {
  if (migrateUi.busy || migrateUi.pin.length < 4) return;
  const pin = migrateUi.pin;
  migrateUi.busy = true;
  migrateUi.error = '';
  renderMigrate(root);
  try {
    const result = await migrateFromPin(pin);
    if (result === 'ok') {
      toast('暗証番号なしで開けるようにしたよ');
      return;
    }
    migrateUi.busy = false;
    migrateUi.pin = '';
    migrateUi.error =
      result === 'wait' ? waitText(migrateUi.waitUntil) : result === 'error' ? '記録をひらけなかった。もう一度ためすか、初期化してね' : 'あれ、ちがうみたい';
    renderMigrate(root);
  } catch {
    migrateUi.busy = false;
    migrateUi.pin = '';
    migrateUi.error = 'うまくいかなかった。もう一度ためしてね';
    renderMigrate(root);
  }
}

async function resetDevice(root: HTMLElement): Promise<void> {
  if (migrateUi.busy) return;
  const ok = await confirmDialog({
    title: 'この端末の記録をけす？',
    body: '暗証番号で守っていた記録も、アカウント帳も、この端末から消えるよ。バックアップのファイルがあれば、メニューからあとでもどせる。',
    ok: 'けしてはじめる',
    danger: true,
    okTestId: 'migrate-reset-confirm',
  });
  if (!ok) return;
  migrateUi.busy = true;
  migrateUi.error = '';
  renderMigrate(root);
  try {
    await wipeAll();
    toast('はじめからにしたよ');
  } catch {
    migrateUi.busy = false;
    migrateUi.error = '初期化できなかった。もう一度ためしてね';
    renderMigrate(root);
  }
}
