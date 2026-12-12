import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, StatusBar, TouchableOpacity, ScrollView, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { colors } from '../../constants/colors';
import { typography } from '../../constants/typography';
import { spacing, radius } from '../../constants/spacing';
import { supabase } from '../../lib/supabase';
import { logEvent } from '../../lib/analytics';
import { useAuth } from '../../lib/AuthProvider';
import Button from '../../components/Button';
import InfoNote from '../../components/InfoNote';
import { OPEN_MAIL_CONNECT_KEY, OPEN_TIMETABLE_IMPORT_KEY } from '../../constants/onboardingFlags';
import { buildQuickStartSteps } from '../../utils/onboardingCopy';
import { findUniversityByEmail, getUniversityLinks } from '../../utils/university';

// 신규 가입 직후 한 번 보이는 「はじめのNステップ」 (2026-12-11 경량화).
// 예전 기능 소개 슬라이드 6장(OnboardingScreen)을 대신한다. 슬라이드는 마이페이지
// 「使い方をもう一度見る」(OnboardingReview)에서 그대로 볼 수 있다.
//
// 어느 단계를 누르든 profiles.onboarding_completed = true 로 저장해 메인으로 넘어가고,
// 고른 단계는 플래그로 남겨 홈이 처음 열릴 때 그 화면을 1회 자동으로 연다.
//   manaba    → OPEN_MAIL_CONNECT_KEY  (기존과 같음: manaba 연결 화면)
//   timetable → OPEN_TIMETABLE_IMPORT_KEY (時間割 탭 → 一括取り込み)
const FLAG_BY_STEP = {
  manaba: OPEN_MAIL_CONNECT_KEY,
  timetable: OPEN_TIMETABLE_IMPORT_KEY,
};

export default function QuickStartScreen() {
  const { session, refreshProfile } = useAuth();
  const links = useMemo(
    () => getUniversityLinks(findUniversityByEmail(session?.user?.email)?.id),
    [session?.user?.email]
  );
  const q = useMemo(() => buildQuickStartSteps(links), [links]);
  const [finishing, setFinishing] = useState(false);

  // 대기시간 단축: manaba 학교면 전달주소(토큰)를 미리 발급해 둔다 (mail-provision 은 멱등)
  useEffect(() => {
    if (!links?.manabaUrl) return;
    supabase.functions.invoke('mail-provision').catch(() => {});
  }, [links?.manabaUrl]);

  // stepKey = 먼저 열 단계 (null = あとで)
  const finish = async (stepKey) => {
    if (finishing || !session?.user) return;
    setFinishing(true);
    logEvent('quickstart_choice', { step: stepKey || 'later' });
    const flag = stepKey ? FLAG_BY_STEP[stepKey] : null;
    if (flag) await AsyncStorage.setItem(flag, '1').catch(() => {});

    const { error } = await supabase
      .from('profiles')
      .update({ onboarding_completed: true })
      .eq('id', session.user.id);

    if (error) {
      if (flag) AsyncStorage.removeItem(flag).catch(() => {});
      Alert.alert('エラー', '保存に失敗しました。もう一度お試しください。');
      setFinishing(false);
      return;
    }
    await refreshProfile();
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <ScrollView contentContainerStyle={styles.body} bounces={false}>
        <Text style={styles.title}>{q.title}</Text>
        <Text style={styles.lead}>{q.lead}</Text>

        <View style={styles.steps}>
          {q.steps.map((s, i) => (
            <TouchableOpacity
              key={s.key}
              style={styles.step}
              onPress={() => finish(s.key)}
              disabled={finishing}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`${i + 1}. ${s.title}`}
            >
              <View style={styles.num}>
                <Text style={styles.numText}>{i + 1}</Text>
              </View>
              <View style={styles.stepText}>
                <Text style={styles.stepTitle}>{s.title}</Text>
                <Text style={styles.stepSub}>{s.sub}</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={colors.gray400} />
            </TouchableOpacity>
          ))}
        </View>

        {q.showDeviceOnlyNote && (
          <InfoNote style={styles.note}>
            IDとパスワードはこのスマホの中だけに保存します。アプリのサーバーには送りません。
          </InfoNote>
        )}
      </ScrollView>

      <View style={styles.bottomArea}>
        <Button title={q.cta} onPress={() => finish(q.steps[0].key)} loading={finishing} />
        <TouchableOpacity
          onPress={() => finish(null)}
          disabled={finishing}
          style={styles.later}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Text style={styles.laterText}>あとで</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  body: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xl,
  },
  title: { ...typography.title1, color: colors.textPrimary, marginBottom: spacing.sm },
  lead: { ...typography.body2, color: colors.textSecondary, marginBottom: spacing.xl },
  steps: { gap: spacing.md },
  step: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  num: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  numText: { ...typography.subtitle, fontWeight: '800', color: colors.primary },
  stepText: { flex: 1, gap: 2 },
  stepTitle: { ...typography.subtitle, color: colors.textPrimary },
  stepSub: { ...typography.caption, color: colors.textSecondary },
  note: { marginTop: spacing.lg },
  bottomArea: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.lg,
    paddingTop: spacing.sm,
  },
  later: { alignItems: 'center', paddingVertical: spacing.md },
  laterText: { ...typography.body2, color: colors.textSecondary, fontWeight: '500' },
});
