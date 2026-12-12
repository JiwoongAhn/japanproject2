// マイページ › 通知 — 締切 알림 · manaba 통지 메일 · 課題 자동 추가 · AI 요약 · 테스트 통지
import React, { useCallback, useState } from 'react';
import { Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { supabase } from '../../lib/supabase';
import { useMyAccount } from '../../hooks/useMyAccount';
import { manabaUrlsFor, manabaOriginFrom } from '../../constants/manaba';
import { formatTimeAgo } from '../../utils/community';
import { SettingsScreen, SettingsGroup, SettingsRow } from '../../components/settings/SettingsUI';

export default function NotificationSettingsScreen({ navigation }) {
  const { userId, usesManaba, links } = useMyAccount();
  const [deadlineReminder, setDeadlineReminder] = useState(true); // 기본 ON
  // manaba 통지 메일전달: 'none'(미설정) | 'pending'(주소 발급, 전달 대기) | 'verified'(전달 확인)
  const [forwardStatus, setForwardStatus] = useState('none');
  const [aiSummaryPush, setAiSummaryPush] = useState(false);
  const [autoAssignment, setAutoAssignment] = useState(true);
  const [aiSummarySaving, setAiSummarySaving] = useState(false);
  const [autoAssignmentSaving, setAutoAssignmentSaving] = useState(false);
  const [testPushSending, setTestPushSending] = useState(false);
  const [lastDelivered, setLastDelivered] = useState(null);
  const [recentFailed, setRecentFailed] = useState(0);

  // 화면에 들어올 때마다 (manaba 설정 화면에서 돌아왔을 때 포함) 최신 상태로
  useFocusEffect(useCallback(() => {
    if (!userId) return undefined;
    let mounted = true;
    (async () => {
      const [{ data: profile }, { data: sub }] = await Promise.all([
        supabase.from('profiles').select('deadline_reminder').eq('id', userId).maybeSingle(),
        supabase.from('mail_subscriptions').select('verified_at, ai_summary_push, auto_assignment').eq('user_id', userId).maybeSingle(),
      ]);
      if (!mounted) return;
      setDeadlineReminder(profile?.deadline_reminder !== false);
      setForwardStatus(!sub ? 'none' : sub.verified_at ? 'verified' : 'pending');
      setAiSummaryPush(!!sub?.ai_summary_push);
      setAutoAssignment(sub?.auto_assignment !== false);

      // 푸시 수신 상태(안전망 정보): 최근 받은 통지 + 최근 7일 못 받은 건수
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
      const [{ data: delivered }, { count }] = await Promise.all([
        supabase.from('push_delivery_logs').select('created_at').eq('user_id', userId).eq('status', 'delivered')
          .order('created_at', { ascending: false }).limit(1).maybeSingle(),
        supabase.from('push_delivery_logs').select('id', { count: 'exact', head: true }).eq('user_id', userId)
          .in('status', ['dead', 'permanent_fail']).gt('created_at', sevenDaysAgo),
      ]);
      if (!mounted) return;
      setLastDelivered(delivered?.created_at ?? null);
      setRecentFailed(count ?? 0);
    })().catch(() => {});
    return () => { mounted = false; };
  }, [userId]));

  // 「締切が近づいたら通知」 — 매일 18:00 서버가 未提出 課題를 마감 3일 전·전날에 알린다
  const handleDeadlineReminderToggle = async (value) => {
    if (!userId) return;
    setDeadlineReminder(value); // 먼저 반영, 실패하면 되돌림
    const { error } = await supabase.from('profiles').update({ deadline_reminder: value }).eq('id', userId);
    if (error) {
      setDeadlineReminder(!value);
      Alert.alert('保存できませんでした', 'しばらくしてからもう一度お試しください。');
    }
  };

  // 「課題を自動で追加」 (서버 함수 set_auto_assignment — 본인 행만)
  const handleAutoAssignmentToggle = async (enabled) => {
    setAutoAssignmentSaving(true);
    setAutoAssignment(enabled);
    const { data, error } = await supabase.rpc('set_auto_assignment', { enabled });
    setAutoAssignmentSaving(false);
    if (error || data === null) {
      setAutoAssignment(!enabled);
      Alert.alert('保存できませんでした', 'しばらくしてからもう一度お試しください。');
    }
  };

  // 「通知にAI要約を表示」 (서버 함수 set_ai_summary_push — 본인 행만)
  const saveAiSummaryPush = async (enabled) => {
    setAiSummarySaving(true);
    setAiSummaryPush(enabled);
    const { data, error } = await supabase.rpc('set_ai_summary_push', { enabled });
    setAiSummarySaving(false);
    if (error || data === null) {
      setAiSummaryPush(!enabled);
      Alert.alert('保存できませんでした', 'しばらくしてからもう一度お試しください。');
    }
  };

  // 켤 때는 해외(미국) AI 로 보낸다는 사실을 알리고 동의를 받는다 (끌 때는 바로)
  const handleAiSummaryToggle = (next) => {
    if (!next) {
      saveAiSummaryPush(false);
      return;
    }
    Alert.alert(
      '通知にAI要約を表示しますか？',
      '新しいお知らせが届くたびに、本文をAI（Anthropic社・米国）に送信して3〜4行に要約し、通知に表示します。\n\n' +
        '・要約はお知らせと一緒に保存され、アプリでもすぐ見られます\n' +
        '・送信した内容はAIの学習には使われません\n' +
        '・この設定はいつでもオフにできます',
      [
        { text: 'キャンセル', style: 'cancel' },
        { text: '同意してオンにする', onPress: () => saveAiSummaryPush(true) },
      ],
    );
  };

  // 테스트 통지 — 서버가 호출한 본인에게만 보낸다
  const handleSendTestPush = async () => {
    setTestPushSending(true);
    try {
      const { error } = await supabase.functions.invoke('send-test-push', { body: { scenario: 'normal' } });
      if (error) throw error;
      Alert.alert('テスト通知を送信しました', '数秒以内に届かない場合は、端末の通知設定をご確認ください。');
    } catch {
      Alert.alert('送信できませんでした', '通知の準備がまだ完了していない可能性があります。manaba通知設定をご確認ください。');
    } finally {
      setTestPushSending(false);
    }
  };

  const reminderUrl = manabaUrlsFor(manabaOriginFrom(links.manabaUrl))?.reminder;
  const forwardValue = forwardStatus === 'verified' ? '設定済み' : forwardStatus === 'pending' ? '確認待ち' : '未設定';
  const forwardHint = forwardStatus === 'verified'
    ? '新着のお知らせを通知でお届けします'
    : forwardStatus === 'pending'
      ? 'manabaのリマインダ設定でアドレスを追加してください'
      : 'manabaのお知らせを通知で受け取れます';
  const deliveryNote = `最近の通知：${lastDelivered ? `${formatTimeAgo(lastDelivered)}に受信` : 'まだありません'}` +
    (recentFailed > 0 ? `\n⚠️ 一部の通知が届かなかった可能性があります（${recentFailed}件）` : '');

  // 받는 방법 고르기 → manaba 연결 화면이 그에 맞게 칸을 채운다 (설정·認証은 학생이 누름)
  const handleReceiveMode = () => {
    Alert.alert(
      'manabaの受け取り方',
      'アプリだけ：通知は1回だけ届きます（おすすめ）\nメールでも受け取る：同じお知らせがメールとアプリで2回届きます',
      [
        { text: 'キャンセル', style: 'cancel' },
        { text: 'アプリだけ', onPress: () => navigation.navigate('ManabaReminderSetup', { mode: 'appOnly' }) },
        { text: 'メールでも受け取る', onPress: () => navigation.navigate('ManabaReminderSetup', { mode: 'mailToo' }) },
      ]
    );
  };

  return (
    <SettingsScreen title="通知" navigation={navigation}>
      <SettingsGroup>
        <SettingsRow
          label="締切が近づいたら通知"
          hint="未提出の課題を、締切の3日前と前日の18時ごろにお知らせします"
          switchValue={deadlineReminder}
          onSwitch={handleDeadlineReminderToggle}
        />
      </SettingsGroup>

      {/* manaba 를 쓰지 않는 학교에는 manaba 메뉴 자체를 보이지 않는다 */}
      {usesManaba && (
        <SettingsGroup title="manaba" note={deliveryNote}>
          <SettingsRow
            label="manaba通知メール"
            hint={forwardHint}
            value={forwardValue}
            // 흰 바탕 위 작은 글씨라 명암비 4.5 이상인 진한 초록·주황 (앱 기본 success·warning 은 너무 옅다)
            valueColor={forwardStatus === 'verified' ? '#127C59' : forwardStatus === 'pending' ? '#A55718' : undefined}
            // 첫 설정(none)만 인트로부터, 이미 시작했으면 manaba 연결 화면(칸 자동 채우기)으로 바로
            onPress={() => (forwardStatus === 'none'
              ? navigation.navigate('MailConnectOnboarding')
              : navigation.navigate('ManabaReminderSetup'))}
          />
          {/* 받는 방법 — 기본은 앱으로 1번만. 원하면 언제든 메일로도 (2026-12-12 사용자 요구: 설명을 꼭 넣을 것) */}
          {forwardStatus === 'verified' && (
            <SettingsRow
              label="manabaの受け取り方"
              hint="おすすめは「アプリだけ」（通知は1回だけ）。メールでも受け取ると、同じお知らせがメールとアプリで2回届きます"
              onPress={handleReceiveMode}
            />
          )}
          {/* 課題 자동 추가·AI 요약 — 메일 전달을 시작한 사람만 (전달 설정 행이 있어야 저장된다) */}
          {forwardStatus !== 'none' && (
            <SettingsRow
              label="課題を自動で追加"
              hint="manabaでレポート・小テスト・授業のアンケートが公開されると、締切つきで課題に追加します。提出すると「提出済」になります"
              switchValue={autoAssignment}
              onSwitch={handleAutoAssignmentToggle}
              switchDisabled={autoAssignmentSaving}
            />
          )}
          {/* 「提出済」 자동 전환은 manaba 가 제출 메일을 보내야 가능 — 기본으로 꺼져 있는 사람이 많다 */}
          {forwardStatus !== 'none' && autoAssignment && !!reminderUrl && (
            <SettingsRow
              label="提出も自動で反映する"
              hint="manabaの「課題提出のお知らせ」を「受信する」にします"
              onPress={() => navigation.navigate('SchoolWeb', { url: reminderUrl, title: 'リマインダ設定', autoLogin: true })}
            />
          )}
          {forwardStatus !== 'none' && (
            <SettingsRow
              label="通知にAI要約を表示"
              hint="アプリを開かなくても、お知らせの要点（締切・提出物など）を通知で確認できます"
              switchValue={aiSummaryPush}
              onSwitch={handleAiSummaryToggle}
              switchDisabled={aiSummarySaving}
            />
          )}
          {/* 테스트 통지 — "연결했는데 통지가 안 온다"를 스스로 확인하는 가장 빠른 방법 */}
          <SettingsRow
            label={testPushSending ? '送信中…' : 'テスト通知を送る'}
            onPress={handleSendTestPush}
            disabled={testPushSending}
            accent
            right="none"
          />
        </SettingsGroup>
      )}
    </SettingsScreen>
  );
}
