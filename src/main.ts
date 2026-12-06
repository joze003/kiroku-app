import { bindInstallPrompt } from './pwa';
import { render } from './render';
import { bindGuards, boot, subscribe } from './state';
import { registerSW } from 'virtual:pwa-register';
import './styles.css';

bindGuards();
bindInstallPrompt();
subscribe(() => render());
window.addEventListener('hashchange', () => render());

void boot().then(() => render());

if (import.meta.env.PROD) {
  registerSW({ immediate: true });
}
