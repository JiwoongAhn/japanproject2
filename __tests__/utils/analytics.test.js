import { sanitizeParams, logEvent, logScreen, setAnalyticsEnabled, isAnalyticsEnabled } from '../../src/lib/analytics';

describe('이용 상황 분석 — 개인정보를 내보내지 않는다', () => {
  it('AN-01 메일·긴 숫자·긴 글은 버리고 숫자·짧은 구분값만 남긴다', () => {
    expect(sanitizeParams({
      count: 3, ok: true, kind: 'manaba',
      email: 'a@kokushikan.ac.jp', studentId: '2433015', body: 'あ'.repeat(41), fn: () => 1,
    })).toEqual({ count: 3, ok: 1, kind: 'manaba' });
  });
  it('AN-02 네이티브 모듈이 없어도(Jest) 오류 없이 지나간다', async () => {
    expect(() => logScreen('Home')).not.toThrow();
    expect(() => logEvent('x', { a: 1 })).not.toThrow();
    await setAnalyticsEnabled(false);
    expect(await isAnalyticsEnabled()).toBe(false);
    await setAnalyticsEnabled(true);
    expect(await isAnalyticsEnabled()).toBe(true);
  });
});
