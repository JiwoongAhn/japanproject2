/**
 * @jest-environment jsdom
 */
// manaba 리마인더 화면 주입 스크립트 — 사용자 폰 스크린샷(2026-12-12)의 글자·배치를 본뜬 골격으로 확인한다.
// (실제 HTML 은 로그인 뒤라 못 받았다. 실기에서 어긋나면 이 골격을 실제 구조로 고칠 것)
import {
  PROBE_REMINDER_PAGE_JS,
  buildFillAddressJS,
  buildFillCodeJS,
} from '../../src/utils/manabaReminderScripts';

const HEADER = `<div class="header"><a href="/ct/home">安 智雄</a> | <a href="/ct/home_preferences">設定</a> | <a href="/ct/logout">ログアウト</a></div>`;

const OVERVIEW = `${HEADER}
<h1>リマインダ設定</h1>
<table>
  <tr><th>リマインダメール</th><td><input type=radio checked>受信する</td></tr>
  <tr><th>メールアドレス</th><td>me.test@gmail.com<a href="/ct/home_preferences_reminderaddress_m">設定を変更する</a><span>認証済</span></td></tr>
  <tr><th>携帯メールアドレス</th><td>abc123@unipas.app<a href="/ct/home_preferences_reminderaddress_k">設定を変更する</a><span>認証済</span></td></tr>
</table>
<h2>リマインダ種類別設定</h2>
<input type=submit value="保存">`;

const ADDRESS_FORM = `${HEADER}
<h1>メールアドレス設定</h1>
<form><table><tr><th>メールアドレス</th><td><input type="text" name="address" value="me.test@gmail.com"></td></tr></table>
<input type=submit value="設定"><input type=submit value="キャンセル"></form>`;

const CODE_FORM = `${HEADER}
<h1>メールアドレス設定 - 認証コード入力</h1>
<p>認証コードを送信しました。</p>
<p>仮保存中のアドレス: abc123@unipas.app <a href="#">別のメールアドレスを入力する</a></p>
<form><table><tr><th>認証コード</th><td><input type="text" name="code"><input type=submit value="認証する"><input type=submit value="コードを再送"></td></tr></table>
<input type=submit value="キャンセル"></form>`;

function run(js) {
  // eslint-disable-next-line no-new-func
  new Function(js)();
}

function probe(html, path) {
  window.history.pushState({}, '', path);
  document.body.innerHTML = html;
  const post = jest.fn();
  window.ReactNativeWebView = { postMessage: post };
  run(PROBE_REMINDER_PAGE_JS);
  return JSON.parse(post.mock.calls[0][0]);
}

beforeAll(() => {
  Element.prototype.scrollIntoView = jest.fn();
});
beforeEach(() => {
  window.ReactNativeWebView = { postMessage: jest.fn() };
});
const lastMsg = () => JSON.parse(window.ReactNativeWebView.postMessage.mock.calls.slice(-1)[0][0]);

describe('manaba 리마인더 주입 스크립트', () => {
  test('MRS-01 첫 화면: 두 칸의 주소·認証済를 읽는다', () => {
    const m = probe(OVERVIEW, '/ct/home_preferences_reminder');
    expect(m.kind).toBe('overview');
    expect(m.mAddress).toBe('me.test@gmail.com');
    expect(m.mVerified).toBe(true);
    expect(m.kAddress).toBe('abc123@unipas.app');
    expect(m.kVerified).toBe(true);
  });

  test('MRS-02 주소 입력 화면: 원래 값을 읽는다', () => {
    const m = probe(ADDRESS_FORM, '/ct/home_preferences_reminderaddress_m');
    expect(m.kind).toBe('addressForm');
    expect(m.inputValue).toBe('me.test@gmail.com');
  });

  test('MRS-03 인증코드 화면: 仮保存 주소를 읽는다', () => {
    const m = probe(CODE_FORM, '/ct/home_preferences_reminderaddress_m');
    expect(m.kind).toBe('codeForm');
    expect(m.pendingAddress).toBe('abc123@unipas.app');
  });

  test('MRS-04 주소 채우기: 칸만 바꾸고, 머리말 「設定」 링크가 아니라 「設定」 버튼을 강조', () => {
    window.history.pushState({}, '', '/ct/home_preferences_reminderaddress_m');
    document.body.innerHTML = ADDRESS_FORM;
    run(buildFillAddressJS('abc123@unipas.app'));
    expect(document.querySelector('input[name=address]').value).toBe('abc123@unipas.app');
    expect(document.querySelector('input[value="設定"]').style.outline).toContain('3px');
    expect(document.querySelector('.header a[href="/ct/home_preferences"]').style.outline).toBe('');
    expect(lastMsg()).toEqual({ type: 'fillResult', target: 'address', ok: true });
  });

  test('MRS-07 칸을 못 찾으면 앱에 실패를 알린다 (앱은 복사 안내로 바꿈)', () => {
    document.body.innerHTML = `${HEADER}<h1>メールアドレス設定</h1><p>メンテナンス中</p>`;
    run(buildFillAddressJS('abc123@unipas.app'));
    expect(lastMsg()).toEqual({ type: 'fillResult', target: 'address', ok: false });
    document.body.innerHTML = `${HEADER}<h1>認証コード入力</h1>`;
    run(buildFillCodeJS('482917'));
    expect(lastMsg()).toEqual({ type: 'fillResult', target: 'code', ok: false });
  });

  test('MRS-05 코드 채우기: one-time-code 표시 + 값 + 認証する 강조', () => {
    document.body.innerHTML = CODE_FORM;
    run(buildFillCodeJS('482917'));
    const input = document.querySelector('input[name=code]');
    expect(input.value).toBe('482917');
    expect(input.getAttribute('autocomplete')).toBe('one-time-code');
    expect(document.querySelector('input[value="認証する"]').style.outline).toContain('3px');
  });

  test('MRS-06 코드 없이: 표시만 붙이고 값은 비워 둔다 (본인 메일로 오는 코드)', () => {
    document.body.innerHTML = CODE_FORM;
    run(buildFillCodeJS(null));
    const input = document.querySelector('input[name=code]');
    expect(input.value).toBe('');
    expect(input.getAttribute('autocomplete')).toBe('one-time-code');
  });
});
