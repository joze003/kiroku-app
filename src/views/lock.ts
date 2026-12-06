import { explainBackupError } from '../backup';
import { confirmDialog } from '../dialog';
import { esc } from '../html';
import { app, holdBackup, lockUi, readBackup, setup, unlock, waitText } from '../state';
import { bindPinPad, pinPadHtml } from '../ui';
import { toast } from '../toast';

function titleForMode(): string {
  switch (lockUi.mode) {
    case 'create':
      return '暗証番号をきめてね';
    case 'confirm':
    case 'restore-confirm':
      return 'もう一度いれてね';
    case 'restore':
      return 'バックアップからもどす';
    case 'restore-pin':
      return 'あたらしい暗証番号';
    default:
      return '暗証番号をいれてね';
  }
}

function hintForMode(): string {
  if (lockUi.mode === 'create' || lockUi.mode === 'restore-pin') return '4〜8けた。6けた以上が安心だよ';
  if (lockUi.mode === 'restore') return 'あいことばは8文字以上。暗証番号とは別が安心';
  if (lockUi.mode === 'confirm' || lockUi.mode === 'restore-confirm') return '同じ番号をもう一度';
  return 'この端末の中だけ';
}

function okLabel(): string {
  if (lockUi.busy) return 'ひらいてる…';
  if (lockUi.mode === 'create' || lockUi.mode === 'restore-pin') return 'つぎへ';
  if (lockUi.mode === 'restore-confirm') return 'もどす';
  if (lockUi.mode === 'confirm') return 'はじめる';
  return 'ひらく';
}

export function renderLock(root: HTMLElement): void {
  const waiting = lockUi.waitUntil > Date.now();
  const error = waiting ? waitText(lockUi.waitUntil) : lockUi.error;
  const dotCount = Math.max(4, lockUi.pin.length);
  root.innerHTML = `<div class="screen lock-screen">
    <div class="lock-inner">
      <div class="logo-badge" aria-hidden="true">
        <svg viewBox="0 0 72 72">
          <rect x="16" y="10" width="40" height="52" rx="8" fill="#FFF9F5"/>
          <path d="M28 10v52" stroke="#F0D2C6" stroke-width="3"/>
          <path d="M34 28h16M34 36h16M34 44h10" stroke="#E07A5F" stroke-width="2.4" stroke-linecap="round"/>
        </svg>
      </div>
      <h1>ひびノート</h1>
      <p class="lede">日々のことを、この端末だけに</p>
      ${lockUi.mode === 'restore' ? restoreHtml(error) : pinHtml(error, dotCount, waiting)}
    </div>
  </div>`;
  if (lockUi.mode === 'restore') bindRestore(root);
  else bindPin(root, waiting);
}

function pinHtml(error: string, dotCount: number, waiting: boolean): string {
  const disabled = lockUi.busy || waiting || lockUi.pin.length < 4;
  const showRestore = lockUi.mode === 'create' || lockUi.mode === 'unlock';
  return `<h2 class="lock-title" data-testid="lock-title">${esc(titleForMode())}</h2>
    <p class="hint">${esc(hintForMode())}</p>
    <p class="pin-error" data-testid="pin-error" role="status">${esc(error)}</p>
    <div class="dots ${error ? 'shake' : ''}" data-testid="pin-dots">${Array.from({ length: dotCount }, (_, index) => `<i class="${index < lockUi.pin.length ? 'on' : ''}"></i>`).join('')}</div>
    ${pinPadHtml()}
    <button type="button" class="btn block" data-testid="pin-ok" ${disabled ? 'disabled' : ''}>${esc(okLabel())}</button>
    ${showRestore ? '<button type="button" class="text-btn" data-testid="restore-open">バックアップからもどす</button>' : ''}`;
}

function restoreHtml(error: string): string {
  return `<h2 class="lock-title" data-testid="lock-title">${esc(titleForMode())}</h2>
    <p class="hint">${esc(hintForMode())}</p>
    <p class="pin-error" data-testid="pin-error" role="status">${esc(error)}</p>
    <label class="field">あいことば
      <input id="restore-pass" data-testid="restore-pass" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" />
    </label>
    <label class="btn ghost block file-btn">ファイルを選ぶ
      <input class="file-input" data-testid="restore-file" type="file" accept="application/json,.json" />
    </label>
    <p class="file-name" data-file-name>まだ選んでないよ</p>
    <button type="button" class="btn block" data-testid="restore-go">読み込む</button>
    <button type="button" class="text-btn" data-testid="restore-back">もどる</button>`;
}

function bindPin(root: HTMLElement, waiting: boolean): void {
  const push = (digit: string) => {
    if (lockUi.busy || waiting || lockUi.pin.length >= 8) return;
    lockUi.pin += digit;
    lockUi.error = '';
    renderLock(root);
  };
  bindPinPad(root, {
    digit: push,
    del: () => {
      if (lockUi.busy) return;
      lockUi.pin = lockUi.pin.slice(0, -1);
      renderLock(root);
    },
  });
  root.querySelector('[data-testid="pin-ok"]')?.addEventListener('click', () => {
    void submitPin(root);
  });
  root.querySelector('[data-testid="restore-open"]')?.addEventListener('click', () => {
    lockUi.mode = 'restore';
    lockUi.pin = '';
    lockUi.error = '';
    renderLock(root);
  });
}

async function submitPin(root: HTMLElement): Promise<void> {
  if (lockUi.busy || lockUi.pin.length < 4) return;
  const pin = lockUi.pin;
  if (lockUi.mode === 'create' || lockUi.mode === 'restore-pin') {
    lockUi.firstPin = pin;
    lockUi.pin = '';
    lockUi.error = '';
    lockUi.mode = lockUi.mode === 'create' ? 'confirm' : 'restore-confirm';
    renderLock(root);
    return;
  }
  if (pin !== lockUi.firstPin && (lockUi.mode === 'confirm' || lockUi.mode === 'restore-confirm')) {
    lockUi.error = 'あれ、一致しないよ';
    lockUi.pin = '';
    lockUi.firstPin = '';
    lockUi.mode = lockUi.mode === 'confirm' ? 'create' : 'restore-pin';
    renderLock(root);
    return;
  }
  lockUi.busy = true;
  lockUi.error = '';
  renderLock(root);
  try {
    if (lockUi.mode === 'unlock') {
      const result = await unlock(pin);
      if (result === 'ok') return;
      lockUi.busy = false;
      lockUi.pin = '';
      lockUi.error = result === 'wait' ? waitText(lockUi.waitUntil) : 'あれ、ちがうみたい';
      renderLock(root);
      return;
    }
    const restoring = lockUi.mode === 'restore-confirm';
    const starting = lockUi.mode === 'confirm';
    await setup(pin, restoring);
    if (!app.unlocked) return;
    toast(restoring ? 'バックアップからもどしたよ' : starting ? 'さあ、残していこう' : 'おかえり');
  } catch {
    if (app.unlocked) return;
    lockUi.busy = false;
    lockUi.pin = '';
    lockUi.error = 'うまくいかなかった。もう一度ためしてね';
    renderLock(root);
  }
}

function bindRestore(root: HTMLElement): void {
  const file = root.querySelector<HTMLInputElement>('[data-testid="restore-file"]');
  file?.addEventListener('change', () => {
    const name = root.querySelector('[data-file-name]');
    if (name) name.textContent = file.files?.[0]?.name || 'まだ選んでないよ';
  });
  root.querySelector('[data-testid="restore-back"]')?.addEventListener('click', () => {
    lockUi.mode = app.settings ? 'unlock' : 'create';
    lockUi.error = '';
    renderLock(root);
  });
  root.querySelector('[data-testid="restore-go"]')?.addEventListener('click', () => {
    void loadRestore(root);
  });
}

async function loadRestore(root: HTMLElement): Promise<void> {
  const pass = root.querySelector<HTMLInputElement>('[data-testid="restore-pass"]')?.value ?? '';
  const file = root.querySelector<HTMLInputElement>('[data-testid="restore-file"]')?.files?.[0];
  const button = root.querySelector<HTMLButtonElement>('[data-testid="restore-go"]');
  if (!file) {
    lockUi.error = 'ファイルを選んでね';
    renderLock(root);
    return;
  }
  if (button) {
    button.disabled = true;
    button.textContent = 'ひらいてる…';
  }
  try {
    const text = await file.text();
    const data = await readBackup(text, pass);
    if (app.settings) {
      const ok = await confirmDialog({
        title: 'いまの記録を置き換える？',
        body: `カテゴリ ${data.categories.length}、記録 ${data.entries.length}件になるよ。`,
        ok: '置き換える',
        danger: true,
        okTestId: 'import-confirm',
      });
      if (!ok) {
        renderLock(root);
        return;
      }
    }
    holdBackup(data);
    lockUi.mode = 'restore-pin';
    lockUi.pin = '';
    lockUi.firstPin = '';
    lockUi.error = '';
    renderLock(root);
  } catch (error) {
    lockUi.error = explainBackupError(error);
    renderLock(root);
  }
}
