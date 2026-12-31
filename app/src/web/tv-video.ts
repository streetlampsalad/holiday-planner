// The 4K videos over the TV page (specs/0009, SHOW-20). The page underneath is drawn as ever, so
// there is always something to show when a video is not made yet or will not play. Chromium 68.
import type { ShowState } from '../server/show.ts';

export function createPlayer(root: HTMLElement) {
  // One video is seen while the other fetches the step likely to come next.
  const make = () => {
    const video = document.createElement('video');
    video.className = 'tv__video';
    video.muted = true;
    video.setAttribute('playsinline', '');
    video.preload = 'auto';
    return video;
  };
  let front = make();
  let back = make();
  /** Where the presentation was when a video was last chosen. */
  let place = '';
  let order = [0, 0];
  /** The video that is up, or being brought up. */
  let chosen = '';

  const attach = () => {
    if (!front.parentNode) root.appendChild(front);
    if (!back.parentNode) root.appendChild(back);
  };
  const load = (video: HTMLVideoElement, src: string) => {
    if (video.getAttribute('src') !== src) video.setAttribute('src', src);
  };
  function drop() {
    chosen = '';
    front.classList.remove('is-up');
    back.classList.remove('is-up');
    front.pause();
  }
  /** Goes to where a movement ends. */
  function finish() {
    if (chosen && front.duration) front.currentTime = front.duration;
  }

  function play(src: string, backwards: boolean) {
    attach();
    const next = back.getAttribute('src') === src ? back : front.getAttribute('src') === src ? front : back;
    load(next, src);
    chosen = src;
    const up = () => {
      next.removeEventListener('playing', up);
      next.removeEventListener('seeked', up);
      if (chosen !== src) return;
      next.classList.add('is-up');
      if (next !== front) {
        front.classList.remove('is-up');
        front.pause();
        back = front;
        front = next;
      }
    };
    next.onerror = () => {
      if (chosen !== src) return;
      drop();
      void fetch('/api/show/failed', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ video: src }) });
    };
    const start = () => {
      if (chosen !== src) return;
      // Going back, a step is shown as it ended.
      next.addEventListener(backwards ? 'seeked' : 'playing', up);
      next.currentTime = backwards ? next.duration : 0;
      if (backwards) return;
      const playing = next.play();
      if (playing) playing.catch(() => next.onerror!(new Event('error')));
    };
    if (next.readyState >= 1) start();
    else next.addEventListener('loadedmetadata', function ready() {
      next.removeEventListener('loadedmetadata', ready);
      start();
    });
  }

  return {
    finish,
    stop() {
      place = '';
      drop();
    },
    /** Told what the remote says, once the page underneath shows the same. */
    follow(state: ShowState, screen: number, step: number) {
      const here = `${state.show!.version} ${screen} ${step}`;
      if (here !== place) {
        const backwards = place !== '' && (screen < order[0] || (screen === order[0] && step < order[1]));
        place = here;
        order = [screen, step];
        if (state.video) play(state.video, backwards);
        else drop();
      } else if (chosen && chosen !== state.video) {
        // What the step says has changed, so the page is truer than the video.
        drop();
      }
      // A video that arrives later is not started over a step already seen.
      if (state.next && state.next !== chosen) {
        attach();
        const spare = back.getAttribute('src') === chosen ? front : back;
        if (!spare.classList.contains('is-up')) load(spare, state.next);
      }
    },
  };
}
