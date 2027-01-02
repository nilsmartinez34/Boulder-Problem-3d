import './styles.css';
import { GameController } from './app/game-controller';
import { setupPwa } from './app/pwa';

/**
 * Point d'entrée principal de l'application.
 * Instancie GameController (orchestrateur), lance la boucle d'animation,
 * et nettoie à la fermeture de la page.
 */
const controller = new GameController();
controller.start();
setupPwa(import.meta.env.BASE_URL, import.meta.env.PROD);

window.addEventListener('beforeunload', () => {
  controller.dispose();
});
