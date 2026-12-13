import { esc } from './html';

export function confirmDialog(options: {
  title: string;
  body?: string;
  ok: string;
  cancel?: string;
  danger?: boolean;
  okTestId?: string;
}): Promise<boolean> {
  const host = document.getElementById('modal-root');
  if (!host) return Promise.resolve(false);
  return new Promise((resolve) => {
    let finished = false;
    const finish = (value: boolean) => {
      if (finished) return;
      finished = true;
      host.innerHTML = '';
      resolve(value);
    };
    host.innerHTML = `<div class="modal-back">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <h2 id="modal-title">${esc(options.title)}</h2>
        ${options.body ? `<p>${esc(options.body)}</p>` : ''}
        <div class="modal-actions">
          <button type="button" class="btn ghost" data-cancel>${esc(options.cancel ?? 'やめる')}</button>
          <button type="button" class="btn ${options.danger ? 'danger' : ''}" data-ok ${options.okTestId ? `data-testid="${esc(options.okTestId)}"` : ''}>${esc(options.ok)}</button>
        </div>
      </div>
    </div>`;
    host.querySelector<HTMLButtonElement>('[data-ok]')?.addEventListener('click', (event) => {
      const button = event.currentTarget;
      if (button instanceof HTMLButtonElement) button.disabled = true;
      finish(true);
    });
    host.querySelector('[data-cancel]')?.addEventListener('click', () => finish(false));
    host.querySelector('.modal-back')?.addEventListener('click', (event) => {
      if (event.target === event.currentTarget) finish(false);
    });
  });
}
