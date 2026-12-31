// How each way of travelling is drawn (MAP-3). Values come from the design system's tokens.
import type { Mode } from '../../core/types.ts';
import { MODE_ICONS, MODE_NAMES } from '../format.ts';

export const MODE_STYLES = Object.fromEntries(
  (['flight', 'train', 'car', 'bus', 'boat'] as Mode[]).map((mode) => [mode, {
    name: MODE_NAMES[mode],
    icon: MODE_ICONS[mode],
    colour: `--color-mode-${mode}`,
    width: `--line-${mode}-width`,
    dash: `--line-${mode}-dash`,
    cap: `--line-${mode}-cap`,
  }]),
) as Record<Mode, { name: string; icon: string; colour: string; width: string; dash: string; cap: string }>;

/** MapLibre counts dashes in line widths; the tokens give pixels. */
export function dashArray(dash: string, width: number): number[] | undefined {
  if (dash.trim() === 'none') return undefined;
  return dash.trim().split(/\s+/).map((part) => parseFloat(part) / width);
}
