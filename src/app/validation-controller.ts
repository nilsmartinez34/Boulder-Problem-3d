import type { BoulderDefinition, ValidationReport } from '../domain/types';

/**
 * Callbacks pour ValidationController (implémentés par GameController).
 */
export interface ValidationCallbacks {
  /** Appelé quand un rapport de validation valide a été reçu. */
  onReport: (report: ValidationReport) => void;
  /** Appelé quand l'état "validation en cours" change. */
  onPendingChange: (pending: boolean) => void;
  /** Appelé si le worker rencontre une erreur. */
  onError: (message: string) => void;
}

/**
 * Encapsule le Web Worker de validation d'un bloc (src/workers/validation.worker.ts).
 * L'envoi du bloc et la réception du rapport sont hors du thread principal.
 * Gère l'état pending, le rapport courant, et la terminaison propre.
 *
 * @module app/validation-controller
 */
export class ValidationController {
  private readonly worker: Worker;
  private pending = false;
  private report: ValidationReport | null = null;

  /**
   * @param callbacks Implémentation par GameController
   */
  constructor(private readonly callbacks: ValidationCallbacks) {
    // Worker ES module via import.meta.url (Vite gère le bundling)
    this.worker = new Worker(new URL('../workers/validation.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (event: MessageEvent<ValidationReport>) => {
      this.pending = false;
      this.report = event.data;
      this.callbacks.onPendingChange(false);
      this.callbacks.onReport(event.data);
    };
    this.worker.onerror = () => {
      this.pending = false;
      this.report = null;
      this.callbacks.onPendingChange(false);
      this.callbacks.onError('Le worker de validation a rencontré une erreur.');
    };
  }

  /**
   * Envoie le bloc au worker pour validation asynchrone.
   * Met pending=true, notifie via onPendingChange.
   * @param block Bloc à valider
   */
  validate(block: BoulderDefinition): void {
    this.pending = true;
    this.callbacks.onPendingChange(true);
    this.worker.postMessage(block);
  }

  /** Retourne true si une validation est en cours. */
  isPending(): boolean {
    return this.pending;
  }

  /** Retourne le dernier rapport reçu (ou null). */
  getReport(): ValidationReport | null {
    return this.report;
  }

  /** Termine le worker (cleanup à la destruction du GameController). */
  terminate(): void {
    this.worker.terminate();
  }
}
