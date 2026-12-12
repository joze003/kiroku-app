import { confirmDialog } from '../dialog';
import { esc } from '../html';
import { app, changePin, lock, updatePrefs, wipeAll } from '../state';
import { toast } from '../toast';
import { bindPinPad, pinPadHtml } from '../ui';

const OPTIONS = [
  { id: 'now', label: 'アプリを離れたらすぐ', detail: '画面を開いたままなら1分でロック', hide: 0, idle: 60_000 },
  { id: '30', label: '30秒あと', detail: '離れていても30秒は開いたまま', hide: 30_000, idle: 30_000 },
  { id: '60', label: '1分あと', detail: 'すこし席を外すとき', hide: 60_000, idle: 60_000 },
  { id: '300', label: '5分あと', detail: 'ロックはゆるめ', hide: 300_000, idle: 300_000 },
];

export function renderSecurity(root: HTMLElement): void {
  let step: 'menu' | 'current' | 'next' | 'confirm' = 'menu';
  let current = '';
  let next = '';
  let draft = '';
  let error = '';
  let busy = false;

  const paint = () => {
    if (step === 'menu') {
      const selected = OPTIONS.find((option) => option.hide === app.settings?.hideLockMs && option.idle === app.settings?.idleMs)?.id ?? 'now';
      root.innerHTML = `<h2>ロックするタイミング</h2>
        <div class="menu">${OPTIONS.map(
          (option) => `<button type="button" class="menu-item" data-testid="lock-option-${option.id}" data-option="${option.id}" aria-pressed="${selected === option.id ? 'true' : 'false'}">
            <span><b>${esc(option.label)}</b><small>${esc(option.detail)}</small></span>
          </button>`,
        ).join('')}</div>
        <button type="button" class="btn block" data-testid="change-pin">暗証番号を変える</button>
        <button type="button" class="btn ghost block" data-testid="lock-now-page">いまロックする</button>
        <button type="button" class="text-btn danger-text" data-testid="wipe-all">すべての記録をけす</button>
        <p class="hint">暗証番号をわすれると、シークレットはバックアップがあっても、そのときの番号がないとひらけない…わけではなく、バックアップのあいことばがあれば、あたらしい番号でもどせるよ。</p>`;
      root.querySelectorAll<HTMLButtonElement>('[data-option]').forEach((button) => {
        button.addEventListener('click', () => {
          const option = OPTIONS.find((item) => item.id === button.dataset.option);
          if (!option) return;
          void updatePrefs({ hideLockMs: option.hide, idleMs: option.idle });
        });
      });
      root.querySelector('[data-testid="change-pin"]')?.addEventListener('click', () => {
        step = 'current';
        draft = '';
        error = '';
        paint();
      });
      root.querySelector('[data-testid="lock-now-page"]')?.addEventListener('click', () => lock());
      root.querySelector('[data-testid="wipe-all"]')?.addEventListener('click', () => {
        void confirmDialog({
          title: 'すべての記録をけす？',
          body: 'バックアップがなければ、記録もアカウント帳ももどせないよ。',
          ok: '全部けす',
          danger: true,
          okTestId: 'wipe-confirm',
        }).then((ok) => {
          if (ok) void wipeAll();
        });
      });
      return;
    }
    const title = step === 'current' ? 'いまの暗証番号' : step === 'next' ? 'あたらしい暗証番号' : 'もう一度いれてね';
    const dots = Math.max(4, draft.length);
    root.innerHTML = `<h2 class="lock-title">${title}</h2>
      <p class="pin-error" data-testid="pin-error">${esc(error)}</p>
      <div class="dots">${Array.from({ length: dots }, (_, index) => `<i class="${index < draft.length ? 'on' : ''}"></i>`).join('')}</div>
      ${pinPadHtml(`<button type="button" class="key key-ok" data-testid="pin-ok" ${busy || draft.length < 4 ? 'disabled' : ''}>${busy ? '…' : 'つぎへ'}</button>`)}
      <button type="button" class="text-btn" data-cancel>やめる</button>`;
    bindPinPad(root, {
      digit: (digit) => {
        if (busy || draft.length >= 8) return;
        draft += digit;
        error = '';
        paint();
      },
      del: () => {
        if (busy) return;
        draft = draft.slice(0, -1);
        paint();
      },
    });
    root.querySelector('[data-cancel]')?.addEventListener('click', () => {
      step = 'menu';
      draft = '';
      current = '';
      next = '';
      error = '';
      paint();
    });
    root.querySelector('[data-testid="pin-ok"]')?.addEventListener('click', () => {
      void advance();
    });
  };

  const advance = async () => {
    if (draft.length < 4 || busy) return;
    if (step === 'current') {
      current = draft;
      draft = '';
      step = 'next';
      paint();
      return;
    }
    if (step === 'next') {
      next = draft;
      draft = '';
      step = 'confirm';
      paint();
      return;
    }
    if (draft !== next) {
      error = 'あれ、一致しないよ';
      draft = '';
      next = '';
      step = 'next';
      paint();
      return;
    }
    busy = true;
    error = '';
    paint();
    const result = await changePin(current, next);
    busy = false;
    if (result === 'bad') {
      error = 'いまの暗証番号がちがうみたい';
      draft = '';
      current = '';
      next = '';
      step = 'current';
      paint();
      return;
    }
    toast('暗証番号を変えたよ');
    step = 'menu';
    draft = '';
    paint();
  };

  paint();
}
