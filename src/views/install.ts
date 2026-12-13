import { getInstallPrompt, runInstallPrompt } from '../pwa';
import { toast } from '../toast';

function ios(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

function standalone(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches || ('standalone' in navigator && !!(navigator as Navigator & { standalone?: boolean }).standalone);
}

export function renderInstall(root: HTMLElement): void {
  const installed = standalone();
  root.innerHTML = `${installed ? '<div class="callout">もうホーム画面から開いてるよ。</div>' : ''}
    <div data-install-prompt ${getInstallPrompt() ? '' : 'hidden'}>
      <button type="button" class="btn block" data-install>インストール</button>
    </div>
    <p class="hint">アイコンはノートの絵。名前は「ぴぴのーと」。中身は見た目からはわからないよ。一度開いたあとは、電波がなくても使える。</p>
    <h2>iPhone（Safari）</h2>
    <ol class="steps">
      <li><b>1</b><span>Safariでこのページを開く</span></li>
      <li><b>2</b><span>画面下の共有ボタン（四角から上向きの矢印）をタップ</span></li>
      <li><b>3</b><span>「ホーム画面に追加」をタップ</span></li>
      <li><b>4</b><span>名前は「ぴぴのーと」のままで「追加」</span></li>
    </ol>
    <h2>Android（Chrome）</h2>
    <ol class="steps">
      <li><b>1</b><span>Chromeでこのページを開く</span></li>
      <li><b>2</b><span>右上のメニュー（点が3つ）をタップ</span></li>
      <li><b>3</b><span>「アプリをインストール」か「ホーム画面に追加」をタップ</span></li>
      <li><b>4</b><span>「インストール」を押す</span></li>
    </ol>
    ${ios() ? '<p class="hint">iPhoneでは、かならずSafariから追加してね。ほかのブラウザだとホーム画面アプリにならないことがあるよ。</p>' : ''}`;
  root.querySelector('[data-install]')?.addEventListener('click', () => {
    void runInstallPrompt().then((result) => {
      if (result === 'accepted') toast('追加したよ');
      else if (result === 'unavailable') toast('このブラウザでは、下の手順を見てね');
    });
  });
}

