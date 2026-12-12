// 온보딩 문구 — 학교 링크(universityLinks[id])에 따라 슬라이드·요약·CTA를 결정하는 순수 함수
//
// 2026-12-02 개편(1.0.5): 기능 하나에 한 장 → 「학생이 얻는 것」 6장
//   ① 홈 ② manaba 통지(manaba 학교만) ③ 課題 ④ 時間割+空き時間合わせ ⑤ 講義評価+掲示板 ⑥ 마지막(1회 로그인+시작)
//   예전의 「1회 로그인」 장과 「요약」 장은 마지막 한 장으로 합쳤다.
//
// 예전엔 manaba / kaede-i / 一括取り込み 문구가 모든 학교에 고정 노출됐다(국사관 기준).
// 타 대학 학생에겐 없는 기능을 약속하는 셈이라, 그 학교에 실제로 있는 것만 말한다.
//   - timetableUrl 있음  → 학교 시스템에서 버튼으로 가져오기(국사관 kaede-i) / 없음 → 스크린샷 AI 읽기(전 학교)
//   - manabaUrl 있음     → 課題 자동 추가(+마감 전날 알림) / 없음 → 마감 전날 알림만
//   - manabaUrl 없음     → お知らせ 푸시 슬라이드·CTA 제거
//   - 로그인 대상(manaba/LMS/포털) 없음 → 최초 1회 로그인 슬라이드 제거
//   - autoLoginHosts 없음 → "자동으로 이어짐" 대신 "앱 안에서 로그인 상태 유지" 문구
import { lmsEntryFor, supportsAutoLogin } from './autoLoginPolicy';

// 로그인 대상 라벨 목록 (예: ['manaba', 'kaede-i'] / ['WebClass'] / [])
export function loginTargetsFor(links) {
  const entry = lmsEntryFor(links);
  const targets = [];
  if (entry) targets.push(entry.label);
  if (links?.portalUrl && links?.portalLabel) targets.push(links.portalLabel);
  return targets;
}

export function buildOnboardingCopy(links) {
  const hasDedicatedImport = !!links?.timetableUrl;
  const usesManaba = !!links?.manabaUrl;
  const targets = loginTargetsFor(links);
  const autoLogin = supportsAutoLogin(links);
  const targetText = targets.join('と');

  const slides = [
    {
      key: 'home',
      title: '大学生活が、\nホームでひと目に',
      subtitle: usesManaba
        ? '今日の授業・課題・お知らせが1画面に。\n表示する項目は自分で選べます。'
        : '今日の授業と課題が1画面に。\n表示する項目は自分で選べます。',
    },
    // AI 요약은 기본 꺼짐(켤 때 동의) → 「AI가 요약해 준다」고 단정하지 않는다
    usesManaba
      ? {
          key: 'manabaPush',
          title: 'manabaのお知らせを、\nスマホの通知に',
          subtitle: 'メールを開かなくても大丈夫。\nAI要約をオンにすると、要点だけを通知で。',
        }
      : null,
    // 자동 추가는 manaba 메일이 있어야 돼서 manaba 학교만 약속한다. 마감 알림·지난 課題 정리는 전 학교
    usesManaba
      ? {
          key: 'assignment',
          title: '課題は自動でリストに、\n締切前にお知らせ',
          subtitle: 'manabaで課題が出ると、締切つきで自動追加。\n締切の3日前と前日にお知らせ。\n過ぎた課題は自動で片付きます。',
          autoAdd: true,
        }
      : {
          key: 'assignment',
          title: '課題の締切、\n3日前と前日にお知らせ',
          subtitle: '課題を登録しておけば、\n締切の3日前と前日の18時ごろに通知。\n過ぎた課題は自動で片付きます。',
          autoAdd: false,
        },
    {
      key: 'timetable',
      title: '時間割はかんたん登録、\n友達と空き時間も',
      subtitle: hasDedicatedImport
        ? `${links.portalLabel || '学校のシステム'}から取り込むだけ。\n友達と空いている時間を重ねて見られます。`
        : 'スクショを選ぶだけで、AIが読み取り。\n友達と空いている時間を重ねて見られます。',
    },
    {
      key: 'review',
      title: '授業の評判と、\n匿名の掲示板',
      subtitle: '履修の前に先輩の講義評価をチェック。\n掲示板は匿名で、質問も雑談も気軽に。',
    },
  ].filter(Boolean);

  // 마지막 장 — 로그인할 곳이 있으면 「1회 로그인」, 없으면 「준비 끝」
  const finalTitle = targets.length === 0
    ? '準備はこれだけ！'
    : autoLogin
      ? '最初の1回だけログイン、\nあとは自動で'
      : '学校のシステムに、\nアプリからそのまま';

  const finalLead = targets.length === 0
    ? '時間割・課題・掲示板が、これひとつでそろいます。'
    : autoLogin
      ? `${targetText}へのログインは最初だけ。\nIDとパスワードはこのスマホの中だけに保存します。`
      : `${targetText}はアプリ内で開けます。\nログイン状態が保たれるので、毎回の入力が減ります。`;

  const summaryItems = [
    usesManaba ? 'manabaのお知らせ・課題が自動で届く' : null,
    '課題の締切を3日前と前日にお知らせ',
    hasDedicatedImport ? '学校のシステムから時間割を取り込み' : 'スクショで時間割をまとめて登録',
    '講義評価と匿名の掲示板',
  ].filter(Boolean);

  return {
    slides,
    finalTitle,
    finalLead,
    // 마지막 장에 보여 줄 로그인 대상 (自動 표시는 autoLogin 일 때만)
    finalTargets: targets,
    finalAuto: targets.length > 0 && autoLogin,
    summaryItems,
    // manaba 학교만 "manaba通知を設定する" CTA. 그 외는 "始める" 단일 버튼
    showMailConnectCta: usesManaba,
  };
}

// 「はじめのNステップ」 한 장 (2026-12-11 경량화: 신규 가입 직후 슬라이드 6장 대신).
// 기능 소개는 사람이 직접 하거나 마이페이지 「使い方をもう一度見る」로 보고,
// 여기서는 남기는 데 꼭 필요한 설정(통지·시간표)만 순서대로 보여 준다.
//   steps[].key: 'manaba'(manaba 학교만) | 'timetable'(전 학교)
export function buildQuickStartSteps(links) {
  const usesManaba = !!links?.manabaUrl;
  const hasDedicatedImport = !!links?.timetableUrl;
  const portal = links?.portalLabel ?? '学校のシステム';

  const steps = [
    usesManaba && {
      key: 'manaba',
      title: 'manabaのお知らせをつなぐ',
      sub: '課題も自動で追加 · 約2分',
    },
    {
      key: 'timetable',
      title: '時間割を取り込む',
      sub: hasDedicatedImport ? `${portal}から自動 · 約1分` : 'スクショから読み取り · 約1分',
    },
  ].filter(Boolean);

  return {
    title: `はじめの${steps.length}ステップ`,
    lead: usesManaba
      ? 'ここまで終われば、お知らせも課題も時間割も\n自動でそろいます。'
      : '時間割を入れると、今日の授業と\n課題の締切がホームにまとまります。',
    steps,
    cta: steps.length > 1 ? '1からはじめる' : 'はじめる',
    // 로그인 정보를 기기에 저장하는 학교만 안심 문구
    showDeviceOnlyNote: supportsAutoLogin(links),
  };
}
