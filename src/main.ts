import { bindAppUpdate } from './app-update';
import { bindInstallPrompt } from './pwa';
import { render } from './render';
import { confirmLeave, consumeRevertingHash, formIsDirty, revertHash } from './router';
import { bindGuards, boot, resumeDayOneMark, subscribe } from './state';
import { bindSyncLifecycle } from './sync/controller';
import { applyDisplay, subscribeDisplay } from './display';
import { applyTheme } from './theme';
import './tokens.css';
import './fonts.css';
import './styles.css';
import './eva.css';

applyTheme();
applyDisplay();
bindGuards();
bindSyncLifecycle();
bindInstallPrompt();
subscribe(() => render());
subscribeDisplay(() => render());
let pendingHashChange: string | null = null;
window.addEventListener('hashchange', (event) => {
  if (consumeRevertingHash()) return;
  if (event.isTrusted && pendingHashChange === location.hash) {
    pendingHashChange = null;
    return;
  }
  pendingHashChange = event.isTrusted ? null : location.hash;
  if (!formIsDirty()) {
    render();
    return;
  }
  const previous = previousHash(event.oldURL);
  void confirmLeave().then((ok) => {
    if (!ok) {
      revertHash(previous);
      return;
    }
    render();
  });
});

void boot().then(() => render());
bindAppUpdate();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void resumeDayOneMark();
});
window.addEventListener('pageshow', () => {
  void resumeDayOneMark();
});

function previousHash(url: string): string {
  try {
    return new URL(url).hash || '#/';
  } catch {
    return '#/';
  }
}
