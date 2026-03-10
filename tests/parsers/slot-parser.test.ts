import { describe, it, expect } from 'vitest';
import { parseSlots } from '../../src/parsers/slot-parser.js';

describe('Slot Parser', () => {
  it('parses default slot', () => {
    const template = '<div><slot /></div>';
    const slots = parseSlots(template);
    expect(slots).toHaveLength(1);
    expect(slots[0].name).toBe('default');
    expect(slots[0].props).toEqual({});
  });

  it('parses named slots', () => {
    const template = `
      <slot name="header" />
      <slot name="footer" />
    `;
    const slots = parseSlots(template);
    expect(slots).toHaveLength(2);
    expect(slots.map(s => s.name)).toEqual(expect.arrayContaining(['header', 'footer']));
  });

  it('parses scoped slot props', () => {
    const template = '<slot name="row" :item="row" :index="i" />';
    const slots = parseSlots(template);
    expect(slots).toHaveLength(1);
    expect(slots[0].name).toBe('row');
    expect(slots[0].props).toMatchObject({ item: 'string', index: 'string' });
  });

  it('returns empty array for empty template', () => {
    expect(parseSlots('')).toEqual([]);
    expect(parseSlots('   ')).toEqual([]);
  });

  it('deduplicates same slot name', () => {
    const template = '<slot name="header" /><slot name="header" />';
    const slots = parseSlots(template);
    expect(slots).toHaveLength(1);
    expect(slots[0].name).toBe('header');
  });
});
