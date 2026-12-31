// Turns a share link given to conversation.add into the text to keep (specs/0007, AI-9).
import { SHARE_LINK, shareText, type Share } from '../core/share.ts';
import { ActionError } from './errors.ts';

export type ShareReader = (url: string) => Promise<Share>;

const OTHER_WAYS = 'Paste the text or upload a file instead.';

/** Asks the reader's container. */
export const readerAt = (address: string): ShareReader => async (url) => {
  let res: Response;
  try {
    res = await fetch(`${address}/read`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url }), signal: AbortSignal.timeout(55_000) });
  } catch {
    throw new Error('The link reader is not answering');
  }
  const body = (await res.json()) as Share & { error?: string };
  if (!res.ok) throw new Error(body.error);
  return body;
};

export interface Linked {
  input: Record<string, unknown>;
  /** What to tell the person once it is stored. */
  extra: Record<string, unknown>;
}

export async function fromShareLink(input: Record<string, unknown>, read: ShareReader): Promise<Linked> {
  const { share_link, ...rest } = input;
  if (rest.text !== undefined) throw new ActionError('Give the text or a share link, not both');
  if (typeof share_link !== 'string' || !SHARE_LINK.test(share_link)) throw new ActionError('That is not a Gemini share link, such as https://gemini.google.com/share/…');
  let share: Share;
  try {
    share = await read(share_link);
  } catch (error) {
    throw new ActionError(`${(error as Error).message}. ${OTHER_WAYS}`, 502);
  }
  if (!share.turns.length) throw new ActionError(`No chat could be read from that link. ${OTHER_WAYS}`, 502);
  const missing = share.missing?.length ? `These reports could not be opened and are not included: ${share.missing.join(', ')}. Paste or upload them as well. ` : '';
  return {
    input: { title: share.turns[0].asked, ...rest, text: shareText(share), source_link: share_link },
    extra: {
      exchanges: share.turns.length,
      links_found: share.links.length,
      note: `${missing}${share.links.length ? '' : 'No cited links were found. '}Anyone with the link can read this chat. You can delete the link at https://gemini.google.com/sharing`,
    },
  };
}
