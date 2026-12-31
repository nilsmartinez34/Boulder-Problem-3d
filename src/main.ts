import './styles.css';
import { createDemoBlock } from './domain/block';
import type { BoulderDefinition, ForceDirection, LimbId, TechniqueId, ValidationReport } from './domain/types';
import {
  applyLimbForce,
  createClimberState,
  createPhysicsFrame,
  isTopCompleted,
  moveClimberBody,
  moveLimbToPoint,
  placeLimb,
  rebuildSupportHull,
  stepPhysics,
} from './core/physics';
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
const frame = createPhysicsFrame();
let selectedLimb: LimbId = 'leftHand';
let readMode = false;
let routeOpen = false;
let attempt = 1;
let elapsed = 0;
let completed = false;
let validationPending = false;
let validationReport: ValidationReport | null = null;
let lastTime = performance.now();

const audio = new GameAudio();
const scene = new BoulderScene(container, block);
let input: ClimbingInput;
let routeSetter: RouteSetterController;

const hud = new Hud({
  onLimbSelect: (limbId) => {
    selectedLimb = limbId;
    input?.setSelectedLimb(limbId);
    hud.setDragState(false, limbId);
  },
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
    resetState();
    scene.setBlock(block, true);
    hud.syncBlock(block);
    syncBestTime();
    routeSetter?.refresh();
    validateCurrent();
  },
  onModeChange: (mode) => {
    block.mode = mode;
    attempt = 1;
    resetState();
    hud.syncBlock(block);
    syncBestTime();
    hud.toast(mode === 'competition' ? 'Mode compétition : chrono et essais.' : 'Mode libre : lecture et checkpoints.');
  },
  onFallReset: () => resetGame(),
});

input = new ClimbingInput(scene.renderer.domElement, scene, {
  onSelect: (limbId) => {
    selectedLimb = limbId;
    hud.setDragState(false, limbId);
  },
  onPlace: (limbId, holdId) => {
    const result = placeLimb(state, block, limbId, holdId);
    hud.toast(result.message);
    if (result.ok) {
      scene.refreshHoldColors();
      checkTop();
    }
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
  onInteraction: () => audio.unlock(),
  onDragState: (active, body) => hud.setDragState(active, selectedLimb, body),
});

routeSetter = new RouteSetterController({
  getBlock: () => block,
  onChange: (changedBlock) => {
    block = changedBlock;
    rebuildSupportHull(state, block);
    scene.setBlock(block);
    scene.setInputMode(!readMode && !routeOpen, readMode, routeOpen);
  },
  onReplace: (replacement) => {
    block = replacement;
    attempt = 1;
    resetState();
    scene.setBlock(block, true);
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
  state = createClimberState(block);
  resetFrame();
  elapsed = 0;
  completed = false;
  hud.hideFall();
  hud.syncBlock(block);
}

function resetGame(): void {
  attempt += 1;
  resetState();
  hud.toast('Retour au départ.');
}

function checkTop(): void {
  if (completed || !isTopCompleted(state, block)) return;
  completed = true;
  audio.success();
  if (block.mode === 'competition') {
    saveBestTime(block.id, block.mode, elapsed);
    syncBestTime();
  }
  hud.toast(block.mode === 'competition' ? `Top validé en ${elapsed.toFixed(1)} s !` : 'Top validé — belle lecture !');
}

function handleTechnique(technique: TechniqueId): void {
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
  audio.unlock();
  const result = applyLimbForce(state, block, selectedLimb, force);
  hud.toast(result.message);
  if (result.ok) {
    scene.refreshHoldColors();
    checkTop();
  }
}

function updateInputMode(): void {
  const playEnabled = !readMode && !routeOpen && !validationPending && validationReport?.ok === true;
  scene.setInputMode(playEnabled, readMode, routeOpen);
  input.setEnabled(playEnabled);
  hud.setReadMode(readMode);
  hud.setRouteSetterOpen(routeOpen);
}

function toggleReadMode(): void {
  if (routeOpen) return;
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
    validateCurrent();
  }
  updateInputMode();
}

function animate(now: number): void {
  const delta = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;
  const playing = !readMode && !routeOpen;
  if (playing) {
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
  hud.update(frame, block, selectedLimb, attempt, elapsed);
  requestAnimationFrame(animate);
}

window.addEventListener('resize', () => scene.resize());
window.addEventListener('beforeunload', () => {
  validationWorker.terminate();
  input.dispose();
  scene.dispose();
});

hud.syncBlock(block);
syncBestTime();
updateInputMode();
validateCurrent();
requestAnimationFrame(animate);
