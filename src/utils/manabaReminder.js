// manaba 리마인더(통지 메일) 연결 — 화면(ManabaReminderSetupScreen)이 쓰는 순수 함수 모음 (2026-12-12 경량화)
//
// manaba 「リマインダ設定」에는 주소 칸이 2개 있다.
//   m = 「メールアドレス」       /ct/home_preferences_reminderaddress_m
//   k = 「携帯メールアドレス」   /ct/home_preferences_reminderaddress_k
// 두 칸 모두 우리 주소({token}@unipas.app)여도 앱 통지는 1번만 온다 (사용자 실측 2026-12-12).
//
// 받는 방법(mode)
//   appOnly (기본·추천) = m 칸을 우리 주소로 → 앱으로 1번만. 원래 주소는 기기에만 기억해 둔다.
//   mailToo            = k 칸에 우리 주소, m 칸은 원래 주소 → 메일과 앱으로 2번.

export const RECEIVE_MODES = ['appOnly', 'mailToo'];

// 바꾸기 전 「メールアドレス」 칸에 있던 주소 — 이 폰 안에만 저장 (메일로도 받기로 되돌릴 때 다시 채움)
export const ORIGINAL_MAIL_KEY = 'manaba_original_mail_v1';

const FORWARD_DOMAIN = '@unipas.app';

export function isOurAddress(addr) {
  return String(addr || '').trim().toLowerCase().endsWith(FORWARD_DOMAIN);
}

// manaba origin → 리마인더 관련 주소 3개
export function reminderUrlsFor(origin) {
  if (!origin) return null;
  return {
    overview: `${origin}/ct/home_preferences_reminder`,
    m: `${origin}/ct/home_preferences_reminderaddress_m`,
    k: `${origin}/ct/home_preferences_reminderaddress_k`,
  };
}

// 주소 입력 화면 URL → 어느 칸인지 ('m' | 'k' | null)
export function fieldFromUrl(url) {
  const m = String(url || '').match(/home_preferences_reminderaddress_([mk])\b/);
  return m ? m[1] : null;
}

const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

/**
 * 리마인더 설정 첫 화면(두 칸의 현재 주소·認証済 여부)을 보고 다음에 할 일을 정한다.
 * @param {{mode:string, token:string, state:{mAddress?:string,mVerified?:boolean,kAddress?:string,kVerified?:boolean}}} p
 * @returns {'done' | 'm' | 'k'}  done = 원하는 상태가 이미 됨 / m·k = 그 칸 설정 화면으로
 */
export function nextReminderStep({ mode, token, state }) {
  const s = state || {};
  const mOurs = same(s.mAddress, token);
  const kOurs = same(s.kAddress, token);
  if (mode === 'mailToo') {
    // 앱 알림이 끊기지 않게 携帯 칸부터 우리 주소로
    if (!kOurs || !s.kVerified) return 'k';
    // 그다음 メール 칸을 원래 주소로 (비어 있거나 아직 우리 주소면)
    if (!s.mAddress || mOurs || !s.mVerified) return 'm';
    return 'done';
  }
  // appOnly: メール 칸이 우리 주소 + 認証済 면 끝 (携帯 칸이 우리 주소여도 1번만 오므로 그대로 둔다)
  if (mOurs && s.mVerified) return 'done';
  return 'm';
}

/**
 * 주소 입력 칸에 앱이 채워 둘 값. '' = 채우지 않음(학생이 직접 입력).
 */
export function fillValueFor({ field, mode, token, original }) {
  if (field === 'k') return token || '';
  if (mode === 'mailToo') return isOurAddress(original) ? '' : (original || '');
  return token || '';
}

/**
 * 서버에 있는 인증코드가 이번에 새로 온 것인지 (예전에 쓰다 만 코드를 채우지 않게).
 * 폰 시계가 틀린 사람도 있어서, 폰 시각이 아니라 서버 시각끼리 비교한다.
 * @param {string|null} codeReceivedAt  지금 서버에 있는 코드의 도착 시각
 * @param {string|null|undefined} baselineIso  「設定」 전에 서버에 있던 코드의 도착 시각 (없으면 null)
 *        undefined = 기준을 못 정함(재진입 등) → 서버에 있는 코드를 그대로 인정
 */
export function isNewerCode(codeReceivedAt, baselineIso) {
  if (!codeReceivedAt) return false;
  const t = Date.parse(codeReceivedAt);
  if (Number.isNaN(t)) return false;
  if (baselineIso === undefined || baselineIso === null) return true;
  const b = Date.parse(baselineIso);
  if (Number.isNaN(b)) return true;
  return t > b;
}

// 코드 확인 간격 — 처음 2분은 3초마다(대부분 이 안에 온다), 그 뒤는 8초마다.
// 한 교실에서 수십 명이 동시에 설정해도 서버 부담이 커지지 않게 (2026-12-12)
export const POLL_FAST_MS = 3000;
export const POLL_SLOW_MS = 8000;
export const POLL_FAST_COUNT = 40;
export function pollDelayMs(attempt) {
  return attempt < POLL_FAST_COUNT ? POLL_FAST_MS : POLL_SLOW_MS;
}

/**
 * manaba 페이지를 읽은 결과(PROBE_REMINDER_PAGE_JS) → 앱이 할 일. 화면은 이 결과를 그대로 실행만 한다.
 * @returns {{ phase?:string, goTo?:'overview'|'m'|'k', field?:'m'|'k',
 *            fill?:{kind:'address'|'code', value:string|null}, saveOriginal?:string, newBaseline?:boolean }}
 *   newBaseline = 「設定」 전에 서버에 있던 코드 시각을 새로 기준으로 잡을 것
 */
export function planForPage({ msg, mode, token, original, pendingCode, field: currentField }) {
  const kind = msg?.kind;
  if (kind === 'overview') {
    const step = nextReminderStep({ mode, token, state: msg });
    return step === 'done' ? { phase: 'done' } : { goTo: step };
  }
  if (kind === 'addressForm') {
    const field = fieldFromUrl(msg.url) || 'm';
    const plan = { phase: 'address', field, newBaseline: true };
    let orig = original;
    if (field === 'm' && mode === 'appOnly' && msg.inputValue && !isOurAddress(msg.inputValue)) {
      plan.saveOriginal = msg.inputValue;
      orig = msg.inputValue;
    }
    plan.fill = { kind: 'address', value: fillValueFor({ field, mode, token, original: orig }) };
    return plan;
  }
  if (kind === 'codeForm') {
    // 仮保存 주소가 보이면 그걸로, 안 보이면 지금 다루는 칸으로 판단
    // (메일로도 받기의 メール 칸만 본인 메일로 코드가 간다)
    const ours = msg.pendingAddress
      ? isOurAddress(msg.pendingAddress)
      : !(mode === 'mailToo' && currentField === 'm');
    if (!ours) return { phase: 'manualCode', fill: { kind: 'code', value: null } };
    if (pendingCode) return { phase: 'code', fill: { kind: 'code', value: pendingCode } };
    return { phase: 'waitingCode' };
  }
  // 로그인 직후 manaba 홈 등 → 리마인더 설정 첫 화면으로
  return { goTo: 'overview' };
}

/**
 * 서버의 내 전달 설정 한 줄(pending_code, code_received_at) → 할 일
 * @returns {{ action:'fill'|'refill'|'verified'|'none', code?:string, at?:string }}
 *   verified = 코드를 넣은 뒤 서버가 코드를 지움(인증완료 메일 도착) → 첫 화면에서 확인
 */
export function planForPoll({ phase, row, baseline, lastCodeAt }) {
  const code = row?.pending_code || null;
  const at = row?.code_received_at || null;
  if (phase === 'waitingCode') {
    if (code && isNewerCode(at, baseline)) return { action: 'fill', code, at };
    return { action: 'none' };
  }
  if (phase === 'code') {
    if (code && at !== lastCodeAt && isNewerCode(at, baseline)) return { action: 'refill', code, at };
    if (!code && lastCodeAt) return { action: 'verified' };
  }
  return { action: 'none' };
}
