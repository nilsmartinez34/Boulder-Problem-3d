import './styles.css';
import { GameController } from './app/game-controller';

/**
 * Point d'entrée principal de l'application.
 * Instancie GameController (orchestrateur), lance la boucle d'animation,
 * et nettoie à la fermeture de la page.
 */
const controller = new GameController();
controller.start();

window.addEventListener('beforeunload', () => {
  controller.dispose();
});
