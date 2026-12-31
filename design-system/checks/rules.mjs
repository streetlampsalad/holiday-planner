// The rules behind the static checks. Pure functions, so checks/rules.test.mjs can feed them bad input.

const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const linear = (hex) => channels(hex).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
const luminance = (hex) => {
  const [r, g, b] = linear(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** WCAG 2 contrast ratio. */
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// Machado, Oliveira and Fernandes (2009), severity 1.0, applied to linear RGB.
const SIMULATE = {
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
};

function oklab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** OKLab distance times 100, optionally as seen with a colour vision deficiency. */
export function difference(a, b, vision) {
  const see = (hex) => {
    const rgb = linear(hex);
    if (!vision) return oklab(rgb);
    return oklab(SIMULATE[vision].map((row) => Math.max(0, Math.min(1, row[0] * rgb[0] + row[1] * rgb[1] + row[2] * rgb[2]))));
  };
  const x = see(a), y = see(b);
  return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

const isDimension = (v) => typeof v?.value === 'number' && ['px', 'rem'].includes(v.unit);
const isColor = (v) => v?.colorSpace === 'srgb' && v.components?.length === 3 && v.components.every((n) => n >= 0 && n <= 1)
  && /^#[0-9a-f]{6}$/i.test(v.hex ?? '') && channels(v.hex).every((c, i) => Math.abs(c - v.components[i]) < 0.003);

const SHAPES = {
  color: isColor,
  dimension: isDimension,
  duration: (v) => typeof v?.value === 'number' && ['ms', 's'].includes(v.unit),
  fontFamily: (v) => typeof v === 'string' || (Array.isArray(v) && v.length > 0 && v.every((f) => typeof f === 'string')),
  fontWeight: (v) => typeof v === 'number' && v >= 1 && v <= 1000,
  cubicBezier: (v) => Array.isArray(v) && v.length === 4 && v.every((n) => typeof n === 'number'),
  shadow: (v) => isColor(v?.color) && ['offsetX', 'offsetY', 'blur', 'spread'].every((k) => isDimension(v[k])),
  typography: (v) => SHAPES.fontFamily(v?.fontFamily) && isDimension(v.fontSize) && SHAPES.fontWeight(v.fontWeight)
    && isDimension(v.letterSpacing) && typeof v.lineHeight === 'number',
  strokeStyle: (v) => v === 'solid' || (Array.isArray(v?.dashArray) && v.dashArray.every(isDimension) && ['round', 'butt', 'square'].includes(v.lineCap)),
};

/** Whether a resolved value has the shape its DTCG type requires. */
export const validValue = (type, value) => Boolean(SHAPES[type]?.(value));

const COLOUR_LITERAL = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/gi;
const NAMED_COLOUR = /(?<=(?:color|background|border|outline|fill|stroke|shadow)[\w-]*\s*:[^;{}]*)(?<![\w-])(?:white|black|red|green|blue|yellow|orange|purple|violet|teal|grey|gray|silver|navy|maroon|olive|lime|aqua|fuchsia)(?![\w-])/gi;

const stripComments = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '');

/** Colour values written in a source file. */
export function colourLiterals(source, isCss = false) {
  const code = stripComments(source);
  return [...(code.match(COLOUR_LITERAL) ?? []), ...(isCss ? code.match(NAMED_COLOUR) ?? [] : [])];
}

/** px and rem lengths written in a stylesheet. */
export const lengthLiterals = (css) => stripComments(css).match(/(?<![\w-])\d*\.?\d+(?:px|rem)\b/g) ?? [];

const NEWER_CSS = /(?<![\w-])(?:min|max|clamp)\(|(?<![\w-])(?:aspect-ratio|inset|backdrop-filter)\s*:|:(?:is|where|focus-visible)\b/g;

/** What a stylesheet uses that Chromium 68 lacks. `gap` works there in a grid, but not in a flex layout. */
export function newerThanChromium68(css) {
  const code = stripComments(css).replace(/minmax\(/g, 'mm(');
  const rules = [...code.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  const flexGaps = rules.filter(([, , body]) => /display\s*:\s*(?:inline-)?flex/.test(body) && /(?<![\w-])(?:row-|column-)?gap\s*:/.test(body))
    .map(([, selector]) => `gap in the flex layout ${selector.trim()}`);
  return [...(code.match(NEWER_CSS) ?? []), ...flexGaps];
}

/** var() names a stylesheet uses that neither it nor `defined` declares. */
export function undefinedVariables(css, defined) {
  const local = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  const used = [...stripComments(css).matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]);
  return [...new Set(used.filter((name) => !local.has(name) && !defined.has(name)))];
}
