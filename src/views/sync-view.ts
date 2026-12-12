import { confirmDialog } from '../dialog';
import { esc } from '../html';
import { navigate } from '../router';
import { privateLocalCategories, saveCategory } from '../state';
import {
  createHome,
  getSyncView,
  joinHome,
  leaveHome,
  loginAccount,
  recoverHousehold,
  refreshMembers,
  refreshSession,
  registerAccount,
  retryPassphrase,
  rotateInviteCode,
  saveServer,
  subscribeSync,
  syncNow,
  type SyncViewState,
} from '../sync/controller';
import { explainSyncError } from '../sync/errors';
import { accountEmailLine, householdCopyText, memberLine, phaseWhenSignedIn, shortHouseholdId } from '../sync/household-label';
import { SyncError } from '../sync/types';
import { toast } from '../toast';

type Phase = 'loading' | 'server' | 'account' | 'choose' | 'create' | 'join' | 'passphrase' | 'ready';

let stopStatus: (() => void) | null = null;

function inviteLink(code: string): string {
  const url = new URL(import.meta.env.BASE_URL || '/', window.location.origin);
  url.hash = `/join/${encodeURIComponent(code)}`;
  return url.href;
}

function formatWhen(ts: number): string {
  return new Intl.DateTimeFormat('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(ts);
}

function statusLine(view: SyncViewState): string {
  if (!view.online) return 'オフライン。つながったら送るよ';
  if (view.lastError) return view.lastError;
  if (view.pendingDeletes) return `消した記録を、まだ送れてないよ（${view.pendingDeletes}）`;
  if (view.lastSyncAt) return `同期したよ・${formatWhen(view.lastSyncAt)}`;
  return view.hasCoupleKey ? '同期の準備ができたよ' : '';
}

export function renderSync(root: HTMLElement, inviteCode = ''): void {
  stopStatus?.();
  const openedWithInvite = inviteCode.length > 0;
  let phase: Phase = 'loading';
  let url = '';
  let anonKey = '';
  let email = '';
  let displayName = '';
  let password = '';
  let passphrase = '';
  let passphrase2 = '';
  let code = inviteCode;
  let error = '';
  let busy = false;
  let fromBuild = false;

  const read = () => {
    const value = (selector: string) => root.querySelector<HTMLInputElement>(selector)?.value ?? '';
    if (root.querySelector('#sync-url')) url = value('#sync-url').trim();
    if (root.querySelector('#sync-anon')) anonKey = value('#sync-anon').trim();
    if (root.querySelector('#sync-email')) email = value('#sync-email').trim();
    if (root.querySelector('#sync-name')) displayName = value('#sync-name').trim();
    if (root.querySelector('#sync-password')) password = value('#sync-password');
    if (root.querySelector('#sync-pass')) passphrase = value('#sync-pass');
    if (root.querySelector('#sync-pass2')) passphrase2 = value('#sync-pass2');
    if (root.querySelector('#sync-code')) code = value('#sync-code').trim();
  };

  const paintStatus = () => {
    const view = getSyncView();
    const node = root.querySelector('[data-sync-status]');
    if (node) node.textContent = statusLine(view);
    const people = root.querySelector('[data-sync-members]');
    if (people) people.textContent = memberLine(view);
    const mail = root.querySelector('[data-testid="sync-account-email"]');
    if (mail) mail.textContent = accountEmailLine(view.email);
    const invite = root.querySelector('[data-sync-invite]');
    if (invite && view.inviteCode) invite.textContent = view.inviteCode;
    const recovery = root.querySelector<HTMLElement>('[data-sync-recovery]');
    if (recovery) {
      recovery.hidden = !view.recoveryError;
      const text = recovery.querySelector('[data-sync-recovery-error]');
      if (text) text.textContent = view.recoveryError ?? '';
    }
  };

  const paint = () => {
    const view = getSyncView();
    const testId = openedWithInvite || phase === 'join' ? 'join-screen' : 'sync-screen';
    root.innerHTML = `<div data-testid="${testId}">${body(view)}</div>`;
    bind();
    paintStatus();
  };

  const body = (view: SyncViewState): string => {
    if (phase === 'loading') return '<p class="hint">確認してる…</p>';
    const err = `<p class="pin-error" data-testid="sync-error">${esc(error)}</p>`;
    if (phase === 'server') {
      return `${intro(openedWithInvite, code)}
        <label class="field" for="sync-url"><span>Supabase の URL</span>
          <input id="sync-url" data-testid="sync-url" inputmode="url" autocomplete="off" value="${esc(url)}" placeholder="https://xxxx.supabase.co" />
        </label>
        <label class="field" for="sync-anon"><span>anon key</span>
          <input id="sync-anon" data-testid="sync-anon-key" type="password" autocomplete="off" value="${esc(anonKey)}" placeholder="eyJ..." />
        </label>
        ${fromBuild ? '<p class="hint">ビルドに入っている値だよ。このままでも、別のプロジェクトに変えてもいい。</p>' : '<p class="hint">GitHub の Variables に入れてビルドしても、ここに貼ってもいい。service role の鍵は入れないでね。</p>'}
        <button type="button" class="btn block" data-testid="sync-server-next" ${busy ? 'disabled' : ''}>つぎへ</button>
        ${err}`;
    }
    if (phase === 'account') {
      return `${intro(openedWithInvite, code)}
        <label class="field" for="sync-name"><span>表示名</span>
          <input id="sync-name" data-testid="sync-name" maxlength="40" value="${esc(displayName)}" placeholder="記録に表示する名前" />
        </label>
        <label class="field" for="sync-email"><span>メールアドレス</span>
          <input id="sync-email" data-testid="sync-email" type="email" autocomplete="username" value="${esc(email)}" placeholder="taro@example.com" />
        </label>
        <label class="field" for="sync-password"><span>パスワード</span>
          <input id="sync-password" data-testid="sync-password" type="password" autocomplete="current-password" value="${esc(password)}" />
        </label>
        <p class="hint">パスワードは8文字以上。合言葉とは別だよ。</p>
        <div class="stack">
          <button type="button" class="btn block" data-testid="sync-register" ${busy ? 'disabled' : ''}>${busy ? '送信してる…' : 'アカウントを作る'}</button>
          <button type="button" class="btn ghost block" data-testid="sync-login" ${busy ? 'disabled' : ''}>ログイン</button>
          <button type="button" class="text-btn" data-back-phase="server">サーバーを変える</button>
        </div>
        ${err}`;
    }
    if (phase === 'choose') {
      return `${notJoined(view)}
        ${recoveryBanner(view, busy)}
        <div class="callout"><p>家はふたつまで。招待コードと合言葉を、相手に直接渡してね。</p></div>
        <div class="stack">
          <button type="button" class="btn block" data-testid="sync-create-household">あたらしい家をつくる</button>
          <button type="button" class="btn ghost block" data-testid="sync-go-join">招待コードで参加</button>
        </div>`;
    }
    if (phase === 'create') {
      return `${notJoined(view)}
        <div class="callout"><p>合言葉から鍵を作るよ。サーバーには残さない。わすれると、相手の記録はひらけない。</p></div>
        <label class="field" for="sync-pass"><span>合言葉</span>
          <input id="sync-pass" data-testid="sync-passphrase" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(passphrase)}" />
        </label>
        <label class="field" for="sync-pass2"><span>合言葉（もう一度）</span>
          <input id="sync-pass2" data-testid="sync-passphrase-2" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(passphrase2)}" />
        </label>
        <button type="button" class="btn block" data-testid="sync-create-submit" ${busy ? 'disabled' : ''}>${busy ? '準備してる…' : '家をつくる'}</button>
        <button type="button" class="text-btn" data-back-phase="choose">戻る</button>
        ${err}`;
    }
    if (phase === 'join') {
      return `${notJoined(view)}
        ${recoveryBanner(view, busy)}
        ${codeBlock(code)}
        <label class="field" for="sync-code"><span>招待コード</span>
          <input id="sync-code" data-testid="sync-invite-code" autocapitalize="characters" autocomplete="off" value="${esc(code)}" />
        </label>
        <label class="field" for="sync-pass"><span>合言葉</span>
          <input id="sync-pass" data-testid="sync-passphrase" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(passphrase)}" />
        </label>
        <button type="button" class="btn block" data-testid="sync-join-submit" ${busy ? 'disabled' : ''}>${busy ? '参加してる…' : 'この家に参加'}</button>
        ${openedWithInvite ? '' : '<button type="button" class="text-btn" data-back-phase="choose">戻る</button>'}
        ${err}`;
    }
    if (phase === 'passphrase') {
      return `${householdCard(view)}
        ${recoveryBanner(view, busy)}
        <div class="callout"><p>合言葉を入れると、この端末でも記録をひらける。サーバーには合言葉を送らない。わすれたら、この家から出て、あたらしくつくれる。</p></div>
        <p class="hint" data-testid="sync-same-account-hint">同じアカウントなら、招待コードなしで合言葉を入れるだけでつながるよ。</p>
        <label class="field" for="sync-pass"><span>合言葉</span>
          <input id="sync-pass" data-testid="sync-passphrase" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(passphrase)}" />
        </label>
        <button type="button" class="btn block" data-testid="sync-passphrase-retry" ${busy ? 'disabled' : ''}>${busy ? '確認してる…' : '合言葉でひらく'}</button>
        <button type="button" class="text-btn danger-text" data-testid="sync-leave-household">この家から出る</button>
        ${err}`;
    }
    const showCode = view.inviteCode || '';
    return `${householdCard(view)}
      <p class="hint">合言葉は画面に残さない。相手には口頭で伝えてね。</p>
      <p class="sy-st" data-sync-status data-testid="sync-status">${esc(statusLine(view))}</p>
      <div class="callout"><p>カテゴリは最初から届く。自分だけにするにチェックしたものは、この端末から出ない。</p></div>
      ${recoveryBanner(view, busy)}
      ${privateCategoryBlock(busy)}
      <div class="stack">
        ${showCode ? '<button type="button" class="btn ghost block" data-testid="sync-copy-invite">招待</button>' : ''}
        <button type="button" class="btn block" data-testid="sync-now">いま同期する</button>
        <button type="button" class="btn ghost block" data-testid="sync-rotate-invite">招待コードを作り直す</button>
        <button type="button" class="text-btn danger-text" data-testid="sync-leave">同期をやめる</button>
      </div>
      ${err}`;
  };

  const bind = () => {
    const go = (next: Phase) => {
      read();
      error = '';
      phase = next;
      paint();
    };
    root.querySelector('[data-testid="sync-server-next"]')?.addEventListener('click', () => {
      read();
      void run(async () => {
        await saveServer(url, anonKey);
        phase = 'account';
      });
    });
    root.querySelector('[data-testid="sync-register"]')?.addEventListener('click', () => {
      read();
      void run(async () => {
        const result = await registerAccount(email, password, displayName);
        password = '';
        if (result === 'confirm') {
          error = '確認メールを開いてから、ログインしてね';
          return;
        }
        try {
          await recoverHousehold();
        } catch {
          /* the retry button shows the failure */
        }
        phase = signedInPhase(openedWithInvite);
      });
    });
    root.querySelector('[data-testid="sync-login"]')?.addEventListener('click', () => {
      read();
      void run(async () => {
        await loginAccount(email, password);
        password = '';
        try {
          await recoverHousehold();
        } catch {
          /* the retry button shows the failure */
        }
        phase = signedInPhase(openedWithInvite);
        if (phase === 'passphrase' || phase === 'ready') void refreshMembers();
      });
    });
    root.querySelector('[data-testid="sync-create-household"]')?.addEventListener('click', () => go('create'));
    root.querySelector('[data-testid="sync-go-join"]')?.addEventListener('click', () => go('join'));
    root.querySelectorAll<HTMLButtonElement>('[data-back-phase]').forEach((button) => {
      button.addEventListener('click', () => {
        const next = button.dataset.backPhase as Phase;
        go(next);
      });
    });
    root.querySelector('[data-testid="sync-create-submit"]')?.addEventListener('click', () => {
      read();
      void run(async () => {
        if (passphrase.length < 8) throw new Error('short');
        if (passphrase !== passphrase2) {
          error = '合言葉が一致しないよ';
          return;
        }
        await createHome(displayName || getSyncView().displayName, passphrase);
        passphrase = '';
        passphrase2 = '';
        phase = 'ready';
        void refreshMembers();
      });
    });
    root.querySelector('[data-testid="sync-join-submit"]')?.addEventListener('click', () => {
      read();
      void run(async () => {
        try {
          await joinHome(code, displayName || getSyncView().displayName, passphrase);
          passphrase = '';
          phase = 'ready';
          void refreshMembers();
        } catch (caught) {
          if (!(caught instanceof SyncError && caught.code === 'reconnect')) {
            try {
              await recoverHousehold();
            } catch {
              /* the retry button shows the failure */
            }
          }
          const latest = getSyncView();
          if (latest.householdId && latest.hasCoupleKey) {
            passphrase = '';
            phase = 'ready';
            void refreshMembers();
            return;
          }
          if (latest.householdId) {
            phase = 'passphrase';
            throw new SyncError('reconnect', 'このアカウントは、もう家に入ってる。合言葉でひらいてね');
          }
          throw caught;
        }
      });
    });
    root.querySelector('[data-testid="sync-recover-retry"]')?.addEventListener('click', () => {
      void run(async () => {
        try {
          await recoverHousehold();
        } catch {
          return;
        }
        phase = signedInPhase(openedWithInvite);
        if (phase === 'passphrase' || phase === 'ready') void refreshMembers();
      });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-share-category]').forEach((button) => {
      button.addEventListener('click', () => {
        const id = button.dataset.shareCategory;
        if (!id) return;
        const category = privateLocalCategories().find((item) => item.id === id);
        if (!category) return;
        void run(async () => {
          await saveCategory({ ...category, sharing: 'shared' });
          toast('共有したよ');
        });
      });
    });
    root.querySelector('[data-testid="sync-passphrase-retry"]')?.addEventListener('click', () => {
      read();
      void run(async () => {
        await retryPassphrase(passphrase);
        passphrase = '';
        phase = 'ready';
        void refreshMembers();
      });
    });
    root.querySelector('[data-testid="sync-copy-household"]')?.addEventListener('click', () => {
      const text = householdCopyText(getSyncView());
      if (!text) return;
      void navigator.clipboard.writeText(text).then(
        () => toast('家のIDをコピーしたよ'),
        () => toast('コピーできなかった'),
      );
    });
    root.querySelector('[data-testid="sync-copy-invite"]')?.addEventListener('click', () => {
      const current = getSyncView().inviteCode;
      if (!current) return;
      const text = `${current}\n${inviteLink(current)}`;
      void navigator.clipboard.writeText(text).then(
        () => toast('招待をコピーしたよ'),
        () => toast('コピーできなかった'),
      );
    });
    root.querySelector('[data-testid="sync-now"]')?.addEventListener('click', () => {
      void run(async () => {
        await syncNow();
        await refreshMembers();
        toast('同期したよ');
      });
    });
    root.querySelector('[data-testid="sync-rotate-invite"]')?.addEventListener('click', () => {
      void run(async () => {
        await rotateInviteCode();
        toast('招待コードを変えたよ');
        phase = 'ready';
      });
    });
    root.querySelector('[data-testid="sync-leave-household"]')?.addEventListener('click', () => {
      void confirmDialog({
        title: 'この家から出る？',
        body: '合言葉をわすれたとき。出ると、このアカウントは家から離れる。同じアカウントでログインしている端末は、すべて家から離れるよ。そのあと、あたらしい家をつくれる。相手の記録は、相手の端末に残るよ。',
        ok: '出る',
        danger: true,
        okTestId: 'sync-leave-household-confirm',
      }).then((ok) => {
        if (!ok) return;
        void run(async () => {
          await leaveHome({ keepSession: true });
          phase = 'choose';
        });
      });
    });
    root.querySelector('[data-testid="sync-leave"]')?.addEventListener('click', () => {
      void confirmDialog({
        title: '同期をやめる？',
        body: 'この端末の記録は残る。相手の記録も、相手の端末には残るよ。同じアカウントでログインしている端末は、すべて家から離れるよ。',
        ok: 'やめる',
        danger: true,
        okTestId: 'sync-leave-confirm',
      }).then((ok) => {
        if (!ok) return;
        void run(async () => {
          await leaveHome();
          phase = 'account';
          navigate('/sync');
        });
      });
    });
  };

  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    busy = true;
    error = '';
    paint();
    try {
      await fn();
    } catch (caught) {
      if (caught instanceof SyncError && caught.code === 'reconnect') {
        phase = 'passphrase';
        error = '';
        void refreshMembers();
      } else {
        error = caught instanceof Error && caught.message === 'short' ? '合言葉は8文字以上にしてね' : explainSyncError(caught);
      }
    } finally {
      busy = false;
      paint();
    }
  };

  stopStatus = subscribeSync(() => {
    if (!root.isConnected) {
      stopStatus?.();
      stopStatus = null;
      return;
    }
    paintStatus();
  });

  const view = getSyncView();
  url = view.url;
  anonKey = view.anonKey;
  email = view.email;
  displayName = view.displayName;
  fromBuild = view.fromBuild;
  if (!code) code = view.inviteCode || '';
  paint();
  void (async () => {
    const session = await refreshSession();
    let latest = getSyncView();
    if (latest.url && latest.anonKey && session && (!latest.householdId || !latest.hasCoupleKey)) {
      try {
        await recoverHousehold();
      } catch {
        /* the retry button shows the failure */
      }
      latest = getSyncView();
    }
    if (!latest.url || !latest.anonKey) phase = 'server';
    else if (!session) phase = 'account';
    else {
      phase = phaseWhenSignedIn({
        householdId: latest.householdId,
        hasCoupleKey: latest.hasCoupleKey,
        openedWithInvite,
      });
      if (phase === 'passphrase' || phase === 'ready') void refreshMembers();
    }
    paint();
  })();
}

function signedInPhase(openedWithInvite: boolean): Phase {
  const view = getSyncView();
  return phaseWhenSignedIn({
    householdId: view.householdId,
    hasCoupleKey: view.hasCoupleKey,
    openedWithInvite,
  });
}

function recoveryBanner(view: SyncViewState, busy: boolean): string {
  return `<div class="stack" data-sync-recovery data-testid="sync-recovery" ${view.recoveryError ? '' : 'hidden'}>
      <p class="pin-error" data-sync-recovery-error data-testid="sync-recovery-error">${esc(view.recoveryError ?? '')}</p>
      <button type="button" class="btn ghost block" data-testid="sync-recover-retry" ${busy ? 'disabled' : ''}>もう一度ためす</button>
    </div>`;
}

function privateCategoryBlock(busy: boolean): string {
  const view = getSyncView();
  if (!view.householdId || !view.hasCoupleKey) return '';
  const categories = privateLocalCategories();
  if (!categories.length) return '';
  const rows = categories
    .map(
      (category) => `<div class="share-row">
        <span class="share-name">${esc(category.icon)} ${esc(category.name)}</span>
        <button type="button" class="btn tiny" data-testid="sync-share-category" data-share-category="${esc(category.id)}" ${busy ? 'disabled' : ''}>共有する</button>
      </div>`,
    )
    .join('');
  return `<section class="private-share" data-testid="sync-private-categories">
      <p class="hint">自分だけになっているカテゴリ</p>
      ${rows}
    </section>`;
}

function intro(invite: boolean, code: string): string {
  return `<div class="callout">
      <p>ふたりのスマホで、同じ記録を自動でそろえる。送る前に合言葉の鍵で暗号化するので、サーバーには暗号文しか残らない。</p>
      <p>カテゴリは最初から共有。外すときは編集で「自分だけにする」にチェック。チェックしたものは、この端末から出ない。</p>
    </div>
    ${invite && code ? codeBlock(code) : ''}`;
}

function householdCard(view: SyncViewState): string {
  if (!view.householdId) return '';
  const invite = view.inviteCode?.trim() ?? '';
  const inviteBlock = invite
    ? `<p class="hint">招待コード</p>
      <p class="household-subcode" data-sync-invite data-testid="sync-household-invite">${esc(invite)}</p>
      <p class="hint">招くためのコード。作り直すと、ここだけ変わるよ。</p>`
    : '';
  return `<section class="sync-account" data-testid="sync-household">
      <p class="hint">いまの家</p>
      <p class="invite-code" data-testid="sync-household-id">${esc(shortHouseholdId(view.householdId))}</p>
      <p class="hint">となりのスマホと見比べて。同じなら、同じ家だよ。</p>
      ${inviteBlock}
      <p class="hint">ログイン中</p>
      <p class="household-mail" data-testid="sync-account-email">${esc(accountEmailLine(view.email))}</p>
      <p data-sync-members data-testid="sync-members">${esc(memberLine(view))}</p>
      <button type="button" class="text-btn" data-testid="sync-copy-household">家のIDをコピー</button>
    </section>`;
}

function notJoined(view: SyncViewState): string {
  return `<div class="sync-account" data-testid="sync-no-household">
      <p class="hint">ログイン中</p>
      <p class="household-mail" data-testid="sync-account-email">${esc(accountEmailLine(view.email))}</p>
      <p class="hint">まだどの家にも入っていないよ。</p>
    </div>`;
}

function codeBlock(code: string): string {
  return `<p class="hint">招待コード</p><p class="invite-code" data-testid="invite-code-display">${esc(code)}</p>
    <p class="hint">合言葉は画面に残さない。相手には口頭で伝えてね。</p>`;
}
