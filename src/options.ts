import './theme.css';
import './options.css';
import {
  ACCENT_KEYS,
  ACCENTS,
  APPEARANCE_KEYS,
  DEFAULT_APPEARANCE,
  DENSITIES,
  DENSITY_LABELS,
  THEME_LABELS,
  THEME_MODES,
  initAppearance,
  saveAppearance,
  type Appearance,
} from './appearance';
import { byId } from './dom';
import { localizePage, t } from './i18n';

localizePage();

let current: Appearance = { ...DEFAULT_APPEARANCE };

const savedEl = byId('saved', HTMLElement);
let savedTimer: ReturnType<typeof setTimeout> | undefined;

/** One radio group; `decorate` can style each label (used for the color swatches). */
function radioGroup<K extends string>(
  container: HTMLElement,
  name: keyof Appearance,
  keys: readonly K[],
  labelOf: (key: K) => string,
  decorate?: (label: HTMLLabelElement, key: K) => void,
): void {
  for (const key of keys) {
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = name;
    input.value = key;
    input.addEventListener('change', () => void update({ [name]: key }));

    const text = document.createElement('span');
    text.textContent = labelOf(key);

    const label = document.createElement('label');
    label.append(input, text);
    decorate?.(label, key);
    container.append(label);
  }
}

function sync(appearance: Appearance): void {
  current = appearance;
  for (const name of APPEARANCE_KEYS) {
    const input = document.querySelector<HTMLInputElement>(`input[name="${name}"][value="${appearance[name]}"]`);
    if (input) input.checked = true;
  }
}

async function update(change: Partial<Appearance>): Promise<void> {
  const next = { ...current, ...change };
  sync(next);
  await saveAppearance(next);
  savedEl.textContent = t('saved');
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => (savedEl.textContent = ''), 1500);
}

radioGroup(byId('theme', HTMLElement), 'theme', THEME_MODES, (key) => t(THEME_LABELS[key]));
radioGroup(
  byId('accent', HTMLElement),
  'accent',
  ACCENT_KEYS,
  (key) => t(ACCENTS[key].label),
  (label, key) => {
    const { light, dark } = ACCENTS[key];
    label.style.setProperty('--swatch', `light-dark(${light}, ${dark})`);
    label.title = t(ACCENTS[key].label);
  },
);
radioGroup(byId('density', HTMLElement), 'density', DENSITIES, (key) => t(DENSITY_LABELS[key]));

byId('reset', HTMLButtonElement).addEventListener('click', () => void update({ ...DEFAULT_APPEARANCE }));

// Also follows changes made from another options page or device.
void initAppearance(sync).then(sync);
