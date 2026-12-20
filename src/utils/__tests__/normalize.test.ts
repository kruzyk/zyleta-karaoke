import { describe, it, expect } from 'vitest';
import { normalizeText } from '../normalize';

describe('normalizeText', () => {
  it('folds the Polish letters ł and Ł to l', () => {
    expect(normalizeText('Żółty')).toBe('zolty');
    expect(normalizeText('Łódź')).toBe('lodz');
    expect(normalizeText('Czesław')).toBe('czeslaw');
  });

  it('removes diacritics from all Polish letters', () => {
    expect(normalizeText('ĄĆĘŁŃÓŚŹŻ')).toBe('acelnoszz');
    expect(normalizeText('ąćęłńóśźż')).toBe('acelnoszz');
  });

  it('removes combining marks from decomposed input', () => {
    expect(normalizeText('Cafe\u0301')).toBe('cafe');
    expect(normalizeText('z\u0307o\u0301\u0142ty')).toBe('zolty');
  });

  it('converts to lowercase and trims whitespace', () => {
    expect(normalizeText('  ABBA  ')).toBe('abba');
  });

  it('keeps punctuation and digits', () => {
    expect(normalizeText('AC/DC 2+1')).toBe('ac/dc 2+1');
  });

  it('returns an empty string for an empty input', () => {
    expect(normalizeText('')).toBe('');
  });
});
