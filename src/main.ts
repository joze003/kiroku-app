import { bindInstallPrompt } from './pwa';
import { render } from './render';
import { bindGuards, boot, subscribe } from './state';
import { bindSyncLifecycle } from './sync/controller';
import { registerSW } from 'virtual:pwa-register';
import './styles.css';

bindGuards();
bindSyncLifecycle();
bindInstallPrompt();
subscribe(() => render());
window.addEventListener('hashchange', () => render());

void boot().then(() => render());

if (import.meta.env.PROD) {
  registerSW({ immediate: true });
}
