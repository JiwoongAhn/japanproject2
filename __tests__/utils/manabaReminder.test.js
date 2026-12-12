import {
  isOurAddress,
  reminderUrlsFor,
  fieldFromUrl,
  nextReminderStep,
  fillValueFor,
  isNewerCode,
  pollDelayMs,
} from '../../src/utils/manabaReminder';

const T = 'abc123@unipas.app';

describe('manabaReminder', () => {
  test('MR-01 우리 주소 판별', () => {
    expect(isOurAddress(T)).toBe(true);
    expect(isOurAddress(' ABC@UNIPAS.APP ')).toBe(true);
    expect(isOurAddress('me@gmail.com')).toBe(false);
    expect(isOurAddress('')).toBe(false);
  });

  test('MR-02 주소·칸 URL', () => {
    const u = reminderUrlsFor('https://kokushikan.manaba.jp');
    expect(u.m).toBe('https://kokushikan.manaba.jp/ct/home_preferences_reminderaddress_m');
    expect(fieldFromUrl(u.m)).toBe('m');
    expect(fieldFromUrl(u.k + '?x=1')).toBe('k');
    expect(fieldFromUrl(u.overview)).toBe(null);
    expect(reminderUrlsFor(null)).toBe(null);
  });

  test('MR-03 アプリだけ: 새 사용자는 メール 칸으로', () => {
    expect(nextReminderStep({ mode: 'appOnly', token: T, state: { mAddress: 'me@gmail.com', mVerified: true } })).toBe('m');
  });

  test('MR-04 アプリだけ: 携帯만 우리 주소(지금의 기존 사용자)도 メール 칸을 바꾸게', () => {
    expect(nextReminderStep({
      mode: 'appOnly', token: T,
      state: { mAddress: 'me@gmail.com', mVerified: true, kAddress: T, kVerified: true },
    })).toBe('m');
  });

  test('MR-05 アプリだけ: メール 칸이 우리 주소+認証済면 끝 (携帯 칸이 같아도 됨)', () => {
    expect(nextReminderStep({ mode: 'appOnly', token: T, state: { mAddress: T, mVerified: true, kAddress: T, kVerified: true } })).toBe('done');
    expect(nextReminderStep({ mode: 'appOnly', token: T, state: { mAddress: T, mVerified: false } })).toBe('m');
  });

  test('MR-06 メールでも: 携帯 칸 먼저, 그다음 メール 칸', () => {
    expect(nextReminderStep({ mode: 'mailToo', token: T, state: { mAddress: T, mVerified: true } })).toBe('k');
    expect(nextReminderStep({ mode: 'mailToo', token: T, state: { mAddress: T, mVerified: true, kAddress: T, kVerified: true } })).toBe('m');
    expect(nextReminderStep({ mode: 'mailToo', token: T, state: { mAddress: 'me@gmail.com', mVerified: true, kAddress: T, kVerified: true } })).toBe('done');
  });

  test('MR-07 채울 값', () => {
    expect(fillValueFor({ field: 'm', mode: 'appOnly', token: T, original: 'me@gmail.com' })).toBe(T);
    expect(fillValueFor({ field: 'k', mode: 'mailToo', token: T })).toBe(T);
    expect(fillValueFor({ field: 'm', mode: 'mailToo', token: T, original: 'me@gmail.com' })).toBe('me@gmail.com');
    expect(fillValueFor({ field: 'm', mode: 'mailToo', token: T, original: null })).toBe('');
    expect(fillValueFor({ field: 'm', mode: 'mailToo', token: T, original: T })).toBe('');
  });

  test('MR-08 새 코드만 인정 (서버 시각끼리 비교)', () => {
    const base = '2026-12-12T10:00:00Z';
    expect(isNewerCode('2026-12-12T10:01:00Z', base)).toBe(true);
    expect(isNewerCode(base, base)).toBe(false);           // 「設定」 전부터 있던 코드
    expect(isNewerCode('2026-12-12T09:00:00Z', base)).toBe(false);
    expect(isNewerCode('2026-12-12T09:00:00Z', null)).toBe(true);  // 전에 코드가 없었으면 아무 코드나 새 것
    expect(isNewerCode('2026-12-12T09:00:00Z', undefined)).toBe(true); // 재진입
    expect(isNewerCode(null, base)).toBe(false);
    expect(isNewerCode('nope', base)).toBe(false);
  });

  test('MR-09 확인 간격: 처음 2분은 3초, 그 뒤 8초', () => {
    expect(pollDelayMs(0)).toBe(3000);
    expect(pollDelayMs(39)).toBe(3000);
    expect(pollDelayMs(40)).toBe(8000);
  });
});
