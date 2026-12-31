// The page the cast test puts on the TV. It must run on Chromium 68, a 2020 TV's browser, so it uses
// only old syntax and layout. It tells the computer what it sees every few seconds.
import { readFileSync } from 'node:fs';

// A Cast device draws black where a page sets no background, so the page has to set its colours.
const tokens = readFileSync(new URL('../../../design-system/tokens.css', import.meta.url), 'utf8');

export const testPage = (everyMs: number) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Holiday Planner cast test</title>
<style>
${tokens}
  html { background: var(--color-surface-page); color: var(--color-text-primary); }
  body { margin: 0; padding: 8vh 6vw; font-family: sans-serif; font-size: 3vw; text-align: center; }
  h1 { font-size: 4vw; }
  #clock { font-size: 14vw; margin: 4vh 0; font-variant-numeric: tabular-nums; }
  p { margin: 2vh 0; }
  #engine { font-size: 1.6vw; word-wrap: break-word; }
</style>
</head>
<body>
<h1>Holiday Planner cast test</h1>
<p id="clock"></p>
<p id="screen"></p>
<p id="engine"></p>
<script>
  var loaded = Date.now();
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function show(id, text) { document.getElementById(id).textContent = text; }
  function tick() {
    var now = new Date();
    var up = Math.floor((now - loaded) / 1000);
    show('clock', two(Math.floor(up / 60)) + ':' + two(up % 60));
    show('screen', 'Screen ' + window.innerWidth + ' x ' + window.innerHeight);
  }
  function report() {
    var request = new XMLHttpRequest();
    request.open('POST', location.pathname + '/report');
    request.setRequestHeader('content-type', 'application/json');
    request.send(JSON.stringify({ width: window.innerWidth, height: window.innerHeight, ratio: window.devicePixelRatio || 1, agent: navigator.userAgent }));
  }
  show('engine', navigator.userAgent);
  tick();
  report();
  setInterval(tick, 1000);
  setInterval(report, ${Math.round(everyMs)});
</script>
</body>
</html>
`;
