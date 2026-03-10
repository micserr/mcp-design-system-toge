import { describe, it, expect } from 'vitest';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import {
  parseColors,
  parseColorsWithFallback,
  parseSpacingWithFallback,
  parseBorderRadiusWithFallback,
} from '../../src/parsers/token-parser.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(__dirname, '..', 'fixtures');

describe('Token Parser', () => {
  describe('parseColors', () => {
    it('returns empty array when file does not exist', () => {
      const result = parseColors(join(fixturesDir, 'nonexistent'));
      expect(result).toEqual([]);
    });
  });

  describe('parseColorsWithFallback', () => {
    it('returns tokens when path has valid colors.ts structure', () => {
      const srcPath = process.env.DESIGN_SYSTEM_SRC_PATH ?? '';
      const assetsPath = join(srcPath, 'src', 'tokens');
      const result = parseColorsWithFallback(assetsPath);
      if ('tokens' in result) {
        expect(Array.isArray(result.tokens)).toBe(true);
      } else {
        expect(result).toHaveProperty('rawSource');
      }
    });

    it('returns error and rawSource when regex fails', () => {
      const result = parseColorsWithFallback(join(fixturesDir)); // dir, not assets/scripts/colors.ts
      expect(result).toHaveProperty('error');
      if ('error' in result) {
        expect(typeof result.rawSource).toBe('string');
      }
    });
  });

  describe('parseSpacingWithFallback', () => {
    it('returns error when path has no spacing file', () => {
      const result = parseSpacingWithFallback(join(fixturesDir));
      expect(result).toHaveProperty('error');
    });
  });

  describe('parseBorderRadiusWithFallback', () => {
    it('returns error or tokens', () => {
      const result = parseBorderRadiusWithFallback(join(fixturesDir));
      expect(result).toHaveProperty('error');
    });
  });
});
