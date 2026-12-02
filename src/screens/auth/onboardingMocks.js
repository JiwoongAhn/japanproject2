// 온보딩 폰 목업 안의 화면 — 실제 앱 화면(時間割·課題·講義評価·掲示板)을 그대로 축소해 보여준다.
//
// 2026-10-26 사용자: "그림은 실제 어플이랑 같은 화면이면 좋겠어(시간표 2줄은 어색)".
// 그래서 각 화면을 실제 앱과 같은 크기(폭 375 기준, 같은 글자 크기·색·카드 모양)로 그린 뒤
// MockScreen 이 목업 폭에 맞게 통째로 축소한다. 목업이 작아져도(작은 기기) 비율이 그대로 유지된다.
import React, { useState } from 'react';
import { View, Text, StyleSheet, Image } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, pastel } from '../../constants/colors';
import { typography } from '../../constants/typography';

const BASE_W = 375; // 그리는 기준 폭(실제 폰 화면 폭) — 이 크기로 그리고 축소한다
const MOCK_BG_LOCK = '#E6EEF9';
const APP_ICON = require('../../../assets/icon.png');

// 슬라이드별 폰 화면 배경색(PhoneMockup 상태바 줄까지 같은 색으로)
export const MOCK_BACKGROUND = {
  home: colors.background,
  timetable: colors.background,
  manabaPush: MOCK_BG_LOCK,
  assignment: colors.background,
  review: colors.background,
};

// 목업 화면 영역을 재서, 375 폭으로 그린 children 을 그 영역에 꼭 맞게 축소한다
export function MockScreen({ children }) {
  const [box, setBox] = useState(null);
  const onLayout = (e) => {
    const { width, height } = e.nativeEvent.layout;
    setBox((prev) => (prev && prev.width === width && prev.height === height ? prev : { width, height }));
  };
  const scale = box ? box.width / BASE_W : 0;
  const innerH = box ? box.height / scale : 0;
  return (
    <View style={styles.fill} onLayout={onLayout}>
      {box && (
        <View
          style={{
            position: 'absolute',
            width: BASE_W,
            height: innerH,
            // transform 은 가운데 기준으로 줄어들므로, 줄어든 결과가 (0,0)에 오도록 위치를 맞춘다
            left: (box.width - BASE_W) / 2,
            top: (box.height - innerH) / 2,
            transform: [{ scale }],
          }}
        >
          {children}
        </View>
      )}
    </View>
  );
}

// 하단 탭바 (MainTab 과 같은 4개 탭)
const TABS = [
  { key: 'home', label: 'ホーム', icon: 'home' },
  { key: 'timetable', label: '時間割', icon: 'calendar' },
  { key: 'board', label: '掲示板', icon: 'chatbubble-ellipses' },
  { key: 'mypage', label: 'マイページ', icon: 'person' },
];
function TabBar({ active }) {
  return (
    <View style={styles.tabBar}>
      {TABS.map((t) => {
        const on = t.key === active;
        return (
          <View key={t.key} style={styles.tabItem}>
            <Ionicons name={on ? t.icon : `${t.icon}-outline`} size={24} color={on ? colors.gray900 : colors.gray400} />
            <Text style={[styles.tabLabel, { color: on ? colors.gray900 : colors.gray400 }, on && styles.tabLabelOn]}>
              {t.label}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

function PillButton({ label }) {
  return (
    <View style={styles.pillBtn}>
      <Text style={styles.pillBtnText}>＋ {label}</Text>
    </View>
  );
}

// 잠금화면/배너 알림 한 장 (iOS 스타일)
function PushCard({ title, body, time = '今', style }) {
  return (
    <View style={[styles.push, style]}>
      <Image source={APP_ICON} style={styles.pushIcon} />
      <View style={{ flex: 1 }}>
        <View style={styles.pushTop}>
          <Text style={styles.pushTitle} numberOfLines={1}>{title}</Text>
          <Text style={styles.pushTime}>{time}</Text>
        </View>
        <Text style={styles.pushBody} numberOfLines={3}>{body}</Text>
      </View>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────
// 1. 時間割 — 실제 TimetableScreen 과 같은 주간 그리드
// ─────────────────────────────────────────────────────────────
const DAYS = ['月', '火', '水', '木', '金'];
const PERIODS = [
  { n: 1, t: '9:00' }, { n: 2, t: '10:45' }, { n: 3, t: '12:55' }, { n: 4, t: '14:40' }, { n: 5, t: '16:25' },
];
// [요일, 교시, 과목, 교실, 색]
const COURSES = [
  [0, 1, '経営学概論', '10301', pastel.sky],
  [2, 1, 'ビジネスコミュニケーション', '12303', pastel.yellow],
  [1, 2, '応用英語Ⅰ', '11204', pastel.peach],
  [3, 2, 'Webデザインの基礎', 'PC教室2', pastel.rose],
  [0, 3, '心理学入門', '10502', pastel.mint],
  [2, 3, 'スポーツ実習 テニス', '体育館', pastel.pink],
  [4, 3, '異文化理解', '14201', pastel.mint],
  [1, 4, '線形代数', '13105', pastel.lavender],
  [3, 5, '情報リテラシー', '30201', pastel.sky],
];

// ─────────────────────────────────────────────────────────────
// 2. manaba お知らせ — 잠금화면에 실제 푸시와 같은 형식(📢 제목 + 요약 본문)
// ─────────────────────────────────────────────────────────────
export function ManabaPushMock() {
  return (
    <MockScreen>
      <View style={styles.lock}>
        <Text style={styles.lockDate}>4月21日 火曜日</Text>
        <Text style={styles.lockTime}>9:41</Text>
        <View style={{ alignSelf: 'stretch', gap: 10, marginTop: 36 }}>
          {/* AI 要約 ON 일 때의 실제 형식: 제목 = お知らせ 제목, 본문 = 「・」 3줄 */}
          <PushCard
            title="📢 【休講】経営学概論（4/22 1限）"
            body={'・4/22(水)1限は休講\n・補講は5/13 同じ教室\n・レポート締切は変更なし'}
          />
          <PushCard
            time="1時間前"
            title="📢 manaba 新着通知"
            body={'経営学概論 - レポート公開のお知らせ\n📝 課題に追加しました（締切 4/28 23:59）'}
          />
        </View>
      </View>
    </MockScreen>
  );
}

// ─────────────────────────────────────────────────────────────
// 3. 課題 — 실제 AssignmentScreen 과 같은 카드 + 위에 「締切前日」 알림 배너
// ─────────────────────────────────────────────────────────────
const ASSIGNMENTS_AUTO = [
  { course: '経営学概論', title: '第5回レポート', due: '04-22 23:59', left: '明日まで', urgent: true, auto: true },
  { course: '応用英語Ⅰ', title: '小テスト Unit 6', due: '04-24 16:25', left: 'あと3日', urgent: true, auto: true },
  { course: '心理学入門', title: 'リアクションペーパー', due: '04-27 23:59', left: '提出済', done: true, auto: true },
];
const ASSIGNMENTS_MANUAL = [
  { course: '情報処理基礎', title: '課題3', due: '04-22', left: '明日まで', urgent: true },
  { course: '英語コミュニケーション', title: 'エッセイ提出', due: '04-28', left: 'あと7日' },
  { course: '経済学入門', title: '小レポート', due: '04-25', left: '提出済', done: true },
];

// 실제 AssignmentScreen(2026-12 개편)과 같은 카드: ○ · 과목 · 제목 · 마감 · 남은 날
export function AssignmentMock({ autoAdd = false }) {
  const list = autoAdd ? ASSIGNMENTS_AUTO : ASSIGNMENTS_MANUAL;
  const first = list[0];
  return (
    <MockScreen>
      {/* 위쪽은 알림 배너 자리 — 배너가 헤더를 가리지 않게 비워 둔다 */}
      <View style={[styles.page, { paddingTop: 92 }]}>
        <View style={[styles.rowBetween, { paddingHorizontal: 16, paddingTop: 8 }]}>
          <View style={styles.row}>
            <Ionicons name="close" size={26} color={colors.gray900} />
            <Text style={[styles.bigTitle, { marginLeft: 8 }]}>課題</Text>
          </View>
          <PillButton label="追加" />
        </View>
        <Text style={[styles.sectionLabel, { marginTop: 18, paddingHorizontal: 18 }]}>これからの課題</Text>
        <View style={{ paddingHorizontal: 16, gap: 10 }}>
          {list.map((a) => (
            <View key={a.title} style={styles.asgCard}>
              <Ionicons
                name={a.done ? 'checkmark-circle' : 'ellipse-outline'}
                size={28}
                color={a.done ? colors.success : colors.gray400}
                style={{ marginHorizontal: 12 }}
              />
              <View style={{ flex: 1 }}>
                <Text style={styles.cardCourse}>{a.course}</Text>
                <Text style={[styles.asgTitle, a.done && styles.asgTitleDone]}>{a.title}</Text>
                <View style={[styles.row, { marginTop: 4, gap: 8 }]}>
                  <Text style={styles.cardDue}>{a.due}</Text>
                  {a.auto && <View style={styles.asgTag}><Text style={styles.asgTagText}>manaba</Text></View>}
                </View>
              </View>
              <Text style={[styles.dday, { marginRight: 16, color: a.done ? '#127C59' : a.urgent ? colors.dangerText : colors.textSecondary }]}>
                {a.left}
              </Text>
            </View>
          ))}
        </View>
        <View style={[styles.rowBetween, { paddingHorizontal: 18, marginTop: 22 }]}>
          <View style={styles.row}>
            <Text style={styles.sectionLabelInline}>終わった課題（8）</Text>
            <Ionicons name="chevron-down" size={16} color={colors.textSecondary} />
          </View>
          <Text style={[styles.sectionLabelInline, { color: colors.dangerText }]}>すべて削除</Text>
        </View>
        <Text style={[styles.hint, { textAlign: 'left', paddingHorizontal: 18, marginTop: 4 }]}>締切が過ぎた課題はここにまとまります</Text>
      </View>
      {/* 마감 전날 18:00 알림 — 실제 deadline-reminder 문구 형식 */}
      <PushCard
        style={styles.banner}
        title="📝 明日締切の課題があります"
        body={`明日${autoAdd ? ' 23:59' : 'まで'}｜${first.course}「${first.title}」`}
      />
    </MockScreen>
  );
}

// ─────────────────────────────────────────────────────────────
// 4. 講義評価 — 실제 CourseReviewScreen 의 카드
// ─────────────────────────────────────────────────────────────
const REVIEWS = [
  { name: '経営学概論', prof: '田中先生', stars: 4, score: '4.0', n: 3, tags: ['#出席ゆるめ', '#テストなし'], quote: '毎回のコメントシートで出席確認。内容は身近な企業の話が多くて聞きやすい。' },
  { name: '線形代数', prof: '佐藤先生', stars: 3, score: '3.0', n: 2, tags: ['#テスト重視', '#課題多め'], quote: '中間と期末の比重が大きいので、演習問題は毎週やっておいた方がいい。' },
  { name: '心理学入門', prof: '鈴木先生', stars: 5, score: '5.0', n: 4, tags: ['#おもしろい', '#おすすめ'], quote: '具体例が多くて分かりやすい。レポートはテーマ自由で書きやすかった。' },
];

// ─────────────────────────────────────────────────────────────
// 5. 掲示板 — 실제 PostListScreen 의 HOT 카드 + 새 글 목록
// ─────────────────────────────────────────────────────────────
const CAT = {
  qa: { label: '質問', color: colors.primary },
  free: { label: '自由', color: colors.success },
  info: { label: '情報', color: colors.warning },
};
const POSTS = [
  { cat: 'qa', time: '12分前', title: '線形代数のテスト範囲ってどこまで？', preview: '第6章まで？それとも演習問題も出る？', like: 3, comment: 8 },
  { cat: 'free', time: '1時間前', title: '今日の学食、カレー売り切れてた', preview: '12時半に行ったらもうなかった…', like: 12, comment: 5 },
];

function Reactions({ like, comment }) {
  return (
    <View style={[styles.row, { gap: 12 }]}>
      <View style={styles.row}>
        <Ionicons name="heart" size={16} color={like > 0 ? colors.like : colors.reactionIdle} />
        <Text style={[styles.reactText, { color: like > 0 ? colors.like : colors.reactionIdle }]}>{like}</Text>
      </View>
      <View style={styles.row}>
        <Ionicons name="chatbubble" size={15} color={comment > 0 ? colors.comment : colors.reactionIdle} />
        <Text style={[styles.reactText, { color: comment > 0 ? colors.comment : colors.reactionIdle }]}>{comment}</Text>
      </View>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────
// ① 홈 — 실제 HomeScreen 의 「今日のまとめ」·「今日の時間割」·바로가기
// ─────────────────────────────────────────────────────────────
export function HomeMock({ schoolName, usesManaba = true }) {
  return (
    <MockScreen>
      <View style={[styles.page, { paddingHorizontal: 16, paddingTop: 8, gap: 12 }]}>
        <View style={styles.card}>
          <Text style={styles.ttTerm}>4月21日 火曜日</Text>
          <Text style={styles.homeHello}>おはようございます</Text>
          <Text style={styles.ttTerm}>{schoolName || 'あなたの大学'}</Text>
        </View>
        <View style={styles.card}>
          <Text style={styles.boardSection}>今日のまとめ</Text>
          <View style={[styles.row, { marginTop: 12 }]}>
            {[
              ['授業', '2', '次 2限', colors.primary],
              ['課題', '1', '明日まで', colors.warning],
              ...(usesManaba ? [['お知らせ', '3', '未読', colors.primary]] : []),
            ].map(([label, n, sub, color]) => (
              <View key={label} style={{ flex: 1, alignItems: 'center' }}>
                <Text style={styles.homeLabel}>{label}</Text>
                <Text style={[styles.homeNum, { color }]}>{n}</Text>
                <Text style={styles.homeSub}>{sub}</Text>
              </View>
            ))}
          </View>
        </View>
        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.boardSection}>今日の時間割</Text>
            <Text style={styles.homeLink}>時間割を見る</Text>
          </View>
          {[
            ['10:45', '応用英語Ⅰ', '2限  11204', pastel.peach.accent],
            ['14:40', '線形代数', '4限  13105', pastel.lavender.accent],
          ].map(([t, name, room, c]) => (
            <View key={name} style={[styles.row, { marginTop: 12 }]}>
              <Text style={styles.homeTime}>{t}</Text>
              <View style={[styles.homeBar, { backgroundColor: c }]} />
              <View>
                <Text style={styles.homeCourse}>{name}</Text>
                <Text style={styles.homeSub}>{room}</Text>
              </View>
            </View>
          ))}
        </View>
        <View style={[styles.row, { gap: 12 }]}>
          {[['star-outline', '講義評価'], ['chatbubble-ellipses-outline', '掲示板']].map(([icon, label]) => (
            <View key={label} style={[styles.card, styles.row, { flex: 1, paddingVertical: 14 }]}>
              <View style={styles.homeIcon}><Ionicons name={icon} size={18} color={colors.primary} /></View>
              <Text style={styles.homeCourse}>{label}</Text>
            </View>
          ))}
        </View>
      </View>
      <TabBar active="home" />
    </MockScreen>
  );
}

// ─────────────────────────────────────────────────────────────
// ④ 時間割 + 空き時間合わせ — 실제 FreeTimeScreen 처럼 「友達と共通」을 초록으로
// ─────────────────────────────────────────────────────────────
// 친구와 둘 다 비는 칸 [요일, 교시]
const COMMON = [[1, 1], [4, 1], [2, 2], [3, 3], [0, 4], [4, 4]];

export function FreeTimeMock() {
  return (
    <MockScreen>
      <View style={styles.page}>
        <View style={styles.navHeader}>
          <Ionicons name="chevron-back" size={26} color={colors.gray900} style={{ position: 'absolute', left: 16 }} />
          <Text style={styles.navTitle}>空き時間合わせ</Text>
        </View>
        <View style={[styles.row, { paddingHorizontal: 16, gap: 14, marginBottom: 10 }]}>
          {[[colors.gray300, '授業あり'], [pastel.mint.accent, '友達と共通']].map(([c, t]) => (
            <View key={t} style={styles.row}>
              <View style={[styles.legendDot, { backgroundColor: c }]} />
              <Text style={styles.homeSub}>{t}</Text>
            </View>
          ))}
        </View>
        <View style={styles.gridCard}>
          <View style={styles.dayRow}>
            <View style={styles.periodCol} />
            {DAYS.map((d) => <Text key={d} style={styles.dayText}>{d}</Text>)}
          </View>
          {PERIODS.slice(0, 4).map((p) => (
            <View key={p.n} style={styles.periodRow}>
              <View style={styles.periodCol}><Text style={styles.periodNum}>{p.n}</Text></View>
              {DAYS.map((_, di) => {
                const c = COURSES.find(([d, n]) => d === di && n === p.n);
                const common = COMMON.some(([d, n]) => d === di && n === p.n);
                return (
                  <View
                    key={di}
                    style={[styles.cell, { backgroundColor: c ? c[4].bg : common ? pastel.mint.bg : colors.gray50 },
                      common && { borderWidth: 2, borderColor: pastel.mint.accent }]}
                  >
                    {c ? (
                      <Text style={[styles.cellName, { color: c[4].text }]} numberOfLines={2}>{c[2]}</Text>
                    ) : common ? (
                      <Text style={[styles.cellName, { color: pastel.mint.text, textAlign: 'center', marginTop: 14 }]}>✓</Text>
                    ) : null}
                  </View>
                );
              })}
            </View>
          ))}
        </View>
        <View style={[styles.card, { marginHorizontal: 16, marginTop: 14, backgroundColor: pastel.mint.bg }]}>
          <Text style={[styles.homeCourse, { color: pastel.mint.text, textAlign: 'center' }]}>
            ゆきさんと 6コマ 共通の空き時間があります 🎉
          </Text>
        </View>
      </View>
      <TabBar active="timetable" />
    </MockScreen>
  );
}

// ─────────────────────────────────────────────────────────────
// ⑤ 講義評価 + 掲示板 — 위는 講義評価 카드 2장, 아래는 掲示板 글 2개
// ─────────────────────────────────────────────────────────────
export function ReviewBoardMock() {
  return (
    <MockScreen>
      <View style={[styles.page, { paddingTop: 10 }]}>
        <Text style={[styles.boardSection, { paddingHorizontal: 18, marginBottom: 10, fontSize: 18 }]}>講義評価</Text>
        <View style={{ paddingHorizontal: 16, gap: 10 }}>
          {REVIEWS.slice(0, 2).map((r) => (
            <View key={r.name} style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.reviewName}>{r.name}</Text>
                <Text style={styles.stars}>
                  {'★'.repeat(r.stars)}<Text style={{ color: colors.gray300 }}>{'★'.repeat(5 - r.stars)}</Text>
                </Text>
              </View>
              <View style={[styles.row, { gap: 6, marginVertical: 8 }]}>
                {r.tags.map((t) => (
                  <View key={t} style={styles.hashTag}><Text style={styles.hashTagText}>{t}</Text></View>
                ))}
              </View>
              <Text style={styles.quote} numberOfLines={2}>“{r.quote}</Text>
            </View>
          ))}
        </View>
        <Text style={[styles.boardSection, { paddingHorizontal: 18, marginTop: 20, marginBottom: 8, fontSize: 18 }]}>掲示板</Text>
        {POSTS.map((p) => (
          <View key={p.title} style={styles.postRow}>
            <View style={styles.row}>
              <View style={[styles.catTag, { backgroundColor: `${CAT[p.cat].color}1F` }]}>
                <Text style={[styles.catTagText, { color: CAT[p.cat].color }]}>{CAT[p.cat].label}</Text>
              </View>
              <Text style={styles.anonText}>匿名</Text>
            </View>
            <Text style={[styles.postTitle, { marginTop: 8 }]}>{p.title}</Text>
            <View style={{ marginTop: 8 }}><Reactions like={p.like} comment={p.comment} /></View>
          </View>
        ))}
      </View>
      <TabBar active="board" />
    </MockScreen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, overflow: 'hidden' },
  page: { flex: 1, backgroundColor: colors.background },
  row: { flexDirection: 'row', alignItems: 'center' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bigTitle: { fontSize: 26, fontWeight: '800', color: colors.gray900, letterSpacing: -0.5 },

  pillBtn: { backgroundColor: colors.primary, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9 },
  pillBtnText: { ...typography.captionStrong, color: colors.white },

  tabBar: {
    position: 'absolute', left: 0, right: 0, bottom: 0, height: 68,
    flexDirection: 'row', backgroundColor: colors.white,
    borderTopLeftRadius: 22, borderTopRightRadius: 22,
    shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 10, shadowOffset: { width: 0, height: -2 }, elevation: 8,
  },
  tabItem: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 },
  tabLabel: { fontSize: 11, fontWeight: '500' },
  tabLabelOn: { fontWeight: '700' },

  // 時間割
  ttHead: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 14 },
  ttTerm: { ...typography.caption, color: colors.textSecondary, marginBottom: 4 },
  bulkChip: {
    flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.primaryLight,
    borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8, marginRight: 8,
  },
  bulkChipText: { ...typography.captionStrong, color: colors.primary },
  todayDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary, marginRight: 8 },
  todayText: { ...typography.caption, color: colors.gray700 },
  gridCard: { marginHorizontal: 16, backgroundColor: colors.surface, borderRadius: 16, padding: 10 },
  dayRow: { flexDirection: 'row', paddingBottom: 8, marginBottom: 4, borderBottomWidth: 1, borderBottomColor: colors.gray100 },
  dayText: { flex: 1, textAlign: 'center', ...typography.captionStrong, color: colors.textSecondary },
  periodRow: { flexDirection: 'row', height: 70, marginBottom: 3 },
  periodCol: { width: 36, alignItems: 'center', justifyContent: 'center' },
  periodNum: { ...typography.captionStrong, color: colors.textSecondary },
  periodTime: { fontSize: 10, color: colors.textSecondary, marginTop: 2 },
  cell: { flex: 1, marginHorizontal: 1.5, borderRadius: 8, padding: 4 },
  cellName: { fontSize: 11, lineHeight: 14, fontWeight: '600' },
  cellRoom: { fontSize: 10, marginTop: 2 },

  // 잠금화면 알림
  lock: { flex: 1, backgroundColor: MOCK_BG_LOCK, alignItems: 'center', paddingTop: 30, paddingHorizontal: 12 },
  lockDate: { fontSize: 17, fontWeight: '600', color: colors.gray700 },
  lockTime: { fontSize: 84, fontWeight: '300', color: colors.gray900, letterSpacing: -2, lineHeight: 96 },
  push: {
    flexDirection: 'row', gap: 10, backgroundColor: 'rgba(255,255,255,0.94)',
    borderRadius: 20, padding: 12,
    shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 6,
  },
  pushIcon: { width: 36, height: 36, borderRadius: 9 },
  pushTop: { flexDirection: 'row', alignItems: 'center', marginBottom: 2 },
  pushTitle: { flex: 1, fontSize: 14, fontWeight: '700', color: colors.gray900 },
  pushTime: { fontSize: 12, color: colors.gray500, marginLeft: 6 },
  pushBody: { fontSize: 13.5, lineHeight: 18, color: colors.gray800 },
  banner: { position: 'absolute', top: 6, left: 8, right: 8 },

  // 課題
  chip: { backgroundColor: colors.white, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9 },
  chipOn: { backgroundColor: colors.primary },
  chipText: { ...typography.captionStrong, color: colors.gray700 },
  chipTextOn: { color: colors.white },
  hint: { fontSize: 11, color: colors.textSecondary, textAlign: 'center', marginVertical: 12 },
  card: { backgroundColor: colors.surface, borderRadius: 16, padding: 16 },
  cardCourse: { ...typography.caption, color: colors.textSecondary, flex: 1, marginRight: 8 },
  statusBadge: { paddingHorizontal: 12, paddingVertical: 4, borderRadius: 999 },
  statusText: { ...typography.captionStrong },
  more: { fontSize: 18, color: colors.textSecondary, fontWeight: '600', letterSpacing: 1, marginLeft: 8 },
  cardTitle: { ...typography.subtitle, color: colors.textPrimary, marginTop: 8, marginBottom: 12 },
  autoBadge: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: -4, marginBottom: 12 },
  autoBadgeText: { ...typography.caption, color: colors.primary },
  cardDue: { ...typography.caption, color: colors.textSecondary, marginLeft: 4 },
  dday: { ...typography.captionStrong },

  asgCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: 16, paddingVertical: 14 },
  asgTitle: { ...typography.bodyStrong, color: colors.textPrimary, marginTop: 1 },
  asgTitleDone: { color: colors.textSecondary, textDecorationLine: 'line-through' },
  asgTag: { backgroundColor: colors.primaryLight, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 },
  asgTagText: { fontSize: 11, fontWeight: '700', color: colors.primary },
  sectionLabelInline: { ...typography.captionStrong, color: colors.textSecondary, marginRight: 4 },

  // 홈
  homeHello: { fontSize: 22, fontWeight: '800', color: colors.gray900, marginVertical: 2 },
  homeLabel: { ...typography.caption, color: colors.textSecondary },
  homeNum: { fontSize: 30, fontWeight: '800', marginVertical: 2 },
  homeSub: { fontSize: 12, color: colors.textSecondary },
  homeLink: { ...typography.caption, color: colors.primary },
  homeTime: { width: 44, fontSize: 13, color: colors.textSecondary },
  homeBar: { width: 4, height: 34, borderRadius: 2, marginRight: 10 },
  homeCourse: { fontSize: 15, fontWeight: '600', color: colors.gray900 },
  homeIcon: { width: 32, height: 32, borderRadius: 10, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  legendDot: { width: 10, height: 10, borderRadius: 5, marginRight: 5 },

  // 講義評価
  navHeader: { height: 52, alignItems: 'center', justifyContent: 'center' },
  navTitle: { fontSize: 17, fontWeight: '700', color: colors.gray900 },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.white,
    borderRadius: 12, marginHorizontal: 16, paddingHorizontal: 14, height: 44, marginBottom: 16,
  },
  searchText: { fontSize: 15, color: colors.gray400 },
  sectionLabel: { ...typography.captionStrong, color: colors.textSecondary, paddingHorizontal: 20, marginBottom: 10 },
  reviewName: { fontSize: 16, fontWeight: '700', color: colors.gray900, flex: 1 },
  stars: { fontSize: 15, color: '#E8890C', letterSpacing: 1 },
  reviewProf: { ...typography.caption, color: colors.textSecondary },
  reviewScore: { fontSize: 16, fontWeight: '700', color: colors.gray900 },
  reviewCount: { fontSize: 12, fontWeight: '400', color: colors.textSecondary },
  hashTag: { backgroundColor: colors.primaryLight, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  hashTagText: { fontSize: 12, fontWeight: '600', color: colors.primary },
  quote: { ...typography.caption, color: colors.gray500, lineHeight: 19 },
  fab: {
    position: 'absolute', right: 16, bottom: 84, backgroundColor: colors.primary,
    borderRadius: 999, paddingHorizontal: 20, paddingVertical: 14,
  },
  fabText: { fontSize: 15, fontWeight: '700', color: colors.white },

  // 掲示板
  boardSection: { fontSize: 15, fontWeight: '700', color: colors.gray900 },
  boardSub: { fontSize: 12, color: colors.textSecondary },
  hotBadge: { backgroundColor: colors.hotSoft, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, marginLeft: 6 },
  hotText: { fontSize: 11, fontWeight: '800', color: colors.hot },
  anonAvatar: { width: 18, height: 18, borderRadius: 5, backgroundColor: colors.gray200, marginRight: 6 },
  anonText: { fontSize: 13, fontWeight: '600', color: colors.gray600, marginLeft: 2 },
  postTitle: { fontSize: 16, fontWeight: '700', color: colors.gray900 },
  postPreview: { fontSize: 14, color: colors.gray500, marginTop: 4 },
  postRow: { backgroundColor: colors.white, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.gray100 },
  catTag: { borderRadius: 6, paddingHorizontal: 7, paddingVertical: 3, marginRight: 6 },
  catTagText: { fontSize: 12, fontWeight: '700' },
  reactText: { fontSize: 14, fontWeight: '600', marginLeft: 4 },

});
