import './styles.css';
import { createDemoBlock } from './domain/block';
import type { BodySelection, BoulderDefinition, BlockStyle, ClimberState, ForceDirection, LimbId, TechniqueId, ValidationReport } from './domain/types';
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
} from './core/physics';
import { createFreePoseState, moveFreeBody, moveFreeLimb } from './core/freePose';
import { applyTechnique } from './core/techniques';
import { BoulderScene } from './game/scene';
import { ClimbingInput } from './game/input';
import { GameAudio } from './game/audio';
import { Hud } from './game/hud';
import { RouteSetterController } from './game/routeSetter';
import { bestTime, loadBlockLocal, loadCheckpoint, saveBestTime, saveCheckpoint } from './game/storage';

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Élément HTML introuvable : ${id}`);
  return element as T;
}

const container = byId<HTMLDivElement>('scene-container');
let block: BoulderDefinition = loadBlockLocal() ?? createDemoBlock('spray');
let state = createClimberState(block);
let climbingState: ClimberState | null = null;
let climbingElapsed = 0;
let climbingCompleted = false;
const frame = createPhysicsFrame();
let selectedLimb: LimbId = 'leftHand';
let selectedPart: BodySelection = 'leftHand';
let physicsMode = false;
let readMode = false;
let routeOpen = false;
let attempt = 1;
let elapsed = 0;
let completed = false;
let validationPending = false;
let validationReport: ValidationReport | null = null;
let lastTime = performance.now();
let homeVisible = true;
let selectedHomeMode: 'free' | 'competition' = 'free';
let blockOrder: BlockStyle[] = ['comp', 'psycho', 'spray'];
let currentBlockIndex = 0;

const audio = new GameAudio();
const scene = new BoulderScene(container, block);
let input: ClimbingInput;
let routeSetter: RouteSetterController;

function selectPart(selection: BodySelection): void {
  selectedPart = selection;
  if (selection !== 'torso') selectedLimb = selection;
  input?.setSelectedPart(selection);
  scene.setSelectedPart(selection);
  hud.setDragState(false, selectedLimb, selection === 'torso');
}

const hud = new Hud({
  onLimbSelect: (limbId) => selectPart(limbId),
  onTorsoSelect: () => selectPart('torso'),
  onPhysicsMode: () => togglePhysicsMode(),
  onTechnique: (technique) => handleTechnique(technique),
  onForce: (force) => handleForce(force),
  onReadMode: () => toggleReadMode(),
  onRouteSetter: () => toggleRouteSetter(),
  onReset: () => resetGame(),
  onCheckpoint: () => {
    saveCheckpoint(state, block);
    hud.toast('Checkpoint enregistré localement.');
  },
  onRestoreCheckpoint: () => {
    const checkpoint = loadCheckpoint(block);
    if (!checkpoint) {
      hud.toast('Aucun checkpoint pour ce bloc.');
      return;
    }
    state = checkpoint;
    resetFrame();
    completed = false;
    hud.hideFall();
    hud.toast('Checkpoint restauré.');
  },
  onStyleChange: (style) => {
    block = createDemoBlock(style);
    attempt = 1;
    climbingState = null;
    resetState();
    scene.setBlock(block, true);
    scene.setPhysicsMode(physicsMode, state);
    hud.syncBlock(block);
    syncBestTime();
    routeSetter?.refresh();
    validateCurrent();
  },
  onModeChange: (mode) => {
    block.mode = mode;
    attempt = 1;
    climbingState = null;
    resetState();
    hud.syncBlock(block);
    syncBestTime();
    hud.toast(mode === 'competition' ? 'Mode compétition : chrono et essais.' : 'Mode libre : lecture et checkpoints.');
  },
  onFallReset: () => resetGame(),
});

input = new ClimbingInput(scene.renderer.domElement, scene, {
  onSelect: (selection) => selectPart(selection),
  onPlace: (limbId, holdId) => {
    const result = placeLimb(state, block, limbId, holdId);
    hud.toast(result.message);
    if (result.ok) {
      scene.refreshHoldColors();
      checkTop();
    }
  },
  onRelease: (limbId) => {
    const result = releaseLimb(state, block, limbId);
    hud.toast(result.message);
    if (result.ok) scene.refreshHoldColors();
  },
  onWallDrop: (limbId, point, technique) => {
    const result = moveLimbToPoint(state, block, limbId, point, technique);
    hud.toast(result.message);
    if (result.ok) scene.refreshHoldColors();
  },
  onBodyDrop: (point) => {
    const result = moveClimberBody(state, block, point);
    hud.toast(result.message);
    if (result.ok) checkTop();
  },
  onFreeLimbMove: (limbId, point) => moveFreeLimb(state, limbId, point),
  onFreeBodyMove: (point) => moveFreeBody(state, point),
  onInteraction: () => audio.unlock(),
  onDragState: (active, body) => hud.setDragState(active, selectedLimb, body || selectedPart === 'torso'),
});

routeSetter = new RouteSetterController({
  getBlock: () => block,
  onChange: (changedBlock) => {
    block = changedBlock;
    if (!physicsMode) rebuildSupportHull(state, block);
    scene.setBlock(block);
    scene.setInputMode(!readMode && !routeOpen, readMode, routeOpen);
  },
  onReplace: (replacement) => {
    block = replacement;
    attempt = 1;
    climbingState = null;
    resetState();
    scene.setBlock(block, true);
    scene.setPhysicsMode(physicsMode, state);
    scene.setInputMode(!readMode && !routeOpen, readMode, routeOpen);
    hud.syncBlock(block);
    syncBestTime();
    validateCurrent();
  },
  onValidate: () => validateCurrent(),
  onMessage: (message) => hud.toast(message),
  onClose: () => {
    if (routeOpen) toggleRouteSetter();
  },
});

const validationWorker = new Worker(new URL('./workers/validation.worker.ts', import.meta.url), { type: 'module' });
validationWorker.onmessage = (event: MessageEvent<ValidationReport>) => {
  validationPending = false;
  validationReport = event.data;
  hud.showValidation(event.data);
  routeSetter.showReport(event.data);
  updateInputMode();
};
validationWorker.onerror = () => {
  validationPending = false;
  validationReport = null;
  updateInputMode();
  hud.toast('Le worker de validation a rencontré une erreur.');
};

function validateCurrent(): void {
  validationPending = true;
  validationWorker.postMessage(block);
  updateInputMode();
}

function syncBestTime(): void {
  hud.setBestTime(bestTime(block.id));
}

function resetFrame(): void {
  Object.assign(frame, createPhysicsFrame());
}

function resetState(): void {
  state = physicsMode ? createFreePoseState() : createClimberState(block);
  if (!physicsMode) climbingState = null;
  resetFrame();
  elapsed = 0;
  completed = false;
  hud.hideFall();
  hud.syncBlock(block);
}

function resetGame(): void {
  attempt += 1;
  resetState();
  hud.toast(physicsMode ? 'Posture libre réinitialisée.' : 'Retour au départ.');
}

function togglePhysicsMode(): void {
  if (routeOpen) return;
  physicsMode = !physicsMode;
  readMode = false;
  if (physicsMode) {
    climbingState = state;
    climbingElapsed = elapsed;
    climbingCompleted = completed;
    state = createFreePoseState();
    completed = false;
  } else {
    const savedClimbing = climbingState && !climbingState.falling ? climbingState : null;
    state = savedClimbing ?? createClimberState(block);
    elapsed = savedClimbing ? climbingElapsed : 0;
    completed = savedClimbing ? climbingCompleted : false;
    climbingState = null;
  }
  resetFrame();
  hud.hideFall();
  input.setPhysicsMode(physicsMode);
  scene.setPhysicsMode(physicsMode, state);
  selectPart(selectedPart);
  updateInputMode();
  hud.toast(physicsMode
    ? 'Test physique : le mur est masqué, manipulez le bonhomme en l’air.'
    : 'Mode grimpe : les appuis et la physique reprennent.');
}

function checkTop(): void {
  if (physicsMode || completed || !isTopCompleted(state, block)) return;
  completed = true;
  audio.success();
  if (block.mode === 'competition') {
    saveBestTime(block.id, block.mode, elapsed);
    syncBestTime();
  }
  hud.toast(block.mode === 'competition' ? `Top validé en ${elapsed.toFixed(1)} s !` : 'Top validé — belle lecture !');
  // Passer au bloc suivant après un court délai
  setTimeout(() => {
    if (homeVisible) return;
    currentBlockIndex = (currentBlockIndex + 1) % blockOrder.length;
    const nextStyle = blockOrder[currentBlockIndex];
    block = createDemoBlock(nextStyle);
    block.mode = selectedHomeMode;
    attempt = 1;
    climbingState = null;
    resetState();
    scene.setBlock(block, true);
    scene.setPhysicsMode(physicsMode, state);
    hud.syncBlock(block);
    syncBestTime();
    routeSetter?.refresh();
    validateCurrent();
    hud.toast(`Bloc suivant : ${block.name}`);
  }, 2000);
}

function showHome(): void {
  homeVisible = true;
  byId<HTMLDivElement>('home-screen').classList.remove('hidden');
  input.setEnabled(false);
}

function hideHome(): void {
  homeVisible = false;
  byId<HTMLDivElement>('home-screen').classList.add('hidden');
  input.setEnabled(true);
}

function handleTechnique(technique: TechniqueId): void {
  if (physicsMode) return;
  audio.unlock();
  const result = applyTechnique(state, block, technique, selectedLimb);
  if (technique === 'flag' || technique === 'smear') {
    input.setTechnique(technique);
    hud.setTechniqueActive(technique);
  }
  hud.toast(result.message);
  if (result.ok) {
    scene.refreshHoldColors();
    checkTop();
  }
}

function handleForce(force: ForceDirection): void {
  if (physicsMode) return;
  audio.unlock();
  const result = applyLimbForce(state, block, selectedLimb, force);
  hud.toast(result.message);
  if (result.ok) {
    scene.refreshHoldColors();
    checkTop();
  }
}

function updateInputMode(): void {
  const playEnabled = !routeOpen && (physicsMode || (!readMode && !validationPending && validationReport?.ok === true));
  scene.setInputMode(playEnabled, readMode, routeOpen);
  input.setEnabled(playEnabled);
  hud.setPhysicsMode(physicsMode);
  hud.setReadMode(readMode);
  hud.setRouteSetterOpen(routeOpen);
  scene.setSelectedPart(selectedPart);
}

function toggleReadMode(): void {
  if (routeOpen) return;
  if (physicsMode) {
    scene.resetCamera();
    hud.toast('Caméra recentrée sur le bonhomme.');
    return;
  }
  readMode = !readMode;
  updateInputMode();
  hud.toast(readMode ? 'Mode lecture : orbite, zoom et vecteurs de traction.' : 'Mode grimpe : les gestes reprennent la main.');
}

function toggleRouteSetter(): void {
  routeOpen = !routeOpen;
  if (routeOpen) {
    readMode = false;
    routeSetter.open();
  } else {
    routeSetter.close();
    resetState();
    scene.setPhysicsMode(physicsMode, state);
    validateCurrent();
  }
  updateInputMode();
}

function animate(now: number): void {
  const delta = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;
  const playing = !readMode && !routeOpen;
  if (playing && !physicsMode) {
    if (block.mode === 'competition' && !completed && !state.falling) elapsed += delta;
    stepPhysics(state, block, delta, frame);
    if (frame.event === 'slip') {
      audio.slip();
      hud.toast('Glissade ! Ouvrez une technique pour sauver le mouvement.');
    }
    if (frame.event === 'fall') {
      audio.fall();
      scene.spawnSplash(state.com);
      hud.showFall(block.style === 'psycho');
    }
    if (block.mode === 'competition' && elapsed >= 60 && !completed && !state.falling) {
      state.falling = true;
      state.slipProgress = 1;
      audio.fall();
      hud.showFall(block.style === 'psycho');
    }
  }
  scene.update(state, frame, delta);
  scene.render();
  hud.update(frame, block, selectedPart, attempt, elapsed);
  requestAnimationFrame(animate);
}

window.addEventListener('resize', () => scene.resize());
window.addEventListener('beforeunload', () => {
  validationWorker.terminate();
  input.dispose();
  scene.dispose();
});

scene.setSelectedPart(selectedPart);
hud.syncBlock(block);
syncBestTime();
updateInputMode();
validateCurrent();

// Gestion du home screen
const homeModeCards = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-mode]'));
const homeBlockSelect = byId<HTMLSelectElement>('home-block-select');
const homeStartBtn = byId<HTMLButtonElement>('home-start');
const homeButton = byId<HTMLButtonElement>('home-button');

homeModeCards.forEach((card) => {
  card.addEventListener('click', () => {
    homeModeCards.forEach((c) => c.classList.remove('selected'));
    card.classList.add('selected');
    selectedHomeMode = card.dataset.mode as 'free' | 'competition';
  });
});

homeStartBtn.addEventListener('click', () => {
  const style = homeBlockSelect.value as BlockStyle;
  block = createDemoBlock(style);
  block.mode = selectedHomeMode;
  currentBlockIndex = blockOrder.indexOf(style);
  attempt = 1;
  climbingState = null;
  resetState();
  scene.setBlock(block, true);
  scene.setPhysicsMode(physicsMode, state);
  hud.syncBlock(block);
  syncBestTime();
  routeSetter?.refresh();
  validateCurrent();
  hideHome();
  hud.toast(`Mode ${selectedHomeMode === 'free' ? 'Libre' : 'Compétition'} — ${block.name}`);
});

homeButton.addEventListener('click', () => {
  showHome();
});

// Sélectionner le mode free par défaut au lancement
homeModeCards.find((c) => c.dataset.mode === 'free')?.classList.add('selected');

// Afficher le home screen au lancement
showHome();
requestAnimationFrame(animate);
