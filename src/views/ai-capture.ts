import {
  buildEntryFromCandidate,
  primaryTitleField,
  remapCandidateCategory,
  requestAiExtract,
  resizeImageFile,
  type AiCandidate,
  type AiImagePayload,
} from '../ai';
import { esc } from '../html';
import { navigate } from '../router';
import { app, saveEntry } from '../state';
import { toast } from '../toast';
import type { Category, FieldDef } from '../types';

const MAX_IMAGES = 4;

interface DraftItem {
  checked: boolean;
  candidate: AiCandidate;
}

const CAMERA_ICON =
  '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" d="M3 7.5h4l1.6-2.5h6.8L17 7.5h4v12H3z"/><circle cx="12" cy="13.3" r="3.6" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';

const PHOTO_ICON =
  '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" d="M3 5h18v14H3z"/><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" d="M3 16l5-5 4 4 3-3 6 5"/><circle cx="16" cy="9" r="1.6" fill="currentColor"/></svg>';

function editableFieldsFor(category: Category, candidate: AiCandidate): FieldDef[] {
  const titleField = primaryTitleField(category);
  const picked: FieldDef[] = [];
  for (const field of category.fields) {
    if (titleField && field.id === titleField.id) continue;
    const hasValue = candidate.values[field.id] !== undefined && candidate.values[field.id] !== '';
    const isImportant =
      field.type === 'deadline' ||
      field.type === 'date' ||
      (field.type === 'text' && /url|リンク|link|メモ|備考|note|memo/i.test(`${field.id} ${field.label}`));
    if (hasValue || isImportant) picked.push(field);
  }
  return picked.slice(0, 6);
}

export function renderAiCapture(root: HTMLElement): void {
  const publicCategories = app.categories.filter((c) => !c.secret);
  let step: 'input' | 'confirm' = 'input';
  let memoText = '';
  let images: AiImagePayload[] = [];
  let loading = false;
  let saving = false;
  let errorMsg = '';
  let drafts: DraftItem[] = [];
  let failedUrls: string[] = [];

  const draw = () => {
    if (step === 'confirm') {
      drawConfirm();
      return;
    }
    drawInput();
  };

  const addFiles = async (fileList: FileList | null) => {
    if (!fileList || !fileList.length) return;
    errorMsg = '';
    const remaining = Math.max(0, MAX_IMAGES - images.length);
    if (remaining === 0) {
      toast(`画像は最大${MAX_IMAGES}枚までだよ`);
      return;
    }
    const files = Array.from(fileList).slice(0, remaining);
    try {
      const resized = await Promise.all(files.map((f) => resizeImageFile(f)));
      images = [...images, ...resized].slice(0, MAX_IMAGES);
      draw();
    } catch (error) {
      errorMsg = error instanceof Error ? error.message : '画像を読み込めなかったよ';
      draw();
    }
  };

  const drawInput = () => {
    const thumbs = images.length
      ? `<div class="ai-thumbs">${images
          .map(
            (img, idx) =>
              `<div class="ai-thumb"><img src="${esc(img.previewUrl)}" alt="${esc(img.name)}" /><button type="button" class="ai-thumb-del" data-del-img="${idx}" aria-label="画像を削除">×</button></div>`,
          )
          .join('')}</div>`
      : '';

    root.innerHTML = `<div class="ai-capture">
      <p class="ai-lead">スクショ・写真・URL・メモを入れると、AIがカテゴリと項目を下書きするよ。</p>

      <section class="section">
        <h2>画像から（最大${MAX_IMAGES}枚）</h2>
        <div class="ai-pick-list">
          <button type="button" class="ai-pick-btn" data-testid="ai-camera-btn" ${loading ? 'disabled' : ''}>
            ${CAMERA_ICON}
            <span class="ai-pick-txt"><b>その場で撮る</b><small>紙のお便り・チラシ・レシートなど</small></span>
            <span class="ai-pick-go" aria-hidden="true">›</span>
          </button>
          <button type="button" class="ai-pick-btn" data-testid="ai-photo-btn" ${loading ? 'disabled' : ''}>
            ${PHOTO_ICON}
            <span class="ai-pick-txt"><b>写真・スクショを選ぶ</b><small>カメラロールから。複数枚もOK</small></span>
            <span class="ai-pick-go" aria-hidden="true">›</span>
          </button>
        </div>
        <input type="file" accept="image/*" capture="environment" data-ai-camera hidden />
        <input type="file" accept="image/*" multiple data-ai-photo hidden />
        ${thumbs}
        <p class="hint">1枚に複数件うつっていても、まとめて読み取るよ。</p>
      </section>

      <section class="section">
        <h2>メモ・URLから</h2>
        <div class="field">
          <textarea data-testid="ai-memo-input" rows="4" placeholder="メモやURLをそのまま貼ってOK（複数リンクもまとめて読み取り）" ${loading ? 'disabled' : ''}>${esc(memoText)}</textarea>
        </div>
      </section>

      ${errorMsg ? `<p class="err" role="alert">${esc(errorMsg)}</p>` : ''}

      <button type="button" class="btn block ai-submit-btn" data-testid="ai-extract-btn" ${loading ? 'disabled' : ''}>
        ${loading ? 'AIが読み取り中…' : 'AIで読み取る'}
      </button>
      <p class="hint ai-secret-note">※シークレットカテゴリはAI送信対象外です</p>
    </div>`;

    const cameraInput = root.querySelector<HTMLInputElement>('[data-ai-camera]');
    const photoInput = root.querySelector<HTMLInputElement>('[data-ai-photo]');
    const textarea = root.querySelector<HTMLTextAreaElement>('[data-testid="ai-memo-input"]');

    root.querySelector('[data-testid="ai-camera-btn"]')?.addEventListener('click', () => cameraInput?.click());
    root.querySelector('[data-testid="ai-photo-btn"]')?.addEventListener('click', () => photoInput?.click());
    cameraInput?.addEventListener('change', () => {
      void addFiles(cameraInput.files);
      cameraInput.value = '';
    });
    photoInput?.addEventListener('change', () => {
      void addFiles(photoInput.files);
      photoInput.value = '';
    });
    root.querySelectorAll<HTMLButtonElement>('[data-del-img]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.delImg);
        if (Number.isInteger(idx)) {
          images = images.filter((_, i) => i !== idx);
          draw();
        }
      });
    });
    textarea?.addEventListener('input', () => {
      memoText = textarea.value;
    });

    root.querySelector('[data-testid="ai-extract-btn"]')?.addEventListener('click', async () => {
      if (loading) return;
      if (!memoText.trim() && !images.length) {
        errorMsg = '画像・URL・メモのいずれかを入れてね';
        draw();
        return;
      }
      loading = true;
      errorMsg = '';
      draw();
      try {
        const result = await requestAiExtract({
          text: memoText,
          images,
          categories: app.categories,
        });
        failedUrls = result.failedUrls;
        if (!result.candidates.length) {
          errorMsg = '登録候補が見つからなかったよ。メモや画像を少し変えて試してみてね';
          loading = false;
          draw();
          return;
        }
        drafts = result.candidates.map((candidate) => ({ checked: true, candidate }));
        step = 'confirm';
        loading = false;
        draw();
      } catch (error) {
        errorMsg = error instanceof Error ? error.message : 'AIの読み取りに失敗したよ';
        loading = false;
        draw();
      }
    });
  };

  const drawConfirm = () => {
    const selectedCount = drafts.filter((d) => d.checked).length;
    const catById = new Map(publicCategories.map((c) => [c.id, c]));

    const cardsHtml = drafts
      .map((draft, idx) => {
        const cat = catById.get(draft.candidate.categoryId) ?? publicCategories[0];
        const fields = cat ? editableFieldsFor(cat, draft.candidate) : [];
        const optionsHtml = publicCategories
          .map(
            (c) =>
              `<option value="${esc(c.id)}"${c.id === cat?.id ? ' selected' : ''}>${esc(c.name)}</option>`,
          )
          .join('');
        const fieldsHtml = fields
          .map((field) => {
            const val = draft.candidate.values[field.id];
            const strVal = val === undefined || val === null ? '' : String(val);
            if (field.type === 'checkbox') {
              return `<label class="ai-kv-check"><input type="checkbox" data-cand-field="${idx}" data-field-id="${esc(field.id)}"${val ? ' checked' : ''} /><span>${esc(field.label)}</span></label>`;
            }
            const inputType =
              field.type === 'deadline' || field.type === 'date'
                ? field.withTime
                  ? 'datetime-local'
                  : 'date'
                : field.type === 'number' || field.type === 'rating'
                  ? 'number'
                  : 'text';
            return `<label class="ai-kv-row"><span>${esc(field.label)}</span><input type="${inputType}" data-cand-field="${idx}" data-field-id="${esc(field.id)}" value="${esc(strVal)}" /></label>`;
          })
          .join('');

        return `<div class="ai-cand ${draft.checked ? '' : 'is-off'}">
          <label class="ai-cand-check">
            <input type="checkbox" data-cand-toggle="${idx}"${draft.checked ? ' checked' : ''} aria-label="この候補を登録する" />
          </label>
          <div class="ai-cand-body">
            <div class="ai-cand-top">
              <select class="ai-cat-select" data-cand-cat="${idx}" aria-label="カテゴリ">${optionsHtml}</select>
            </div>
            <input type="text" class="ai-cand-title" data-cand-title="${idx}" value="${esc(draft.candidate.title)}" placeholder="タイトル" aria-label="タイトル" />
            ${draft.candidate.summary ? `<p class="ai-cand-summary">${esc(draft.candidate.summary)}</p>` : ''}
            ${fieldsHtml ? `<div class="ai-kv-list">${fieldsHtml}</div>` : ''}
          </div>
        </div>`;
      })
      .join('');

    const failedNotice = failedUrls.length
      ? `<p class="hint ai-warn">一部のURLはページの中身を取得できなかったため、リンクのみ下書きに入れたよ（そのまま登録・手直しできるよ）。</p>`
      : '';

    root.innerHTML = `<div class="ai-capture">
      <div class="ai-confirm-head">
        <strong>${drafts.length}件</strong>の候補が見つかったよ
      </div>
      <p class="hint">登録したいものだけ、左のチェックを入れてね。</p>
      ${failedNotice}
      <div class="ai-cand-list">${cardsHtml}</div>
      ${errorMsg ? `<p class="err" role="alert">${esc(errorMsg)}</p>` : ''}
      <button type="button" class="btn block ai-submit-btn" data-testid="ai-save-btn" ${saving || selectedCount === 0 ? 'disabled' : ''}>
        ${saving ? '登録中…' : `チェックした${selectedCount}件をまとめて登録`}
      </button>
      <button type="button" class="ai-back-link" data-testid="ai-retry-btn" ${saving ? 'disabled' : ''}>
        やり直す（入力に戻る）
      </button>
    </div>`;

    const saveBtn = root.querySelector<HTMLButtonElement>('[data-testid="ai-save-btn"]');
    const syncSaveButton = () => {
      const count = drafts.filter((d) => d.checked).length;
      if (saveBtn) {
        saveBtn.disabled = saving || count === 0;
        saveBtn.textContent = saving ? '登録中…' : `チェックした${count}件をまとめて登録`;
      }
    };

    root.querySelectorAll<HTMLInputElement>('[data-cand-toggle]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const idx = Number(cb.dataset.candToggle);
        if (!drafts[idx]) return;
        drafts[idx].checked = cb.checked;
        cb.closest('.ai-cand')?.classList.toggle('is-off', !cb.checked);
        syncSaveButton();
      });
    });

    root.querySelectorAll<HTMLSelectElement>('[data-cand-cat]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const idx = Number(sel.dataset.candCat);
        const item = drafts[idx];
        if (!item) return;
        const fromCat = catById.get(item.candidate.categoryId);
        const toCat = catById.get(sel.value);
        if (!toCat) return;
        item.candidate = remapCandidateCategory(item.candidate, fromCat, toCat);
        drawConfirm();
      });
    });

    root.querySelectorAll<HTMLInputElement>('[data-cand-title]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const idx = Number(inp.dataset.candTitle);
        const item = drafts[idx];
        if (!item) return;
        item.candidate.title = inp.value;
        const cat = catById.get(item.candidate.categoryId);
        const tf = cat ? primaryTitleField(cat) : undefined;
        if (tf) item.candidate.values[tf.id] = inp.value;
      });
    });

    root.querySelectorAll<HTMLInputElement>('[data-cand-field]').forEach((inp) => {
      const handler = () => {
        const idx = Number(inp.dataset.candField);
        const fieldId = inp.dataset.fieldId || '';
        const item = drafts[idx];
        if (!item || !fieldId) return;
        if (inp.type === 'checkbox') {
          item.candidate.values[fieldId] = inp.checked;
        } else {
          item.candidate.values[fieldId] = inp.value;
        }
      };
      inp.addEventListener('input', handler);
      inp.addEventListener('change', handler);
    });

    root.querySelector('[data-testid="ai-retry-btn"]')?.addEventListener('click', () => {
      if (saving) return;
      errorMsg = '';
      step = 'input';
      draw();
    });

    saveBtn?.addEventListener('click', async () => {
      if (saving) return;
      const selected = drafts.filter((d) => d.checked);
      if (!selected.length) return;
      saving = true;
      errorMsg = '';
      syncSaveButton();
      try {
        const now = Date.now();
        for (let i = 0; i < selected.length; i += 1) {
          const item = selected[i];
          const category = catById.get(item.candidate.categoryId) ?? publicCategories[0];
          if (!category) continue;
          const entry = buildEntryFromCandidate(item.candidate, category, now + i);
          await saveEntry(entry, i === selected.length - 1);
        }
        toast(`${selected.length}件を登録したよ`);
        navigate('/view');
      } catch (error) {
        errorMsg = error instanceof Error ? error.message : '登録に失敗したよ';
        saving = false;
        drawConfirm();
      }
    });
  };

  draw();
}
