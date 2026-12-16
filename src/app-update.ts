import { confirmLeave } from './router';
import { toast } from './toast';
import { registerSW } from 'virtual:pwa-register';

/** Ask before reloading, so a waiting service worker does not wipe an open form. */
export function bindAppUpdate(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  let prompted = false;
  const update = registerSW({
    immediate: true,
    onNeedRefresh() {
      if (prompted) return;
      prompted = true;
      const ask = () => {
        toast(
          '更新があります',
          {
            label: '読み込む',
            run: () => {
              void confirmLeave().then((ok) => {
                if (!ok) {
                  prompted = false;
                  ask();
                  return;
                }
                void update(true);
              });
            },
          },
          0,
        );
      };
      ask();
    },
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      const check = () => {
        void registration.update().catch(() => undefined);
      };
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check();
      });
      window.setInterval(check, 60 * 60 * 1000);
    },
  });
}
