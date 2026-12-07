jest.mock('../../src/lib/supabase', () => ({ supabase: { functions: { invoke: jest.fn().mockResolvedValue({}) } } }));
import { supabase } from '../../src/lib/supabase';
import {
  sanitizeParams, logEvent, logScreen, setAnalyticsEnabled, isAnalyticsEnabled, initAnalytics, _peekQueue,
} from '../../src/lib/analytics';

describe('이용 상황 분석 — 개인정보를 내보내지 않는다', () => {
  it('AN-01 메일·긴 숫자·긴 글·이상한 키는 버리고 숫자·짧은 구분값만 남긴다', () => {
    expect(sanitizeParams({
      count: 3, ok: true, kind: 'manaba', 'Bad-Key': 'x',
      email: 'a@kokushikan.ac.jp', student_id: '2433015', body: 'あ'.repeat(41), fn: () => 1,
    })).toEqual({ count: 3, ok: 1, kind: 'manaba' });
  });

  it('AN-02 화면 기록이 쌓이고, 같은 화면이 연달아 오면 한 번만', async () => {
    await initAnalytics();
    logScreen('Home'); logScreen('Home'); logScreen('Timetable');
    const names = _peekQueue().map((e) => e.params.screen_name);
    expect(names).toEqual(['Home', 'Timetable']);
    expect(_peekQueue()[0].params.session_id).toEqual(expect.any(Number));
  });

  it('AN-03 끄면 쌓인 것도 버리고 더 쌓지 않는다', async () => {
    await setAnalyticsEnabled(false);
    expect(await isAnalyticsEnabled()).toBe(false);
    expect(_peekQueue()).toHaveLength(0);
    logEvent('assignment_delete', { count: 2 });
    expect(_peekQueue()).toHaveLength(0);
    await setAnalyticsEnabled(true);
    logEvent('Bad Name', {});
    expect(_peekQueue()).toHaveLength(0);
    expect(supabase.functions.invoke).not.toHaveBeenCalled();
  });
});
