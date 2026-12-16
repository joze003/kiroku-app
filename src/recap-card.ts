import { recapFileName, type Recap, type RecapSpan } from './recap';

const WIDTH = 1080;
const HEIGHT = 1440;

interface Ink {
  paper: string;
  ink: string;
  ink2: string;
  ink3: string;
  rule: string;
  shu: string;
}

export async function shareRecapImage(recap: Recap, span: RecapSpan): Promise<'shared' | 'saved' | 'cancelled' | 'failed'> {
  if (typeof document === 'undefined') return 'failed';
  try {
    await document.fonts?.ready;
  } catch {
    /* draw with whatever face is already available */
  }
  const canvas = document.createElement('canvas');
  drawRecapCard(canvas, recap, readInk());
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((value) => resolve(value), 'image/png'));
  if (!blob) return 'failed';
  const file = new File([blob], recapFileName(span), { type: 'image/png' });
  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
  if (typeof nav.share === 'function' && typeof nav.canShare === 'function' && nav.canShare({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: `${recap.title}のふりかえり` });
      return 'shared';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
    }
  }
  downloadBlob(blob, file.name);
  return 'saved';
}

export function drawRecapCard(canvas: HTMLCanvasElement, recap: Recap, ink: Ink = readInk()): void {
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const mincho = '"Shippori Mincho B1", "Hiragino Mincho ProN", "Yu Mincho", serif';
  const gothic = '"Zen Kaku Gothic New", "Hiragino Sans", "Yu Gothic", sans-serif';
  ctx.fillStyle = ink.paper;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = ink.shu;
  ctx.fillRect(0, 0, WIDTH, 14);

  let y = 108;
  ctx.fillStyle = ink.ink2;
  ctx.font = `500 28px ${gothic}`;
  ctx.textAlign = 'left';
  ctx.fillText('ぴぴのーと', 88, y);

  y += 92;
  ctx.fillStyle = ink.ink;
  ctx.font = `800 78px ${mincho}`;
  ctx.fillText(recap.title, 84, y);
  y += 58;
  ctx.fillStyle = ink.ink2;
  ctx.font = `500 32px ${gothic}`;
  ctx.fillText('のふりかえり', 88, y);

  y += 150;
  ctx.fillStyle = ink.ink;
  ctx.font = `800 168px ${mincho}`;
  const total = String(recap.total);
  ctx.fillText(total, 84, y);
  const totalWidth = ctx.measureText(total).width;
  ctx.font = `500 36px ${gothic}`;
  ctx.fillStyle = ink.ink2;
  ctx.fillText('件', 84 + totalWidth + 16, y - 8);

  y += 48;
  ctx.font = `500 30px ${gothic}`;
  ctx.fillStyle = ink.shu;
  ctx.fillText(recap.compareText, 88, y);

  y += 48;
  rule(ctx, y, ink.rule);
  y += 56;

  const rows = recap.categories.slice(0, 6);
  if (!rows.length) {
    ctx.fillStyle = ink.ink3;
    ctx.font = `500 32px ${gothic}`;
    ctx.fillText('この期間の記録はまだないよ', 88, y);
    y += 24;
  }
  for (const row of rows) {
    ctx.fillStyle = row.color || ink.shu;
    ctx.fillRect(88, y - 28, 8, 36);
    ctx.fillStyle = ink.ink;
    ctx.font = `700 36px ${mincho}`;
    ctx.fillText(row.stamp, 116, y);
    ctx.font = `500 34px ${gothic}`;
    ctx.fillText(clip(ctx, row.name, 620), 176, y);
    ctx.font = `700 36px ${mincho}`;
    ctx.textAlign = 'right';
    ctx.fillText(String(row.count), WIDTH - 88, y);
    ctx.textAlign = 'left';
    y += 64;
  }
  if (recap.categories.length > rows.length) {
    ctx.fillStyle = ink.ink3;
    ctx.font = `500 28px ${gothic}`;
    ctx.fillText(`ほか ${recap.categories.length - rows.length}`, 88, y);
    y += 20;
  }

  y += 16;
  rule(ctx, y, ink.rule);
  y += 56;
  const facts: string[] = [];
  if (recap.busiestDay) facts.push(`いちばん多い日　${recap.busiestDay.label}　${recap.busiestDay.count}件`);
  facts.push(`書いた日　${recap.activeDays}日`);
  if (recap.longestStreak >= 2) facts.push(`連続　${recap.longestStreak}日`);
  if (recap.topCategory) facts.push(`いちばん多いカテゴリ　${recap.topCategory.name}`);
  if (recap.rating) facts.push(`評価の平均　${formatAverage(recap.rating.average)}`);
  ctx.fillStyle = ink.ink;
  ctx.font = `500 30px ${gothic}`;
  for (const fact of facts) {
    ctx.fillText(clip(ctx, fact, WIDTH - 176), 88, y);
    y += 52;
  }
  for (const highlight of recap.highlights) {
    ctx.fillStyle = ink.ink2;
    ctx.font = `500 26px ${gothic}`;
    ctx.fillText(clip(ctx, highlight.label, 460), 88, y);
    ctx.fillStyle = ink.ink;
    ctx.font = `700 30px ${mincho}`;
    ctx.textAlign = 'right';
    ctx.fillText(clip(ctx, highlight.value, 420), WIDTH - 88, y);
    ctx.textAlign = 'left';
    y += 50;
  }

  const foot = HEIGHT - 78;
  ctx.fillStyle = ink.ink3;
  ctx.font = `500 26px ${gothic}`;
  if (recap.secretsOmitted) ctx.fillText('シークレットは入れてない', 88, foot);
  ctx.textAlign = 'right';
  ctx.fillText('ぴぴのーと', WIDTH - 88, foot);
  ctx.textAlign = 'left';
}

function formatAverage(average: number): string {
  return Number.isInteger(average) ? String(average) : average.toFixed(1);
}

function rule(ctx: CanvasRenderingContext2D, y: number, color: string): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(88, y);
  ctx.lineTo(WIDTH - 88, y);
  ctx.stroke();
}

function clip(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let next = text;
  while (next.length > 1 && ctx.measureText(`${next}…`).width > max) next = next.slice(0, -1);
  return `${next}…`;
}

function readInk(): Ink {
  const pick = (name: string, fallback: string) => {
    if (typeof document === 'undefined') return fallback;
    const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return value || fallback;
  };
  return {
    paper: pick('--paper', '#f3efe6'),
    ink: pick('--ink', '#24211c'),
    ink2: pick('--ink-2', '#6a6255'),
    ink3: pick('--ink-3', '#9a9081'),
    rule: pick('--rule', '#dcd3c2'),
    shu: pick('--shu', '#b5432e'),
  };
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
