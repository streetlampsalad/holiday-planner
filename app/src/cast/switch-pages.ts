// The two pages of the switching test (specs/0009, SHOW-17): the phone's buttons, and the TV page of
// the second way, which plays the videos itself.
import { readFileSync } from 'node:fs';

const tokens = readFileSync(new URL('../../../design-system/tokens.css', import.meta.url), 'utf8');

export const phonePage = () => `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Screen switching test</title>
<style>
${tokens}
  html { background: var(--color-surface-page); color: var(--color-text-primary); }
  body { margin: 0; padding: 1.5rem; font-family: sans-serif; font-size: 1.2rem; text-align: center; }
  button { display: block; box-sizing: border-box; width: 100%; margin: 0 0 1rem; padding: 1.4rem; font: inherit; }
  .ways button { display: inline-block; width: 48%; padding: 0.8rem 0; }
  .ways button[aria-pressed="true"] { font-weight: bold; border-width: 4px; }
</style>
<p class="ways"><button id="way1" data-way="1">Way 1: player</button> <button id="way2" data-way="2">Way 2: own page</button></p>
<p id="where" role="status">Waiting for the TV...</p>
<button id="next">Next</button>
<button id="back">Back</button>
<script>
  var base = location.pathname.replace(/\\/$/, '');
  function show(state) {
    document.getElementById('where').textContent = state.busy ? 'Moving...' : 'Screen ' + state.screen + ' of ' + state.screens + (state.took ? '. The last move took ' + state.took + ' s.' : '');
    document.getElementById('way1').setAttribute('aria-pressed', state.way === 1);
    document.getElementById('way2').setAttribute('aria-pressed', state.way === 2);
  }
  function ask(path, body) {
    return fetch(base + path, body ? { method: 'POST', body: JSON.stringify(body) } : {}).then(function (r) { return r.json(); }).then(show, function () {
      document.getElementById('where').textContent = 'The computer did not answer.';
    });
  }
  function press(path, body) {
    document.getElementById('where').textContent = 'Moving...';
    ask(path, body);
  }
  document.getElementById('next').onclick = function () { press('/move', { by: 1 }); };
  document.getElementById('back').onclick = function () { press('/move', { by: -1 }); };
  document.getElementById('way1').onclick = function () { press('/way', { way: 1 }); };
  document.getElementById('way2').onclick = function () { press('/way', { way: 2 }); };
  setInterval(function () { ask('/state'); }, 2000);
  ask('/state');
</script>
</html>`;

export const tvPage = () => `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>Holiday Planner</title>
<style>
  html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; background: black; color: white; }
  video { position: absolute; top: 0; left: 0; width: 100%; height: 100%; }
</style>
<video id="a" muted loop playsinline preload="auto"></video>
<video id="b" muted loop playsinline preload="auto"></video>
<script>
  // One video shows while the other gets the likeliest next screen ready.
  var front = document.getElementById('a');
  var back = document.getElementById('b');
  var base = location.pathname.replace(/\\/tv$/, '');
  function tell(body) { fetch(base + '/shown', { method: 'POST', body: JSON.stringify(body) }); }
  function load(video, screen) {
    var src = base + '/screen-' + screen + '.mp4';
    if (video.getAttribute('src') !== src) video.setAttribute('src', src);
  }
  new EventSource(base + '/events').onmessage = function (event) {
    var want = JSON.parse(event.data);
    var next = back;
    load(next, want.screen);
    next.onplaying = function () {
      next.onplaying = null;
      next.style.zIndex = 2;
      front.style.zIndex = 1;
      front.pause();
      back = front;
      front = next;
      tell({ seq: want.seq, width: next.videoWidth, height: next.videoHeight });
      if (want.screen < want.screens) load(back, want.screen + 1);
    };
    var playing = next.play();
    if (playing) playing.catch(function (error) { tell({ seq: want.seq, error: String(error) }); });
  };
</script>
</html>`;
