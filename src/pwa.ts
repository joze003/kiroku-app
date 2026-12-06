interface BeforeInstallPrompt extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: BeforeInstallPrompt | null = null;

export function bindInstallPrompt(): void {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferred = event as BeforeInstallPrompt;
    document.querySelector('[data-install-prompt]')?.removeAttribute('hidden');
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
  });
}

export function getInstallPrompt(): BeforeInstallPrompt | null {
  return deferred;
}

export async function runInstallPrompt(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferred) return 'unavailable';
  await deferred.prompt();
  const choice = await deferred.userChoice;
  deferred = null;
  return choice.outcome;
}
