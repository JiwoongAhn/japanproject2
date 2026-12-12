import React, { useRef, useState, useEffect, useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert, AppState } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { colors } from '../../constants/colors';
import { spacing, radius } from '../../constants/spacing';
import { typography } from '../../constants/typography';
import Button from '../../components/Button';
import BottomSheet from '../../components/BottomSheet';
import InfoNote from '../../components/InfoNote';
import LoadingDots from '../../components/LoadingDots';
import { supabase } from '../../lib/supabase';
import { logEvent } from '../../lib/analytics';
import { manabaOriginFrom, supportsManaba, UNIPAS_USER_AGENT } from '../../constants/manaba';
import { findUniversityByEmail, getUniversityLinks } from '../../utils/university';
import { useAuth } from '../../lib/AuthProvider';
import {
  DISABLE_AUTOCAPS_JS,
  saveCookies,
  getSavedCookieHeader,
  cookieKeyForUrl,
  PROBE_LOGIN_FORM_JS,
} from '../../utils/schoolCookies';
import { useAutoRelogin } from '../../hooks/useAutoRelogin';
import { getCurrentTerm } from '../../utils/timetable';
import {
  ORIGINAL_MAIL_KEY,
  reminderUrlsFor,
  pollDelayMs,
  planForPage,
  planForPoll,
} from '../../utils/manabaReminder';
import {
  PROBE_REMINDER_PAGE_JS,
  buildFillAddressJS,
  buildFillCodeJS,
} from '../../utils/manabaReminderScripts';

// manaba 통지 연결 화면 (2026-12-12 경량화 — 목업 「manaba 연결 흐름」 승인본)
//
// 흐름: manaba 로그인(처음 1번) → 리마인더 설정 첫 화면을 읽고 → 바꿀 칸의 설정 화면으로 이동
//   → 앱이 칸을 채워 둠 → 학생이 「設定」 → 인증코드 화면을 앱이 알아채고 기다리는 창(시간표 가져오기 권유)
//   → 코드가 서버에 오면 앱이 칸에 넣어 둠 → 학생이 「認証する」 → 첫 화면에 認証済 → 완료
// 학교 시스템 설정의 제출(設定·認証する)은 항상 학생이 직접 누른다. 앱은 칸만 채우고 버튼을 강조한다.
//
// route.params
//   mode: 'appOnly'(기본) | 'mailToo'  — 받는 방법 (utils/manabaReminder 머리말)
//   address: 발급된 전달주소 (없으면 여기서 mail-provision 으로 받는다)
//   importedCount: 기다리는 동안 시간표를 저장하고 돌아왔을 때 BulkAddPreview 가 넘기는 건수

// 코드 메일이 늦게(3~5분, 실측 2026-07-09) 오는 경우가 있어 넉넉히 20분까지 확인 (간격은 utils pollDelayMs)
const POLL_MAX_MS = 20 * 60 * 1000;
// 이만큼 지나도 안 오면 「コードを再送」 안내를 덧붙인다
const SLOW_AFTER_MS = 5 * 60 * 1000;

export default function ManabaReminderSetupScreen({ navigation, route }) {
  const mode = route?.params?.mode === 'mailToo' ? 'mailToo' : 'appOnly';
  const openedFromSettings = !!route?.params?.mode;
  const importedCount = route?.params?.importedCount ?? 0;

  const webViewRef = useRef(null);
  const originalRef = useRef(null);     // 바꾸기 전 「メールアドレス」 칸 주소 (기기에만)
  const fieldRef = useRef('m');         // 지금 다루는 칸
  // 「設定」 전에 서버에 있던 코드의 도착 시각 — 이보다 나중에 온 코드만 채운다 (undefined = 모름 → 있는 코드 인정)
  const baselineRef = useRef(undefined);
  const lastCodeAtRef = useRef(null);   // 지금 칸에 넣은 코드의 도착 시각 (코드 재발송 감지)
  const waitStartRef = useRef(null);    // 코드 기다리기 시작 시각 (20분 상한)
  const redirectsRef = useRef(0);       // 페이지 자동 이동 횟수 (무한 반복 방지)

  const [address, setAddress] = useState(route?.params?.address ?? '');
  const [cookieHeader, setCookieHeader] = useState(null);
  const [cookieReady, setCookieReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [needsLogin, setNeedsLogin] = useState(false);
  // loading | address | waitingCode | code | manualCode | done
  const [phase, setPhase] = useState('loading');
  const [field, setField] = useState('m');
  const [fillValue, setFillValue] = useState('');
  const [pendingCode, setPendingCode] = useState(null);
  const [sheetDismissed, setSheetDismissed] = useState(false);
  const [codeSlow, setCodeSlow] = useState(false);
  const [courseCount, setCourseCount] = useState(null);
  const [copied, setCopied] = useState(false);
  // 칸 자동 채우기 실패(manaba 화면 구조가 달라졌을 때) → 복사해서 붙여 넣는 안내로 바꾼다
  const [addressFillFailed, setAddressFillFailed] = useState(false);
  const [codeFillFailed, setCodeFillFailed] = useState(false);

  const { session } = useAuth();
  const university = useMemo(() => findUniversityByEmail(session?.user?.email), [session?.user?.email]);
  const links = useMemo(() => getUniversityLinks(university?.id), [university]);
  const urls = useMemo(() => reminderUrlsFor(manabaOriginFrom(links?.manabaUrl)), [links]);
  const cookieKey = useMemo(() => (urls ? cookieKeyForUrl(urls.overview) : ''), [urls]);
  // 첫 로그인 안내는 위 초록 띠가 하므로 「自動ログイン情報が見つかりません」 창은 띄우지 않는다
  const relogin = useAutoRelogin({ webViewRef, links, noCredsAlert: false });
  const universityUsesManaba = supportsManaba(links?.manabaUrl);

  // 시간표: kaede-i 처럼 자동으로 가져올 수 있는 학교만, 이번 학기 수업이 아직 없을 때 권한다
  const timetableUrl = links?.timetableUrl || null;
  const hasTimetable = importedCount > 0 || (courseCount ?? 0) > 0;
  const canImportWhileWaiting = !!timetableUrl && courseCount === 0 && importedCount === 0;

  // 최후 방어선: manaba 미사용 학교에서 진입 시 되돌린다 (국사관 서버 접속 방지)
  useEffect(() => {
    if (universityUsesManaba) return;
    Alert.alert(
      'ご利用の大学では未対応です',
      'この機能はmanabaを利用している大学のみご利用いただけます。\n順次対応を進めています。',
      [{ text: '閉じる', onPress: () => navigation.goBack() }],
      { cancelable: false }
    );
  }, [universityUsesManaba, navigation]);

  // 저장된 manaba 쿠키 (이미 로그인된 세션 재사용) + 기억해 둔 원래 주소
  useEffect(() => {
    if (!urls) return undefined;
    let alive = true;
    getSavedCookieHeader(cookieKey).then((header) => {
      if (!alive) return;
      setCookieHeader(header || null);
      setCookieReady(true);
    });
    AsyncStorage.getItem(ORIGINAL_MAIL_KEY).then((v) => { originalRef.current = v || null; }).catch(() => {});
    return () => { alive = false; };
  }, [urls, cookieKey]);

  // 전달주소 발급(멱등) — 주소가 있어야 칸을 채울 수 있다
  useEffect(() => {
    if (address || !universityUsesManaba) return undefined;
    let alive = true;
    supabase.functions.invoke('mail-provision')
      .then(({ data, error }) => {
        if (!alive) return;
        if (error || !data?.address) throw new Error('provision');
        setAddress(data.address);
      })
      .catch(() => {
        if (!alive) return;
        Alert.alert('接続できませんでした', 'インターネット接続を確認して、もう一度お試しください。', [
          { text: '閉じる', onPress: () => navigation.goBack() },
        ]);
      });
    return () => { alive = false; };
  }, [address, universityUsesManaba, navigation]);

  // 이번 학기 수업 수 — 기다리는 동안 시간표를 권할지, 완료 화면에 무엇을 보일지
  useEffect(() => {
    if (!timetableUrl || !session?.user?.id) return;
    supabase
      .from('courses')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', session.user.id)
      .eq('term', getCurrentTerm())
      .then(({ count, error }) => { if (!error) setCourseCount(count ?? 0); });
  }, [timetableUrl, session?.user?.id]);

  // 내 전달 설정 한 줄 읽기 — 서버 함수(mail-provision)를 거치지 않고 표를 바로 읽는다(본인 행만 RLS 허용).
  // 수십 명이 동시에 기다려도 가볍게: 함수 호출 대신 색인(user_id) 한 번 조회 (2026-12-12)
  const readSubscription = async () => {
    const { data } = await supabase
      .from('mail_subscriptions')
      .select('pending_code, code_received_at')
      .eq('user_id', session?.user?.id)
      .maybeSingle();
    return data;
  };

  // 코드 기다리기 + 코드 넣은 뒤 지켜보기
  //   waitingCode: 새 코드가 오면 manaba 칸에 넣고 code 로
  //   code: 「コードを再送」으로 더 새 코드가 오면 바꿔 넣고, 인증완료 메일로 코드가 지워지면 첫 화면으로 가서 완료 확인
  //   앱이 뒤로 가 있으면(다른 앱·잠금) 확인을 쉬고, 돌아오면 바로 한 번 확인한다
  useEffect(() => {
    if (phase !== 'waitingCode' && phase !== 'code') return undefined;
    if (!session?.user?.id) return undefined;
    if (waitStartRef.current == null) waitStartRef.current = Date.now();
    let alive = true;
    let attempts = 0;
    let timer = null;
    let busy = false;
    const schedule = () => {
      if (!alive) return;
      if (Date.now() - waitStartRef.current > POLL_MAX_MS) return;
      timer = setTimeout(tick, pollDelayMs(attempts));
    };
    const tick = async () => {
      timer = null;
      if (!alive || busy) return;
      if (AppState.currentState !== 'active') { schedule(); return; }
      busy = true;
      attempts += 1;
      try {
        const row = await readSubscription();
        if (!alive) return;
        const plan = planForPoll({
          phase, row, baseline: baselineRef.current, lastCodeAt: lastCodeAtRef.current,
        });
        if (plan.action === 'fill' || plan.action === 'refill') {
          // fill = 기다리던 코드 도착 / refill = 「コードを再送」으로 더 새 코드가 옴
          lastCodeAtRef.current = plan.at;
          setPendingCode(plan.code);
          webViewRef.current?.injectJavaScript(buildFillCodeJS(plan.code));
          if (plan.action === 'fill') { setPhase('code'); return; }
        } else if (plan.action === 'verified') {
          // 인증완료 메일이 와서 서버가 코드를 지웠다 = 認証する 성공. 첫 화면에서 認証済 확인 → 완료
          goTo(urls?.overview);
          return;
        }
      } catch (_) {
        // 네트워크 오류는 다음 주기에 다시
      } finally {
        busy = false;
      }
      if (Date.now() - waitStartRef.current > SLOW_AFTER_MS) setCodeSlow(true);
      schedule();
    };
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active' && alive && !busy) {
        if (timer) clearTimeout(timer);
        tick();
      }
    });
    tick();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      sub.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, session?.user?.id]);

  // 이용 상황 기록 (숫자·짧은 값만 — 개인정보 없음). 포스터 홍보 뒤 「끝까지 가는 비율·걸린 시간」을 보기 위해 (2026-12-12)
  const openedAtRef = useRef(Date.now());
  const importedWhileWaitingRef = useRef(false);
  useEffect(() => {
    logEvent('manaba_setup_open', { mode });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (phase !== 'done') return;
    logEvent('manaba_setup_done', {
      mode,
      minutes: Math.round((Date.now() - openedAtRef.current) / 60000),
      timetable_while_waiting: importedWhileWaitingRef.current ? 1 : 0,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const goTo = (url) => {
    if (!url || redirectsRef.current >= 10) return;
    redirectsRef.current += 1;
    webViewRef.current?.injectJavaScript(`location.href=${JSON.stringify(url)}; true;`);
  };

  // 페이지 로드 완료 → 쿠키 갱신 + 로그인 폼 프로브
  const handleLoadEnd = () => {
    setLoading(false);
    saveCookies(urls.overview, cookieKey);
    webViewRef.current?.injectJavaScript(PROBE_LOGIN_FORM_JS);
  };

  const handleMessage = (event) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg.type === 'credentials') relogin.handleCredentials(msg);
      else if (msg.type === 'loginProbe') handleLoginProbe(msg);
      else if (msg.type === 'reminderPage') handleReminderPage(msg);
      else if (msg.type === 'fillResult') {
        // 자동 입력이 실제 manaba 화면에서 실패하면 여기서 숫자로 보인다 (화면 구조 변경 감지)
        logEvent('manaba_fill', { target: msg.target, ok: !!msg.ok });
        if (msg.target === 'address') setAddressFillFailed(!msg.ok);
        else if (msg.target === 'code') setCodeFillFailed(!msg.ok);
      }
    } catch (_) {}
  };

  // 비밀번호 칸 있음 = 로그인 화면 (자동 로그인은 훅이) / 없음 = 로그인 상태 → 어떤 화면인지 읽는다
  const handleLoginProbe = (msg) => {
    if (msg.hasPassword) {
      setNeedsLogin(true);
      relogin.handleProbe(msg);
      return;
    }
    const url = msg.url || '';
    const origin = manabaOriginFrom(links?.manabaUrl);
    if (origin && url.startsWith(origin) && !url.includes('/ct/login')) {
      relogin.notifySuccess();
      setNeedsLogin(false);
      webViewRef.current?.injectJavaScript(PROBE_REMINDER_PAGE_JS);
    }
  };

  // 페이지 판단은 utils/manabaReminder 의 planForPage (시나리오 테스트 MR-S*), 여기서는 실행만
  const handleReminderPage = (msg) => {
    const plan = planForPage({
      msg, mode, token: address, original: originalRef.current, pendingCode, field: fieldRef.current,
    });
    if (plan.saveOriginal) {
      // 「アプリだけ」로 바꾸기 전의 원래 주소는 기기에만 기억 (메일로도 받기로 되돌릴 때 다시 채움)
      originalRef.current = plan.saveOriginal;
      AsyncStorage.setItem(ORIGINAL_MAIL_KEY, plan.saveOriginal).catch(() => {});
    }
    if (plan.field) {
      fieldRef.current = plan.field;
      setField(plan.field);
    }
    if (plan.newBaseline) {
      // 「設定」을 누르면 새 코드가 온다 → 지금 서버에 있는 코드(예전 것)의 시각을 기준으로 삼는다
      waitStartRef.current = null;
      readSubscription()
        .then((row) => { baselineRef.current = row?.code_received_at ?? null; })
        .catch(() => {});
    }
    if (plan.fill?.kind === 'address') {
      setFillValue(plan.fill.value);
      webViewRef.current?.injectJavaScript(buildFillAddressJS(plan.fill.value));
    } else if (plan.fill?.kind === 'code') {
      webViewRef.current?.injectJavaScript(buildFillCodeJS(plan.fill.value));
    }
    if (plan.goTo) goTo(urls[plan.goTo]);
    if (plan.phase) setPhase(plan.phase);
  };

  const handleCopy = async (value) => {
    if (!value) return;
    await Clipboard.setStringAsync(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  // 기다리는 동안 시간표 — 이 화면은 뒤에 열어 둔 채(코드 확인 계속), 저장하면 여기로 돌아온다
  const handleImportWhileWaiting = () => {
    importedWhileWaitingRef.current = true;
    logEvent('import_while_waiting', {});
    navigation.navigate('SchoolWeb', {
      url: timetableUrl,
      title: '時間割の取り込み',
      autoLogin: true,
      forTimetableImport: true,
      returnTo: 'ManabaReminderSetup',
    });
  };

  // 완료 후 시간표 — 이 화면은 닫고 평소 가져오기 흐름으로
  const handleImportAfterDone = () => {
    navigation.replace('SchoolWeb', {
      url: timetableUrl,
      title: '時間割の取り込み',
      autoLogin: true,
      forTimetableImport: true,
    });
  };

  const handleClose = () => navigation.goBack();

  // ── 완료 화면 ──
  if (phase === 'done') {
    const timetableTodo = !!timetableUrl && !hasTimetable && courseCount !== null;
    return (
      <SafeAreaView style={done.container}>
        <View style={done.body}>
          <View style={done.iconCircle}>
            <Ionicons name="checkmark" size={40} color={colors.white} />
          </View>
          <Text style={done.title}>設定が完了しました</Text>

          <View style={done.rows}>
            <View style={done.row}>
              <Ionicons name="checkmark-circle" size={22} color={colors.primary} />
              <View style={done.rowText}>
                <Text style={done.rowTitle}>manabaのお知らせ・課題</Text>
                <Text style={done.rowSub}>
                  {mode === 'mailToo' ? 'メールとアプリの両方に届きます' : 'このアプリに1回だけ届きます'}
                </Text>
              </View>
            </View>
            {!!timetableUrl && courseCount !== null && (
              <View style={done.row}>
                <Ionicons
                  name={hasTimetable ? 'checkmark-circle' : 'ellipse-outline'}
                  size={22}
                  color={hasTimetable ? colors.primary : colors.gray400}
                />
                <View style={done.rowText}>
                  <Text style={done.rowTitle}>時間割</Text>
                  <Text style={done.rowSub}>
                    {importedCount > 0 ? `${importedCount}件を保存しました` : hasTimetable ? '登録済みです' : 'まだです'}
                  </Text>
                </View>
              </View>
            )}
          </View>

          {mode === 'appOnly' && (
            <InfoNote style={done.note}>
              メールでも受け取りたいときは、マイページ → 通知 →「manabaの受け取り方」からいつでも変更できます（メールとアプリで2回届きます）。
            </InfoNote>
          )}
        </View>

        <View style={done.bottom}>
          {timetableTodo ? (
            <>
              <Button title="時間割を取り込む" onPress={handleImportAfterDone} />
              <TouchableOpacity onPress={handleClose} style={done.later} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Text style={done.laterText}>{openedFromSettings ? '閉じる' : 'ホームへ'}</Text>
              </TouchableOpacity>
            </>
          ) : (
            <Button title={openedFromSettings ? '閉じる' : 'ホームへ'} onPress={handleClose} />
          )}
        </View>
      </SafeAreaView>
    );
  }

  const ready = cookieReady && !!address && !!urls;

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={handleClose} style={styles.textBtn}>
          <Text style={styles.closeText}>閉じる</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>manaba通知</Text>
        <View style={styles.headerRight} />
      </View>

      {/* manaba 화면 위 안내 띠 — manaba 초록 (학교 공식 화면임을 알아보게) */}
      <GuideBand
        phase={phase}
        needsLogin={needsLogin}
        mode={mode}
        field={field}
        fillValue={fillValue}
        pendingCode={pendingCode}
        copied={copied}
        onCopy={handleCopy}
        addressFillFailed={addressFillFailed}
        codeFillFailed={codeFillFailed}
        universityName={university?.name}
      />

      {(loading || !ready) && (
        <View style={styles.loadingBar}>
          <LoadingDots size={7} />
        </View>
      )}

      {ready && (
        <WebView
          ref={webViewRef}
          source={{
            uri: urls.overview,
            headers: cookieHeader ? { Cookie: cookieHeader } : undefined,
          }}
          style={styles.webView}
          applicationNameForUserAgent={UNIPAS_USER_AGENT}
          injectedJavaScriptBeforeContentLoaded={DISABLE_AUTOCAPS_JS}
          onLoadStart={() => setLoading(true)}
          onLoadEnd={handleLoadEnd}
          onMessage={handleMessage}
          onError={() => {
            setLoading(false);
            Alert.alert('接続エラー', 'manabaに接続できませんでした。\nインターネット接続を確認してください。');
          }}
          sharedCookiesEnabled
          domStorageEnabled
          javaScriptEnabled
        />
      )}

      {/* 코드 기다리는 창 — 이 시간에 시간표를 가져오게 권한다 */}
      <BottomSheet
        inline
        visible={phase === 'waitingCode' && !sheetDismissed}
        onClose={() => setSheetDismissed(true)}
      >
        <View style={sheet.body}>
          <View style={sheet.titleRow}>
            <Text style={sheet.title}>確認コードを待っています</Text>
            <LoadingDots size={6} />
          </View>
          <Text style={sheet.text}>
            manabaからのメールは届くまで1〜5分かかります。届いたらコードは
            <Text style={sheet.bold}>アプリが自動で入力</Text>します。
          </Text>
          {importedCount > 0 && (
            <Text style={sheet.text}>時間割は保存しました（{importedCount}件）。</Text>
          )}
          {codeSlow && (
            <Text style={sheet.text}>なかなか届かないときは、manaba画面の「コードを再送」を押してください。</Text>
          )}
          {canImportWhileWaiting && (
            <Button title="待っている間に時間割を取り込む" onPress={handleImportWhileWaiting} style={sheet.primary} />
          )}
          <TouchableOpacity
            onPress={() => setSheetDismissed(true)}
            style={sheet.wait}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
          >
            <Text style={sheet.waitText}>ここで待つ</Text>
          </TouchableOpacity>
        </View>
      </BottomSheet>

      {relogin.autoRelogging && (
        <View style={styles.overlay}>
          <LoadingDots />
          <Text style={styles.overlayText}>自動ログイン中…</Text>
          <Text style={styles.overlaySub}>少しお待ちください</Text>
        </View>
      )}
    </SafeAreaView>
  );
}

// manaba 화면 위 안내 띠 — 단계마다 「지금 누를 것」 한 가지만 말한다
function GuideBand({
  phase, needsLogin, mode, field, fillValue, pendingCode, copied, onCopy, universityName,
  addressFillFailed, codeFillFailed,
}) {
  let title = 'manabaを開いています…';
  let sub = null;
  let note = null;
  let badge = null;

  if (needsLogin && phase === 'loading') {
    badge = `${universityName || ''} manaba 公式ページ`.trim();
    title = 'manabaにログインしてください';
    sub = 'ログインは最初の1回だけ。次からは自動でログインします。';
    note = 'IDとパスワードはこのスマホの中だけに保存します。アプリのサーバーには送りません。';
  } else if (phase === 'address') {
    if (fillValue && addressFillFailed) {
      // 자동으로 못 채움 → 복사해서 붙여 넣기 (아래 주소 줄의 「コピー」)
      title = '下のアドレスを入力欄に貼り付けて「設定」を押してください';
      sub = '入力欄を長押しすると「ペースト」が出ます。';
    } else if (!fillValue) {
      title = 'メールアドレスを入力して「設定」を押してください';
      sub = 'メールでも受け取りたいアドレスを入力してください。';
    } else {
      title = '「設定」を押すだけです';
      sub = field === 'k'
        ? 'アプリ用のアドレスを「携帯メールアドレス」に入力しておきました。押すとアプリに確認コードが届きます。'
        : mode === 'mailToo'
          ? '元のメールアドレスを入力しておきました。押すとそのメールに確認コードが届きます。'
          : 'アプリ用のアドレスを入力しておきました。押すとmanabaから確認コードが届きます。';
    }
    if (mode === 'appOnly') {
      note = '通知はアプリに1回だけ届きます。メールでも受け取りたいときは、いつでもマイページ → 通知 から変更できます（メールとアプリで2回届きます）。';
    }
  } else if (phase === 'waitingCode') {
    title = '確認コードを待っています…';
    sub = '届くとアプリが自動で入力します（1〜5分）。';
  } else if (phase === 'code') {
    if (codeFillFailed) {
      title = '下のコードを入力して「認証する」を押してください';
      sub = '「コピー」を押して、入力欄に貼り付けてください。';
    } else {
      title = '「認証する」を押すだけです';
      sub = '届いた確認コードを入力しておきました。';
    }
  } else if (phase === 'manualCode') {
    title = 'メールに届いた確認コードを入力して「認証する」を押してください';
    sub = '入力欄をタップすると、キーボードの上にコードが表示されることがあります。';
  }

  return (
    <View style={band.wrap}>
      {!!badge && (
        <View style={band.badge}>
          <Text style={band.badgeText}>{badge}</Text>
        </View>
      )}
      <Text style={band.title}>{title}</Text>
      {!!sub && <Text style={band.sub}>{sub}</Text>}
      {phase === 'address' && addressFillFailed && !!fillValue && (
        <View style={band.codeRow}>
          <Text style={band.addr} numberOfLines={1} selectable>{fillValue}</Text>
          <TouchableOpacity onPress={() => onCopy(fillValue)} style={band.copyBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={14} color={colors.manabaText} />
            <Text style={band.copyText}>{copied ? 'コピー済み' : 'コピー'}</Text>
          </TouchableOpacity>
        </View>
      )}
      {phase === 'code' && !!pendingCode && (
        <View style={band.codeRow}>
          <Text style={band.code} selectable>{pendingCode.split('').join(' ')}</Text>
          <TouchableOpacity onPress={() => onCopy(pendingCode)} style={band.copyBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={14} color={colors.manabaText} />
            <Text style={band.copyText}>{copied ? 'コピー済み' : 'コピー'}</Text>
          </TouchableOpacity>
        </View>
      )}
      {!!note && (
        <View style={band.noteRow}>
          <Ionicons name="information-circle-outline" size={15} color={colors.manabaText} />
          <Text style={band.note}>{note}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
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
  textBtn: { paddingHorizontal: 4, justifyContent: 'center', minWidth: 44 },
  closeText: { fontSize: 15, fontWeight: '600', color: colors.primary },
  headerTitle: { fontSize: 17, fontWeight: '600', color: colors.textPrimary },
  headerRight: { width: 44 },
  loadingBar: { height: 3, alignItems: 'center', justifyContent: 'center', paddingVertical: 4 },
  webView: { flex: 1 },
  overlay: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 10,
    backgroundColor: 'rgba(255,255,255,0.9)', alignItems: 'center', justifyContent: 'center', gap: 10,
  },
  overlayText: { ...typography.bodyStrong, color: colors.gray900 },
  overlaySub: { ...typography.caption, color: colors.gray500, textAlign: 'center', lineHeight: 18 },
});

const band = StyleSheet.create({
  wrap: {
    backgroundColor: colors.manabaSoft,
    borderBottomWidth: 2,
    borderBottomColor: colors.manabaBar,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    gap: 4,
  },
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: colors.manabaText,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginBottom: 2,
  },
  badgeText: { fontSize: 11, fontWeight: '700', color: colors.white },
  title: { fontSize: 16, fontWeight: '800', color: colors.manabaText },
  sub: { fontSize: 13, color: colors.gray800, lineHeight: 19 },
  noteRow: { flexDirection: 'row', gap: 4, alignItems: 'flex-start', marginTop: 2 },
  note: { flex: 1, fontSize: 12, color: colors.gray800, lineHeight: 17 },
  codeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderRadius: radius.md,
    paddingLeft: spacing.md,
    paddingRight: spacing.xs,
    paddingVertical: spacing.xs,
    marginTop: 2,
  },
  code: { flex: 1, fontSize: 22, fontWeight: '800', color: colors.gray900, letterSpacing: 2 },
  addr: { flex: 1, ...typography.body2, fontWeight: '600', color: colors.gray900 },
  copyBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: spacing.sm, paddingHorizontal: spacing.md },
  copyText: { ...typography.caption, color: colors.manabaText, fontWeight: '700' },
});

const sheet = StyleSheet.create({
  body: { gap: spacing.sm },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { ...typography.subtitle, fontWeight: '800', color: colors.textPrimary },
  text: { ...typography.body2, color: colors.textSecondary },
  bold: { fontWeight: '700', color: colors.textPrimary },
  primary: { marginTop: spacing.sm },
  wait: { alignItems: 'center', paddingVertical: spacing.md },
  waitText: { ...typography.body2, color: colors.textSecondary, fontWeight: '500' },
});

const done = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  body: { flex: 1, justifyContent: 'center', paddingHorizontal: spacing.xl, gap: spacing.lg },
  iconCircle: {
    width: 80, height: 80, borderRadius: 40, backgroundColor: colors.primary,
    alignItems: 'center', justifyContent: 'center', alignSelf: 'center',
  },
  title: { ...typography.title2, color: colors.gray900, textAlign: 'center' },
  rows: { backgroundColor: colors.white, borderRadius: radius.lg, paddingHorizontal: spacing.lg },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md,
  },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { ...typography.subtitle, color: colors.textPrimary },
  rowSub: { ...typography.caption, color: colors.textSecondary },
  note: { marginTop: spacing.xs },
  bottom: { paddingHorizontal: spacing.xl, paddingBottom: spacing.lg, paddingTop: spacing.sm },
  later: { alignItems: 'center', paddingVertical: spacing.md },
  laterText: { ...typography.body2, color: colors.textSecondary, fontWeight: '500' },
});
