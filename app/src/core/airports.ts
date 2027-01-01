// Airport codes of well-known cities, for the Boarding pass look (LOOK-1). Where a city has several
// airports this is the code for the city as a whole. A city that is not here shows no code.
const CODES: Record<string, string> = {
  adelaide: 'ADL', amsterdam: 'AMS', anchorage: 'ANC', athens: 'ATH', atlanta: 'ATL', auckland: 'AKL',
  austin: 'AUS', bangkok: 'BKK', barcelona: 'BCN', beijing: 'BJS', berlin: 'BER', boston: 'BOS',
  brisbane: 'BNE', brussels: 'BRU', budapest: 'BUD', cairns: 'CNS', calgary: 'YYC', 'cape town': 'CPT',
  chicago: 'CHI', christchurch: 'CHC', copenhagen: 'CPH', dallas: 'DFW', delhi: 'DEL', denver: 'DEN',
  doha: 'DOH', dubai: 'DXB', dublin: 'DUB', edinburgh: 'EDI', florence: 'FLR', frankfurt: 'FRA',
  geneva: 'GVA', 'hong kong': 'HKG', honolulu: 'HNL', houston: 'HOU', istanbul: 'IST', kahului: 'OGG',
  krakow: 'KRK', kyiv: 'IEV', 'las vegas': 'LAS', lisbon: 'LIS', london: 'LON', 'los angeles': 'LAX',
  madrid: 'MAD', melbourne: 'MEL', 'mexico city': 'MEX', miami: 'MIA', milan: 'MIL', montreal: 'YMQ',
  munich: 'MUC', nashville: 'BNA', 'new orleans': 'MSY', 'new york': 'NYC', nice: 'NCE', orlando: 'ORL',
  osaka: 'OSA', paris: 'PAR', perth: 'PER', phoenix: 'PHX', portland: 'PDX', porto: 'OPO', prague: 'PRG',
  queenstown: 'ZQN', reykjavik: 'REK', rome: 'ROM', salzburg: 'SZG', 'san diego': 'SAN',
  'san francisco': 'SFO', seattle: 'SEA', seoul: 'SEL', shanghai: 'SHA', singapore: 'SIN',
  stockholm: 'STO', sydney: 'SYD', taipei: 'TPE', tokyo: 'TYO', toronto: 'YTO', vancouver: 'YVR',
  venice: 'VCE', vienna: 'VIE', washington: 'WAS', zurich: 'ZRH',
};

/** "Kraków, Poland" and "Krakow" are the same city. */
const plain = (name: string) => name.split(',')[0].normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

export function airportCode(place: string): string | undefined {
  const name = plain(place);
  return Object.prototype.hasOwnProperty.call(CODES, name) ? CODES[name] : undefined;
}
