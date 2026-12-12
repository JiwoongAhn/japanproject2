import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  Alert,
  AppState,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as WebBrowser from 'expo-web-browser';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../constants/colors';
import PostReactions from '../components/PostReactions';
import { OPEN_MAIL_CONNECT_KEY, OPEN_TIMETABLE_IMPORT_KEY } from '../constants/onboardingFlags';
import { HomeSkeleton } from '../components/Skeleton';
import TodayClasses from '../components/TodayClasses';
import WeekTimetable from '../components/WeekTimetable';
import HomeDisplaySheet from '../components/HomeDisplaySheet';
import ReleaseNoteSheet from '../components/ReleaseNoteSheet';
import { useHomeDisplay } from '../hooks/useHomeDisplay';
import { RELEASE_NOTES } from '../constants/releaseNotes';
import { pickReleaseNote, getSeenReleaseId, markReleaseSeen } from '../utils/releaseNotes';
import { typography } from '../constants/typography';
import { spacing, radius, shadow } from '../constants/spacing';
import { getCategoryInfo } from '../constants/boardCategories';
import { supabase } from '../lib/supabase';
import { getCourseStatus, getPeriodRanges, getCurrentTerm, pickTodayCourses, termLabel } from '../utils/timetable';
import { getTodayStr } from '../utils/date';
import { getUniversityInfo, getUniversityLinks, findUniversityByEmail } from '../utils/university';
import {
  resolveManabaSetupStage,
  shouldShowSetupBanner,
  getSetupBannerCopy,
  getSetupSheetCopy,
  shouldPromptSetup,
  resolvePushAction,
} from '../utils/manabaSetupStatus';
import SetupPromptSheet from '../components/SetupPromptSheet';
import { registerPushToken, getPushPermission } from '../lib/notifications';
import { DEMO_EMAIL } from '../constants/demo';
import { useAppUpdate } from '../hooks/useAppUpdate';
import HomeBanner from '../components/HomeBanner';
import { motion } from '../constants/motion';
import UpdateBanner from '../components/UpdateBanner';
import StoreUpdateModal from '../components/StoreUpdateModal';
import { universities } from '../constants/universities';
import ManabaNoticePreview from '../components/ManabaNoticePreview';
import { useTabBarScroll } from '../navigation/TabBarScrollContext';

// 이번 앱 실행에서 「まだ終わっていない設定」 안내 창을 이미 띄웠는가 (앱을 새로 켜면 false 로 시작)
let setupPromptShownThisLaunch = false;

const HIT = { top: 8, bottom: 8, left: 8, right: 8 };

// 알림 주소(push token) 등록 — 실패해도 홈은 계속 (getExpoPushTokenAsync 는 네트워크 오류로 throw 할 수 있다)
async function tryRegisterPush(prompt) {
  try {
    return await registerPushToken({ prompt });
  } catch {
    return null;
  }
}

export default function HomeScreen({ navigation }) {
  const { handleScroll } = useTabBarScroll();
  const [display] = useHomeDisplay(); // 홈에 무엇을 보여줄지 (ホームの表示)
  const [displaySheetVisible, setDisplaySheetVisible] = useState(false);
  // 「新しくなりました」 창 — releaseDone 이 true 가 된 뒤에야 다른 안내 창을 띄운다 (창이 겹치지 않게)
  const [userCreatedAt, setUserCreatedAt] = useState(null);
  const [releaseNote, setReleaseNote] = useState(null);
  const [releaseDone, setReleaseDone] = useState(false);
  const [todayCourses, setTodayCourses] = useState([]);
  const [week, setWeek] = useState({ courses: [], fallbackTerm: null }); // 「今週の時間割」용
  // manaba 통지 설정 상태 (⑤ 미완료 배너용) — { hasSubscription, verifiedAt, pushTokenCount }
  const [manabaSetup, setManabaSetup] = useState(null);
  // 알림 권한 { status, canAskAgain } — 「通知をオンにする」가 허용 팝업/설정 앱 중 무엇을 할지 정한다
  const [pushPermission, setPushPermission] = useState(null);
  const [setupSheetVisible, setSetupSheetVisible] = useState(false);
  // 다른 앱에 가 있던 시간 — 30분 이상이면 돌아왔을 때 안내 창을 다시 띄운다
  const backgroundAtRef = useRef(null);
  const backgroundedMsRef = useRef(0);
  // 현재 학기가 아닌 학기의 시간표를 보여주는 중이면 그 학기 코드 (② 대응)
  const [termFallback, setTermFallback] = useState(null);
  const [upcomingAssignments, setUpcomingAssignments] = useState([]);
  const [recentPosts, setRecentPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [userEmail, setUserEmail] = useState('');
  const [nickname, setNickname] = useState('');
  const [universityInfo, setUniversityInfo] = useState(universities[0]);
  // お知らせ 칸 카운트 — ManabaNoticePreview가 콜백으로 끌어올려줌 (미리보기 배지와 동일)
  const [noticeCounts, setNoticeCounts] = useState({ unread: 0, total: 0 });
  const handleNoticeCounts = useCallback((c) => setNoticeCounts(c), []);

  // 날짜/인사말 계산
  const now = new Date();
  const weekdays = ['日', '月', '火', '水', '木', '金', '土'];
  const dateStr = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 ${weekdays[now.getDay()]}曜日`;
  const hour = now.getHours();
  const greetSuffix = hour < 11 ? 'おはようございます！👋' : hour < 18 ? 'こんにちは！👋' : 'こんばんは！🌙';
  const greeting = nickname ? `${nickname}さん、${greetSuffix}` : greetSuffix;

  // 모든 데이터 한 번에 로드
  const fetchAll = useCallback(async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (user?.email) {
        setUserEmail(user.email);
        setUserCreatedAt(user.created_at ?? null);
        setUniversityInfo(getUniversityInfo(user.email));

        // 학번(nickname) 조회
        const { data: profile } = await supabase
          .from('profiles')
          .select('nickname')
          .eq('id', user.id)
          .single();
        if (profile?.nickname) setNickname(profile.nickname);
      }

      // ⚠️ 날짜는 반드시 "지금" 다시 계산한다.
      //    예전에는 렌더 시점의 now를 useCallback([])이 붙잡고 있어서, 앱을 켜 둔 채
      //    날이 바뀌면 계속 어제 요일의 수업을 조회했다(실기 버그 ② 원인 중 하나).
      const today = new Date();

      // 오늘 요일 → DB day_of_week (0=월, 4=금 / JS: 0=일, 1=월 ... 6=토)
      const jsDay = today.getDay(); // 0=일, 1=월 ... 6=토
      const dbDay = jsDay - 1;      // 0=월, 4=금, 토일은 -1, 6

      const todayStr = getTodayStr();
      const d3Str = (() => {
        const d = new Date(today);
        d.setDate(d.getDate() + 3);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      })();

      // 본인 대학 이름 (이메일 기준) — 게시글을 학교별로 분리하기 위해 사용
      const myUniversity = user?.email ? getUniversityInfo(user.email).name : null;

      const [coursesRes, assignmentsRes, postsRes] = await Promise.all([
        // 본인 수업 전부 (오늘 것은 아래에서 고르고, 전체는 「今週の時間割」에 쓴다)
        // 학기로 DB에서 거르지 않는다 — 어느 학기를 보여줄지는 pickTodayCourses가 정한다.
        // (현재 학기에 데이터가 없으면 다른 학기라도 보여줘 홈이 빈 채로 남지 않게 함)
        user
          ? supabase.from('courses').select('*').eq('user_id', user.id).order('period')
          : Promise.resolve({ data: [] }),

        // D-3 이내 미제출 과제
        supabase
          .from('assignments')
          .select('*, courses(name)')
          .eq('status', 'pending')
          .gte('due_date', todayStr)
          .lte('due_date', d3Str)
          .order('due_date'),

        // 최신 게시글 3개 — 본인 대학 게시글만
        myUniversity
          ? supabase
              .from('posts_v') // 가린 창구 (보안 A1)
              .select('*, post_comments:post_comments_v(count)')
              .eq('university', myUniversity)
              .order('created_at', { ascending: false })
              .limit(3)
          : Promise.resolve({ data: [] }),
      ]);

      if (coursesRes.data) {
        const term = getCurrentTerm(today);
        const picked = pickTodayCourses(coursesRes.data.filter((c) => c.day_of_week === dbDay), term);
        setWeek(pickTodayCourses(coursesRes.data, term));
        setTodayCourses(picked.courses);
        setTermFallback(picked.fallbackTerm);
      }
      if (assignmentsRes.data) setUpcomingAssignments(assignmentsRes.data);
      if (postsRes.data) setRecentPosts(postsRes.data);

      // manaba 통지 설정이 실제로 끝났는지 확인 (⑤ "연결했는데 통지가 안 와" 대응)
      // 주소 발급만 하고 학교 쪽 등록을 안 끝낸 사람 / 푸시 권한이 없는 사람을 찾아낸다.
      if (user) {
        const [subRes, tokenRes] = await Promise.all([
          supabase.from('mail_subscriptions').select('verified_at').eq('user_id', user.id).maybeSingle(),
          supabase.from('push_tokens').select('id', { count: 'exact', head: true }).eq('user_id', user.id),
        ]);
        let pushTokenCount = tokenRes.count ?? 0;
        // 알림 주소가 없으면 권한을 확인한다. 이미 허용돼 있으면(설정 앱에서 나중에 켠 경우 등) 여기서 조용히 등록한다.
        //   예전에는 로그인할 때만 등록해서, 나중에 알림을 켜도 다시 로그인하기 전까지 통지가 오지 않았다.
        if (pushTokenCount === 0) {
          const permission = await getPushPermission();
          setPushPermission(permission);
          if (permission?.status === 'granted' && (await tryRegisterPush(false))) pushTokenCount = 1;
        }
        setManabaSetup({
          hasSubscription: !!subRes.data,
          verifiedAt: subRes.data?.verified_at ?? null,
          pushTokenCount,
        });
      }
    } catch {
      // 네트워크 에러 등 — 빈 상태로 표시
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
    const unsubscribe = navigation.addListener('focus', fetchAll);
    return unsubscribe;
  }, [navigation, fetchAll]);

  // 앱이 다시 앞으로 오면 설정 상태를 새로 읽는다 (설정 앱에서 알림을 켜고 돌아온 경우 바로 반영)
  // 30분 이상 비웠다 돌아온 것이면 안내 창도 다시 띄울 수 있게 기록한다
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background') {
        backgroundAtRef.current = Date.now();
      } else if (next === 'active' && backgroundAtRef.current) {
        backgroundedMsRef.current = Date.now() - backgroundAtRef.current;
        backgroundAtRef.current = null;
        fetchAll();
      }
    });
    return () => sub.remove();
  }, [fetchAll]);

  // 온보딩 마지막에 "manaba通知を設定する"를 선택했으면, 홈 최초 진입 시 1회 자동으로
  // manaba 연결 화면을 연다. (플래그는 즉시 지워 재진입 시 반복되지 않게 함)
  // mode:'settings' → 온보딩에서 이미 마나바 안내를 봤으므로 중복 인트로 슬라이드를 건너뛰고
  // 곧바로 주소 발급 + 설정 가이드로 진입한다("온보딩 to 온보딩" 중복 제거 + 대기시간 단축).
  useEffect(() => {
    // ⚠️ 학교 판정이 끝나기 전에는 실행하지 않는다.
    //    universityInfo의 초기값이 국사관이라, 이메일을 받기 전에 판단하면
    //    manaba를 쓰지 않는 학교 학생에게도 이 화면이 열려 버린다.
    if (!userEmail) return;
    const myLinks = getUniversityLinks(findUniversityByEmail(userEmail)?.id);
    let alive = true;
    AsyncStorage.getItem(OPEN_MAIL_CONNECT_KEY).then((v) => {
      if (!alive || !v) return;
      AsyncStorage.removeItem(OPEN_MAIL_CONNECT_KEY).catch(() => {});
      // manaba를 쓰지 않는 학교에서는 열지 않는다.
      // (열면 국사관 manaba 리마인더 설정으로 이어져, 그 학교 학생에게는 무의미하다)
      if (!myLinks.manabaUrl) return;
      // 설정 화면이 바로 열리므로 「まだ終わっていない設定」 안내 창은 이번 실행에서 띄우지 않는다
      setupPromptShownThisLaunch = true;
      setSetupSheetVisible(false);
      // 2026-12-12 경량화: 주소 안내 화면을 건너뛰고 manaba 연결 화면(칸 자동 채우기)으로 바로
      navigation.navigate('ManabaReminderSetup');
    });
    // 「はじめのNステップ」에서 時間割를 고른 경우: 時間割 탭으로 가서 一括取り込み 를 1회 연다 (2026-12-11)
    AsyncStorage.getItem(OPEN_TIMETABLE_IMPORT_KEY).then((v) => {
      if (!alive || !v) return;
      AsyncStorage.removeItem(OPEN_TIMETABLE_IMPORT_KEY).catch(() => {});
      setupPromptShownThisLaunch = true;
      setSetupSheetVisible(false);
      navigation.navigate('Timetable', { screen: 'TimetableMain', params: { autoImport: Date.now() } });
    });
    return () => { alive = false; };
  }, [navigation, userEmail]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    fetchAll();
  }, [fetchAll]);

  // 현재 분(자정 기준)
  const nowMin = now.getHours() * 60 + now.getMinutes();
  // 현재 학교의 URL 정보
  const links = getUniversityLinks(universityInfo?.id);

  // 아바타 이니셜: 학번 첫 글자 (없으면 이메일 첫 글자)
  const avatarLetter = nickname
    ? nickname[0].toUpperCase()
    : userEmail
      ? userEmail[0].toUpperCase()
      : 'A';

  // ── 히어로 카드 데이터 계산 (현재 시각 기준 자동) ─────────────
  const isWeekend = now.getDay() === 0 || now.getDay() === 6;
  const periodRanges = getPeriodRanges(universityInfo);

  // 授業: 지금/다음 수업 1개 (진행중 우선, 없으면 가장 가까운 다음 수업 — todayCourses는 period 오름차순)
  let heroCourse = null;
  for (const c of todayCourses) {
    const st = getCourseStatus(c.period, nowMin, todayCourses, universityInfo);
    if (st === '進行中') { heroCourse = { course: c, status: st }; break; }
    if (st === '次の授業' && !heroCourse) heroCourse = { course: c, status: st };
  }
  let heroCourseTime = '';
  if (heroCourse) {
    const r = periodRanges[heroCourse.course.period];
    const sH = Math.floor(r.start / 60), sM = r.start % 60;
    const eH = Math.floor(r.end / 60), eM = r.end % 60;
    heroCourseTime = `${sH}:${String(sM).padStart(2, '0')}-${eH}:${String(eM).padStart(2, '0')}`;
  }

  // 授業 칸 메인 텍스트 분기 (4가지)
  //  1) 진행중/다음 수업 있음 → 시간 표시
  //  2) 주말 → 休日
  //  3) 평일 + 오늘 수업이 있었지만 다 끝남 → 本日終了
  //  4) 평일 + 오늘 수업 자체가 없음 → 授業なし
  let heroCourseMain;
  if (heroCourse) {
    heroCourseMain = heroCourseTime;
  } else if (isWeekend) {
    heroCourseMain = '休日 🎉';
  } else if (todayCourses.length > 0) {
    heroCourseMain = '本日終了';
  } else {
    heroCourseMain = '授業なし';
  }

  // お知らせ: 미리보기 배지와 동일한 숫자 — 안 읽은 게 있으면 그 수, 없으면 현재 공지 전체
  const hasUnreadNotice = noticeCounts.unread > 0;
  const noticeDisplayCount = hasUnreadNotice ? noticeCounts.unread : noticeCounts.total;
  const noticeMain = hasUnreadNotice ? '新着あり' : noticeCounts.total > 0 ? 'すべて既読' : 'なし';

  // ── manaba 통지 설정 미완료 배너 (⑤) ──
  // "연결은 했는데 통지가 안 오는" 상태를 홈에서 눈에 띄게 알려준다.
  // 마이페이지에만 표시하던 때는 사용자가 거기까지 들어가지 않아 계속 방치됐다.
  const setupStage = resolveManabaSetupStage({
    usesManaba: !!links.manabaUrl,
    hasSubscription: !!manabaSetup?.hasSubscription,
    verifiedAt: manabaSetup?.verifiedAt,
    pushTokenCount: manabaSetup?.pushTokenCount,
  });
  // manabaSetup이 아직 null(조회 전)이면 배너를 띄우지 않는다 — 깜빡임 방지
  // 업데이트 안내 (OTA = 앱 안에서 즉시 / store = App Store 로 이동)
  const {
    updateKind,
    storeVersion,
    releaseNotes,
    applying: updateApplying,
    error: updateError,
    applyOtaUpdate,
    openStore,
    dismiss: dismissUpdate,
  } = useAppUpdate();

  const updateKindRef = useRef(updateKind);
  updateKindRef.current = updateKind;

  const setupBanner = manabaSetup && shouldShowSetupBanner(setupStage)
    ? getSetupBannerCopy(setupStage)
    : null;
  const pushAction = resolvePushAction(pushPermission);
  const setupSheetCopy = getSetupSheetCopy(setupStage, pushAction);

  // 업데이트 뒤 처음 켰을 때 한 번 — 심사 데모 계정에는 띄우지 않는다 · 스토어 업데이트 창과 겹치지 않게
  useEffect(() => {
    if (!userEmail || updateKind === 'store' || releaseDone || releaseNote || displaySheetVisible) return undefined;
    let alive = true;
    let timer = null;
    getSeenReleaseId().then((seen) => {
      if (!alive) return;
      const note = userEmail === DEMO_EMAIL ? null : pickReleaseNote(RELEASE_NOTES, seen, userCreatedAt);
      // 스토어 업데이트 창이 막 닫힌 경우를 위해 잠깐 기다린다 (iOS 는 창이 겹치면 안 열린다)
      if (note) timer = setTimeout(() => setReleaseNote(note), motion.afterClose);
      else setReleaseDone(true);
    });
    return () => { alive = false; clearTimeout(timer); };
  }, [userEmail, userCreatedAt, updateKind, releaseDone, releaseNote, displaySheetVisible]);

  const closeReleaseNote = () => {
    if (releaseNote) markReleaseSeen(releaseNote.id);
    setReleaseDone(true);
    setReleaseNote(null);
  };

  // 안내 창: 앱을 새로 켰을 때 / 30분 이상 비웠다 돌아왔을 때만 (탭 이동으로는 안 뜬다)
  //   심사 데모 계정은 띄우지 않는다 (홈 배너는 그대로) · 스토어 업데이트 창과 겹치지 않게
  useEffect(() => {
    // 다른 창이 떠 있거나 다른 화면(manaba 등)이 위에 있으면 띄우지 않는다 — 열리지 못한 창이 홈을 막는다
    if (!releaseDone || displaySheetVisible || !navigation.isFocused()) return undefined;
    if (!manabaSetup || !userEmail || userEmail === DEMO_EMAIL || updateKind === 'store') return undefined;
    const backgroundedMs = backgroundedMsRef.current;
    backgroundedMsRef.current = 0;
    if (shouldPromptSetup({ stage: setupStage, coldStart: !setupPromptShownThisLaunch, backgroundedMs })) {
      setupPromptShownThisLaunch = true;
      // 「新しくなりました」 창이 막 닫힌 경우를 위해 잠깐 기다린다 (iOS 는 창이 겹치면 안 열린다)
      setTimeout(() => {
        // 기다리는 사이에 스토어 업데이트 창이 떴으면 양보한다 (그 창을 닫으면 다시 판단)
        if (updateKindRef.current === 'store') { setupPromptShownThisLaunch = false; return; }
        setSetupSheetVisible(true);
      }, motion.afterClose);
    }
    return undefined;
  }, [manabaSetup, setupStage, userEmail, updateKind, releaseDone, displaySheetVisible, navigation]);

  // 홈의 창은 한 번에 하나만 — 아래 시트가 하나라도 떠 있거나 막 닫히는 중이면 스토어 업데이트 창은 기다린다
  const anySheet = !!releaseNote || setupSheetVisible || displaySheetVisible;
  const [noSheet, setNoSheet] = useState(true);
  useEffect(() => {
    if (anySheet) { setNoSheet(false); return undefined; }
    const timer = setTimeout(() => setNoSheet(true), motion.afterClose);
    return () => clearTimeout(timer);
  }, [anySheet]);

  // 안내 창·홈 배너 공통: 단계에 맞는 곳으로 보낸다
  //   none → 메일 연결 온보딩(처음부터) / pending → manaba 연결 화면 / no-push → 허용 팝업 또는 설정 앱
  //   (예전 no-push 배너는 마이페이지로만 가서, 알림을 켤 방법이 없었다)
  const handleSetupAction = async () => {
    if (setupStage === 'none') {
      navigation.navigate('MailConnectOnboarding');
    } else if (setupStage === 'pending') {
      // 2026-12-12 경량화: 주소 안내 화면 없이 manaba 연결 화면(칸 자동 채우기)으로 바로
      navigation.navigate('ManabaReminderSetup');
    } else if (setupStage === 'no-push') {
      if (pushAction === 'settings') {
        Linking.openSettings().catch(() => {});
        return; // 돌아오면 AppState → fetchAll 이 등록·반영한다
      }
      await tryRegisterPush(pushAction === 'ask');
      fetchAll();
    }
  };

  // 안내 시트에서 누른 경우: 시트가 다 닫힌 뒤에 다음 화면·허용 팝업을 연다 (iOS 는 창이 겹치면 안 열린다)
  const handleSetupSheetAction = () => {
    setSetupSheetVisible(false);
    setTimeout(handleSetupAction, motion.afterClose);
  };

  // 課題: 마감 임박 과제 수 + 가장 가까운 1개의 D-day
  const nearestAssignment = upcomingAssignments[0] ?? null;
  let nearestDday = null;
  if (nearestAssignment) {
    const due = new Date(nearestAssignment.due_date);
    due.setHours(0, 0, 0, 0); // 시간대(JST +9h) 오차 제거: 課題 화면 calcDday와 동일 기준
    const today0 = new Date(); today0.setHours(0, 0, 0, 0);
    nearestDday = Math.round((due - today0) / (1000 * 60 * 60 * 24));
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <HomeSkeleton />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        onScroll={handleScroll}
        scrollEventThrottle={16}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
        }
      >

        {/* ── 헤더: 날짜 + 인사말 + 아바타 ── */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <Text style={styles.dateText}>{dateStr}</Text>
            {/* 한 줄에 안 들어가면 글자를 조금 줄인다 — 안드로이드(Pixel 8)에서 「こんにちは！…」로 잘려 👋가 안 보였다 (2026-12-09) */}
            <Text style={styles.greetingText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{greeting}</Text>
            <Text style={styles.universityText}>{universityInfo.name}</Text>
          </View>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{avatarLetter}</Text>
          </View>
        </View>

        {/* ── 🎉 업데이트 안내 배너 (OTA: 앱 안에서 바로 적용) ── */}
        {updateKind === 'ota' && (
          <UpdateBanner
            onUpdate={applyOtaUpdate}
            onDismiss={dismissUpdate}
            applying={updateApplying}
            error={updateError}
          />
        )}

        {/* ── ⚠️ manaba 통지 설정 미완료 배너 ── */}
        {setupBanner && (
          <HomeBanner
            icon="alert-circle-outline"
            iconColor={colors.warning}
            title={setupBanner.title}
            text={setupBanner.body}
            action={setupBanner.action}
            onAction={handleSetupAction}
          />
        )}

        {/* ── ★ 요약 히어로 카드 (今日のまとめ) ── */}
        <View style={styles.heroCard}>
          <View style={styles.heroTitleRow}>
            <Text style={styles.heroTitle}>今日のまとめ</Text>
            {/* 현재 학기 수업이 없어 다른 학기를 보여주는 중이면 그 사실을 알린다.
                (홈이 이유 없이 비어 보이던 문제 ②의 사용자 안내) */}
            {termFallback && (
              <Text style={styles.heroTermNote}>{termLabel(termFallback)}を表示中</Text>
            )}
          </View>
          <View style={styles.heroRow}>
            {/* 授業 — 현재 시각 기준 지금/다음 수업 */}
            <TouchableOpacity
              style={styles.heroTile}
              activeOpacity={0.7}
              onPress={() => navigation.navigate('Timetable')}
            >
              <Text style={styles.heroLabel}>授業</Text>
              <Text style={[styles.heroNumber, todayCourses.length > 0 && { color: colors.primary }]}>{todayCourses.length}</Text>
              <Text style={styles.heroDetailStrong} numberOfLines={1}>
                {heroCourseMain}
              </Text>
              {heroCourse && (
                <Text style={styles.heroDetail} numberOfLines={1}>{heroCourse.course.name}</Text>
              )}
              {heroCourse?.course.room ? (
                <Text style={styles.heroDetail} numberOfLines={1}>{heroCourse.course.room}</Text>
              ) : null}
            </TouchableOpacity>

            <View style={styles.heroDivider} />

            {/* 課題 — 마감 임박 1순위 */}
            <TouchableOpacity
              style={styles.heroTile}
              activeOpacity={0.7}
              onPress={() => navigation.navigate('Assignment')}
            >
              <Text style={styles.heroLabel}>課題</Text>
              <Text style={[styles.heroNumber, upcomingAssignments.length > 0 && { color: colors.warning }]}>{upcomingAssignments.length}</Text>
              <Text style={styles.heroDetailStrong} numberOfLines={1}>
                {nearestAssignment ? nearestAssignment.title : 'なし'}
              </Text>
              {nearestAssignment && (
                <Text style={[styles.heroDetail, { color: colors.dangerText, fontWeight: '700' }]} numberOfLines={1}>
                  {/* 課題 화면과 같은 말 (2026-12-08: 홈만 「D-1」로 남아 있었다) */}
                  {nearestDday <= 0 ? '今日まで' : nearestDday === 1 ? '明日まで' : `あと${nearestDday}日`}
                </Text>
              )}
            </TouchableOpacity>

            <View style={styles.heroDivider} />

            {/* 公示 — 안 읽은 manaba 공지 수 */}
            <TouchableOpacity
              style={styles.heroTile}
              activeOpacity={0.7}
              onPress={() => {
                // お知らせ 목록은 저장된 알림(DB 리마인더)만 보여준다.
                // 이전엔 마나바 홈을 실시간 파싱해 이미 읽은 코스 공지까지 떠서
                // "옛 데이터가 남은 것처럼" 보였다(실기 피드백) → 파싱 경로 제거.
                if (links.manabaUrl) {
                  navigation.navigate('Manaba', {
                    screen: 'ManabaNoticeList',
                    params: { notices: noticeCounts.notices ?? [] },
                  });
                  return;
                }
                // manaba를 쓰지 않는 학교: 예전에는 눌러도 아무 반응이 없어
                // 고장난 것처럼 보였다 → 상황을 알리고 학교 LMS로 안내한다.
                Alert.alert(
                  'お知らせの自動取得は準備中です',
                  'ご利用の大学のシステムからの自動取得は、現在準備を進めています。\nお知らせは学校のサイトでご確認ください。',
                  links.lmsUrl
                    ? [
                        { text: '閉じる', style: 'cancel' },
                        {
                          text: `${links.lmsLabel ?? 'LMS'}を開く`,
                          // 앱 내 브라우저(쿠키 유지·자동입력)로 — 외부 브라우저면 매번 재로그인
                          onPress: () =>
                            navigation.navigate('SchoolWeb', {
                              url: links.lmsUrl,
                              title: links.lmsLabel ?? 'LMS',
                              autoLogin: true,
                            }),
                        },
                      ]
                    : [{ text: '閉じる', style: 'cancel' }]
                );
              }}
            >
              <View style={styles.heroLabelRow}>
                <Text style={styles.heroLabel}>お知らせ</Text>
                {hasUnreadNotice && <View style={styles.redDot} />}
              </View>
              <Text style={[styles.heroNumber, hasUnreadNotice && { color: colors.danger }]}>{noticeDisplayCount}</Text>
              <Text style={styles.heroDetailStrong} numberOfLines={1}>
                {noticeMain}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* ── 時間割 (ホームの表示 에서 今日 / 1週間 / 表示しない) ── */}
        {display.timetable === 'week' && (
          <View style={[styles.section, styles.weekSection]}>
            <View style={[styles.sectionHeader, styles.weekHeader]}>
              <Text style={styles.sectionTitle}>
                今週の時間割
                {week.fallbackTerm ? <Text style={styles.heroTermNote}>　{termLabel(week.fallbackTerm)}</Text> : null}
              </Text>
              <TouchableOpacity onPress={() => navigation.navigate('Timetable')} hitSlop={HIT}>
                <Text style={styles.seeAll}>時間割を見る</Text>
              </TouchableOpacity>
            </View>
            <WeekTimetable
              courses={week.courses}
              todayCol={isWeekend ? -1 : now.getDay() - 1}
              university={universityInfo}
              onPress={() => navigation.navigate('Timetable')}
            />
          </View>
        )}
        {display.timetable === 'today' && (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>今日の時間割</Text>
              <TouchableOpacity onPress={() => navigation.navigate('Timetable')} hitSlop={HIT}>
                <Text style={styles.seeAll}>時間割を見る</Text>
              </TouchableOpacity>
            </View>
            <TodayClasses
              courses={todayCourses}
              nowMin={nowMin}
              university={universityInfo}
              emptyText={isWeekend ? '今日はお休みです' : '今日の授業はありません'}
              onPress={() => navigation.navigate('Timetable')}
            />
          </View>
        )}

        {/* ── 講義評価·掲示板 바로가기 ── */}
        {display.shortcuts && (
          <View style={styles.shortcuts}>
            {[
              // 뒤로 누르면 홈으로 돌아오게 fromHome 을 넘긴다 (initial:false = 時間割 화면을 밑에 깔아 둔다)
              { icon: 'star-outline', label: '講義評価', onPress: () => navigation.navigate('Timetable', { screen: 'CourseReview', initial: false, params: { fromHome: true } }) },
              { icon: 'chatbubble-ellipses-outline', label: '掲示板', onPress: () => navigation.navigate('Community', { screen: 'PostList' }) },
            ].map((s) => (
              <TouchableOpacity key={s.label} style={styles.shortcut} activeOpacity={0.7} onPress={s.onPress} accessibilityRole="button">
                <View style={styles.shortcutIcon}>
                  <Ionicons name={s.icon} size={20} color={colors.primary} />
                </View>
                <Text style={styles.shortcutText}>{s.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {/* ── manaba 공지 미리보기 (manaba 쓰는 학교만) ──
            숨겨도 화면에서 빼지는 않는다 — 위 「お知らせ」 숫자를 이 부품이 세어 주기 때문 */}
        {links.manabaUrl && (
          <ManabaNoticePreview navigation={navigation} onCountsChange={handleNoticeCounts} hidden={!display.notices} />
        )}

        {/* ── 掲示板 미리보기 ── */}
        {display.board && (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>掲示板</Text>
            <TouchableOpacity onPress={() => navigation.navigate('Community')}>
              <Text style={styles.seeAll}>すべて見る</Text>
            </TouchableOpacity>
          </View>

          {recentPosts.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyCardText}>まだ投稿がありません</Text>
            </View>
          ) : (
            recentPosts.map((post, i) => {
              const catInfo = getCategoryInfo(post.category);
              const commentCount = post.post_comments?.[0]?.count ?? 0;
              return (
                <TouchableOpacity
                  key={post.id}
                  style={[styles.postCard, i === 0 && styles.postCardFirst, i === recentPosts.length - 1 && styles.postCardLast]}
                  activeOpacity={0.7}
                  onPress={() => navigation.navigate('Community', {
                    screen: 'PostDetail',
                    params: { postId: post.id },
                  })}
                >
                  <View style={styles.postHeader}>
                    <View style={[styles.categoryBadge, { backgroundColor: catInfo.color + '18' }]}>
                      <Text style={[styles.categoryBadgeText, { color: catInfo.textColor }]}>{catInfo.label}</Text>
                    </View>
                    <Text style={styles.postAnon}>{post.is_anonymous ? '匿名' : '実名'}</Text>
                  </View>
                  <Text style={styles.postTitle} numberOfLines={1}>{post.title}</Text>
                  <PostReactions
                    style={styles.postFooter}
                    likeCount={post.like_count || 0}
                    commentCount={commentCount}
                    size={15}
                  />
                </TouchableOpacity>
              );
            })
          )}
        </View>
        )}

        {/* ── 学校情報 2×2 그리드 ── */}
        {display.school && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>学校情報</Text>
          <View style={styles.schoolGrid}>
            {[
              // manaba는 앱 내부 WebView 화면(쿠키 저장+공지 파싱)으로 진입
              // manaba 없으면 lmsUrl(WebClass/UNIPA 등)을 앱 내 브라우저(쿠키 유지+자동입력)로 대체
              // — 외부 브라우저로 열면 세션이 공유되지 않아 매번 재로그인이 필요했음(2026-09-20 일반화)
              ...(links.manabaUrl
                ? [{ icon: 'book', label: 'manaba', internal: 'Manaba' }]
                : links.lmsUrl
                  ? [{ icon: 'book', label: links.lmsLabel ?? 'LMS', url: links.lmsUrl, webview: true, autoLogin: true }]
                  : []
              ),
              // 학사 포털(국사관 kaede-i 등)은 앱 내부 WebView로 진입 (autoLogin: ID/PW 자동 로그인)
              { icon: 'calendar', label: links.portalLabel ?? 'ポータル', url: links.portalUrl, webview: true, autoLogin: true },
              { icon: 'school', label: 'ホームページ', url: links.homepageUrl },
            ].filter(item => item.url || item.internal).map((item) => (
              <TouchableOpacity
                key={item.label}
                style={styles.schoolCard}
                activeOpacity={0.7}
                onPress={() => {
                  if (item.internal) navigation.navigate(item.internal);
                  else if (item.webview) navigation.navigate('SchoolWeb', { url: item.url, title: item.label, autoLogin: item.autoLogin });
                  else WebBrowser.openBrowserAsync(item.url);
                }}
              >
                <View style={styles.schoolIconChip}>
                  <Ionicons name={item.icon} size={26} color={colors.primary} />
                </View>
                <Text style={styles.schoolLabel}>{item.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        )}

        <TouchableOpacity style={styles.editDisplay} onPress={() => setDisplaySheetVisible(true)} hitSlop={HIT} accessibilityRole="button">
          <Ionicons name="options-outline" size={16} color={colors.primary} />
          <Text style={styles.seeAll}>ホームの表示を変更</Text>
        </TouchableOpacity>
      </ScrollView>

      <HomeDisplaySheet visible={displaySheetVisible} onClose={() => setDisplaySheetVisible(false)} usesManaba={!!links.manabaUrl} />
      <ReleaseNoteSheet note={releaseNote} onClose={closeReleaseNote} />
      {/* 앱을 열 때 올라오는 설정 안내 시트 */}
      <SetupPromptSheet
        visible={setupSheetVisible}
        copy={setupSheetCopy}
        onAction={handleSetupSheetAction}
        onLater={() => setSetupSheetVisible(false)}
      />
      {/* ── 📦 네이티브 업데이트 모달 (App Store 로 이동) ── */}
      <StoreUpdateModal
        visible={updateKind === 'store' && noSheet}
        storeVersion={storeVersion}
        releaseNotes={releaseNotes}
        onOpenStore={openStore}
        onDismiss={dismissUpdate}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    paddingTop: spacing.md,
    // 탭 바는 화면 아래 자기 자리를 따로 차지하므로(AnimatedTabBar) 큰 여백이 필요 없다.
    // 「ホームの表示を変更」을 누를 수 있을 만큼만 남긴다 (2026-12-09 사용자 요청: 회색 여백 줄이기)
    paddingBottom: spacing.sm,
  },

  // 헤더 (흰색 카드)
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
    padding: spacing.xl,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    ...shadow.card,
  },
  headerLeft: {
    flex: 1,
  },
  dateText: {
    ...typography.caption,
    color: colors.textSecondary,
    marginBottom: spacing.xs,
  },
  greetingText: {
    ...typography.title2,
    color: colors.textPrimary,
    marginBottom: spacing.xs,
  },
  universityText: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.xl,
  },
  avatarText: {
    ...typography.subtitle,
    color: colors.primary,
  },

  // ★ 히어로 카드 (今日のまとめ)
  heroTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroTermNote: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  heroCard: {
    backgroundColor: colors.surface,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
    padding: spacing.xl,
    borderRadius: radius.lg,
    ...shadow.card,
  },
  heroTitle: { ...typography.subtitle, color: colors.textPrimary, marginBottom: spacing.md },
  heroRow: { flexDirection: 'row', alignItems: 'stretch' },
  heroTile: { flex: 1, alignItems: 'center', paddingHorizontal: spacing.xs },
  heroDivider: { width: 1, backgroundColor: colors.border, marginVertical: spacing.xs },
  heroLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  heroLabel: { ...typography.caption, color: colors.textSecondary, marginBottom: spacing.xs },
  // 기본은 회색 — 할 일이 있을 때만 색을 입힌다 (0 이면 눈에 띄지 않게)
  heroNumber: { ...typography.display, color: colors.textMuted, marginBottom: spacing.xs },
  heroDetailStrong: { ...typography.small, fontWeight: '700', color: colors.textPrimary, textAlign: 'center' },
  heroDetail: { ...typography.small, color: colors.textSecondary, textAlign: 'center' },
  redDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.danger, marginBottom: spacing.xs },

  // 섹션 공통 (흰색 카드)
  section: {
    backgroundColor: colors.surface,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
    padding: spacing.xl, // 홈 카드 안쪽 여백은 모두 20
    borderRadius: radius.lg,
    ...shadow.card,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  sectionTitle: {
    ...typography.subtitle,
    color: colors.textPrimary,
  },
  seeAll: {
    ...typography.caption,
    color: colors.primary,
  },
  countBadge: {
    backgroundColor: colors.danger + '18',
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  countBadgeText: {
    ...typography.small,
    fontWeight: '700',
    color: colors.danger,
  },

  // 주간 표는 칸을 최대한 넓히려고 안쪽 여백을 줄인다 (제목은 다른 카드와 같은 줄에 맞춤)
  weekSection: { paddingHorizontal: spacing.md, paddingBottom: spacing.md },
  weekHeader: { paddingHorizontal: spacing.sm },
  // 講義評価·掲示板 바로가기
  shortcuts: { flexDirection: 'row', gap: spacing.md, marginHorizontal: spacing.lg, marginBottom: spacing.md },
  shortcut: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, ...shadow.card,
  },
  shortcutIcon: {
    width: 36, height: 36, borderRadius: radius.md, backgroundColor: colors.primaryLight,
    alignItems: 'center', justifyContent: 'center',
  },
  shortcutText: { ...typography.bodyStrong, color: colors.textPrimary },
  editDisplay: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: spacing.xs, paddingVertical: spacing.md,
  },

  // 빈 상태 카드
  emptyCard: {
    paddingVertical: spacing.sm,
    alignItems: 'center',
  },
  emptyCardText: {
    ...typography.caption,
    color: colors.textSecondary,
  },

  // 오늘 수업 카드
  courseCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.gray50,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
    overflow: 'hidden',
  },
  courseColorBar: {
    width: 4,
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: 2,
  },
  courseInfo: {
    flex: 1,
    paddingLeft: spacing.lg,
  },
  courseName: {
    ...typography.body2,
    fontWeight: '600',
    color: colors.textPrimary,
    marginBottom: 3,
  },
  courseDetail: {
    ...typography.small,
    fontWeight: '400',
    color: colors.textSecondary,
  },
  statusBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.sm,
    backgroundColor: colors.gray100,
  },
  statusBadgeActive: {
    backgroundColor: colors.success + '18',
  },
  statusBadgeNext: {
    backgroundColor: colors.warning + '18',
  },
  statusBadgeText: {
    ...typography.small,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  statusBadgeTextActive: {
    color: colors.success,
  },
  statusBadgeTextNext: {
    color: colors.warning,
  },

  // 과제 카드
  assignmentCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.gray50,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  assignmentInfo: {
    flex: 1,
    marginRight: spacing.md,
  },
  assignmentCourse: {
    ...typography.small,
    fontWeight: '400',
    color: colors.textSecondary,
    marginBottom: 3,
  },
  assignmentTitle: {
    ...typography.body2,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  ddayBadge: {
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs,
    borderRadius: radius.sm,
  },
  ddayText: {
    ...typography.caption,
    fontWeight: '700',
  },

  // 게시판 카드
  // 카드 안의 카드 대신 줄로 나눈다
  postCard: {
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.gray100,
  },
  postCardFirst: { borderTopWidth: 0, paddingTop: 0 },
  postCardLast: { paddingBottom: 0 },
  postHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.sm - 2,
  },
  categoryBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.sm - 2,
  },
  categoryBadgeText: {
    ...typography.small,
    fontWeight: '600',
  },
  postAnon: {
    ...typography.small,
    fontWeight: '400',
    color: colors.textSecondary,
  },
  postTitle: {
    ...typography.body2,
    fontWeight: '500',
    color: colors.textPrimary,
    marginBottom: spacing.sm,
  },
  postFooter: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  postReaction: {
    ...typography.small,
    fontWeight: '400',
    color: colors.textSecondary,
  },

  // 학교 정보 그리드
  schoolGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  schoolCard: {
    flex: 1,
    backgroundColor: colors.gray50,
    borderRadius: radius.md,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.sm,
    alignItems: 'center',
    gap: spacing.sm,
  },
  schoolIconChip: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  schoolIcon: {
    fontSize: 20,
  },
  schoolLabel: {
    ...typography.small,
    fontWeight: '600',
    color: colors.textPrimary,
    textAlign: 'center',
  },
});
