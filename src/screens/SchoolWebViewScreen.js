import React, { useRef, useState, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { UNIPAS_USER_AGENT } from '../constants/manaba';
import UnofficialNotice from '../components/UnofficialNotice';
import { useConfirm } from '../hooks/useConfirm';
import { clearSchoolSite, logoutMessage, siteNameFor } from '../utils/schoolLogout';
import { colors } from '../constants/colors';
import LoadingDots from '../components/LoadingDots';
import {
  DISABLE_AUTOCAPS_JS,
  saveCookies,
  getSavedCookieHeader,
  restoreCookies,
  cookieKeyForUrl,
  PROBE_LOGIN_FORM_JS,
} from '../utils/schoolCookies';
// 자동 재로그인(ID/PW 기기 저장 + 자동 입력)은 manaba 화면과 같은 공용 훅.
// 허용 호스트는 universityLinks[id].autoLoginHosts — 목록에 없는 사이트의 폼은 캡처·자동입력하지 않는다.
import { useAutoRelogin } from '../hooks/useAutoRelogin';
import { hostOf } from '../utils/autoLoginPolicy';
import { useAuth } from '../lib/AuthProvider';
import { findUniversityByEmail, getUniversityInfo, getUniversityLinks } from '../utils/university';
import { parseTimetable } from '../utils/timetableRouter';
import { getCurrentTerm, pickImportTerm } from '../utils/timetable';
import { shouldShowExtractButton } from '../utils/timetableImport';
import { buildKaedeCellId, buildSyllabusClickJS } from '../utils/syllabusLink';
import { CAPTURE_PAGE_JS, buildSiteGuide } from '../utils/aiTimetable';
import { useAiTimetableImport } from '../hooks/useAiTimetableImport';
import AiReadingOverlay from '../components/AiReadingOverlay';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  classifyLoginFailure,
  getFailureCopy,
  buildFailureEntry,
  recordLoginFailure,
} from '../utils/loginDiagnostics';

// 카에데 MY時間割 셀 추출 스크립트
// 각 수업 칸은 <td id="Cell{열}_{교시}_{Spring|Autumn}" class="cell"> 구조.
// id(요일·교시·학기) + 과목명(.lecture_name) + 교수명(教員：…)만 뽑아 배열로 보낸다.
// 셀 id를 그대로 보내고 요일/교시 해석은 RN의 parseKaedeTimetable이 담당.
const KAEDE_EXTRACT_JS = `(function(){
  try {
    var cells = document.querySelectorAll('td.cell');
    var out = [];
    for (var i = 0; i < cells.length; i++) {
      var td = cells[i];
      var nameEl = td.querySelector('.lecture_name');
      if (!nameEl) continue;                       // 빈 칸(공강) 제외
      var name = (nameEl.textContent || '').trim();
      if (!name) continue;
      var prof = '';
      var hides = td.querySelectorAll('.mobile-hide');
      for (var j = 0; j < hides.length; j++) {
        var t = (hides[j].textContent || '').trim();
        if (t.indexOf('教員：') === 0) prof = t.replace('教員：', '').trim();
      }
      out.push({ id: td.id, name: name, professor: prof });
    }
    window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'kaedeCells', cells: out, url: location.href }));
  } catch (e) {
    window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'kaedeCells', error: String(e) }));
  }
  true;
})();`;

// 범용 학교 사이트 WebView 화면 (kaede-i, 타교 LMS/포털 등 재사용)
// route.params: { url, title, autoLogin?, forTimetableImport?, syllabusTarget?, aiTimetable?, aiTimetableGuide? }
//   aiTimetable: 전용 파서가 없는 학교의 AI 시간표 읽기 모드 — 위쪽 안내 띠 + 왼쪽 아래 「時間割を読み取る」 버튼.
//                ID/PW 는 저장하지 않는다(autoLogin 기본 false). 학생이 직접 로그인하고 時間割 화면을 연다.
//
// syllabusTarget={ day, period, term } 이면 과목별 시라바스 모드:
//   MY時間割 페이지에 도착하는 즉시 해당 셀의 シラバス 링크(onclick=OpenSyllabusWindow(uid))에서
//   uid를 읽어 같은 WebView 안에서 /Syllabus/SyllabusViewVer2.aspx?uid=… 로 1회 이동한다.
//   (원래 링크는 window.open 새 창이라 WebView에서 그냥 클릭하면 안 열림 — utils/syllabusLink.js 참조)
//
// autoLogin=true 이면 A방식 자동 로그인 활성 (useAutoRelogin):
//   - 저장된 ID/PW가 있으면 로그인 폼에 자동 입력 + 제출
//   - 저장된 게 없으면 사용자가 직접 로그인 → 입력값을 캡처해 암호화 저장(다음부터 자동)
//   - 단, 그 학교의 autoLoginHosts 에 있는 호스트의 폼만 대상 (그 외는 쿠키 영속만)
//   ※ ID/PW는 기기 내 AES-256 저장, 서버 전송 없음
// 로그인 여부는 URL이 아니라 페이지 로드 후 프로브(비밀번호 칸 유무)로 판정한다.
export default function SchoolWebViewScreen({ navigation, route }) {
  const { confirm, confirmElement } = useConfirm('center');
  const {
    url, title, autoLogin = false, forTimetableImport = false, syllabusTarget = null,
    aiTimetable = false, aiTimetableGuide = null,
    // returnTo: 미리보기에서 저장한 뒤 돌아갈 화면 (manaba 연결 중 「待っている間に時間割を取り込む」 — 2026-12-12)
    returnTo = null,
  } = route.params ?? {};
  // 과목별 시라바스 모드: 클릭할 kaede 셀 id (형식이 안 맞으면 null → 일반 모드처럼 동작)
  const syllabusCellId = syllabusTarget ? buildKaedeCellId(syllabusTarget) : null;
  // 로그인 후 MY時間割 페이지 도착을 감시해야 하는 경로인지(일괄취급 / 과목별 시라바스)
  const wantsTimetablePage = forTimetableImport || !!syllabusCellId;
  const { session } = useAuth();
  // 시간표 파싱에 쓸 학교 id (카에데=국사관 → 전용 파서로 라우팅. 표시용 폴백 있음)
  const universityId = getUniversityInfo(session?.user?.email)?.id;
  // 자동 로그인 정책용 학교 링크 (폴백 없음 — 모르는 학교면 {} → 자동입력 미지원으로 안전하게 강등)
  const links = useMemo(
    () => getUniversityLinks(findUniversityByEmail(session?.user?.email)?.id),
    [session?.user?.email]
  );
  const cookieKey = useMemo(() => cookieKeyForUrl(url), [url]);
  const webViewRef = useRef(null);
  // 시간표 가져오기에서는 첫 로그인 때 「自動ログイン情報が見つかりません」 창을 띄우지 않는다 (로그인 화면이 그대로 보이므로)
  const relogin = useAutoRelogin({ webViewRef, links, enabled: autoLogin, noCredsAlert: !forTimetableImport });
  const aiImport = useAiTimetableImport({
    navigation,
    universityName: getUniversityInfo(session?.user?.email)?.name,
  });
  // #3: 로그인 후 MY時間割 페이지로 자동 이동시키기 위한 상태
  const sawLoginPageRef = useRef(false);          // 비밀번호 칸이 있는 로그인 페이지를 본 적 있는지
  const redirectedToTimetableRef = useRef(false); // 시간표 페이지로 1회만 자동 이동
  const syllabusClickedRef = useRef(false);       // 과목별 시라바스 링크 자동 클릭은 1회만
  const autoExtractedRef = useRef(false);         // MY時間割 도착 시 자동 읽기는 1회만 (다시 읽기는 버튼으로)
  const [loading, setLoading] = useState(true);
  const [canGoBack, setCanGoBack] = useState(false);
  const [currentUrl, setCurrentUrl] = useState(url ?? ''); // 현재 보고 있는 페이지 URL
  const [ready, setReady] = useState(false);
  // 로그인 상태: 프로브에서 "비밀번호 칸 없는 페이지"를 보면 true (단방향 — 면책 고지 재표시 방지).
  // SSO IdP로 튕긴 순간을 로그인 완료로 오판하지 않도록 URL 변화가 아니라 DOM으로 판정한다.
  const [loggedIn, setLoggedIn] = useState(false);
  const [cookieHeader, setCookieHeader] = useState(null);

  // 마운트 시: 쿠키 복원(보조) → 그 후 WebView 렌더. (저장된 ID/PW는 훅이 로그인 폼을 볼 때 로드)
  useEffect(() => {
    let mounted = true;
    (async () => {
      await restoreCookies(url, cookieKey);
      const header = await getSavedCookieHeader(cookieKey);
      if (mounted) {
        setCookieHeader(header || null);
        setReady(true);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [url, cookieKey]);

  const handleNavStateChange = (navState) => {
    setCanGoBack(navState.canGoBack);
    setCurrentUrl(navState.url || '');
  };

  // 추출 버튼 노출 여부 — 시간표 임포트 경로 + (로그인됨 또는 시간표 페이지).
  // 기기별 자동이동 실패로 URL이 안 맞아도, 로그인만 됐으면 버튼을 띄워 직접 열고
  // 누를 수 있게 한다. (판단 로직은 utils/timetableImport에서 테스트)
  const showExtractButton = shouldShowExtractButton({ forTimetableImport, loggedIn, currentUrl });

  // WebView 내부 페이지 뒤로가기 (잘못 들어갔을 때 한 페이지 복귀)
  const handleWebBack = () => {
    if (canGoBack) webViewRef.current?.goBack();
  };

  // 모달 전체 닫기 — 터치 한 번에 시간표/홈으로 복귀
  const handleClose = () => {
    navigation.goBack();
  };

  // WebView 메시지 수신
  //   credentials  사용자가 직접 로그인할 때 입력한 ID/PW → 허용 호스트면 암호화 저장 (훅)
  //   loginProbe   로그인 폼 여부 → 자동 재로그인 / 로그인 완료 판정 / 시간표 페이지 유도
  //   kaedeCells   카에데 시간표 셀 추출 결과 → 파싱 → 확인 → 미리보기 화면으로 이동
  const handleMessage = (event) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg.type === 'credentials') {
        relogin.handleCredentials(msg);
      } else if (msg.type === 'loginProbe') {
        handleLoginProbe(msg);
      } else if (msg.type === 'kaedeCells') {
        handleExtractedCells(msg);
      } else if (msg.type === 'syllabusClick') {
        handleSyllabusClickResult(msg);
      } else if (msg.type === 'pageCapture') {
        handlePageCapture(msg);
      }
    } catch (_) {}
  };

  // 프로브 결과 처리
  //   (1) 비밀번호 칸 있음 = 로그인 폼 → 훅이 캡처 훅 주입 + 저장된 ID/PW 자동 입력 (허용 호스트만)
  //   (2) 비밀번호 칸 없음 = 로그인된 페이지 → 성공 처리 + 쿠키 저장
  //       + (시간표 임포트/시라바스 모드) MY時間割 자동 이동·시라바스 클릭
  const handleLoginProbe = (msg) => {
    if (msg.hasPassword) {
      sawLoginPageRef.current = true; // 로그인 페이지 도착 (아직 로그인 전)
      relogin.handleProbe(msg);
      return;
    }
    // 비밀번호 칸 없음. 처음 연 사이트와 같은 호스트이거나 로그인 폼을 거친 뒤라면 로그인 상태.
    // (nbu 처럼 안내 페이지로 시작하는 학교는 같은 호스트라 바로 true — 면책 고지만 숨김되므로 무해)
    const sameHost = hostOf(msg.url) === hostOf(url);
    if (sameHost || sawLoginPageRef.current) {
      relogin.notifySuccess(); // 자동 재로그인 중이었다면 성공(카운터 리셋·오버레이 해제)
      saveCookies(url, cookieKey); // 로그인 직후 쿠키 저장 (다음 실행 때 자동 로그인)
      if (!loggedIn) setLoggedIn(true);
    }
    handleTimetableRedirect(msg);
  };

  // #3: 로그인 완료 후 MY時間割 페이지로 자동 이동 (시간표 임포트/과목별 시라바스 모드만)
  //   - 로그인 페이지를 거친 뒤, 비밀번호 칸 없는 페이지에 도착했는데 그게 시간표 페이지가
  //     아니라면 → 사용자가 직접 메뉴를 찾지 않아도 되게 MY時間割로 1회 자동 이동
  //   - 과목별 시라바스 모드면 시간표 페이지 도착 즉시 해당 셀의 시라바스 uid로 1회 이동
  //     (이동 후 시라바스 페이지에서는 더 이상 개입하지 않음)
  const handleTimetableRedirect = (msg) => {
    if (!wantsTimetablePage) return;
    if (syllabusClickedRef.current) return; // 시라바스 클릭 이후 페이지들은 손대지 않음
    const here = (msg.url || '').toLowerCase();
    if (here.includes('mytimetable')) {
      // 시간표 페이지 도착. 일괄취급이면 앱이 1회 자동으로 읽는다(2026-12-12 경량화 — 학생이 「取り込む」를 찾지 않게).
      // 실패하거나 다시 읽고 싶으면 아래 「時間割を取り込む」 버튼이 그대로 있다.
      // 과목별 시라바스면 해당 셀의 링크를 대신 눌러준다.
      if (forTimetableImport && !autoExtractedRef.current) {
        autoExtractedRef.current = true;
        setTimeout(() => webViewRef.current?.injectJavaScript(KAEDE_EXTRACT_JS), 500);
        return;
      }
      if (syllabusCellId) {
        syllabusClickedRef.current = true;
        webViewRef.current?.injectJavaScript(buildSyllabusClickJS(syllabusCellId));
      }
      return;
    }
    if (sawLoginPageRef.current && !redirectedToTimetableRef.current) {
      redirectedToTimetableRef.current = true;
      webViewRef.current?.injectJavaScript(`location.href=${JSON.stringify(url)}; true;`);
    }
  };

  // 「時間割を読み取る」 — 가져온 페이지 내용을 AI 로 읽는다 (정리·호출·미리보기 이동은 훅이 담당)
  const handlePageCapture = (msg) => {
    if (msg.error || !msg.html) {
      Alert.alert('読み取れませんでした', 'この画面の内容を取得できませんでした。「スクショから読み取る」もお試しください。');
      return;
    }
    aiImport.run({ page: msg.html });
  };

  // 과목별 시라바스 자동 클릭 결과. 실패해도 시간표 페이지는 그대로 보이므로
  // 사용자가 직접 シラバス를 누를 수 있게 안내만 한다.
  const handleSyllabusClickResult = (msg) => {
    if (msg.ok) return;
    Alert.alert(
      'お知らせ',
      'この授業のシラバスリンクが見つかりませんでした。\n時間割の授業欄にある「シラバス」を直接タップしてください。'
    );
  };

  // 추출된 셀 → 파서 라우터로 해석 → 확인 후 미리보기 화면으로
  const handleExtractedCells = (msg) => {
    if (msg.error) {
      Alert.alert('読み込みエラー', '時間割の読み込みに失敗しました。もう一度お試しください');
      return;
    }
    // 학기 필터 없이 전부 해석 → 春期/秋期 건수를 세어 사용자가 고르게 한다
    // (kaede-i MY時間割은 교시마다 春期/秋期 2행이라 한 페이지에 두 학기가 같이 있다)
    const all = parseTimetable({
      universityId,
      payload: { kind: 'kaedeCells', data: msg.cells },
    });
    const byTerm = (term) => ({
      parsed: all.parsed.filter((it) => it.term === term),
      unparsed: all.unparsed,
    });
    const springCount = byTerm('spring').parsed.length;
    const fallCount = byTerm('fall').parsed.length;
    const count = all.parsed.length;
    if (count === 0) {
      // 추출 0건 → 시간표 페이지가 아닐 수 있으니 먼저 그 페이지를 열도록 유도.
      // (기기별 자동이동 실패로 다른 페이지에서 눌렀을 수 있음)
      Alert.alert(
        'お知らせ',
        '授業が見つかりませんでした。\n「MY時間割」ページを開いてから、もう一度「取り込む」を押してください。',
        [{ text: 'OK', style: 'cancel' }]
      );
      return;
    }
    // 2026-12-11 경량화: 학기 고르는 창 없이 바로 미리보기로.
    // 지금 학기(수업이 없으면 다른 학기)를 먼저 보여 주고, 다른 학기는 미리보기 위 탭으로 바꾼다.
    const counts = { spring: springCount, fall: fallCount };
    const { term, other } = pickImportTerm({ springCount, fallCount, current: getCurrentTerm() });
    if (returnTo) {
      // manaba 연결 화면을 뒤에 열어 둔 채 미리보기를 위에 띄운다 (MainTab 으로 가면 그 화면이 닫혀 버림)
      navigation.navigate('ImportPreview', {
        parseResult: byTerm(term),
        defaultTerm: term,
        altTerm: other ? { term: other, parseResult: byTerm(other), count: counts[other] } : null,
        returnTo,
      });
      return;
    }
    navigation.navigate('MainTab', {
      screen: 'Timetable',
      params: {
        screen: 'BulkAddPreview',
        params: {
          parseResult: byTerm(term),
          defaultTerm: term,
          altTerm: other ? { term: other, parseResult: byTerm(other), count: counts[other] } : null,
        },
      },
    });
  };

  // 페이지 로드 완료: 쿠키 저장 + 로그인 폼 프로브 (결과는 handleLoginProbe)
  // 페이지 로드 실패 처리 — 원인을 분류해 안내하고, 기기에 기록을 남긴다.
  // (④ "카에데 로그인이 한동안 안 됐다"처럼 재현이 어려운 문제를 나중에 추적하기 위함)
  const handleLoadFailure = useCallback((nativeEvent) => {
    const kind = classifyLoginFailure({
      code: nativeEvent?.code,
      description: nativeEvent?.description,
      statusCode: nativeEvent?.statusCode,
    });
    recordLoginFailure(
      AsyncStorage,
      buildFailureEntry({ url: nativeEvent?.url, kind, statusCode: nativeEvent?.statusCode }),
    );
    const copy = getFailureCopy(kind);
    Alert.alert(copy.title, copy.message);
  }, []);

  const handleLoadEnd = async () => {
    setLoading(false);
    await saveCookies(url, cookieKey);
    webViewRef.current?.injectJavaScript(PROBE_LOGIN_FORM_JS);
  };

  // 로그아웃: 이 사이트의 쿠키 + 저장된 ID/PW 삭제 후 재로드 (다른 서비스의 ID/PW 는 건드리지 않는다)
  const handleLogout = () => {
    confirm({
      kind: 'danger',
      icon: 'log-out-outline',
      title: `${siteNameFor(url, links)}からログアウトしますか？`,
      message: logoutMessage(url, links),
      confirmText: 'ログアウト',
      onConfirm: async () => {
        relogin.markManualLogout(); // 이 화면에 있는 동안은 자동 입력하지 않음
        await clearSchoolSite(url, links, cookieKey);
        setCookieHeader(null);
        webViewRef.current?.reload();
      },
    });
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* 헤더: [閉じる + ‹뒤로] [제목] [ログアウト] */}
      <View style={styles.header}>
        <View style={styles.headerSide}>
          <TouchableOpacity onPress={handleClose} style={styles.textBtn}>
            <Text style={styles.closeText}>閉じる</Text>
          </TouchableOpacity>
          {canGoBack && (
            <TouchableOpacity onPress={handleWebBack} style={styles.headerBtn}>
              <Text style={styles.backIcon}>‹</Text>
            </TouchableOpacity>
          )}
        </View>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {title ?? 'ページ'}
        </Text>
        <View style={[styles.headerSide, styles.headerSideRight]}>
          <TouchableOpacity onPress={handleLogout} style={styles.textBtn}>
            <Text style={styles.logoutText}>ログアウト</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* AI 시간표 읽기 안내 띠 */}
      {aiTimetable && (
        <View style={styles.aiGuide}>
          <Text style={styles.aiGuideText}>{buildSiteGuide(aiTimetableGuide)}</Text>
        </View>
      )}

      {/* 세션 만료 시 자동 재로그인 오버레이 */}
      {relogin.autoRelogging && (
        <View style={styles.reloginOverlay}>
          <LoadingDots />
          <Text style={styles.reloginText}>自動ログイン中…</Text>
        </View>
      )}

      {/* 로딩 인디케이터 */}
      {(loading || !ready) && (
        <View style={styles.loadingBar}>
          <LoadingDots size={7} />
        </View>
      )}

      {/* 준비 완료 후에만 WebView 렌더 */}
      {ready && (
        <WebView
          ref={webViewRef}
          source={{
            uri: url,
            headers: cookieHeader ? { Cookie: cookieHeader } : undefined,
          }}
          style={styles.webView}
          applicationNameForUserAgent={UNIPAS_USER_AGENT}
          injectedJavaScriptBeforeContentLoaded={DISABLE_AUTOCAPS_JS}
          onNavigationStateChange={handleNavStateChange}
          onMessage={handleMessage}
          onLoadEnd={handleLoadEnd}
          onError={(e) => {
            setLoading(false);
            handleLoadFailure(e?.nativeEvent);
          }}
          onHttpError={(e) => {
            // 4xx/5xx는 onError로 오지 않는다 — 학교 서버 장애를 구분하려면 별도로 받아야 한다
            handleLoadFailure(e?.nativeEvent);
          }}
          sharedCookiesEnabled
          domStorageEnabled
          javaScriptEnabled
        />
      )}

      {/* 시간표 가져오기 버튼 — 로그인 후 노출 (자동이동 실패 대비) */}
      {ready && showExtractButton && (
        <TouchableOpacity
          style={styles.extractFab}
          onPress={() => webViewRef.current?.injectJavaScript(KAEDE_EXTRACT_JS)}
          activeOpacity={0.85}
        >
          <Text style={styles.extractFabText}>📥 時間割を取り込む</Text>
        </TouchableOpacity>
      )}

      {/* AI 시간표 읽기 버튼 — 왼쪽 아래 고정 (사용자 결정 2026-10-19) */}
      {ready && aiTimetable && (
        <TouchableOpacity
          style={[styles.extractFab, styles.aiFab]}
          onPress={() => webViewRef.current?.injectJavaScript(CAPTURE_PAGE_JS)}
          activeOpacity={0.85}
          accessibilityRole="button"
        >
          <Text style={styles.extractFabText}>📷 時間割を読み取る</Text>
        </TouchableOpacity>
      )}

      {/* 비공식 앱 면책 고지 — 로그인 전(처음 로그인 화면)에만 표시, 로그인 후 숨김 */}
      {!loggedIn && <UnofficialNotice />}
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
  reloginOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 10,
    backgroundColor: 'rgba(255,255,255,0.85)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  reloginText: {
    fontSize: 15,
    color: colors.textSecondary,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerBtn: {
    width: 32,
    alignItems: 'center',
  },
  headerSide: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerSideRight: {
    justifyContent: 'flex-end',
  },
  closeText: {
    fontSize: 15,
    color: colors.primary,
    fontWeight: '600',
  },
  backIcon: {
    fontSize: 28,
    color: colors.primary,
    lineHeight: 32,
  },
  textBtn: {
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoutText: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  loadingBar: {
    height: 3,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
  },
  webView: {
    flex: 1,
  },
  // 시간표 추출 플로팅 버튼
  extractFab: {
    position: 'absolute',
    right: 16,
    bottom: 72, // 하단 면책 고지 바와 겹치지 않도록 올림
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 24,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  aiFab: {
    right: undefined,
    left: 16,
  },
  aiGuide: {
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  aiGuideText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 19,
  },
  extractFabText: {
    color: colors.white,
    fontSize: 14,
    fontWeight: '700',
  },
});
