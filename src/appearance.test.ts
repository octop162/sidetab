import { describe, expect, it } from 'vitest';
import { DEFAULT_APPEARANCE, parseAppearance } from './appearance';

describe('parseAppearance', () => {
  it('keeps valid values', () => {
    expect(parseAppearance({ theme: 'dark', accent: 'green', density: 'compact' })).toEqual({
      theme: 'dark',
      accent: 'green',
      density: 'compact',
    });
  });

  it('falls back per field for missing or unknown values', () => {
    expect(parseAppearance({ theme: 'sepia', accent: 'purple' })).toEqual({
      ...DEFAULT_APPEARANCE,
      accent: 'purple',
    });
  });

  it('handles nothing stored yet', () => {
    expect(parseAppearance(undefined)).toEqual(DEFAULT_APPEARANCE);
    expect(parseAppearance('dark')).toEqual(DEFAULT_APPEARANCE);
  });
});
