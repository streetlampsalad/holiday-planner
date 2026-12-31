// Builds the data the app ships with, so nothing is fetched at run time: a place list (PLAN-3) from
// GeoNames (CC BY 4.0) and a plain outline map (MAP-8) from Natural Earth (public domain).
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { feature } from 'topojson-client';

const require = createRequire(import.meta.url);
const out = new URL('../dist/data/', import.meta.url);
mkdirSync(out, { recursive: true });

interface City { name: string; country: string; population: number; loc: { coordinates: [number, number] } }
const cities = require('all-the-cities') as City[];
const places = cities.map((c) => [c.name, c.country, Number(c.loc.coordinates[1].toFixed(2)), Number(c.loc.coordinates[0].toFixed(2)), c.population]);
writeFileSync(new URL('places.json', out), JSON.stringify(places));

const world = require('world-atlas/countries-50m.json');
writeFileSync(new URL('outline.geojson', out), JSON.stringify(feature(world, world.objects.countries)));
console.log(`${places.length} places and the outline map written to dist/data`);
