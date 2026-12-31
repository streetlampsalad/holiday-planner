// What the screen being shown is about, if it is something to react to (SHOW-8).
import { highlightId } from '../../core/feedback.ts';
import type { Story } from '../../server/story.ts';
import type { Subject } from './ReactPanel.tsx';
import type { Choice } from './Presenting.tsx';

export function subjectsOf(story: Story, choice: Choice, index: number): Subject[] {
  const screen = story.screens[index];
  if (screen.screen === 'stop') return [{ on: { kind: 'place', id: story.stops[screen.number - 1].place }, name: screen.place }];
  if (screen.screen === 'highlight') return [{ on: { kind: 'highlight', id: highlightId(screen.at, screen.title) }, name: screen.title }];
  if (screen.screen === 'wrap_up') return [{ on: { kind: 'trip' }, name: 'the whole trip' }];
  if (screen.screen !== 'comparison') return [];
  const subjects: Subject[] = [];
  [choice.version, ...choice.others].forEach((id, i) => {
    const label = id.split('.')[1];
    if (!subjects.some((s) => s.on.id === label)) subjects.push({ on: { kind: 'option', id: label }, name: screen.columns[i]?.name ?? label });
  });
  return subjects;
}
