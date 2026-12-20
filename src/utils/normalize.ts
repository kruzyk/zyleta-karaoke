const COMBINING_MARKS = /[\u0300-\u036f]/g;

// NFD does not split "ł" and "Ł", so the function maps them by hand.
export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
    .replace(/[łŁ]/g, 'l')
    .toLowerCase()
    .trim();
}
