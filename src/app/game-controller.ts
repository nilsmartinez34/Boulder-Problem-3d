import { createDemoBlock, createProgressiveBlock, getAllProgressiveBlocks, getDifficultyConfig, DifficultyLevel } from '../domain/block';
import type {
  BodySelection,
  BoulderDefinition,
  BlockStyle,
  ClimberState,
  ForceDirection,
  LimbId,
  TechniqueId,
  ValidationReport,
} from '../domain/types';
import {
  applyLimbForce,
  createClimberState,
  createPhysicsFrame,
  isTopCompleted,
  moveClimberBody,
  moveLimbToPoint,
  placeLimb,
  releaseLimb,
  rebuildSupportHull,
  stepPhysics,
} from '../core/physics';
import { createFreePoseState, moveFreeBody, moveFreeLimb } from '../core/freePose';
import { applyTechnique } from '../core/techniques';
import { GameAudio } from '../game/audio';
import { Hud } from '../game/hud';
import { ClimbingInput } from '../game/input';
import { RouteSetterController } from '../game/routeSetter';
import { BoulderScene } from '../game/scene';
import { bestTime, loadBlockLocal, loadCheckpoint, saveBestTime, saveCheckpoint } from '../game/storage';
import { ValidationController } from './validation-controller';

/** Récupère un élément DOM par ID (throw si absent). */
export function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Élément HTML introuvable : ${id}`);
  return element as T;
}

/**
 * Contrôleur principal du jeu : orchestration scène, physique, input, HUD, route setter, validation.
 * Gère les modes : Grimpe (physique complète), Test Physique (libre), Lecture, Route Setter.
 * État : bloc courant, état grimpeur, essai, chrono, modes, validation.
 * Boucle d'animation via requestAnimationFrame (animate).
 *
 * Architecture post-refactor : GameController est le "god object" réduit, délègue à :
 * - ValidationController (worker validation)
 * - RouteSetterController (UI éditeur)
 * - ClimbingInput (pointer events)
 * - Hud (affichage)
 * - BoulderScene (rendu Three.js)
 * - GameAudio (Web Audio)
 *
 * @module app/game-controller
 */
export class GameController {
  private block: BoulderDefinition;
  private state: ClimberState;
  /** État sauvegardé du mode grimpe pendant le mode physique. */
  private climbingState: ClimberState | null = null;
  private climbingElapsed = 0;
  private climbingCompleted = false;
  private readonly frame = createPhysicsFrame();
  private selectedLimb: LimbId = 'leftHand';
  private selectedPart: BodySelection = 'leftHand';
  private physicsMode = false;
  private readMode = false;
  private routeOpen = false;
  private attempt = 1;
  private elapsed = 0;
  private completed = false;
  private validationPending = false;
  private validationReport: ValidationReport | null = null;
  private lastTime = performance.now();
  private homeVisible = true;
  private selectedHomeMode: 'free' | 'competition' | 'training' = 'free';
  private readonly blockOrder: BlockStyle[] = ['comp', 'psycho', 'spray'];
  private currentBlockIndex = 0;

  private readonly audio = new GameAudio();
  private readonly scene: BoulderScene;
  private readonly hud: Hud;
  private readonly input: ClimbingInput;
  private readonly routeSetter: RouteSetterController;
  private readonly validation: ValidationController;

  constructor() {
    const container = byId<HTMLDivElement>('scene-container');
    this.block = loadBlockLocal() ?? createDemoBlock('spray');
    this.state = createClimberState(this.block);
    this.scene = new BoulderScene(container, this.block);
    this.hud = new Hud({
      onLimbSelect: (limbId) => this.selectPart(limbId),
      onTorsoSelect: () => this.selectPart('torso'),
      onPhysicsMode: () => this.togglePhysicsMode(),
      onTechnique: (technique) => this.handleTechnique(technique),
      onForce: (force) => this.handleForce(force),
      onReadMode: () => this.toggleReadMode(),
      onRouteSetter: () => this.toggleRouteSetter(),
      onReset: () => this.resetGame(),
      onCheckpoint: () => {
        saveCheckpoint(this.state, this.block);
        this.hud.toast('Checkpoint enregistré localement.');
      },
      onRestoreCheckpoint: () => {
        const checkpoint = loadCheckpoint(this.block);
        if (!checkpoint) {
          this.hud.toast('Aucun checkpoint pour ce bloc.');
          return;
        }
        this.state = checkpoint;
        this.resetFrame();
        this.completed = false;
        this.hud.hideFall();
        this.hud.toast('Checkpoint restauré.');
      },
      onStyleChange: (style) => {
        this.block = createDemoBlock(style);
        this.attempt = 1;
        this.climbingState = null;
        this.resetState();
        this.scene.setBlock(this.block, true);
        this.scene.setPhysicsMode(this.physicsMode, this.state);
        this.hud.syncBlock(this.block);
        this.syncBestTime();
        this.routeSetter.refresh();
        this.validateCurrent();
      },
      onModeChange: (mode) => {
        this.block.mode = mode;
        this.attempt = 1;
        this.climbingState = null;
        this.resetState();
        this.hud.syncBlock(this.block);
        this.syncBestTime();
        this.hud.toast(mode === 'competition' ? 'Mode compétition : chrono et essais.' : 'Mode libre : lecture et checkpoints.');
      },
      onFallReset: () => this.resetGame(),
    });
    this.input = new ClimbingInput(this.scene.renderer.domElement, this.scene, {
      onSelect: (selection) => this.selectPart(selection),
      onPlace: (limbId, holdId) => {
        const result = placeLimb(this.state, this.block, limbId, holdId);
        this.hud.toast(result.message);
        if (result.ok) {
          this.scene.refreshHoldColors();
          this.checkTop();
        }
      },
      onRelease: (limbId) => {
        const result = releaseLimb(this.state, this.block, limbId);
        this.hud.toast(result.message);
        if (result.ok) this.scene.refreshHoldColors();
      },
      onWallDrop: (limbId, point, technique) => {
        const result = moveLimbToPoint(this.state, this.block, limbId, point, technique);
        this.hud.toast(result.message);
        if (result.ok) this.scene.refreshHoldColors();
      },
      onBodyDrop: (point) => {
        const result = moveClimberBody(this.state, this.block, point);
        this.hud.toast(result.message);
        if (result.ok) this.checkTop();
      },
      onFreeLimbMove: (limbId, point) => moveFreeLimb(this.state, limbId, point),
      onFreeBodyMove: (point) => moveFreeBody(this.state, point),
      onInteraction: () => this.audio.unlock(),
      onDragState: (active, body) => this.hud.setDragState(active, this.selectedLimb, body || this.selectedPart === 'torso'),
    });
    this.routeSetter = new RouteSetterController({
      getBlock: () => this.block,
      onChange: (changedBlock) => {
        this.block = changedBlock;
        if (!this.physicsMode) rebuildSupportHull(this.state, this.block);
        this.scene.setBlock(this.block);
        this.scene.setInputMode(!this.readMode && !this.routeOpen, this.readMode, this.routeOpen);
      },
      onReplace: (replacement) => {
        this.block = replacement;
        this.attempt = 1;
        this.climbingState = null;
        this.resetState();
        this.scene.setBlock(this.block, true);
        this.scene.setPhysicsMode(this.physicsMode, this.state);
        this.scene.setInputMode(!this.readMode && !this.routeOpen, this.readMode, this.routeOpen);
        this.hud.syncBlock(this.block);
        this.syncBestTime();
        this.validateCurrent();
      },
      onValidate: () => this.validateCurrent(),
      onMessage: (message) => this.hud.toast(message),
      onClose: () => {
        if (this.routeOpen) this.toggleRouteSetter();
      },
    });
    this.validation = new ValidationController({
      onPendingChange: (pending) => {
        this.validationPending = pending;
        this.updateInputMode();
      },
      onReport: (report) => {
        this.validationReport = report;
        this.hud.showValidation(report);
        this.routeSetter.showReport(report);
        this.updateInputMode();
      },
      onError: (message) => {
        this.validationReport = null;
        this.updateInputMode();
        this.hud.toast(message);
      },
    });
  }

  /** Sélectionne un membre ou le torse (met à jour input, scène, HUD). */
  selectPart(selection: BodySelection): void {
    this.selectedPart = selection;
    if (selection !== 'torso') this.selectedLimb = selection;
    this.input.setSelectedPart(selection);
    this.scene.setSelectedPart(selection);
    this.hud.setDragState(false, this.selectedLimb, selection === 'torso');
  }

  /** Applique une technique (flag/smear/dropKnee/hipRotation/match) avec le membre sélectionné. */
  private handleTechnique(technique: TechniqueId): void {
    if (this.physicsMode) return;
    this.audio.unlock();
    const result = applyTechnique(this.state, this.block, technique, this.selectedLimb);
    if (technique === 'flag' || technique === 'smear') {
      this.input.setTechnique(technique);
      this.hud.setTechniqueActive(technique);
    }
    this.hud.toast(result.message);
    if (result.ok) {
      this.scene.refreshHoldColors();
      this.checkTop();
    }
  }

  /** Applique une force (pull/push) avec le membre sélectionné. */
  private handleForce(force: ForceDirection): void {
    if (this.physicsMode) return;
    this.audio.unlock();
    const result = applyLimbForce(this.state, this.block, this.selectedLimb, force);
    this.hud.toast(result.message);
    if (result.ok) {
      this.scene.refreshHoldColors();
      this.checkTop();
    }
  }

  /** Lance la validation asynchrone du bloc courant via ValidationController. */
  private validateCurrent(): void {
    this.validation.validate(this.block);
  }

  /** Met à jour l'affichage du meilleur temps local. */
  private syncBestTime(): void {
    this.hud.setBestTime(bestTime(this.block.id));
  }

  /** Réinitialise le frame de physique (scratch object). */
  private resetFrame(): void {
    Object.assign(this.frame, createPhysicsFrame());
  }

  /** Réinitialise l'état du grimpeur selon le mode (physique ou grimpe). */
  private resetState(): void {
    this.state = this.physicsMode ? createFreePoseState() : createClimberState(this.block);
    if (!this.physicsMode) this.climbingState = null;
    this.resetFrame();
    this.elapsed = 0;
    this.completed = false;
    this.hud.hideFall();
    this.hud.syncBlock(this.block);
  }

  /** Nouveau essai : incrémente attempt, reset état, toast. */
  private resetGame(): void {
    this.attempt += 1;
    this.resetState();
    this.hud.toast(this.physicsMode ? 'Posture libre réinitialisée.' : 'Retour au départ.');
  }

  /**
   * Bascule entre mode Grimpe et Test Physique.
   * Sauvegarde/restaure l'état grimpe, reset frame, met à jour UI/scène/input.
   */
  private togglePhysicsMode(): void {
    if (this.routeOpen) return;
    this.physicsMode = !this.physicsMode;
    this.readMode = false;
    if (this.physicsMode) {
      this.climbingState = this.state;
      this.climbingElapsed = this.elapsed;
      this.climbingCompleted = this.completed;
      this.state = createFreePoseState();
      this.completed = false;
    } else {
      const savedClimbing = this.climbingState && !this.climbingState.falling ? this.climbingState : null;
      this.state = savedClimbing ?? createClimberState(this.block);
      this.elapsed = savedClimbing ? this.climbingElapsed : 0;
      this.completed = savedClimbing ? this.climbingCompleted : false;
      this.climbingState = null;
    }
    this.resetFrame();
    this.hud.hideFall();
    this.input.setPhysicsMode(this.physicsMode);
    this.scene.setPhysicsMode(this.physicsMode, this.state);
    this.selectPart(this.selectedPart);
    this.updateInputMode();
    this.hud.toast(this.physicsMode
      ? 'Test physique : le mur est masqué, manipulez le bonhomme en l’air.'
      : 'Mode grimpe : les appuis et la physique reprennent.');
  }

  /** Vérifie si le top est validé, gère succès, meilleur temps, passage au bloc suivant. */
  private checkTop(): void {
    if (this.physicsMode || this.completed || !isTopCompleted(this.state, this.block)) return;
    this.completed = true;
    this.audio.success();
    if (this.block.mode === 'competition') {
      saveBestTime(this.block.id, this.block.mode, this.elapsed);
      this.syncBestTime();
    }
    this.hud.toast(this.block.mode === 'competition' ? `Top validé en ${this.elapsed.toFixed(1)} s !` : 'Top validé — belle lecture !');
    // Passer au bloc suivant après un court délai
    setTimeout(() => {
      if (this.homeVisible) return;
      this.currentBlockIndex = (this.currentBlockIndex + 1) % this.blockOrder.length;
      const nextStyle = this.blockOrder[this.currentBlockIndex];
      this.block = createDemoBlock(nextStyle);
      this.block.mode = this.selectedHomeMode === 'training' ? 'free' : this.selectedHomeMode;
      this.attempt = 1;
      this.climbingState = null;
      this.resetState();
      this.scene.setBlock(this.block, true);
      this.scene.setPhysicsMode(this.physicsMode, this.state);
      this.hud.syncBlock(this.block);
      this.syncBestTime();
      this.routeSetter.refresh();
      this.validateCurrent();
      this.hud.toast(`Bloc suivant : ${this.block.name}`);
    }, 2000);
  }

  /** Affiche l'écran d'accueil (désactive input). */
  private showHome(): void {
    this.homeVisible = true;
    byId<HTMLDivElement>('home-screen').classList.remove('hidden');
    this.input.setEnabled(false);
  }

  /** Masque l'écran d'accueil (active input). */
  private hideHome(): void {
    this.homeVisible = false;
    byId<HTMLDivElement>('home-screen').classList.add('hidden');
    this.input.setEnabled(true);
  }

  /**
   * Met à jour les modes d'entrée (play/read/route) selon état courant.
   * playEnabled = true si : pas routeOpen ET (physicsMode OU (pas readMode ET validation OK)).
   */
  private updateInputMode(): void {
    const playEnabled = !this.routeOpen && (this.physicsMode || (!this.readMode && !this.validationPending && this.validationReport?.ok === true));
    this.scene.setInputMode(playEnabled, this.readMode, this.routeOpen);
    this.input.setEnabled(playEnabled);
    this.hud.setPhysicsMode(this.physicsMode);
    this.hud.setReadMode(this.readMode);
    this.hud.setRouteSetterOpen(this.routeOpen);
    this.scene.setSelectedPart(this.selectedPart);
  }

  /** Bascule mode Lecture (orbite + vecteurs traction) / Grimpe. En mode physique = recentre caméra. */
  private toggleReadMode(): void {
    if (this.routeOpen) return;
    if (this.physicsMode) {
      this.scene.resetCamera();
      this.hud.toast('Caméra recentrée sur le bonhomme.');
      return;
    }
    this.readMode = !this.readMode;
    this.updateInputMode();
    this.hud.toast(this.readMode ? 'Mode lecture : orbite, zoom et vecteurs de traction.' : 'Mode grimpe : les gestes reprennent la main.');
  }

  /** Ouvre/ferme Route Setter. À la fermeture : reset état + validation. */
  private toggleRouteSetter(): void {
    this.routeOpen = !this.routeOpen;
    if (this.routeOpen) {
      this.readMode = false;
      this.routeSetter.open();
    } else {
      this.routeSetter.close();
      this.resetState();
      this.scene.setPhysicsMode(this.physicsMode, this.state);
      this.validateCurrent();
    }
    this.updateInputMode();
  }

  /**
   * Boucle d'animation principale (requestAnimationFrame).
   * Delta clampé [0, 50ms]. Si playing (pas read/route) et pas physicsMode :
   * - incrémente elapsed (compétition)
   * - stepPhysics
   * - gère events slip/fall/timeout (60s compétition)
   * Met à jour scène, rend, met à jour HUD.
   */
  private animate = (now: number): void => {
    const delta = Math.min(0.05, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;
    const playing = !this.readMode && !this.routeOpen;
    if (playing && !this.physicsMode) {
      if (this.block.mode === 'competition' && !this.completed && !this.state.falling) this.elapsed += delta;
      stepPhysics(this.state, this.block, delta, this.frame);
      if (this.frame.event === 'slip') {
        this.audio.slip();
        this.hud.toast('Glissade ! Ouvrez une technique pour sauver le mouvement.');
      }
      if (this.frame.event === 'fall') {
        this.audio.fall();
        this.scene.spawnSplash(this.state.com);
        this.hud.showFall(this.block.style === 'psycho');
      }
      if (this.block.mode === 'competition' && this.elapsed >= 60 && !this.completed && !this.state.falling) {
        this.state.falling = true;
        this.state.slipProgress = 1;
        this.audio.fall();
        this.hud.showFall(this.block.style === 'psycho');
      }
    }
    this.scene.update(this.state, this.frame, delta);
    this.scene.render();
    this.hud.update(this.frame, this.block, this.selectedPart, this.attempt, this.elapsed);
    requestAnimationFrame(this.animate);
  };

  private handleResize = (): void => {
    this.scene.resize();
  };

  /** Nettoyage ressources : worker, input, scène, resize listener. */
  dispose(): void {
    this.validation.terminate();
    this.input.dispose();
    this.scene.dispose();
    window.removeEventListener('resize', this.handleResize);
  }

  /** Démarre le jeu : bind home screen, validation initiale, lance animate. */
  start(): void {
    this.scene.setSelectedPart(this.selectedPart);
    this.hud.syncBlock(this.block);
    this.syncBestTime();
    this.updateInputMode();
    this.validateCurrent();
    this.bindHomeScreen();
    this.showHome();
    this.lastTime = performance.now();
    window.addEventListener('resize', this.handleResize);
    requestAnimationFrame(this.animate);
  }

  /** Bind les événements de l'écran d'accueil (mode, difficulté, bloc, start, bouton home). */
  private bindHomeScreen(): void {
    const homeModeCards = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-mode]'));
    const homeStartBtn = byId<HTMLButtonElement>('home-start');
    const homeButton = byId<HTMLButtonElement>('home-button');
      const difficultySelect = byId<HTMLInputElement>('difficulty-select');
      const difficultyLabels = Array.from(document.querySelectorAll<HTMLSpanElement>('.diff-label'));
      const carousel = byId<HTMLDivElement>('block-carousel');
      const carouselPrev = byId<HTMLButtonElement>('carousel-prev');
      const carouselNext = byId<HTMLButtonElement>('carousel-next');
      const carouselIndicators = byId<HTMLDivElement>('carousel-indicators');
      const previewGrade = byId<HTMLElement>('preview-grade');
      const previewDesc = byId<HTMLElement>('preview-desc');

      let selectedDifficulty: DifficultyLevel = 2;
      let selectedBlockIndex = 0;
      let progressiveBlocks: BoulderDefinition[] = [];
            const allStyles: BlockStyle[] = ['comp', 'psycho', 'spray'];

      // Mode selection
    homeModeCards.forEach((card) => {
      card.addEventListener('click', () => {
        homeModeCards.forEach((c) => c.classList.remove('selected'));
        card.classList.add('selected');
          this.selectedHomeMode = card.dataset.mode as 'free' | 'competition' | 'training';
      });
    });

      // Difficulty slider
      const updateDifficultyUI = () => {
        const config = getDifficultyConfig(selectedDifficulty);
        difficultyLabels.forEach((label, i) => {
          label.classList.toggle('active', (i + 1) === selectedDifficulty);
        });
        if (previewGrade) previewGrade.textContent = config.grade;
        if (previewDesc) previewDesc.textContent = config.description;
      
              // Regenerate blocks for this difficulty - show all three styles
              progressiveBlocks = allStyles.flatMap(style => 
                getAllProgressiveBlocks(style).filter((_, i) => i + 1 === selectedDifficulty)
              );
        if (progressiveBlocks.length === 0) {
                progressiveBlocks = allStyles.map(style => createProgressiveBlock(selectedDifficulty, style));
        }
        selectedBlockIndex = 0;
        renderCarousel();
      };

      difficultySelect.addEventListener('input', () => {
        selectedDifficulty = parseInt(difficultySelect.value, 10) as DifficultyLevel;
        updateDifficultyUI();
      });

      // Carousel rendering
      const renderCarousel = () => {
        if (!carousel) return;
        carousel.innerHTML = '';
        carouselIndicators.innerHTML = '';
      
        progressiveBlocks.forEach((block, i) => {
          const config = getDifficultyConfig(selectedDifficulty);
          const card = document.createElement('div');
          card.className = `block-card ${i === selectedBlockIndex ? 'active' : ''}`;
          card.dataset.index = String(i);
                const styleLabel = block.style === 'psycho' ? 'Psicobloc' : block.style === 'spray' ? 'Spraywall' : 'Compétition';
          card.innerHTML = `
            <div class="block-card-header">
              <span class="block-card-difficulty">${config.grade}</span>
              <span class="block-card-level">Niveau ${selectedDifficulty}</span>
                    <span class="block-card-style">${styleLabel}</span>
            </div>
            <h3 class="block-card-name">${block.name}</h3>
            <div class="block-card-stats">
              <span>📏 ${block.wall.height}m</span>
              <span>📐 ${Math.round(block.wall.overhang * 100)}°</span>
              <span>🎯 ${block.holds.length} prises</span>
            </div>
            <p class="block-card-desc">${block.holds.filter(h => h.tags.includes('rest')).length} repos • ${block.volumes.length} volumes</p>
          `;
          card.addEventListener('click', () => {
            selectedBlockIndex = i;
            renderCarousel();
          });
          carousel.appendChild(card);

          // Indicator
          const indicator = document.createElement('span');
          indicator.className = `carousel-indicator ${i === selectedBlockIndex ? 'active' : ''}`;
          indicator.addEventListener('click', () => {
            selectedBlockIndex = i;
            renderCarousel();
          });
          carouselIndicators.appendChild(indicator);
        });
      };

      // Carousel navigation
      carouselPrev?.addEventListener('click', () => {
        if (progressiveBlocks.length > 0) {
          selectedBlockIndex = (selectedBlockIndex - 1 + progressiveBlocks.length) % progressiveBlocks.length;
          renderCarousel();
        }
      });
      carouselNext?.addEventListener('click', () => {
        if (progressiveBlocks.length > 0) {
          selectedBlockIndex = (selectedBlockIndex + 1) % progressiveBlocks.length;
          renderCarousel();
        }
      });

      // Start button
    homeStartBtn.addEventListener('click', () => {
        const block = progressiveBlocks[selectedBlockIndex];
        if (!block) return;
      
      const training = this.selectedHomeMode === 'training';
      this.block = block;
      // L'entraînement est le test physique : pas d'énergie, de glissade ni de chute.
      this.block.mode = this.selectedHomeMode === 'competition' ? 'competition' : 'free';
      this.physicsMode = training;
      this.readMode = false;
      this.attempt = 1;
      this.climbingState = null;
      this.resetState();
      this.input.setPhysicsMode(this.physicsMode);
      this.scene.setBlock(this.block, true);
      this.scene.setPhysicsMode(this.physicsMode, this.state);
      this.hud.syncBlock(this.block);
      this.syncBestTime();
      this.routeSetter.refresh();
      this.validateCurrent();
      this.hideHome();
      this.updateInputMode();
      const label = training ? 'Entraînement' : this.block.mode === 'competition' ? 'Compétition' : 'Libre';
      this.hud.toast(`Mode ${label} — ${this.block.name}`);
    });

    homeButton.addEventListener('click', () => {
      this.showHome();
    });

      // Initialize
      updateDifficultyUI();
    
      // Default mode selection
    homeModeCards.find((c) => c.dataset.mode === 'free')?.classList.add('selected');
  }
}