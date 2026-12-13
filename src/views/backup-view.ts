import { explainBackupError } from '../backup';
import { confirmDialog } from '../dialog';
import { app, commitImport, exportBackup, readBackup } from '../state';
import { toast } from '../toast';
import { navigate } from '../router';
import { recordsCsv } from '../csv';

function stamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
}

export function renderBackup(root: HTMLElement): void {
  root.innerHTML = `<section class="section">
      <h2>データを出力</h2>
      <p class="hint">表示中の記録をCSVで保存するよ。隠しているシークレットは含まれないよ。</p>
      <button type="button" class="btn block" data-testid="export-csv">記録をCSVで書き出す</button>
    </section>
    <div class="callout">シークレットも含めて、あいことばでひとつのファイルにするよ。画面には中身を出さない。あいことばはアプリが覚えないから、わすれないでね。</div>
    <section class="section">
      <h2>書き出す</h2>
      <label class="field" for="export-pass"><span>あいことば</span>
        <input id="export-pass" data-testid="export-pass" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" />
      </label>
      <button type="button" class="btn block" data-testid="export-btn">バックアップを書き出す</button>
    </section>
    <section class="section">
      <h2>もどす</h2>
      <label class="field" for="import-pass"><span>あいことば</span>
        <input id="import-pass" data-testid="import-pass" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" />
      </label>
      <label class="btn ghost block file-btn">ファイルを選ぶ
        <input class="file-input" data-testid="import-file" type="file" accept="application/json,.json" />
      </label>
      <p class="file-name" data-file-name>まだ選んでないよ</p>
      <button type="button" class="btn block" data-testid="import-go">この端末に読み込む</button>
    </section>
    <p class="pin-error" data-form-error></p>`;
  const error = root.querySelector('[data-form-error]');
  const file = root.querySelector<HTMLInputElement>('[data-testid="import-file"]');
  file?.addEventListener('change', () => {
    const name = root.querySelector('[data-file-name]');
    if (name) name.textContent = file.files?.[0]?.name || 'まだ選んでないよ';
  });
  root.querySelector('[data-testid="export-btn"]')?.addEventListener('click', () => {
    void onExport(root, error);
  });
  root.querySelector('[data-testid="export-csv"]')?.addEventListener('click', () => {
    const blob = new Blob([recordsCsv(app.categories, app.entries)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `hibi-note-records-${stamp()}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast('記録をCSVに書き出したよ');
  });
  root.querySelector('[data-testid="import-go"]')?.addEventListener('click', () => {
    void onImport(root, error);
  });
}

async function onExport(root: HTMLElement, error: Element | null): Promise<void> {
  const pass = root.querySelector<HTMLInputElement>('[data-testid="export-pass"]')?.value ?? '';
  const button = root.querySelector<HTMLButtonElement>('[data-testid="export-btn"]');
  if (button) {
    button.disabled = true;
    button.textContent = '暗号化してる…';
  }
  try {
    const json = await exportBackup(pass);
    const blob = new Blob([json], { type: 'application/json' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.download = `hibi-note-${stamp()}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast('バックアップを書き出したよ');
    if (error) error.textContent = '';
  } catch (caught) {
    if (error) error.textContent = explainBackupError(caught);
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = 'バックアップを書き出す';
    }
  }
}

async function onImport(root: HTMLElement, error: Element | null): Promise<void> {
  const pass = root.querySelector<HTMLInputElement>('[data-testid="import-pass"]')?.value ?? '';
  const file = root.querySelector<HTMLInputElement>('[data-testid="import-file"]')?.files?.[0];
  const button = root.querySelector<HTMLButtonElement>('[data-testid="import-go"]');
  if (!file) {
    if (error) error.textContent = 'ファイルを選んでね';
    return;
  }
  if (button) {
    button.disabled = true;
    button.textContent = 'ひらいてる…';
  }
  try {
    const data = await readBackup(await file.text(), pass);
    const ok = await confirmDialog({
      title: 'バックアップで置き換える？',
      body: `カテゴリ ${data.categories.length + (data.accounts?.length && !data.categories.some((category) => category.id === 'cat_accounts') ? 1 : 0)}、記録 ${data.entries.length + (data.accounts?.length ?? 0)}件。いまの記録は消えるよ。`,
      ok: '置き換える',
      danger: true,
      okTestId: 'import-confirm',
    });
    if (!ok) return;
    await commitImport(data);
    toast('もどしたよ');
    navigate('/');
  } catch (caught) {
    if (error) error.textContent = explainBackupError(caught);
  } finally {
    if (button?.isConnected) {
      button.disabled = false;
      button.textContent = 'この端末に読み込む';
    }
  }
}
