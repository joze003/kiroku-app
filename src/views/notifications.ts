import { esc } from '../html';
import { disablePush, enablePush, PUSH_STATUS_LABEL, readPushStatus, sendTestPush, type PushStatus } from '../push';
import { subscribeSync } from '../sync/controller';
import { toast } from '../toast';

export const NOTIFICATIONS_TITLE = '通知設定';

export function notificationsHtml(status: PushStatus, busy = false): string {
  const on = status === 'ready';
  const locked = status === 'sync' || status === 'unsupported' || status === 'homescreen' || status === 'denied';
  return `<section class="notify-device" data-testid="notify-device">
      <h2>通知・リマインダー</h2>
      <label class="switch-row">
        <span>このiPhoneで通知を受け取る<small>ホーム画面に追加したぴぴのーとで使えるよ</small></span>
        <input type="checkbox" data-testid="notify-toggle" ${on ? 'checked' : ''} ${locked || busy ? 'disabled' : ''} />
      </label>
      <p class="notify-status" data-testid="notify-status">状態　${esc(PUSH_STATUS_LABEL[status])}</p>
      <button type="button" class="btn block" data-testid="notify-test" ${on && !busy ? '' : 'disabled'}>テスト通知を送る</button>
    </section>`;
}

export function renderNotifications(root: HTMLElement): void {
  let status: PushStatus = 'sync';
  let busy = false;
  const paint = () => {
    root.innerHTML = notificationsHtml(status, busy);
    bind();
  };
  const refresh = async () => {
    status = await readPushStatus();
    paint();
  };
  const bind = () => {
    root.querySelector<HTMLInputElement>('[data-testid="notify-toggle"]')?.addEventListener('change', (event) => {
      const input = event.currentTarget;
      if (!(input instanceof HTMLInputElement) || busy) return;
      busy = true;
      paint();
      const run = input.checked ? enablePush() : disablePush();
      void run
        .then(() => toast(input.checked ? '通知をオンにしたよ' : '通知をオフにしたよ'))
        .catch(() => toast(input.checked ? '通知をオンにできなかった' : '通知をオフにできなかった'))
        .finally(() => {
          busy = false;
          void refresh();
        });
    });
    root.querySelector('[data-testid="notify-test"]')?.addEventListener('click', () => {
      if (busy) return;
      busy = true;
      paint();
      void sendTestPush()
        .then(() => toast('テスト通知を送ったよ'))
        .catch(() => toast('テスト通知を送れなかった'))
        .finally(() => {
          busy = false;
          void refresh();
        });
    });
  };
  paint();
  void refresh();
  const stop = subscribeSync(() => {
    if (!root.isConnected) {
      stop();
      return;
    }
    void refresh();
  });
}
