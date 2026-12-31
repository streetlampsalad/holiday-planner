// The spec fixtures, which are the test data (PLAT-4).
import { readFileSync } from 'node:fs';

export const fixtureText = (file: string) => readFileSync(new URL(`../../specs/fixtures/${file}`, import.meta.url), 'utf8');
export const fixture = <T = any>(file: string): T => JSON.parse(fixtureText(file)) as T; // eslint-disable-line @typescript-eslint/no-explicit-any
export const europeV1 = () => {
  const trip = fixture('europe-2026.json');
  trip.options[0].versions.length = 1;
  return trip;
};

/** A small real picture. Bytes after its end are ignored, which gives each name one of its own. */
export const JPEG = '/9j/4AAQSkZJRgABAQAAAAAAAAD/2wBDABQODxIPDRQSEBIXFRQYHjIhHhwcHj0sLiQySUBMS0dARkVQWnNiUFVtVkVGZIhlbXd7gYKBTmCNl4x9lnN+gXz/2wBDARUXFx4aHjshITt8U0ZTfHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHz/wAARCAAgADADASIAAhEBAxEB/8QAFgABAQEAAAAAAAAAAAAAAAAAAAMB/8QAFRABAQAAAAAAAAAAAAAAAAAAABL/xAAVAQEBAAAAAAAAAAAAAAAAAAAABP/EABURAQEAAAAAAAAAAAAAAAAAAAAS/9oADAMBAAIRAxEAPwDIIXghRaeEIIXggshCCF4ILIXgheCEdqoQgheCCyEIIXggsh//2Q==';
export const picture = (name: string) => Buffer.concat([Buffer.from(JPEG, 'base64'), Buffer.from(name)]).toString('base64');
