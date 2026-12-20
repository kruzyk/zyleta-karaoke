import { describe, expect, it } from 'vitest';
import { parseFilenames } from '../filename-parser';

function parseOne(filename: string) {
  const [parsed] = parseFilenames([filename]);
  return { artist: parsed.artist, title: parsed.title };
}

describe('filename parser apostrophes', () => {
  it.each([
    ["Sinéad O'Connor - Nothing Compares 2 U.kfn", "Sinéad O'Connor", 'Nothing Compares 2 U'],
    ["Guns N' Roses - November Rain.kfn", "Guns N' Roses", 'November Rain'],
    ["5'nizza - Soldat.kfn", "5'nizza", 'Soldat'],
    ['Sinéad O\u2019Connor - Mandinka.kfn', 'Sinéad O\u2019Connor', 'Mandinka'],
  ])('keeps internal apostrophes in %s', (filename, artist, title) => {
    expect(parseOne(filename)).toEqual({ artist, title });
  });

  it.each([
    ['"Weird Al" Yankovic - Eat It.kfn', 'Weird Al Yankovic'],
    ["'Weird Al' Yankovic - Eat It.kfn", 'Weird Al Yankovic'],
    ['\u201CWeird Al\u201D Yankovic - Eat It.kfn', 'Weird Al Yankovic'],
    ["'Heroes' - Bowie.kfn", 'Heroes'],
    ['"Kazik" - Tr\u00F3jk\u0105t.kfn', 'Kazik'],
  ])('strips quotes at the string and word boundaries in %s', (filename, artist) => {
    expect(parseOne(filename).artist).toBe(artist);
  });
});

describe('filename parser minimum part length', () => {
  it('rejects a split on an unreliable separator when any of 3 or more parts is too short', () => {
    expect(parseOne('Alt-J-Breezeblocks.kfn')).toEqual({
      artist: '',
      title: 'Alt-J-Breezeblocks',
    });
    expect(parseOne('A_B_Song.kfn')).toEqual({ artist: '', title: 'A_B_Song' });
  });

  it('still splits 3 or more parts when every part meets the minimum length', () => {
    expect(parseOne('Aa-Bb-Cc.kfn')).toEqual({ artist: 'Aa', title: 'Bb-Cc' });
    expect(parseOne('001-Artist-Title.kfn')).toEqual({ artist: 'Artist', title: 'Title' });
    expect(parseOne('1-Artist-Title.kfn')).toEqual({ artist: 'Artist', title: 'Title' });
  });

  it('does not apply a minimum length to the standard spaced separator', () => {
    expect(parseOne('U2 - A - B.kfn')).toEqual({ artist: 'U2', title: 'A - B' });
  });
});
