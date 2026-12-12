import { accountMatches, generatePassword, openableUrl, sanitizeAccount } from '../accounts';
import { confirmDialog } from '../dialog';
import { esc, uid } from '../html';
import { navigate } from '../router';
import { app, concealAccounts, deleteAccount, isAccountRevealed, saveAccount, setAccountRevealed } from '../state';
import { getSyncView } from '../sync/controller';
import { toast } from '../toast';
import type { Account } from '../types';

const MASK = '••••••••';

function vaultNote(): string {
  const sync = getSyncView();
  if (sync.householdId && sync.hasCoupleKey) {
    return 'ログインは最初から共有で、合言葉の鍵で相手に届く。「自分だけにする」にチェックしたものは、この端末だけ。バックアップにも入る。';
  }
  if (sync.householdId) {
    return '家には入っている。合言葉を入れると、共有のログインが相手に届く。「自分だけにする」にチェックしたものは、この端末だけ。';
  }
  return 'ログインは最初から共有。家ができると、合言葉の鍵で相手に届く。「自分だけにする」にチェックしたものは、この端末から出ない。まだ家がないあいだは、この端末とバックアップに残る。';
}

export function renderAccounts(root: HTMLElement): void {
  let query = '';
  root.innerHTML = `<div class="cat-tools">
      <input data-testid="account-search" type="search" enterkeyhint="search" placeholder="サービス名かID" autocomplete="off" aria-label="アカウントをさがす" />
      <div class="row-actions">
        <button type="button" class="btn" data-testid="add-account">追加</button>
      </div>
    </div>
    <p class="hint">${esc(vaultNote())}</p>
    <div id="account-list"></div>`;
  const list = root.querySelector<HTMLElement>('#account-list')!;
  const input = root.querySelector<HTMLInputElement>('[data-testid="account-search"]')!;
  const draw = () => {
    const matched = app.accounts.filter((account) => accountMatches(account, query));
    if (!matched.length) {
      list.innerHTML = `<div class="empty"><p>${query.trim() ? '該当するアカウントはないよ' : 'まだないよ。サービスとログインを残せる'}</p></div>`;
      return;
    }
    list.innerHTML = `<ul class="account-list">${matched.map(rowHtml).join('')}</ul>`;
    bindRows(list, draw);
  };
  input.addEventListener('input', () => {
    query = input.value;
    draw();
  });
  root.querySelector('[data-testid="add-account"]')?.addEventListener('click', () => navigate('/accounts/new'));
  draw();
}

function rowHtml(account: Account): string {
  const open = isAccountRevealed(account.id) && !!account.password;
  const user = account.userId ? esc(account.userId) : '<span class="muted-id">IDなし</span>';
  const href = openableUrl(account.url);
  const jump = href
    ? `<a data-testid="open-url" href="${esc(href)}" target="_blank" rel="noopener noreferrer">開く</a>`
    : '';
  const secret = account.password
    ? `<span class="mask${open ? ' is-open' : ''}" data-testid="password-mask">${open ? esc(account.password) : MASK}</span>
       <button type="button" data-testid="reveal-password" data-reveal="${esc(account.id)}" aria-pressed="${open ? 'true' : 'false'}" aria-label="${open ? 'パスワードを隠す' : 'パスワードを表示'}">${open ? '隠す' : '表示'}</button>`
    : `<span class="mask" data-testid="password-mask">—</span>`;
  return `<li class="account-card" data-testid="account-card">
      <button type="button" class="account-open" data-open="${esc(account.id)}" aria-label="${esc(account.service)}を直す">
        <span class="c ai">鍵</span>
        <span class="ti">${esc(account.service)} <span class="share-mark${account.shared ? ' on' : ''}" data-testid="account-share-badge">${account.shared ? '共有' : '自分だけ'}</span></span>
        <span class="me">${user}</span>
      </button>
      <div class="account-secret">${secret}</div>
      <div class="account-actions">
        <button type="button" data-testid="copy-user" data-copy="user" data-id="${esc(account.id)}">IDをコピー</button>
        <button type="button" data-testid="copy-password" data-copy="password" data-id="${esc(account.id)}">パスワードをコピー</button>
        ${jump}
      </div>
    </li>`;
}

function bindRows(list: HTMLElement, draw: () => void): void {
  list.querySelectorAll<HTMLButtonElement>('[data-open]').forEach((button) => {
    button.addEventListener('click', () => {
      concealAccounts();
      navigate(`/accounts/${button.dataset.open || ''}`);
    });
  });
  list.querySelectorAll<HTMLButtonElement>('[data-reveal]').forEach((button) => {
    button.addEventListener('click', () => {
      const id = button.dataset.reveal || '';
      setAccountRevealed(id, !isAccountRevealed(id));
      draw();
    });
  });
  list.querySelectorAll<HTMLButtonElement>('[data-copy]').forEach((button) => {
    button.addEventListener('click', () => {
      const id = button.dataset.id || '';
      const account = app.accounts.find((item) => item.id === id);
      if (!account) return;
      const field = button.dataset.copy === 'password' ? 'password' : 'user';
      void copyField(account, field);
    });
  });
}

async function copyField(account: Account, field: 'user' | 'password'): Promise<void> {
  const value = field === 'user' ? account.userId : account.password;
  const label = field === 'user' ? 'ユーザーID' : 'パスワード';
  if (!value) {
    toast(`${label}はまだないよ`);
    return;
  }
  try {
    await navigator.clipboard.writeText(value);
    toast(`${label}をコピーしたよ`);
  } catch {
    toast('コピーできなかった');
  }
}

export function renderAccountForm(root: HTMLElement, id: string | null): void {
  const existing = id ? app.accounts.find((account) => account.id === id) : undefined;
  if (id && !existing) {
    root.innerHTML = '<p>アカウントが見つからないよ</p>';
    return;
  }
  root.innerHTML = `<form class="entry-form slip account-form" data-testid="account-form" autocomplete="off">
      <label class="field" for="account-service"><span>サービス<i class="req">必須</i></span>
        <input id="account-service" data-testid="account-service" value="${esc(existing?.service ?? '')}" maxlength="80" autocomplete="off" placeholder="例: メール"${existing ? '' : ' autofocus'} />
      </label>
      <label class="field" for="account-user"><span>ユーザーID</span>
        <input id="account-user" data-testid="account-user" value="${esc(existing?.userId ?? '')}" maxlength="320" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="name@example.com" />
      </label>
      <div class="field">
        <label for="account-password">パスワード</label>
        <div>
          <input id="account-password" data-testid="account-password" type="password" value="${esc(existing?.password ?? '')}" maxlength="1024" autocomplete="new-password" autocapitalize="off" spellcheck="false" />
          <div class="pass-tools">
            <button type="button" data-testid="toggle-password" aria-pressed="false" aria-label="パスワードを表示">表示</button>
            <button type="button" class="text-action" data-testid="generate-password">つくる</button>
          </div>
        </div>
      </div>
      <label class="field" for="account-url"><span>URL</span>
        <input id="account-url" data-testid="account-url" type="text" inputmode="url" value="${esc(existing?.url ?? '')}" maxlength="2000" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://" />
      </label>
      <label class="field" for="account-note"><span>メモ</span>
        <textarea id="account-note" data-testid="account-note" maxlength="4000" autocomplete="off">${esc(existing?.note ?? '')}</textarea>
      </label>
      <label class="switch-row"><span>自分だけにする（ふたりで共有しない）<small>オフのままなら共有。オンにすると、この端末から出ない</small></span><input type="checkbox" data-testid="account-share" ${existing && existing.shared !== true ? 'checked' : ''} /></label>
      <div class="form-actions"><button type="submit" class="btn block" data-testid="save-account">記す</button></div>
      ${existing ? '<button type="button" class="text-btn danger-text" data-testid="delete-account">このアカウントをけす</button>' : ''}
      <p class="pin-error" data-testid="account-error"></p>
    </form>`;
  bindForm(root, existing ?? null);
  if (!existing) {
    root.querySelector<HTMLInputElement>('#account-service')?.focus();
  }
}

function bindForm(root: HTMLElement, existing: Account | null): void {
  const password = root.querySelector<HTMLInputElement>('[data-testid="account-password"]');
  const toggle = root.querySelector<HTMLButtonElement>('[data-testid="toggle-password"]');
  let shown = false;
  const applyShown = () => {
    if (!password || !toggle) return;
    password.type = shown ? 'text' : 'password';
    toggle.textContent = shown ? '隠す' : '表示';
    toggle.setAttribute('aria-pressed', shown ? 'true' : 'false');
    toggle.setAttribute('aria-label', shown ? 'パスワードを隠す' : 'パスワードを表示');
  };
  toggle?.addEventListener('click', () => {
    shown = !shown;
    applyShown();
  });
  root.querySelector('[data-testid="generate-password"]')?.addEventListener('click', () => {
    if (!password) return;
    password.value = generatePassword();
    shown = true;
    applyShown();
    toast('パスワードをつくったよ');
  });
  root.querySelector('form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    void persist(root, existing);
  });
  root.querySelector('[data-testid="delete-account"]')?.addEventListener('click', () => {
    if (existing) void remove(existing);
  });
}

async function persist(root: HTMLElement, existing: Account | null): Promise<void> {
  const error = root.querySelector('[data-testid="account-error"]');
  const now = Date.now();
  const clean = sanitizeAccount(
    {
      id: existing?.id ?? uid(),
      service: root.querySelector<HTMLInputElement>('[data-testid="account-service"]')?.value ?? '',
      userId: root.querySelector<HTMLInputElement>('[data-testid="account-user"]')?.value ?? '',
      password: root.querySelector<HTMLInputElement>('[data-testid="account-password"]')?.value ?? '',
      url: root.querySelector<HTMLInputElement>('[data-testid="account-url"]')?.value ?? '',
      note: root.querySelector<HTMLTextAreaElement>('[data-testid="account-note"]')?.value ?? '',
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      shared: root.querySelector<HTMLInputElement>('[data-testid="account-share"]')?.checked !== true,
    },
    0,
  );
  if (!clean) {
    if (error) error.textContent = 'サービスを入れてね';
    return;
  }
  const button = root.querySelector<HTMLButtonElement>('[data-testid="save-account"]');
  if (button) button.disabled = true;
  try {
    await saveAccount(clean);
    toast('残したよ');
    navigate('/accounts');
  } catch {
    if (button) button.disabled = false;
    if (error) error.textContent = '残せなかった';
  }
}

async function remove(account: Account): Promise<void> {
  const ok = await confirmDialog({
    title: 'このアカウントをけす？',
    body: account.service,
    ok: 'けす',
    danger: true,
    okTestId: 'confirm-delete-account',
  });
  if (!ok) return;
  await deleteAccount(account.id);
  navigate('/accounts');
}
