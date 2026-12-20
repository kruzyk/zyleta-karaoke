import i18next from 'i18next';
import { describe, expect, it } from 'vitest';
import en from '../en.json';
import pl from '../pl.json';

async function createTranslator(language: 'en' | 'pl') {
  const instance = i18next.createInstance();
  await instance.init({
    lng: language,
    fallbackLng: false,
    resources: { en: { translation: en }, pl: { translation: pl } },
    interpolation: { escapeValue: false },
  });
  return instance.t.bind(instance);
}

describe('Polish plural forms', () => {
  it.each([
    [1, 'Znaleziono 1 piosenkę', '1 piosenka', 'Otwórz listę (1 piosenka)', '1 piosenka'],
    [2, 'Znaleziono 2 piosenki', '2 piosenki', 'Otwórz listę (2 piosenki)', '2 piosenki'],
    [24, 'Znaleziono 24 piosenki', '24 piosenki', 'Otwórz listę (24 piosenki)', '24 piosenki'],
    [5, 'Znaleziono 5 piosenek', '5 piosenek', 'Otwórz listę (5 piosenek)', '5 piosenek'],
    [12, 'Znaleziono 12 piosenek', '12 piosenek', 'Otwórz listę (12 piosenek)', '12 piosenek'],
    [0, 'Znaleziono 0 piosenek', '0 piosenek', 'Otwórz listę (0 piosenek)', '0 piosenek'],
  ])('uses the correct form for %i', async (count, found, all, openList, itemCount) => {
    const t = await createTranslator('pl');

    expect(t('search.resultsCount', { count })).toBe(found);
    expect(t('search.resultsCountAll', { count })).toBe(all);
    expect(t('wishlist.openList', { count })).toBe(openList);
    expect(t('wishlist.itemCount', { count })).toBe(itemCount);
  });
});

describe('English plural forms', () => {
  it.each([
    [1, '1 song found', '1 song', 'Open wishlist (1 song)', '1 song'],
    [2, '2 songs found', '2 songs', 'Open wishlist (2 songs)', '2 songs'],
    [0, '0 songs found', '0 songs', 'Open wishlist (0 songs)', '0 songs'],
  ])('uses the correct form for %i', async (count, found, all, openList, itemCount) => {
    const t = await createTranslator('en');

    expect(t('search.resultsCount', { count })).toBe(found);
    expect(t('search.resultsCountAll', { count })).toBe(all);
    expect(t('wishlist.openList', { count })).toBe(openList);
    expect(t('wishlist.itemCount', { count })).toBe(itemCount);
  });
});
