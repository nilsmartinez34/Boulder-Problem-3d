/**
 * Installation (service worker) et plein écran.
 *
 * Les navigateurs n'autorisent le plein écran qu'après un geste : on le demande au
 * premier toucher, puis de nouveau si l'utilisateur en est sorti. L'application
 * installée s'ouvre directement en plein écran grâce au manifeste. L'iPhone ne
 * propose pas cette API : seul le mode « Sur l'écran d'accueil » s'en approche.
 *
 * @module app/pwa
 */
export function setupPwa(baseUrl: string, production: boolean): void {
  if (production && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register(`${baseUrl}sw.js`).catch((error: unknown) => {
        console.warn('Mode hors ligne indisponible :', error);
      });
    });
  }

  // Écrans tactiles seulement : sur ordinateur, le plein écran forcé gênerait.
  if (!window.matchMedia('(pointer: coarse)').matches) return;
  window.addEventListener('click', () => {
    const root = document.documentElement;
    if (document.fullscreenElement || !root.requestFullscreen) return;
    root.requestFullscreen({ navigationUI: 'hide' }).catch(() => {
      // Refusé par le navigateur : le jeu reste utilisable en fenêtre.
    });
  }, { capture: true });
}
