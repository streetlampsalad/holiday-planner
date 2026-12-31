// Proves the checks can fail. Run: node --test checks/rules.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contrast, difference, validValue, colourLiterals, lengthLiterals, undefinedVariables, newerThanChromium68 } from './rules.mjs';

test('contrast matches the WCAG end points', () => {
  assert.equal(contrast('#000000', '#ffffff').toFixed(1), '21.0');
  assert.equal(contrast('#777777', '#777777').toFixed(1), '1.0');
});

test('a red and green that look alike to a colour blind reader are caught', () => {
  assert.ok(difference('#c0392b', '#5d7a1f') > 15);
  assert.ok(difference('#c0392b', '#5d7a1f', 'deuteranopia') < 8);
});

test('a malformed token value is rejected', () => {
  assert.equal(validValue('dimension', '4px'), false);
  assert.equal(validValue('color', { colorSpace: 'srgb', components: [0, 0, 0], hex: '#ffffff' }), false);
  assert.equal(validValue(undefined, 1), false);
});

test('literal colours are found, anchors and class names are not', () => {
  assert.deepEqual(colourLiterals('a { color: #f00; background: rgb(0 0 0) }', true), ['#f00', 'rgb(']);
  assert.deepEqual(colourLiterals('a { border: 1px solid white }', true), ['white']);
  assert.deepEqual(colourLiterals("const c = '#A1B2C3';"), ['#A1B2C3']);
  assert.deepEqual(colourLiterals('<a href="#add-stop"> .hp-badge--orange { color: var(--color-mode-road) }', true), []);
});

test('literal lengths and undefined variables are found', () => {
  assert.deepEqual(lengthLiterals('a { margin: 4px 0.5rem; width: 50% }'), ['4px', '0.5rem']);
  assert.deepEqual(undefinedVariables('a { --b: 0; c: var(--b) var(--d) var(--e) }', new Set(['--e'])), ['--d']);
});

test('what a 2020 TV browser lacks is found', () => {
  assert.deepEqual(newerThanChromium68('a { width: min(10vmin, 50%); inset: 0 } a:focus-visible { aspect-ratio: 1 }'), ['min(', 'inset:', ':focus-visible', 'aspect-ratio:']);
  assert.deepEqual(newerThanChromium68('.a { display: flex; gap: 1em }'), ['gap in the flex layout .a']);
  assert.deepEqual(newerThanChromium68('.a { display: grid; grid-column-gap: 1em; grid-template-columns: minmax(0, 1fr) } .b { display: flex }'), []);
});
