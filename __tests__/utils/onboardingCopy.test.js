// __tests__/utils/onboardingCopy.test.js
// 온보딩 문구가 학교 링크에 맞게 분기되는지 (2026-12-02 개편: 5장 + 마지막 장)
import { buildOnboardingCopy, loginTargetsFor } from '../../src/utils/onboardingCopy';
import { universityLinks } from '../../src/constants/universityLinks';

const keys = (c) => c.slides.map((s) => s.key);

describe('buildOnboardingCopy', () => {
  it('O-01: 국사관 = 홈·통지·課題·時間割·評価 5장 + 마지막(1회 로그인·manaba CTA)', () => {
    const c = buildOnboardingCopy(universityLinks.kokushikan);
    expect(keys(c)).toEqual(['home', 'manabaPush', 'assignment', 'timetable', 'review']);
    expect(c.slides[0].subtitle).toContain('お知らせ');
    // AI 요약은 기본 꺼짐 → 「켜면」 이라고만 말한다
    expect(c.slides[1].subtitle).toContain('AI要約をオンにすると');
    expect(c.slides[2]).toMatchObject({ autoAdd: true });
    expect(c.slides[2].subtitle).toContain('自動追加');
    expect(c.slides[2].subtitle).toContain('3日前と前日');
    expect(c.slides[2].subtitle).toContain('過ぎた課題は自動で片付きます');
    expect(c.slides[3].subtitle).toContain('kaede-iから取り込む');
    expect(c.slides[3].title).toContain('空き時間');
    expect(c.slides[4].title).toContain('匿名の掲示板');
    expect(c.finalTitle).toBe('最初の1回だけログイン、\nあとは自動で');
    expect(c.finalLead).toContain('manabaとkaede-i');
    expect(c.finalTargets).toEqual(['manaba', 'kaede-i']);
    expect(c.finalAuto).toBe(true);
    expect(c.showMailConnectCta).toBe(true);
    expect(c.summaryItems).toEqual([
      'manabaのお知らせ・課題が自動で届く',
      '課題の締切を3日前と前日にお知らせ',
      '学校のシステムから時間割を取り込み',
      '講義評価と匿名の掲示板',
    ]);
    // 없어진 「期限超過」·옛 문구가 남아 있지 않다
    expect(JSON.stringify(c)).not.toMatch(/コピペ|一覧でお知らせ|期限超過/);
  });

  it('O-02: 쿠키유지만 되는 학교(nbu) = manaba 장 없음, 스크린샷 가져오기, "자동" 약속 안 함', () => {
    const c = buildOnboardingCopy(universityLinks.nbu);
    expect(keys(c)).toEqual(['home', 'assignment', 'timetable', 'review']);
    expect(c.slides[0].subtitle).not.toContain('お知らせ');
    expect(c.slides[1]).toMatchObject({ key: 'assignment', title: '課題の締切、\n3日前と前日にお知らせ', autoAdd: false });
    expect(c.slides[1].subtitle).not.toContain('自動追加');
    expect(c.slides[2].subtitle).toContain('スクショ');
    expect(c.finalTitle).toBe('学校のシステムに、\nアプリからそのまま');
    expect(c.finalTargets).toEqual(['UNIPA']);
    expect(c.finalLead).toContain('UNIPA');
    expect(c.finalLead).not.toContain('自動');
    expect(c.finalAuto).toBe(false);
    expect(c.showMailConnectCta).toBe(false);
    expect(c.summaryItems).toContain('スクショで時間割をまとめて登録');
    expect(c.summaryItems.join()).not.toContain('manaba');
  });

  it('O-02b: 자동입력 검증 대기 학교(kanagawa-u) = "자동" 약속 안 함', () => {
    const c = buildOnboardingCopy(universityLinks['kanagawa-u']);
    expect(c.finalTitle).toBe('学校のシステムに、\nアプリからそのまま');
    expect(c.finalLead).toContain('WebClassは');
    expect(c.finalLead).not.toContain('自動');
    expect(c.finalAuto).toBe(false);
    expect(c.showMailConnectCta).toBe(false);
  });

  it('O-03: autoLoginHosts 있는 비-manaba 학교 = 「最初の1回だけ」 + 자동', () => {
    const c = buildOnboardingCopy({
      homepageUrl: 'https://x', lmsUrl: 'https://lms.x', lmsLabel: 'UNIPA', autoLoginHosts: ['lms.x'],
    });
    expect(c.finalTitle).toBe('最初の1回だけログイン、\nあとは自動で');
    expect(c.finalLead).toContain('UNIPAへのログイン');
    expect(c.finalAuto).toBe(true);
    // manaba 가 없으니 「お知らせ·課題가 자동」은 약속하지 않는다
    expect(c.summaryItems.join()).not.toContain('manaba');
  });

  it('O-03b: manaba 학교 중 kaede 전용 파서 없는 곳(toyo) = 스크린샷 + 課題 자동 추가', () => {
    const c = buildOnboardingCopy(universityLinks.toyo);
    expect(c.slides.find((s) => s.key === 'timetable').subtitle).toContain('スクショ');
    expect(keys(c)).toContain('manabaPush');
    expect(c.slides.find((s) => s.key === 'assignment').autoAdd).toBe(true);
    expect(c.showMailConnectCta).toBe(true);
  });

  it('O-04: 홈페이지만 있는 학교(nihon-u) = 로그인 없음 → 「準備はこれだけ」, 요약 3항목', () => {
    const c = buildOnboardingCopy(universityLinks['nihon-u']);
    expect(keys(c)).toEqual(['home', 'assignment', 'timetable', 'review']);
    expect(c.finalTitle).toBe('準備はこれだけ！');
    expect(c.finalTargets).toEqual([]);
    expect(c.summaryItems).toHaveLength(3);
    expect(c.showMailConnectCta).toBe(false);
  });

  it('O-05: links가 없어도 크래시 없이 최소 구성', () => {
    const c = buildOnboardingCopy(undefined);
    expect(keys(c)).toEqual(['home', 'assignment', 'timetable', 'review']);
  });

  it('O-06: loginTargetsFor 는 manaba/LMS 라벨 + 포털 라벨 순', () => {
    expect(loginTargetsFor(universityLinks.kokushikan)).toEqual(['manaba', 'kaede-i']);
    expect(loginTargetsFor(universityLinks.dendai)).toEqual(['UNIPA']);
    expect(loginTargetsFor({})).toEqual([]);
  });
});

describe('buildQuickStartSteps (2026-12-11 경량화)', () => {
  const { buildQuickStartSteps } = require('../../src/utils/onboardingCopy');
  it('QS-01: 국사관 = manaba → 時間割(kaede-i) 2단계', () => {
    const q = buildQuickStartSteps(universityLinks.kokushikan);
    expect(q.title).toBe('はじめの2ステップ');
    expect(q.steps.map((s) => s.key)).toEqual(['manaba', 'timetable']);
    expect(q.steps[1].sub).toContain('kaede-iから自動');
    expect(q.cta).toBe('1からはじめる');
    expect(q.showDeviceOnlyNote).toBe(true);
  });
  it('QS-02: manaba 없는 학교 = 時間割(스크린샷) 1단계', () => {
    const q = buildQuickStartSteps({ homepageUrl: 'https://example.ac.jp' });
    expect(q.title).toBe('はじめの1ステップ');
    expect(q.steps.map((s) => s.key)).toEqual(['timetable']);
    expect(q.steps[0].sub).toContain('スクショ');
    expect(q.cta).toBe('はじめる');
    expect(q.showDeviceOnlyNote).toBe(false);
  });
  it('QS-03: 링크 정보가 없어도 깨지지 않는다', () => {
    expect(buildQuickStartSteps(undefined).steps).toHaveLength(1);
  });
});
