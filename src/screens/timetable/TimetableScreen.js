import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import * as WebBrowser from 'expo-web-browser';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../lib/supabase';
import { useConfirm } from '../../hooks/useConfirm';
import { colors } from '../../constants/colors';
import { spacing, radius, shadow } from '../../constants/spacing';
import { typography } from '../../constants/typography';
import { getCourseColorFor } from '../../constants/courseColors';
import CourseDetailModal from './CourseDetailModal';
import { getPeriodStartTimeStr, getCurrentTerm, termLabel, semesterLabel } from '../../utils/timetable';
import { useAuth } from '../../lib/AuthProvider';
import { getUniversityInfo, getUniversityLinks } from '../../utils/university';
import { useTabBarScroll } from '../../navigation/TabBarScrollContext';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { TimetableSkeleton } from '../../components/Skeleton';
import BottomSheet from '../../components/BottomSheet';
import { motion } from '../../constants/motion';
import AiImportSheet from '../../components/AiImportSheet';
import AiConsentModal from '../../components/AiConsentModal';
import AiReadingOverlay from '../../components/AiReadingOverlay';
import { useAiTimetableImport } from '../../hooks/useAiTimetableImport';
import { pickTimetableImages } from '../../utils/aiTimetableClient';
import { AI_CONSENT_KEY } from '../../utils/aiTimetable';
import { pendingSummary } from '../../utils/assignmentGroups';
import { calcDday } from '../../utils/assignment';

// 남은 날을 사람 말로 — 課題 화면(AssignmentScreen)과 같은 말
function dueWord(dueDate) {
  const label = calcDday(dueDate).label;
  if (label === 'D-Day') return '今日まで';
  const n = Number(String(label).replace(/[^0-9]/g, '')) || 0;
  return n === 1 ? '明日まで' : `あと${n}日`;
}

// 요일 레이블 (일본어)
const DAYS = ['月', '火', '水', '木', '金'];
// 교시 열(가장 왼쪽) 너비 — 시간 텍스트 공간 확보
const PERIOD_COL_WIDTH = 32;

// JST(UTC+9) 기준 오늘 요일 → 시간표 열 인덱스 (월=0 ~ 금=4, 주말=-1)
// 렌더 시점마다 호출해 날짜 경계에서도 정확하게 반영
function getTodayCol() {
  const now = new Date();
  // UTC에 9시간 더한 뒤 UTC 메서드로 읽으면 기기 로컬 시간대와 무관하게 JST 기준 요일을 얻음
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const jsDay = jst.getUTCDay(); // 0=일, 1=월, 2=화 ... 6=토
  return (jsDay >= 1 && jsDay <= 5) ? jsDay - 1 : -1;
}


export default function TimetableScreen({ navigation, route }) {
  const { confirm, confirmElement } = useConfirm();
  const { session } = useAuth();
  const { handleScroll } = useTabBarScroll();
  const universityInfo = getUniversityInfo(session?.user?.email);
  const links = getUniversityLinks(universityInfo.id);

  // 렌더 시점에 JST 기준으로 오늘 열 계산 (날짜가 바뀌어도 다음 렌더에서 자동 갱신)
  const TODAY_COL = getTodayCol();

  // 표시 중인 학기 — 기본은 오늘 기준(4~8월 春 / 9~3월 秋), 상단 라벨 탭으로 전환.
  // 화면 state 만 유지(앱 재실행 시 자동 학기로 복귀)
  const currentTerm = getCurrentTerm();
  const [selectedTerm, setSelectedTerm] = useState(currentTerm);
  const toggleTerm = () => setSelectedTerm((t) => (t === 'spring' ? 'fall' : 'spring'));

  // 학교별 교시 수
  const periodCount = universityInfo?.periodRanges ? Object.keys(universityInfo.periodRanges).length : 6;
  const PERIODS = Array.from({ length: periodCount }, (_, i) => i + 1);
  // 그리드 셀 높이 — 에브리타임 스타일로 약간 더 컴팩트
  const ROW_HEIGHT = periodCount <= 5 ? 78 : periodCount <= 6 ? 70 : periodCount <= 8 ? 60 : 52;

  const [courses, setCourses] = useState([]);
  // 「課題」 버튼 — 홈 말고도 課題로 들어갈 입구 (2026-12-02 사용자 요청: 탭은 살리지 않고 입구만 하나 더)
  const [assignmentInfo, setAssignmentInfo] = useState({ count: 0, nearest: null });
  const [loading, setLoading] = useState(true);
  const [selectedCourse, setSelectedCourse] = useState(null);
  // 헤더 ⚙ → 「時間割の設定」 바텀시트 (2026-11-18: 빨간 「全て削除」 버튼을 화면에서 치우고 시트 안으로)
  const [settingsVisible, setSettingsVisible] = useState(false);
  // 오늘 요일 강조색은 파란색으로 고정 (사용자 색상 설정 기능 제거)
  const todayColor = colors.primary;

  // Supabase에서 본인 수업 목록 불러오기
  // 뼈대(스켈레톤)는 처음 불러올 때만. 課題 창 같은 위에 뜬 창을 닫고 돌아올 때는
  // 지금 화면을 그대로 둔 채 뒤에서 조용히 새로 고친다 (2026-12-09: 닫을 때 깜빡임).
  // 학기(春/秋)를 바꿨을 때는 다른 내용이므로 다시 뼈대를 보여 준다.
  const loadedTermRef = useRef(null);
  const fetchCourses = useCallback(async () => {
    if (loadedTermRef.current !== selectedTerm) setLoading(true);

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setLoading(false); return; }

    const [{ data, error }, { data: asg }] = await Promise.all([
      supabase
        .from('courses')
        .select('*')
        .eq('user_id', user.id)
        .eq('term', selectedTerm)
        .order('day_of_week')
        .order('period'),
      supabase.from('assignments').select('id, status, due_date, due_at').eq('user_id', user.id),
    ]);
    setAssignmentInfo(pendingSummary(asg ?? []));

    if (error) {
      // 부드러운 실패 문구
      Alert.alert('お知らせ', '時間割をうまく取得できませんでした');
    } else {
      setCourses(data || []);
      loadedTermRef.current = selectedTerm;
    }
    setLoading(false);
  }, [selectedTerm]);

  useEffect(() => {
    fetchCourses();
    const unsubscribe = navigation.addListener('focus', () => {
      fetchCourses();
    });
    return unsubscribe;
  }, [navigation, fetchCourses]);

  const getCourse = useCallback(
    (dayIndex, period) =>
      courses.find(c => c.day_of_week === dayIndex && c.period === period),
    [courses]
  );

  // 一括取り込み — 모든 학교에 표시 (2026-10-19)
  //   国士舘(timetableUrl = 전용 파서) → 기존 kaede 자동 추출 그대로 (사용자 방침: 바꾸지 않는다)
  //   그 외 학교 → AI 스크린샷 읽기 안내 시트 (2026-10-21: 학교 사이트·붙여넣기는 숨김, AiImportSheet SHOW_OTHER_METHODS)
  const canBulkImport = true;
  const hasDedicatedImport = !!links.timetableUrl;
  const portalLabel = links.portalLabel ?? '学校のシステム';
  const aiImport = useAiTimetableImport({ navigation, universityName: universityInfo.name });
  const [aiSheetVisible, setAiSheetVisible] = useState(false);
  const [pendingAiAction, setPendingAiAction] = useState(null); // 동의 후 이어서 할 동작

  // 처음 한 번만 AI 안내·동의를 받고 나서 실행
  const runWithAiConsent = async (action) => {
    setAiSheetVisible(false);
    let agreed = false;
    try {
      agreed = (await AsyncStorage.getItem(AI_CONSENT_KEY)) === 'yes';
    } catch {
      // 읽기 실패 = 미동의로 취급 (안내를 한 번 더 보여줄 뿐)
    }
    // 시트가 닫히는 애니메이션이 끝난 뒤 다음 화면(사진첩 등)을 연다 — iOS 는 모달이 겹치면 열리지 않는다
    setTimeout(() => {
      if (agreed) action();
      else setPendingAiAction(() => action);
    }, motion.afterClose);
  };
  const handleAiConsentAgree = async () => {
    const action = pendingAiAction;
    setPendingAiAction(null);
    try {
      await AsyncStorage.setItem(AI_CONSENT_KEY, 'yes');
    } catch {
      // 저장 실패해도 진행 (다음에 안내가 한 번 더 나올 뿐)
    }
    if (action) setTimeout(action, motion.afterClose);
  };

  const openAiSite = () =>
    navigation.navigate('SchoolWeb', {
      url: links.aiTimetableUrl,
      title: '時間割の読み取り',
      aiTimetable: true,
      aiTimetableGuide: links.aiTimetableGuide ?? null,
    });
  const readAiImages = async () => {
    try {
      const images = await pickTimetableImages();
      if (images) aiImport.run({ images });
    } catch (e) {
      Alert.alert('お知らせ', e.message);
    }
  };
  const openAiText = () => navigation.navigate('BulkAddInput', { aiMode: true });

  const handleBulkImport = () => {
    if (!hasDedicatedImport) {
      setAiSheetVisible(true);
      return;
    }
    Alert.alert(
      '時間割の一括取り込み',
      `${portalLabel} にログインして時間割を自動で取り込みます。よろしいですか?`,
      [
        { text: 'キャンセル', style: 'cancel' },
        {
          text: '接続する',
          onPress: () =>
            navigation.navigate('SchoolWeb', {
              url: links.timetableUrl,
              title: '時間割の取り込み',
              autoLogin: true,
              forTimetableImport: true, // 이 경로(일괄추가)에서만 '時間割を取り込む' 버튼 노출
            }),
        },
      ]
    );
  };

  // 「はじめのNステップ」 → 홈 → 여기로 autoImport 값(시각)을 들고 오면 一括取り込み 를 1회 연다 (2026-12-11).
  // 같은 값으로 두 번 열리지 않게 처리한 값을 기억하고, 파라미터도 지운다.
  const autoImport = route?.params?.autoImport;
  const handledAutoImportRef = useRef(null);
  useEffect(() => {
    if (!autoImport || handledAutoImportRef.current === autoImport) return;
    handledAutoImportRef.current = autoImport;
    navigation.setParams({ autoImport: undefined });
    handleBulkImport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoImport]);

  // 과목별 시라바스: kaede-i(timetableUrl 있는 학교)만. MY時間割를 WebView로 열고
  // 해당 셀(요일·교시·학기)의 シラバス 링크를 SchoolWebViewScreen이 자동 클릭한다.
  // (kaede 시라바스 링크는 __doPostBack이라 URL 딥링크를 만들 수 없음)
  const handleOpenCourseSyllabus = (course) => {
    navigation.navigate('SchoolWeb', {
      url: links.timetableUrl,
      title: 'シラバス',
      autoLogin: true,
      syllabusTarget: {
        day: course.day_of_week,
        period: course.period,
        term: course.term || selectedTerm,
      },
    });
  };

  // 欠席/遅刻 카운터 증감 — 0 미만으로는 안 내려가며, 화면을 먼저 갱신(낙관적)한 뒤 DB 저장
  const handleAttendanceChange = async (course, field, delta) => {
    const current = course[field] ?? 0;
    const next = Math.max(0, current + delta);
    if (next === current) return; // 0에서 − 누른 경우 등 변화 없으면 무시

    // 낙관적 업데이트: 목록과 열려있는 모달(selectedCourse)을 즉시 반영
    setCourses(prev => prev.map(c => (c.id === course.id ? { ...c, [field]: next } : c)));
    setSelectedCourse(prev => (prev && prev.id === course.id ? { ...prev, [field]: next } : prev));

    const { error } = await supabase
      .from('courses')
      .update({ [field]: next })
      .eq('id', course.id);

    if (error) {
      // 저장 실패 시 이전 값으로 롤백
      setCourses(prev => prev.map(c => (c.id === course.id ? { ...c, [field]: current } : c)));
      setSelectedCourse(prev => (prev && prev.id === course.id ? { ...prev, [field]: current } : prev));
      Alert.alert('お知らせ', '保存できませんでした。もう一度お試しください');
    }
  };

  const handleDeleteCourse = async (courseId) => {
    const { error } = await supabase
      .from('courses')
      .delete()
      .eq('id', courseId);

    if (error) {
      Alert.alert('お知らせ', '削除できませんでした。もう一度お試しください');
    } else {
      setSelectedCourse(null);
      fetchCourses();
    }
  };

  // 시간표 전체 삭제 — 되돌릴 수 없으므로 체크해야 버튼이 켜진다(退会와 같은 실수방지 패턴)
  const handleClearAll = () => {
    if (courses.length === 0) return;
    confirm({
      kind: 'all',
      title: `${termLabel(selectedTerm)}の時間割を全て削除`,
      target: `授業 ${courses.length}件`,
      checkText: 'すべての授業が消え、元に戻せないことを理解しました',
      confirmText: '全て削除',
      onConfirm: performClearAll,
    });
  };

  // 시트에서 「全て削除」 → 시트를 먼저 닫고 확인 창을 띄운다
  //   (iOS는 모달이 닫히는 도중 Alert를 띄우면 창이 안 뜨거나 화면이 굳는 경우가 있어 잠깐 기다린다)
  const handleClearAllFromSheet = () => {
    setSettingsVisible(false);
    setTimeout(handleClearAll, motion.afterClose);
  };

  // 실제 삭제 실행 — 확인 창을 통과했을 때만 호출된다
  const performClearAll = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    // 본인 수업 중 표시 중인 학기만 삭제 (다른 학기 시간표는 남긴다)
    const { error } = await supabase
      .from('courses')
      .delete()
      .eq('user_id', user.id)
      .eq('term', selectedTerm);

    if (error) {
      Alert.alert('お知らせ', '削除できませんでした。もう一度お試しください');
    } else {
      setCourses([]); // 즉시 UI 비움
      fetchCourses();
    }
  };

  // 오늘 수업 통계 (1 thing/1 page — 화면 상단의 핵심 정보 하나)
  const todayCourseCount = TODAY_COL >= 0
    ? courses.filter(c => c.day_of_week === TODAY_COL).length
    : 0;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* ── 상단 헤더 (토스 스타일) ── */}
      <View style={styles.header}>
        <View>
          {/* 학기 라벨 탭 → 春学期 ⇄ 秋学期 전환. 오늘 기준 학기가 아니면 배지로 알려준다 */}
          <TouchableOpacity
            onPress={toggleTerm}
            activeOpacity={0.6}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={styles.semesterRow}
            accessibilityRole="button"
            accessibilityLabel="学期を切り替える"
          >
            <Text style={styles.semesterLabel}>{semesterLabel(selectedTerm)}</Text>
            <Ionicons name="swap-horizontal" size={14} color={colors.textSecondary} />
            {selectedTerm !== currentTerm ? (
              <View style={styles.termBadge}>
                <Text style={styles.termBadgeText}>表示中</Text>
              </View>
            ) : null}
          </TouchableOpacity>
          <Text style={styles.headerTitle}>時間割</Text>
        </View>
        <View style={styles.headerActions}>
          {canBulkImport && (
            <TouchableOpacity
              style={styles.bulkButton}
              onPress={handleBulkImport}
              activeOpacity={0.8}
            >
              <Ionicons name="clipboard-outline" size={15} color={colors.primary} />
              <Text style={styles.bulkButtonText}>一括</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={styles.addButton}
            onPress={() => navigation.navigate('CourseAdd', { term: selectedTerm })}
            activeOpacity={0.8}
          >
            <Text style={styles.addButtonText}>＋ 追加</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.settingsButton}
            onPress={() => setSettingsVisible(true)}
            activeOpacity={0.6}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel="時間割の設定"
          >
            <Ionicons name="settings-outline" size={22} color={colors.gray700} />
          </TouchableOpacity>
        </View>
      </View>

      {loading ? (
        <TimetableSkeleton />
      ) : (
        <ScrollView showsVerticalScrollIndicator={false} onScroll={handleScroll} scrollEventThrottle={16} contentContainerStyle={{ paddingBottom: spacing.sm }}>{/* 아래 여백은 탭 바가 따로 챙긴다 — 회색 빈칸만 남아 줄임 (2026-12-09 사용자 요청) */}
          {/* ── 오늘 수업 요약 (전체 삭제는 헤더 ⚙ 시트로 옮김) ── */}
          {/*   주말에도 줄 자체는 남겨 아래 시간표 위치가 요일마다 달라지지 않게 한다 */}
          <View style={styles.summaryRow}>
            {TODAY_COL >= 0 && (
              <View style={styles.todaySummary}>
                <View style={[styles.todayDotLarge, { backgroundColor: todayColor }]} />
                <Text style={styles.todaySummaryText}>
                  今日は<Text style={[styles.todaySummaryStrong, { color: todayColor }]}>{todayCourseCount}コマ</Text>
                </Text>
              </View>
            )}
            <View style={{ flex: 1 }} />
            <TouchableOpacity
              style={styles.assignmentChip}
              onPress={() => navigation.navigate('Assignment')}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`課題 ${assignmentInfo.count}件`}
            >
              <Ionicons name="document-text-outline" size={15} color={colors.primary} />
              <Text style={styles.assignmentChipText}>
                課題{assignmentInfo.count > 0 ? ` ${assignmentInfo.count}件` : ''}
              </Text>
              {/* 3일 안 마감이 있으면 남은 날을 글자로 (2026-12-08: 빨간 점은 뜬금없다는 의견) — 課題 화면과 같은 말·색 */}
              {assignmentInfo.nearest && calcDday(assignmentInfo.nearest.due_date).isUrgent && (
                <Text style={styles.assignmentDue}>· {dueWord(assignmentInfo.nearest.due_date)}</Text>
              )}
              <Ionicons name="chevron-forward" size={14} color={colors.gray400} />
            </TouchableOpacity>
          </View>

          {/* ── 빈 상태: 수업이 하나도 없을 때 안내 (그리드는 아래에 그대로 유지) ── */}
          {courses.length === 0 && (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyEmoji}>📅</Text>
              <Text style={styles.emptyText}>時間割がまだありません</Text>
              <Text style={styles.emptySubText}>
                {canBulkImport
                  ? '授業を追加するか、一括取り込みで\nかんたんに始めましょう'
                  : '右上の＋から授業を追加して\n今週の予定をひと目で確認しましょう'}
              </Text>
              {canBulkImport && (
                <TouchableOpacity
                  style={styles.emptyButton}
                  onPress={handleBulkImport}
                  activeOpacity={0.85}
                >
                  <Text style={styles.emptyButtonText}>📋 時間割を一括取り込み</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* ── 시간표 카드 (에브리타임 그리드 + 토스 카드) ── */}
          <View style={styles.gridCard}>
            {/* 요일 헤더 행 */}
            <View style={styles.dayHeaderRow}>
              <View style={{ width: PERIOD_COL_WIDTH }} />
              {DAYS.map((day, i) => {
                const isToday = i === TODAY_COL;
                return (
                  <View key={i} style={styles.dayHeaderCell}>
                    <Text style={[
                      styles.dayHeaderText,
                      isToday && { color: todayColor, fontWeight: '700' },
                    ]}>
                      {day}
                    </Text>
                  </View>
                );
              })}
            </View>

            {/* 그리드 본문 */}
            {PERIODS.map((period) => (
              <View key={period} style={[styles.periodRow, { height: ROW_HEIGHT }]}>
                {/* 교시 라벨 */}
                <View style={styles.periodLabelCell}>
                  <Text style={styles.periodLabelText}>{period}</Text>
                  <Text
                    style={styles.periodTimeText}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.7}
                  >
                    {getPeriodStartTimeStr(period, universityInfo)}
                  </Text>
                </View>

                {/* 요일별 셀 */}
                {DAYS.map((_, dayIndex) => {
                  const course = getCourse(dayIndex, period);
                  const color = course ? getCourseColorFor(course) : null;
                  return (
                    <TouchableOpacity
                      key={dayIndex}
                      style={[
                        styles.cell,
                        course
                          ? { backgroundColor: color.bg }
                          : styles.cellEmpty,
                      ]}
                      onPress={() => {
                        if (course) {
                          setSelectedCourse(course);
                        } else {
                          navigation.navigate('CourseAdd', { day: dayIndex, period, term: selectedTerm });
                        }
                      }}
                      activeOpacity={0.7}
                    >
                      {course ? (
                        <>
                          <Text
                            style={[styles.courseName, { color: color.text }]}
                            numberOfLines={2}
                          >
                            {course.name}
                          </Text>
                          {course.room ? (
                            <Text
                              style={[styles.courseRoom, { color: color.text }]}
                              numberOfLines={1}
                            >
                              {course.room}
                            </Text>
                          ) : course.professor_name ? (
                            <Text
                              style={[styles.courseRoom, { color: color.text }]}
                              numberOfLines={1}
                            >
                              {course.professor_name}
                            </Text>
                          ) : null}
                          {/* 결석/지각이 1회 이상일 때만 우상단 배지 (欠=빨강, 遅=주황) */}
                          {(course.absent_count > 0 || course.late_count > 0) ? (
                            <View style={styles.attendanceBadge}>
                              {course.absent_count > 0 ? (
                                <Text style={[styles.attendanceBadgeText, { color: colors.danger }]}>
                                  欠{course.absent_count}
                                </Text>
                              ) : null}
                              {course.late_count > 0 ? (
                                <Text style={[styles.attendanceBadgeText, { color: colors.warning }]}>
                                  遅{course.late_count}
                                </Text>
                              ) : null}
                            </View>
                          ) : null}
                        </>
                      ) : null}
                    </TouchableOpacity>
                  );
                })}
              </View>
            ))}
          </View>

          {/* ── 하단 메뉴 섹션 (밀러의 법칙 — 3개 항목, 7±2 이내) ── */}
          <View style={styles.menuSection}>
            <Text style={styles.menuSectionTitle}>授業関連</Text>

            <TouchableOpacity
              style={styles.menuCard}
              activeOpacity={0.75}
              onPress={() => navigation.navigate('CourseReview')}
            >
              <Ionicons name="chatbox-ellipses-outline" size={22} color={colors.textPrimary} style={styles.menuCardIcon} />
              <View style={styles.menuCardText}>
                <Text style={styles.menuCardTitle}>講義評価</Text>
                <Text style={styles.menuCardDesc}>授業の評判を確認・投稿</Text>
              </View>
              <Text style={styles.menuCardChevron}>›</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.menuCard}
              activeOpacity={0.75}
              onPress={() => navigation.navigate('FreeTime')}
            >
              <Ionicons name="calendar-outline" size={22} color={colors.textPrimary} style={styles.menuCardIcon} />
              <View style={styles.menuCardText}>
                <Text style={styles.menuCardTitle}>空き時間合わせ</Text>
                <Text style={styles.menuCardDesc}>友達と共通の空き時間を探す</Text>
              </View>
              <Text style={styles.menuCardChevron}>›</Text>
            </TouchableOpacity>

            {links.syllabusUrl ? (
              <TouchableOpacity
                style={styles.menuCard}
                activeOpacity={0.75}
                onPress={() => WebBrowser.openBrowserAsync(links.syllabusUrl, {
                  toolbarColor: colors.primary,
                  controlsColor: '#FFFFFF',
                })}
              >
                <Ionicons name="book-outline" size={22} color={colors.textPrimary} style={styles.menuCardIcon} />
                <View style={styles.menuCardText}>
                  <Text style={styles.menuCardTitle}>シラバス</Text>
                  <Text style={styles.menuCardDesc}>{universityInfo.name} シラバス検索</Text>
                </View>
                <Text style={styles.menuCardChevron}>›</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </ScrollView>
      )}

      <CourseDetailModal
        course={selectedCourse}
        onClose={() => setSelectedCourse(null)}
        onDelete={handleDeleteCourse}
        onEdit={(course) => navigation.navigate('CourseAdd', { course })}
        onAttendanceChange={handleAttendanceChange}
        syllabusUrl={links.syllabusUrl || null}
        onOpenSyllabus={links.timetableUrl ? handleOpenCourseSyllabus : undefined}
        // 과제 탭의 추가 화면으로 과목명을 미리 채워서 이동 (NoticePreviewModal 과 같은 경로)
        onAddAssignment={(course) => navigation.navigate('Assignment', {
          screen: 'AssignmentAdd',
          params: { courseName: course.name },
        })}
      />
      {/* 「時間割の設定」 시트 — 색 규칙: 위험(되돌릴 수 없음)=빨강+🗑 / 취소=회색 */}
      <BottomSheet visible={settingsVisible} onClose={() => setSettingsVisible(false)}>
            <Text style={styles.sheetTitle}>時間割の設定</Text>

            <TouchableOpacity
              style={styles.sheetItem}
              onPress={handleClearAllFromSheet}
              disabled={courses.length === 0}
              activeOpacity={0.7}
              accessibilityRole="button"
            >
              <Ionicons name="trash-outline" size={20} color={courses.length === 0 ? colors.textDisabled : colors.danger} />
              <View style={styles.sheetItemTextBox}>
                <Text style={[styles.sheetDangerText, courses.length === 0 && styles.sheetDisabledText]}>
                  {termLabel(selectedTerm)}の時間割を全て削除
                </Text>
                <Text style={styles.sheetItemSub}>
                  {courses.length === 0 ? '削除する授業がありません' : `授業${courses.length}件・元に戻せません`}
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity style={styles.sheetCancel} onPress={() => setSettingsVisible(false)} activeOpacity={0.7}>
              <Text style={styles.sheetCancelText}>キャンセル</Text>
            </TouchableOpacity>
      </BottomSheet>
      <AiImportSheet
        visible={aiSheetVisible}
        siteLabel={links.aiTimetableLabel ?? null}
        siteGuide={links.aiTimetableGuide ?? null}
        onSite={() => runWithAiConsent(openAiSite)}
        onImages={() => runWithAiConsent(readAiImages)}
        onText={() => runWithAiConsent(openAiText)}
        onClose={() => setAiSheetVisible(false)}
      />
      <AiConsentModal
        visible={!!pendingAiAction}
        onAgree={handleAiConsentAgree}
        onCancel={() => setPendingAiAction(null)}
      />
      <AiReadingOverlay visible={aiImport.reading} />
      {confirmElement}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },

  // ── 헤더 ────────────────────────────────────
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.lg,
    backgroundColor: colors.background, // 보더 제거, 배경 일체화
  },
  semesterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.xs,
  },
  semesterLabel: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  termBadge: {
    backgroundColor: colors.primaryLight,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 1,
    marginLeft: 2,
  },
  termBadgeText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.primary,
    fontWeight: '700',
  },
  headerTitle: {
    ...typography.title2,
    color: colors.textPrimary,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  bulkButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.primaryLight,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
  },
  bulkButtonText: {
    color: colors.primary,
    ...typography.captionStrong,
  },
  addButton: {
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
  },
  addButtonText: {
    color: colors.white,
    ...typography.captionStrong,
  },

  // ── 오늘 요약 + 전체 삭제 줄 ──────────────────
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    marginBottom: spacing.md,
  },
  todaySummary: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  assignmentChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    ...shadow.card,
  },
  assignmentChipText: { ...typography.captionStrong, color: colors.primary },
  assignmentDue: { ...typography.captionStrong, color: colors.dangerText },
  settingsButton: {
    padding: spacing.xs,
  },
  // 「時間割の設定」 바텀시트
  sheetTitle: { ...typography.title3, color: colors.textPrimary, marginBottom: spacing.md },
  sheetItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  sheetItemTextBox: { flex: 1 },
  sheetDangerText: { ...typography.body1, fontWeight: '600', color: colors.danger },
  sheetDisabledText: { color: colors.textDisabled },
  sheetItemSub: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  sheetCancel: { alignItems: 'center', paddingVertical: spacing.md, marginTop: spacing.sm },
  sheetCancelText: { ...typography.body1, color: colors.gray700 },
  todayDotLarge: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: spacing.sm,
  },
  todaySummaryText: {
    ...typography.body2,
    color: colors.textSecondary,
  },
  todaySummaryStrong: {
    ...typography.bodyStrong,
  },

  // ── 시간표 카드 (토스 카드 컨테이너) ──────────
  gridCard: {
    marginHorizontal: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    ...shadow.card,
  },

  // 요일 헤더
  dayHeaderRow: {
    flexDirection: 'row',
    paddingBottom: spacing.sm,
    marginBottom: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.gray100,
  },
  dayHeaderCell: {
    flex: 1,
    alignItems: 'center',
  },
  dayHeaderText: {
    ...typography.captionStrong,
    color: colors.textSecondary,
  },

  // 교시 행
  periodRow: {
    flexDirection: 'row',
    marginBottom: 2,
  },
  periodLabelCell: {
    width: PERIOD_COL_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
    paddingRight: spacing.xs,
  },
  periodLabelText: {
    ...typography.captionStrong,
    color: colors.textSecondary,
  },
  periodTimeText: {
    ...typography.micro,
    color: colors.textSecondary,
    marginTop: 2,
  },

  // 셀
  cell: {
    flex: 1,
    marginHorizontal: 1,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.xs,
    alignItems: 'flex-start',
    justifyContent: 'flex-start',
  },
  cellEmpty: {
    backgroundColor: colors.gray50,
  },
  courseName: {
    ...typography.captionStrong,
    fontSize: 11,
    lineHeight: 14,
  },
  courseRoom: {
    ...typography.micro,
    marginTop: 2,
  },
  // 결석/지각 배지 — 칸 우상단. 흰 반투명 배경으로 색 텍스트 가독성 확보
  attendanceBadge: {
    position: 'absolute',
    top: 2,
    right: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: 'rgba(255,255,255,0.9)',
    borderRadius: 4,
    paddingHorizontal: 3,
    paddingVertical: 1,
  },
  attendanceBadgeText: {
    fontSize: 10,
    lineHeight: 11,
    fontWeight: '800',
  },

  // ── 하단 메뉴 ──────────────────────────────
  menuSection: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.xxl,
  },
  menuSectionTitle: {
    ...typography.captionStrong,
    color: colors.textSecondary,
    marginBottom: spacing.sm,
    paddingLeft: spacing.xs,
  },
  menuCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
    marginBottom: spacing.md,
    ...shadow.card,
  },
  menuCardIcon: {
    marginRight: spacing.md,
  },
  menuCardText: {
    flex: 1,
  },
  menuCardTitle: {
    ...typography.bodyStrong,
    color: colors.textPrimary,
    marginBottom: 2,
  },
  menuCardDesc: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  menuCardChevron: {
    fontSize: 22,
    color: colors.textDisabled,
    lineHeight: 24,
  },

  // ── 빈 상태 (부드러운 톤) ─────────────────
  // 수업 0건일 때 그리드 위에 표시하는 안내 카드 (인라인, 스크롤 흐름 내)
  emptyCard: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.xl,
    alignItems: 'center',
    ...shadow.card,
  },
  emptyOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: spacing.huge,
    backgroundColor: 'rgba(242,244,246,0.94)',
  },
  emptyEmoji: {
    fontSize: 48,
    marginBottom: spacing.lg,
  },
  emptyText: {
    ...typography.subtitle,
    color: colors.textPrimary,
    marginBottom: spacing.sm,
  },
  emptySubText: {
    ...typography.body2,
    color: colors.textSecondary,
    marginBottom: spacing.xxl,
    textAlign: 'center',
  },
  emptyButton: {
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.xxl,
    paddingVertical: spacing.md,
    borderRadius: radius.pill,
  },
  emptyButtonText: {
    color: colors.white,
    ...typography.bodyStrong,
  },
});
