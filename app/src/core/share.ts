// A public Gemini share link, and what is read from one (specs/0007, AI-9).

/** Only the addresses Gemini gives out when a chat is shared. */
export const SHARE_LINK = /^https:\/\/(?:share\.gemini\.google|gemini\.google\.com\/share|g\.co\/gemini\/share)\/[\w-]+\/?(?:\?[\w=&.%-]*)?$/;

export interface Share {
  turns: { asked: string; answered: string }[];
  /** Cited links, when they could be read. */
  links: string[];
  /** Titles of reports that would not open, so are not in the turns. */
  missing?: string[];
}

/** The chat as the text kept with the trip. */
export function shareText({ turns, links }: Share): string {
  const chat = turns.map((t) => `**You:** ${t.asked}\n\n**Gemini:** ${t.answered}`).join('\n\n');
  return links.length ? `${chat}\n\n## Links found on the page\n\n${links.map((l) => `- ${l}`).join('\n')}\n` : `${chat}\n`;
}
