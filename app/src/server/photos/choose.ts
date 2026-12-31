// Turns the words or link given to a set_photo action into the picture to keep (specs/0014, PIC-4 and PIC-7).
import { ActionError } from '../errors.ts';
import type { Store } from '../store.ts';
import { Unreachable, type PhotoSource } from './wikimedia.ts';

export async function photoInput(store: Store, action: string, input: Record<string, unknown>, source: PhotoSource | null): Promise<Record<string, unknown>> {
  const { search, link, ...rest } = input;
  if (rest.data_base64 !== undefined || (typeof search !== 'string' && typeof link !== 'string')) return input;
  // Said before anything is looked up, so that a mistake is not answered with a wait.
  const trip = store.get(String(rest.trip));
  if (!trip) throw new ActionError('There is no such trip');
  if (!trip.places.some((p) => p.id === rest.place)) throw new ActionError(`There is no place ${String(rest.place)} in this trip`);
  if (!source) throw new ActionError('Looking up photos is turned off. Use a picture file instead.', 409);
  const use = action === 'place.set_photo' ? 'place' : 'activity';
  try {
    const photo = typeof link === 'string' ? await source.fromLink(link, use) : await source.named(search as string, use);
    if (!photo) throw new ActionError(`No photo was found for “${String(search)}”. Try other words.`, 404);
    return { ...rest, ...photo };
  } catch (error) {
    if (error instanceof Unreachable) throw new ActionError(`${error.message}. Try again in a minute, or use a picture file.`, 502);
    throw error;
  }
}
