const PAD = 0.3; // caption times are whole seconds

// Gives YouTube's player the parts of <video> the screens use.
export function wrapPlayer(yt, { now = Date.now } = {}) {
  let target = null, until = 0;
  return {
    // For a moment after a seek the player still reports the old time.
    get currentTime() {
      const t = yt.getCurrentTime() || 0;
      if (target != null && Math.abs(t - target) > 1 && now() < until) return target;
      target = null;
      return t;
    },
    set currentTime(t) { target = t; until = now() + 2000; yt.seekTo(t, true); },
    get duration() { return yt.getDuration() || 0; },
    get playbackRate() { return yt.getPlaybackRate(); },
    set playbackRate(r) { yt.setPlaybackRate(r); },
    get title() { return yt.getVideoData()?.title || ''; },
    play() { yt.playVideo(); },
    destroy() { yt.destroy(); },
  };
}

export function createLoop(player, { start, end }, { times = 3, onChange = () => {} } = {}) {
  const from = Math.max(0, start - PAD), to = Math.min(end + PAD, player.duration - PAD);
  const again = () => { player.currentTime = from; player.play(); };
  const loop = {
    left: times,
    tick() {
      if (!loop.left || player.currentTime < to) return;
      loop.left -= 1;
      if (loop.left) again();
      onChange();
    },
    stop() { loop.left = 0; },
  };
  again();
  return loop;
}

let api;
const loadApi = () => (api ||= new Promise((ok, no) => {
  window.onYouTubeIframeAPIReady = ok;
  const s = document.createElement('script');
  s.src = 'https://www.youtube.com/iframe_api';
  s.onerror = () => { api = null; no(new Error('유튜브를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.')); };
  document.head.append(s);
}));

// onTime runs every 100ms; onDuration once, when the length is known (phones may only know it after play).
export async function createPlayer(el, videoId, { onTime, onDuration, onError }) {
  await loadApi();
  return new Promise((ok) => {
    const yt = new YT.Player(el, { videoId, playerVars: { playsinline: 1, rel: 0 }, events: {
      onError: (e) => onError(e.data),
      onReady: () => {
        const player = wrapPlayer(yt);
        let known = false;
        const timer = setInterval(() => {
          if (!known && player.duration) { known = true; onDuration(player.duration); }
          onTime();
        }, 100);
        const { destroy } = player;
        player.destroy = () => { clearInterval(timer); destroy(); };
        ok(player);
      },
    } });
  });
}
