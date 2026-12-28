import { store } from './store.js';

const CLIENT_ID = '659901832133-lbq1ak4ssrrv27aq1el4j0ap7m3vluoi.apps.googleusercontent.com'; // public value, not a secret

export function makeTokens({ store, now = Date.now, oauth = () => globalThis.google?.accounts?.oauth2 }) {
  return {
    // Call directly inside a tap: phones block a sign-in window opened later.
    requestToken: () => new Promise((ok, no) => {
      const api = oauth();
      if (!api) { no(new Error('구글 로그인을 불러오지 못했어요. 새로고침해 주세요.')); return; }
      api.initTokenClient({
        client_id: CLIENT_ID, scope: 'https://www.googleapis.com/auth/drive.file', prompt: '',
        callback: (r) => {
          if (!r.access_token) { no(new Error('구글 드라이브 사용을 허용해 주세요.')); return; }
          store.set({ driveToken: { token: r.access_token, exp: now() + (r.expires_in - 60) * 1000 } }).then(() => ok(r.access_token), no);
        },
        error_callback: (e) => no(new Error(e.type === 'popup_failed_to_open' ? '구글 로그인 창이 막혔어요. 브라우저의 팝업 차단을 풀어주세요.' : '구글 로그인 창이 닫혔어요. 다시 눌러주세요.')),
      }).requestAccessToken();
    }),
    async savedToken() {
      const { driveToken } = await store.get('driveToken');
      if (!driveToken || driveToken.exp <= now()) throw new Error('구글 로그인이 만료됐어요. 동기화를 눌러주세요.');
      return driveToken.token;
    },
    dropToken: () => store.remove('driveToken'),
  };
}

export const { requestToken, savedToken, dropToken } = makeTokens({ store });
