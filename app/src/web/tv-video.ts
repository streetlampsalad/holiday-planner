// The 4K videos over the TV page (specs/0009, SHOW-20). The page underneath is drawn as ever, so
// there is always something to show when a video is not made yet or will not play. Chromium 68.
import type { ShowState } from '../server/show.ts';

/** A video that is not up by now leaves the step to the page. */
const SLOW_MS = 2000;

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
  /** This screen failed on a 4K video, so it is given the 1920 by 1080 copies from then on. */
  let small = false;
  const sized = (src: string) => (small ? src.replace(/\.mp4$/, '.hd.mp4') : src);
  /** Draws the page for the step the remote is on: still when a video covers it (SHOW-20). */
  let page: (still: boolean) => void = () => {};
  let slow: number | undefined;

  const attach = () => {
    if (!front.parentNode) root.appendChild(front);
    if (!back.parentNode) root.appendChild(back);
  };
  const load = (video: HTMLVideoElement, src: string) => {
    if (video.getAttribute('src') !== src) video.setAttribute('src', src);
  };
  function drop() {
    chosen = '';
    window.clearTimeout(slow);
    front.classList.remove('is-up');
    back.classList.remove('is-up');
    front.pause();
  }
  /** There is no video for this step: the page is all there is, and moves as ever. */
  function bare() {
    drop();
    page(false);
  }
  /** Goes to where a movement ends. */
  function finish() {
    if (chosen && front.duration) front.currentTime = front.duration;
  }

  function play(full: string, backwards: boolean): void {
    window.clearTimeout(slow);
    attach();
    const src = sized(full);
    const next = back.getAttribute('src') === src ? back : front.getAttribute('src') === src ? front : back;
    load(next, src);
    chosen = src;
    const failed = (): void => {
      if (chosen !== src) return;
      // First the smaller copy is tried (SHOW-20).
      if (!small) {
        small = true;
        play(full, backwards);
        return;
      }
      bare();
      void fetch('/api/show/failed', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ video: full }) });
    };
    // Fetched ahead, it may have failed already.
    if (next.error) return failed();
    slow = window.setTimeout(() => {
      if (chosen === src && !next.classList.contains('is-up')) bare();
    }, SLOW_MS);
    const up = () => {
      next.removeEventListener('playing', up);
      next.removeEventListener('seeked', up);
      if (chosen !== src) return;
      window.clearTimeout(slow);
      next.classList.add('is-up');
      if (next !== front) {
        front.classList.remove('is-up');
        front.pause();
        back = front;
        front = next;
      }
      // Going back there is no movement to wait for.
      if (backwards) page(true);
    };
    next.onerror = failed;
    // The page is drawn once the video has stopped, so that it takes nothing from it.
    next.onended = () => {
      if (chosen === src) page(true);
    };
    const start = () => {
      if (chosen !== src) return;
      // Going back, a step is shown as it ended.
      next.addEventListener(backwards ? 'seeked' : 'playing', up);
      next.currentTime = backwards ? next.duration : 0;
      if (backwards) return;
      const playing = next.play();
      if (playing) playing.catch(failed);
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
    /** Told what the remote says, and how to draw the page for it. */
    follow(state: ShowState, screen: number, step: number, draw: (still: boolean) => void) {
      page = draw;
      const here = `${state.show!.version} ${screen} ${step}`;
      if (here !== place) {
        const backwards = place !== '' && (screen < order[0] || (screen === order[0] && step < order[1]));
        place = here;
        order = [screen, step];
        if (state.video) play(state.video, backwards);
        else bare();
      } else if (!chosen) {
        // A video that arrives later is not started over a step already seen.
        page(false);
      } else if (!state.video || chosen !== sized(state.video)) {
        // What the step says has changed, so the page is truer than the video.
        bare();
      }
      if (state.next && sized(state.next) !== chosen) {
        attach();
        const spare = back.getAttribute('src') === chosen ? front : back;
        if (!spare.classList.contains('is-up')) load(spare, sized(state.next));
      }
    },
  };
}
