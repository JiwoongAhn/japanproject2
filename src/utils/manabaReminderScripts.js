// manaba 리마인더 화면에 주입하는 JS (ManabaReminderSetupScreen 전용, 2026-12-12)
//
// manaba 화면 실측(2026-12-12, 사용자 폰 스크린샷):
//   ① 리마인더 설정 첫 화면 /ct/home_preferences_reminder
//      표의 줄 「メールアドレス」 「携帯メールアドレス」 = 주소 + 「設定を変更する」 링크 + 「認証済」
//   ② 주소 입력 화면 /ct/home_preferences_reminderaddress_m (또는 _k)
//      제목 「メールアドレス設定」, 입력칸 1개, 버튼 「設定」 「キャンセル」
//   ③ 인증코드 입력 화면 (설정을 누른 직후)
//      제목 「メールアドレス設定 - 認証コード入力」, 「仮保存中のアドレス: …」,
//      입력칸 「認証コード」, 버튼 「認証する」 「コードを再送」, 아래 「キャンセル」
// HTML 구조는 직접 못 봐서 글자 기준으로 찾는다. 못 찾아도 화면은 그대로 보이므로 무해하다.
// 제출(설정·認証する)은 학생이 직접 누른다 — 앱은 칸만 채우고 버튼을 강조한다.

// manaba 초록 (페이지 상단 띠 #A8CD60 보다 진한 테두리용) — 강조 표시에 쓴다
const HL = '#649A2E';
const HL_BG = '#F2FCE3';

// 공용 도우미 (각 스크립트 앞에 붙임)
const HELPERS = `
  function txt(el){ return (el && (el.textContent || el.value || '') || '').replace(/\\s+/g,''); }
  function emailIn(s){ var m = String(s||'').match(/[A-Za-z0-9._%+"-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}/); return m ? m[0] : ''; }
  function textInputs(root){
    var all = (root || document).querySelectorAll('input');
    var out = [];
    for (var i = 0; i < all.length; i++) {
      var t = (all[i].getAttribute('type') || 'text').toLowerCase();
      if (t === 'text' || t === 'email' || t === 'tel' || t === 'number') out.push(all[i]);
    }
    return out;
  }
  // 버튼 우선 — 머리말의 「設定」 링크(안 智雄 | 設定 | ログアウト)를 잘못 잡지 않게 링크는 맨 나중
  function findButton(label){
    var sels = ['input[type=submit],input[type=button],button', 'a'];
    for (var s = 0; s < sels.length; s++) {
      var c = document.querySelectorAll(sels[s]);
      for (var i = 0; i < c.length; i++) { if (txt(c[i]) === label) return c[i]; }
    }
    return null;
  }
  function setValue(input, v){
    try {
      var proto = Object.getPrototypeOf(input);
      var desc = Object.getOwnPropertyDescriptor(proto, 'value');
      if (desc && desc.set) desc.set.call(input, v); else input.value = v;
    } catch (e) { input.value = v; }
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function mark(el){
    if (!el) return;
    el.style.outline = '3px solid ${HL}';
    el.style.outlineOffset = '2px';
    el.style.borderRadius = '4px';
  }
  function codeInput(){
    // 「認証コード」 라벨이 있는 줄의 입력칸
    var cells = document.querySelectorAll('th,td,label,span,div');
    for (var i = 0; i < cells.length; i++) {
      var t = txt(cells[i]);
      if (t === '認証コード') {
        var row = cells[i].closest('tr') || cells[i].parentElement;
        var ins = textInputs(row);
        if (ins.length) return ins[0];
      }
    }
    return null;
  }
`;

// 지금 화면이 어떤 상태인지 읽어서 앱으로 보낸다 → { type:'reminderPage', kind, ... }
//   kind: 'overview' | 'addressForm' | 'codeForm' | 'other'
export const PROBE_REMINDER_PAGE_JS = `
(function(){
  try {
    ${HELPERS}
    var body = txt(document.body);
    var msg = { type: 'reminderPage', url: location.href, kind: 'other' };
    var authBtn = findButton('認証する');
    if (authBtn || (body.indexOf('認証コード入力') !== -1 && codeInput())) {
      msg.kind = 'codeForm';
      var i = body.indexOf('仮保存中のアドレス');
      msg.pendingAddress = i === -1 ? '' : emailIn(body.slice(i, i + 200));
    } else if (/home_preferences_reminderaddress_[mk]/.test(location.href) && findButton('設定')) {
      msg.kind = 'addressForm';
      var ins = textInputs(document);
      msg.inputValue = ins.length ? (ins[0].value || '') : '';
    } else if (/home_preferences_reminder(\\?|#|$)/.test(location.href) || body.indexOf('リマインダ種類別設定') !== -1) {
      msg.kind = 'overview';
      var rows = document.querySelectorAll('tr');
      for (var r = 0; r < rows.length; r++) {
        var cells = rows[r].querySelectorAll('th,td');
        if (cells.length < 2) continue;
        var label = txt(cells[0]);
        var val = cells[cells.length - 1].textContent || '';
        if (label === 'メールアドレス') { msg.mAddress = emailIn(val); msg.mVerified = val.indexOf('認証済') !== -1; }
        if (label === '携帯メールアドレス') { msg.kAddress = emailIn(val); msg.kVerified = val.indexOf('認証済') !== -1; }
      }
    }
    window.ReactNativeWebView.postMessage(JSON.stringify(msg));
  } catch (e) {}
})();
true;
`;

// 주소 입력 화면: 칸을 채우고(빈 값이면 그대로) 「設定」 버튼을 강조. 키보드가 뜨지 않게 focus 하지 않는다.
export function buildFillAddressJS(value) {
  return `
(function(){
  try {
    ${HELPERS}
    var ins = textInputs(document);
    var input = ins.length ? ins[0] : null;
    var v = ${JSON.stringify(String(value || ''))};
    if (input && v) {
      setValue(input, v);
      input.style.border = '2px solid ${HL}';
      input.style.backgroundColor = '${HL_BG}';
    }
    var btn = findButton('設定');
    mark(btn);
    (btn || input || document.body).scrollIntoView({ block: 'center' });
    // 앱에 결과를 알린다 → 못 채웠으면 앱이 「コピー」로 직접 붙여 넣는 안내로 바꾼다
    var ok = !!input && (!v || input.value === v);
    window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'fillResult', target: 'address', ok: ok }));
  } catch (e) {
    try { window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'fillResult', target: 'address', ok: false })); } catch (e2) {}
  }
})();
true;
`;
}

// 인증코드 화면: 칸에 「인증코드 칸」 표시(키보드 위 코드 제안용)를 붙이고, 코드가 있으면 채운 뒤 「認証する」 강조
export function buildFillCodeJS(code) {
  return `
(function(){
  try {
    ${HELPERS}
    var input = codeInput();
    if (input) {
      input.setAttribute('autocomplete', 'one-time-code');
      input.setAttribute('inputmode', 'numeric');
      var c = ${JSON.stringify(String(code || ''))};
      if (c) {
        setValue(input, c);
        input.style.border = '2px solid ${HL}';
        input.style.backgroundColor = '${HL_BG}';
      }
    }
    var btn = findButton('認証する');
    mark(btn);
    (btn || input || document.body).scrollIntoView({ block: 'center' });
    var okc = !!input && (!c || input.value === c);
    window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'fillResult', target: 'code', ok: okc }));
  } catch (e) {
    try { window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'fillResult', target: 'code', ok: false })); } catch (e2) {}
  }
})();
true;
`;
}
