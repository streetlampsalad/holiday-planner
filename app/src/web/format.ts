export function money(amount: string | number, currency: string, estimate = false): string {
  const format = (currencyDisplay: 'narrowSymbol' | 'symbol') =>
    new Intl.NumberFormat('en-AU', { style: 'currency', currency, currencyDisplay, minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(Number(amount));
  let text: string;
  try {
    text = format('narrowSymbol');
  } catch {
    // The TV's old browser does not have the narrow symbol (specs/0009, SHOW-12).
    text = format('symbol');
  }
  return `${estimate ? '~' : ''}${text}`;
}
export function duration(minutes: number | null, estimate = false): string {
  if (minutes === null) return 'time unknown';
  const [h, m] = [Math.floor(Math.abs(minutes) / 60), Math.abs(minutes) % 60];
  return `${estimate ? '~' : ''}${[h ? `${h} h` : '', m || !h ? `${m} min` : ''].filter(Boolean).join(' ')}`;
}
export function day(date: string): string {
  return new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
}
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const nights = (n: number) => plural(n, 'night');
export const MODE_NAMES: Record<string, string> = { flight: 'Flight', train: 'Train', car: 'Car', bus: 'Bus', boat: 'Boat' };
export const MODE_ICONS: Record<string, string> = { flight: 'plane', train: 'train-front', car: 'car', bus: 'bus', boat: 'ship' };
