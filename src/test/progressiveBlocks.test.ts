import { describe, expect, it } from 'vitest';
import { 
  createProgressiveBlock, 
  getAllProgressiveBlocks, 
  getDifficultyConfig, 
  getAllDifficultyLevels,
  DifficultyLevel 
} from '../domain/block';
import type { BoulderDefinition } from '../domain/types';

describe('Progressive Blocks', () => {
  describe('getAllDifficultyLevels', () => {
    it('returns 5 difficulty levels', () => {
      const levels = getAllDifficultyLevels();
      expect(levels.length).toBe(5);
    });

    it('has correct grades for each level', () => {
      const levels = getAllDifficultyLevels();
      expect(levels[0].grade).toBe('4C');
      expect(levels[1].grade).toBe('5A');
      expect(levels[2].grade).toBe('5C');
      expect(levels[3].grade).toBe('6B');
      expect(levels[4].grade).toBe('7A');
    });

    it('has increasing difficulty', () => {
      const levels = getAllDifficultyLevels();
      for (let i = 1; i < levels.length; i++) {
        expect(levels[i].wallHeight).toBeGreaterThan(levels[i-1].wallHeight);
        expect(levels[i].overhang).toBeGreaterThan(levels[i-1].overhang);
        expect(levels[i].holdCount).toBeGreaterThan(levels[i-1].holdCount);
      }
    });
  });

  describe('getDifficultyConfig', () => {
    it('returns correct config for each level', () => {
      const l1 = getDifficultyConfig(1);
      expect(l1.name).toBe('Initiation');
      expect(l1.grade).toBe('4C');
      expect(l1.holdTypes).toContain('bac');
      expect(l1.holdTypes).not.toContain('bidoigt');

      const l5 = getDifficultyConfig(5);
      expect(l5.name).toBe('Expert');
      expect(l5.grade).toBe('7A');
      expect(l5.holdTypes).toContain('bidoigt');
      expect(l5.holdTypes).not.toContain('bac');
    });
  });

  describe('createProgressiveBlock', () => {
    it('creates valid block for each level', () => {
      for (const level of [1, 2, 3, 4, 5] as DifficultyLevel[]) {
        const block = createProgressiveBlock(level);
        expect(block).toBeDefined();
        expect(block.id).toContain(`lvl${level}`);
        expect(block.name).toContain(getDifficultyConfig(level).grade);
        expect(block.holds.length).toBe(getDifficultyConfig(level).holdCount);
        expect(block.wall.height).toBe(getDifficultyConfig(level).wallHeight);
        expect(block.wall.overhang).toBe(getDifficultyConfig(level).overhang);
      }
    });

    it('has correct start holds (4)', () => {
      const block = createProgressiveBlock(3);
      const startHolds = block.holds.filter(h => h.tags.includes('start'));
      expect(startHolds.length).toBe(4);
    });

    it('has correct top holds (2)', () => {
      const block = createProgressiveBlock(3);
      const topHolds = block.holds.filter(h => h.tags.includes('top'));
      expect(topHolds.length).toBe(2);
    });

    it('includes volumes for higher levels', () => {
      const block1 = createProgressiveBlock(1);
      expect(block1.volumes.length).toBe(0);

      const block3 = createProgressiveBlock(3);
      expect(block3.volumes.length).toBeGreaterThan(0);

      const block5 = createProgressiveBlock(5);
      expect(block5.volumes.length).toBeGreaterThanOrEqual(2);
    });

    it('uses deterministic seed', () => {
      const blockA = createProgressiveBlock(3, 'comp', 12345);
      const blockB = createProgressiveBlock(3, 'comp', 12345);
      expect(blockA.holds.length).toBe(blockB.holds.length);
      expect(blockA.holds[4].position.x).toBeCloseTo(blockB.holds[4].position.x, 5);
    });

    it('produces different blocks with different seeds', () => {
      const blockA = createProgressiveBlock(3, 'comp', 11111);
      const blockB = createProgressiveBlock(3, 'comp', 22222);
      // Au moins une prise différente
      let different = false;
      for (let i = 0; i < blockA.holds.length; i++) {
        if (blockA.holds[i].position.x !== blockB.holds[i].position.x ||
            blockA.holds[i].position.y !== blockB.holds[i].position.y) {
          different = true;
          break;
        }
      }
      expect(different).toBe(true);
    });

    it('supports different styles', () => {
      const comp = createProgressiveBlock(3, 'comp');
      const psycho = createProgressiveBlock(3, 'psycho');
      const spray = createProgressiveBlock(3, 'spray');
      
      expect(comp.style).toBe('comp');
      expect(psycho.style).toBe('psycho');
      expect(spray.style).toBe('spray');
    });
  });

  describe('getAllProgressiveBlocks', () => {
    it('returns 5 blocks', () => {
      const blocks = getAllProgressiveBlocks('comp');
      expect(blocks.length).toBe(5);
    });

    it('blocks have increasing difficulty', () => {
      const blocks = getAllProgressiveBlocks('comp');
      for (let i = 1; i < blocks.length; i++) {
        expect(blocks[i].wall.height).toBeGreaterThan(blocks[i-1].wall.height);
        expect(blocks[i].wall.overhang).toBeGreaterThan(blocks[i-1].wall.overhang);
        expect(blocks[i].holds.length).toBeGreaterThan(blocks[i-1].holds.length);
      }
    });

    it('each block has unique id', () => {
      const blocks = getAllProgressiveBlocks('comp');
      const ids = blocks.map(b => b.id);
      const uniqueIds = new Set(ids);
      expect(uniqueIds.size).toBe(ids.length);
    });
  });

  describe('Block validation', () => {
    it('all generated blocks have valid structure', () => {
      for (const level of [1, 2, 3, 4, 5] as DifficultyLevel[]) {
        const block = createProgressiveBlock(level);
        
        // Structure de base
        expect(block.schemaVersion).toBe(1);
        expect(typeof block.id).toBe('string');
        expect(typeof block.name).toBe('string');
        expect(['comp', 'psycho', 'spray']).toContain(block.style);
        expect(['free', 'competition']).toContain(block.mode);
        
        // Wall
        expect(block.wall.width).toBeGreaterThan(0);
        expect(block.wall.height).toBeGreaterThan(0);
        expect(block.wall.overhang).toBeGreaterThanOrEqual(0);
        expect(block.wall.frictionCoeff).toBeGreaterThan(0);
        
        // Holds
        expect(block.holds.length).toBeGreaterThan(0);
        for (const hold of block.holds) {
          expect(hold.id).toBeTruthy();
          expect(typeof hold.position.x).toBe('number');
          expect(typeof hold.position.y).toBe('number');
          expect(typeof hold.position.z).toBe('number');
          expect(hold.gripQuality).toBeGreaterThanOrEqual(0);
          expect(hold.gripQuality).toBeLessThanOrEqual(1);
          expect(hold.restFactor).toBeGreaterThanOrEqual(0);
          expect(hold.restFactor).toBeLessThanOrEqual(1);
        }
        
        // Start
        expect(block.start.hands.length).toBe(2);
        expect(block.start.feet.length).toBe(2);
        
        // Top
        expect(block.top.hands.length).toBe(2);
      }
    });
  });
});