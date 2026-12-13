/**
 * UI text through chrome.i18n. Chrome picks the translation from the browser's UI language
 * (public/_locales/<lang>/messages.json) and falls back to English. Keys are checked against
 * the English file at compile time; i18n.test.ts keeps the other translations in step.
 */
import type messages from '../public/_locales/en/messages.json';

export type MessageKey = keyof typeof messages;

/** Keys that come as a `_one` / `_other` pair, named without the suffix. */
export type PluralKey = {
  [K in MessageKey]: K extends `${infer Base}_one` ? (`${Base}_other` extends MessageKey ? Base : never) : never;
}[MessageKey];

/** The message for `key`, with `$1`, `$2`… replaced by `substitutions`. */
export function t(key: MessageKey, ...substitutions: (string | number)[]): string {
  return lookup(key, substitutions.map(String)) ?? key;
}

let pluralRules: Intl.PluralRules | undefined;

/** The singular or plural message for `count`, which is also passed as `$1`. */
export function tn(key: PluralKey, count: number): string {
  pluralRules ??= new Intl.PluralRules(t('locale'));
  return t(pluralRules.select(count) === 'one' ? `${key}_one` : `${key}_other`, count);
}

function lookup(key: string, substitutions: string[] = []): string | undefined {
  const text = chrome.i18n.getMessage(key, substitutions);
  if (text) return text;
  console.warn(`sidetab: no message for "${key}"`);
  return undefined;
}

const LOCALIZED_ATTRIBUTES = ['title', 'placeholder', 'aria-label'] as const;

/**
 * Translate the static HTML: `data-i18n="key"` sets the text, and `data-i18n-title`,
 * `data-i18n-placeholder` and `data-i18n-aria-label` set those attributes.
 * The text written in the HTML stays when a key is missing.
 */
export function localizePage(): void {
  document.documentElement.lang = t('locale');
  for (const node of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    const text = lookup(node.dataset.i18n ?? '');
    if (text !== undefined) node.textContent = text;
  }
  for (const attribute of LOCALIZED_ATTRIBUTES) {
    for (const node of document.querySelectorAll(`[data-i18n-${attribute}]`)) {
      const text = lookup(node.getAttribute(`data-i18n-${attribute}`) ?? '');
      if (text !== undefined) node.setAttribute(attribute, text);
    }
  }
}
