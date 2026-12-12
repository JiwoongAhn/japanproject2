// manaba 연결 화면의 흐름 전체를 시나리오로 돌려 본다 (2026-12-12)
// 화면(ManabaReminderSetupScreen)은 planForPage·planForPoll 의 결과를 실행만 하므로,
// 여기서 「manaba 페이지 → 앱 판단 → 학생 버튼 → 다음 페이지」를 차례로 흉내 내면 실제 흐름과 같다.
import { planForPage, planForPoll } from '../../src/utils/manabaReminder';

const T = 'abc123@unipas.app';
const ORIGIN = 'https://kokushikan.manaba.jp';
const OVERVIEW = `${ORIGIN}/ct/home_preferences_reminder`;
const M = `${ORIGIN}/ct/home_preferences_reminderaddress_m`;
const K = `${ORIGIN}/ct/home_preferences_reminderaddress_k`;

// 화면이 들고 있는 상태를 흉내 낸다
function makeScreen(mode, original = null) {
  return { mode, original, pendingCode: null, field: 'm', phase: 'loading', baseline: undefined, lastCodeAt: null };
}
function onPage(s, msg) {
  const plan = planForPage({ msg, mode: s.mode, token: T, original: s.original, pendingCode: s.pendingCode, field: s.field });
  if (plan.saveOriginal) s.original = plan.saveOriginal;
  if (plan.field) s.field = plan.field;
  if (plan.phase) s.phase = plan.phase;
  return plan;
}
function onPoll(s, row) {
  const plan = planForPoll({ phase: s.phase, row, baseline: s.baseline, lastCodeAt: s.lastCodeAt });
  if (plan.action === 'fill' || plan.action === 'refill') {
    s.lastCodeAt = plan.at;
    s.pendingCode = plan.code;
    if (plan.action === 'fill') s.phase = 'code';
  }
  return plan;
}

describe('manaba 연결 흐름 시나리오', () => {
  test('MR-S1 새 사용자 (アプリだけ): 첫 화면 → メール칸 → 設定 → 코드 대기 → 자동 입력 → 認証 → 완료', () => {
    const s = makeScreen('appOnly');
    // ① 첫 화면: メール 칸 = 학교 메일, 携帯 칸 비어 있음
    expect(onPage(s, { kind: 'overview', url: OVERVIEW, mAddress: 'u@kokushikan.ac.jp', mVerified: true })).toEqual({ goTo: 'm' });
    // ② メール 칸 설정 화면: 원래 주소 기억 + 우리 주소 채우기
    const p2 = onPage(s, { kind: 'addressForm', url: M, inputValue: 'u@kokushikan.ac.jp' });
    expect(p2.saveOriginal).toBe('u@kokushikan.ac.jp');
    expect(p2.fill).toEqual({ kind: 'address', value: T });
    expect(p2.newBaseline).toBe(true);
    s.baseline = null; // 서버에 예전 코드 없음
    // ③ 학생이 「設定」 → 코드 화면
    expect(onPage(s, { kind: 'codeForm', url: M, pendingAddress: T })).toEqual({ phase: 'waitingCode' });
    // ④ 기다리는 동안: 아직 코드 없음 → 아무것도 안 함
    expect(onPoll(s, { pending_code: null, code_received_at: null }).action).toBe('none');
    // ⑤ 코드 도착 → 자동 입력
    expect(onPoll(s, { pending_code: '482917', code_received_at: '2026-12-12T10:03:00Z' })).toEqual({ action: 'fill', code: '482917', at: '2026-12-12T10:03:00Z' });
    expect(s.phase).toBe('code');
    // ⑥ 학생이 「認証する」 → 서버가 인증완료 메일로 코드 지움 → 첫 화면 확인
    expect(onPoll(s, { pending_code: null, code_received_at: null }).action).toBe('verified');
    // ⑦ 첫 화면: メール 칸 = 우리 주소 + 認証済 → 완료
    expect(onPage(s, { kind: 'overview', url: OVERVIEW, mAddress: T, mVerified: true })).toEqual({ phase: 'done' });
  });

  test('MR-S2 지금의 기존 사용자 (携帯만 우리 주소): メール칸만 바꾸면 완료, 두 칸 다 우리 주소여도 OK', () => {
    const s = makeScreen('appOnly');
    expect(onPage(s, { kind: 'overview', url: OVERVIEW, mAddress: 'me@gmail.com', mVerified: true, kAddress: T, kVerified: true })).toEqual({ goTo: 'm' });
    const p = onPage(s, { kind: 'addressForm', url: M, inputValue: 'me@gmail.com' });
    expect(p.saveOriginal).toBe('me@gmail.com');
    expect(p.fill.value).toBe(T);
    expect(onPage(s, { kind: 'overview', url: OVERVIEW, mAddress: T, mVerified: true, kAddress: T, kVerified: true })).toEqual({ phase: 'done' });
  });

  test('MR-S3 예전에 쓰다 만 코드가 서버에 남아 있으면 채우지 않고 새 코드를 기다린다', () => {
    const s = makeScreen('appOnly');
    onPage(s, { kind: 'addressForm', url: M, inputValue: 'me@gmail.com' });
    s.baseline = '2026-12-01T09:00:00Z'; // 11일 전 코드
    onPage(s, { kind: 'codeForm', url: M, pendingAddress: T });
    expect(onPoll(s, { pending_code: '111111', code_received_at: '2026-12-01T09:00:00Z' }).action).toBe('none');
    expect(onPoll(s, { pending_code: '222222', code_received_at: '2026-12-12T10:03:00Z' }).code).toBe('222222');
  });

  test('MR-S4 「コードを再送」: 더 새 코드가 오면 바꿔 넣는다', () => {
    const s = makeScreen('appOnly');
    s.baseline = null;
    onPage(s, { kind: 'codeForm', url: M, pendingAddress: T });
    onPoll(s, { pending_code: '111111', code_received_at: '2026-12-12T10:01:00Z' });
    expect(onPoll(s, { pending_code: '111111', code_received_at: '2026-12-12T10:01:00Z' }).action).toBe('none');
    expect(onPoll(s, { pending_code: '333333', code_received_at: '2026-12-12T10:06:00Z' })).toEqual({ action: 'refill', code: '333333', at: '2026-12-12T10:06:00Z' });
    expect(s.pendingCode).toBe('333333');
  });

  test('MR-S5 앱을 닫았다가 알림으로 다시 들어옴: 코드 화면이 바로 열리면 서버의 코드를 채운다', () => {
    const s = makeScreen('appOnly'); // baseline undefined (주소 화면을 안 거침)
    expect(onPage(s, { kind: 'codeForm', url: M, pendingAddress: T }).phase).toBe('waitingCode');
    expect(onPoll(s, { pending_code: '482917', code_received_at: '2026-12-12T09:00:00Z' }).action).toBe('fill');
  });

  test('MR-S6 メールでも受け取る: 携帯칸(앱 코드 자동) → メール칸(원래 주소, 본인 메일 코드) → 완료', () => {
    const s = makeScreen('mailToo', 'me@gmail.com');
    expect(onPage(s, { kind: 'overview', url: OVERVIEW, mAddress: T, mVerified: true })).toEqual({ goTo: 'k' });
    expect(onPage(s, { kind: 'addressForm', url: K, inputValue: '' }).fill.value).toBe(T);
    expect(onPage(s, { kind: 'codeForm', url: K, pendingAddress: T }).phase).toBe('waitingCode');
    // 携帯 완료 → メール 칸
    expect(onPage(s, { kind: 'overview', url: OVERVIEW, mAddress: T, mVerified: true, kAddress: T, kVerified: true })).toEqual({ goTo: 'm' });
    const pm = onPage(s, { kind: 'addressForm', url: M, inputValue: T });
    expect(pm.saveOriginal).toBeUndefined(); // 우리 주소를 원래 주소로 덮어쓰지 않음
    expect(pm.fill.value).toBe('me@gmail.com');
    // 본인 메일로 가는 코드 → 직접 입력 (키보드 위 제안)
    expect(onPage(s, { kind: 'codeForm', url: M, pendingAddress: 'me@gmail.com' })).toEqual({ phase: 'manualCode', fill: { kind: 'code', value: null } });
    // 仮保存 주소를 못 읽어도 メール칸이면 직접 입력으로
    expect(onPage(s, { kind: 'codeForm', url: M }).phase).toBe('manualCode');
    expect(onPage(s, { kind: 'overview', url: OVERVIEW, mAddress: 'me@gmail.com', mVerified: true, kAddress: T, kVerified: true })).toEqual({ phase: 'done' });
  });

  test('MR-S7 로그인 직후 manaba 홈 등 다른 페이지 → 첫 화면으로', () => {
    const s = makeScreen('appOnly');
    expect(onPage(s, { kind: 'other', url: `${ORIGIN}/ct/home` })).toEqual({ goTo: 'overview' });
  });

  test('MR-S8 이미 アプリだけ로 끝난 사람이 다시 열면 바로 완료', () => {
    const s = makeScreen('appOnly');
    expect(onPage(s, { kind: 'overview', url: OVERVIEW, mAddress: T, mVerified: true })).toEqual({ phase: 'done' });
  });
});
