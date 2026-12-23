import { chevronSvg, esc } from '../html';
import { DEADLINE_DAY_OPTIONS, DEFAULT_NOTIFY, notifyOf, timeOptions } from '../notify';
import type { Category, CategoryNotify } from '../types';

const DAY_LABEL: Record<number, string> = {
  0: '当日',
  1: '1日前',
  3: '3日前',
  7: '7日前',
};

export function categoryNotifyHtml(category: Category): string {
  const secret = category.secret;
  const notify = secret ? { ...DEFAULT_NOTIFY, deadlineDays: [...DEFAULT_NOTIFY.deadlineDays] } : notifyOf(category);
  const disabled = secret ? 'disabled' : '';
  const details = notify.enabled && !secret ? notifyDetailsHtml(notify) : '';
  return `<section class="notify-block" data-testid="category-notify">
      <h2>通知・リマインダー</h2>
      ${secret ? '<p class="hint" data-testid="notify-secret">シークレットは常にオフ</p>' : ''}
      <label class="switch-row">
        <span>通知に中身を出す<small>サーバーに通知用の文を送ります（シークレットは常にオフ）</small></span>
        <input type="checkbox" id="cat-notify" data-testid="cat-notify" ${notify.enabled ? 'checked' : ''} ${disabled} />
      </label>
      ${details}
    </section>`;
}

function notifyDetailsHtml(notify: CategoryNotify): string {
  return `<label class="switch-row">
        <span>期限リマインド<small>期限がある未完了の記録をお知らせ</small></span>
        <input type="checkbox" id="cat-notify-deadline" data-testid="cat-notify-deadline" ${notify.deadlineEnabled ? 'checked' : ''} />
      </label>
      ${
        notify.deadlineEnabled
          ? `<div class="notify-timing" data-testid="notify-deadline-timing">
              <p class="hint">タイミング</p>
              <div class="notify-chips" role="group" aria-label="期限リマインドのタイミング">
                ${DEADLINE_DAY_OPTIONS.map(
                  (days) =>
                    `<button type="button" class="chip" data-deadline-day="${days}" aria-pressed="${notify.deadlineDays.includes(days) ? 'true' : 'false'}">${DAY_LABEL[days]}</button>`,
                ).join('')}
              </div>
              ${timeSelectHtml('cat-notify-deadline-time', notify.deadlineTime, '期限リマインドの時刻')}
            </div>`
          : ''
      }
      <label class="switch-row">
        <span>毎日リマインド<small>毎日きまった時刻にお知らせ</small></span>
        <input type="checkbox" id="cat-notify-daily" data-testid="cat-notify-daily" ${notify.dailyEnabled ? 'checked' : ''} />
      </label>
      ${
        notify.dailyEnabled
          ? `<div class="notify-timing" data-testid="notify-daily-timing">
              ${timeSelectHtml('cat-notify-daily-time', notify.dailyTime, '毎日リマインドの時刻')}
              <label class="checkline"><input type="checkbox" id="cat-notify-skip" data-testid="cat-notify-skip" ${notify.dailySkipIfRecorded ? 'checked' : ''} /> 今日すでに記録があれば鳴らさない</label>
            </div>`
          : ''
      }
      <label class="switch-row">
        <span>相手の更新通知<small>相手が記録を追加・更新したらお知らせ</small></span>
        <input type="checkbox" id="cat-notify-partner" data-testid="cat-notify-partner" ${notify.partnerUpdateEnabled ? 'checked' : ''} />
      </label>`;
}

function timeSelectHtml(id: string, value: string, label: string): string {
  return `<label class="notify-time" for="${esc(id)}"><span>時刻</span>
      <span class="select-shell"><select id="${esc(id)}" data-testid="${esc(id)}" aria-label="${esc(label)}">${timeOptions()
        .map((time) => `<option value="${time}" ${time === value ? 'selected' : ''}>${time}</option>`)
        .join('')}</select>${chevronSvg}</span>
      <small>15分刻み</small>
    </label>`;
}

export function readCategoryNotify(root: HTMLElement, previous: CategoryNotify | undefined, secret: boolean): CategoryNotify | undefined {
  if (secret) return undefined;
  const current = notifyOf({ notify: previous, secret: false });
  const enabled = root.querySelector<HTMLInputElement>('#cat-notify')?.checked ?? current.enabled;
  const deadlineEnabled = root.querySelector<HTMLInputElement>('#cat-notify-deadline')?.checked ?? current.deadlineEnabled;
  const dailyEnabled = root.querySelector<HTMLInputElement>('#cat-notify-daily')?.checked ?? current.dailyEnabled;
  const partnerUpdateEnabled = root.querySelector<HTMLInputElement>('#cat-notify-partner')?.checked ?? current.partnerUpdateEnabled;
  const skip = root.querySelector<HTMLInputElement>('#cat-notify-skip');
  const days = [...root.querySelectorAll<HTMLButtonElement>('[data-deadline-day][aria-pressed="true"]')]
    .map((button) => Number(button.dataset.deadlineDay))
    .filter((days) => DEADLINE_DAY_OPTIONS.includes(days as (typeof DEADLINE_DAY_OPTIONS)[number]));
  return {
    enabled,
    deadlineEnabled,
    deadlineDays: days.length ? days : current.deadlineDays,
    deadlineTime: root.querySelector<HTMLSelectElement>('#cat-notify-deadline-time')?.value || current.deadlineTime,
    dailyEnabled,
    dailyTime: root.querySelector<HTMLSelectElement>('#cat-notify-daily-time')?.value || current.dailyTime,
    dailySkipIfRecorded: skip ? skip.checked : current.dailySkipIfRecorded,
    partnerUpdateEnabled,
  };
}
