import { bindInstallPrompt } from './pwa';
import { render } from './render';
import { bindGuards, boot, subscribe } from './state';
import { bindSyncLifecycle } from './sync/controller';
import { applyTheme, bindThemeListener } from './theme';
import { registerSW } from 'virtual:pwa-register';
import './tokens.css';
import './fonts.css';
import './styles.css';

applyTheme();
bindThemeListener();
bindGuards();
bindSyncLifecycle();
bindInstallPrompt();
subscribe(() => render());
let pendingHashChange: string | null = null;
window.addEventListener('hashchange', (event) => {
  if (event.isTrusted && pendingHashChange === location.hash) {
    pendingHashChange = null;
    return;
  }
  pendingHashChange = event.isTrusted ? null : location.hash;
  render();
});

void boot().then(() => render());

if (import.meta.env.PROD) {
  registerSW({ immediate: true });
}
