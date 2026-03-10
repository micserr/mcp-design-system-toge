import { describe, it, expect } from 'vitest';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { parseComposable, parseComposableWithFallback } from '../../src/parsers/composable-parser.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(__dirname, '..', 'fixtures');

describe('Composable Parser', () => {
  it('parses single-line function signature', () => {
    const path = join(fixturesDir, 'composable-single.ts');
    const result = parseComposable(path);
    expect(result.name).toBe('useTable');
    expect(result.fileName).toBe('composable-single.ts');
    expect(result.signature).toContain('props');
    expect(result.signature).toContain('emit');
    expect(result.returnedMembers).toEqual(expect.arrayContaining(['data', 'headers', 'loading']));
  });

  it('parses multi-line function signature', () => {
    const path = join(fixturesDir, 'composable-multiline.ts');
    const result = parseComposable(path);
    expect(result.name).toBe('useTable');
    expect(result.returnedMembers).toEqual(expect.arrayContaining(['data', 'headers']));
  });

  it('parses arrow function composable', () => {
    const path = join(fixturesDir, 'composable-arrow.ts');
    const result = parseComposable(path);
    expect(result.name).toBe('useFilter');
    expect(result.returnedMembers).toContain('active');
  });

  it('parseComposableWithFallback returns composable on success', () => {
    const path = join(fixturesDir, 'composable-single.ts');
    const result = parseComposableWithFallback(path);
    expect(result).toHaveProperty('composable');
    if ('composable' in result) {
      expect(result.composable.name).toBe('useTable');
    }
  });

  it('parseComposableWithFallback returns error when file has no use* export', () => {
    const path = join(fixturesDir, 'colors-snippet.ts');
    const result = parseComposableWithFallback(path);
    expect(result).toHaveProperty('error');
    if ('error' in result) {
      expect(result.filesFound).toEqual(['colors-snippet.ts']);
      expect(result.rawSource.length).toBeGreaterThan(0);
    }
  });

  it('parseComposableWithFallback returns error for missing file', () => {
    const result = parseComposableWithFallback(join(fixturesDir, 'nonexistent.ts'));
    expect(result).toHaveProperty('error');
    if ('error' in result) {
      expect(result.filesFound).toEqual(['nonexistent.ts']);
      expect(result.rawSource).toBe('');
    }
  });
});
