/// <reference lib="webworker" />

import { validateBlock } from '../core/validator';
import type { BoulderDefinition } from '../domain/types';

const worker = self as unknown as DedicatedWorkerGlobalScope;

worker.onmessage = (event: MessageEvent<BoulderDefinition>): void => {
  worker.postMessage(validateBlock(event.data));
};
