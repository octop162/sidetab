import { describe, expect, it } from 'vitest';
import en from '../public/_locales/en/messages.json';
import ja from '../public/_locales/ja/messages.json';
import manifest from '../public/manifest.json';
import optionsHtml from '../options.html?raw';
import sidepanelHtml from '../sidepanel.html?raw';

const translations = Object.entries({ en, ja });
const englishKeys = Object.keys(en).toSorted();

/** For each key, the `$1`… substitutions its message uses. */
const substitutionsOf = (messages: Record<string, { message: string }>): Record<string, string[]> =>
  Object.fromEntries(
    Object.entries(messages).map(([key, { message }]) => [key, [...new Set(message.match(/\$\d/g))].toSorted()]),
  );

/** Names of the plural keys ending in `suffix`, without it. */
const pluralBases = (suffix: string): string[] =>
  englishKeys.filter((key) => key.endsWith(suffix)).map((key) => key.slice(0, -suffix.length));

describe('translations', () => {
  it.each(translations)('%s has exactly the English keys', (_, messages) => {
    expect(Object.keys(messages).toSorted()).toEqual(englishKeys);
  });

  it.each(translations)('%s uses the same substitutions as English', (_, messages) => {
    expect(substitutionsOf(messages)).toEqual(substitutionsOf(en));
  });

  it('pairs every plural message', () => {
    expect(pluralBases('_one')).toEqual(pluralBases('_other'));
    expect(pluralBases('_one').length).toBeGreaterThan(0);
  });

  it('names its own locale', () => {
    expect(en.locale.message).toBe('en');
    expect(ja.locale.message).toBe('ja');
  });
});

describe('keys used outside the code exist', () => {
  it('manifest', () => {
    const references = [manifest.name, manifest.description, manifest.action.default_title];
    const keys = references.map((reference) => /^__MSG_(\w+)__$/.exec(reference)?.[1]);
    expect(englishKeys).toEqual(expect.arrayContaining(keys));
  });

  it.each([
    ['sidepanel.html', sidepanelHtml],
    ['options.html', optionsHtml],
  ])('%s', (_, html) => {
    const keys = [...html.matchAll(/data-i18n(?:-[a-z-]+)?="([^"]*)"/g)].map((m) => m[1]);
    expect(keys.length).toBeGreaterThan(0);
    expect(englishKeys).toEqual(expect.arrayContaining(keys));
  });
});
