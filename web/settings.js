import { h } from '../extension/panel/dom.js';
import { findDeck } from '../extension/lib/drive.js';
import { requestToken } from './google-token.js';
import { makeCode, lockKeys, unlockKeys } from './shared-keys.js';
import { store } from './store.js';

// Call directly inside a tap: phones block a sign-in window opened later.
export async function syncDrive() {
  try {
    const token = await requestToken();
    const id = await findDeck(token);
    if (id) await store.set({ driveFileId: id });
    else {
      if (!confirm('이 구글 계정에서 PC 덱을 찾지 못했어요. 새 덱을 만들까요?')) return { ok: false, error: '동기화하지 않았어요.' };
      await store.remove('driveFileId'); // may belong to another account
    }
    return await chrome.runtime.sendMessage({ type: 'driveConnect' });
  } catch (e) { return { ok: false, error: e.message }; }
}

// Opens the keys the owner published with the app. Hidden when there are none.
async function codeCard(onKeys) {
  const box = await fetch('shared-keys.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!box) return null;
  const input = h('input', { id: 'code', type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'XXXX-XXXX-XXXX-XXXX-XXXX' });
  const status = h('p', { class: 'status', role: 'status' });
  return h('form', { class: 'card', onsubmit: async (e) => {
    e.preventDefault();
    status.classList.remove('err'); status.textContent = '여는 중…';
    try {
      const keys = await unlockKeys(box, input.value);
      await store.set(keys);
      onKeys(keys); input.value = '';
      status.textContent = '열렸어요. 이제 키 없이 쓸 수 있어요.';
    } catch (err) { status.classList.add('err'); status.textContent = err.message; }
  } }, h('h2', {}, '입장 코드'), h('p', { class: 'nuance' }, '받은 코드를 한 번만 넣으면 돼요. 키는 필요 없어요.'),
  h('label', { for: 'code' }, '코드'), input, h('button', { class: 'primary' }, '들어가기'), status);
}

// Owner's tool, on the PC only: locks the saved keys with a new code. The result goes into web/shared-keys.json.
function lockCard() {
  const out = h('p', { class: 'status', role: 'status' });
  return h('section', { class: 'card' }, h('h2', {}, '같이 쓰는 사람용 입장 코드'),
    h('p', { class: 'nuance' }, '저장한 키 두 개를 새 코드로 잠가요. 코드는 지금 한 번만 보여요. 비밀번호처럼 보관하세요.'),
    h('button', { onclick: async () => {
      const { geminiKey, claudeKey } = await store.get(['geminiKey', 'claudeKey']);
      if (!geminiKey || !claudeKey) { out.textContent = '먼저 키 두 개를 저장해 주세요.'; return; }
      const code = makeCode();
      await store.set({ sharedBox: await lockKeys({ geminiKey, claudeKey }, code) });
      out.textContent = code;
    } }, '새 코드 만들기'), out);
}

export async function mountSettings(root) {
  const { geminiKey = '', claudeKey = '', driveConnected, syncStatus } = await store.get(['geminiKey', 'claudeKey', 'driveConnected', 'syncStatus']);
  const field = (id, value, placeholder) => {
    const el = h('input', { id, type: 'password', autocomplete: 'off', placeholder });
    el.value = value;
    return el;
  };
  const gemini = field('gemini', geminiKey, 'Google AI Studio에서 만든 키'), claude = field('claude', claudeKey, 'sk-ant-...');
  const keyStatus = h('p', { class: 'status', role: 'status' });
  async function saveKeys(e) {
    e.preventDefault();
    await store.set({ geminiKey: gemini.value.trim(), claudeKey: claude.value.trim() });
    keyStatus.textContent = '저장했어요.';
  }
  const hash = location.hash;
  const code = await codeCard((k) => { gemini.value = k.geminiKey; claude.value = k.claudeKey; });
  if (location.hash !== hash) return; // moved on meanwhile
  const driveStatus = h('p', { class: 'status', role: 'status' }, driveConnected && syncStatus?.message);
  const driveBtn = h('button', { onclick: async () => {
    driveBtn.disabled = true; driveStatus.textContent = '동기화 중…';
    const res = await syncDrive();
    driveBtn.disabled = false;
    driveStatus.textContent = res.ok ? (await store.get('syncStatus')).syncStatus.message : res.error;
    if (res.ok) driveBtn.textContent = '지금 동기화';
  } }, driveConnected ? '지금 동기화' : '드라이브 연결');
  root.replaceChildren(
    h('header', { class: 'head' }, h('button', { class: 'icon', 'aria-label': '첫 화면으로', onclick: () => { location.hash = ''; } }, '←'), h('strong', {}, '설정')),
    h('div', { class: 'body' },
      code,
      h('form', { class: 'card', onsubmit: saveKeys },
        h('h2', {}, 'AI 키'),
        h('p', { class: 'nuance' }, '키는 이 기기에만 저장되고 구글과 Anthropic에만 보내요.'),
        h('label', { for: 'gemini' }, 'Gemini 키 (자막)'), gemini,
        h('label', { for: 'claude' }, 'Claude 키 (번역·표현·채점)'), claude,
        h('button', { class: 'primary' }, '저장'), keyStatus),
      h('section', { class: 'card' },
        h('h2', {}, '구글 드라이브'),
        h('p', { class: 'nuance' }, 'PC와 같은 구글 계정으로 연결하면 저장한 표현과 복습 기록이 합쳐져요.'),
        driveBtn, driveStatus),
      location.hostname === 'localhost' && lockCard()));
}
