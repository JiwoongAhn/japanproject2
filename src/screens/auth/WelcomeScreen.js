import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  Image,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '../../constants/colors';
import { typography } from '../../constants/typography';
import { spacing, radius } from '../../constants/spacing';
import Button from '../../components/Button';
import BottomSheet from '../../components/BottomSheet';
import PrivacyPolicyBody from '../../components/PrivacyPolicyBody';
import TermsOfServiceBody from '../../components/TermsOfServiceBody';

// 환영 화면을 이미 봤는지 기록하는 기기 단위 플래그 (최초 1회만 노출)
export const WELCOME_SEEN_KEY = 'welcome_seen_v1';

// 앱 최초 실행 시 가장 먼저 보이는 화면.
// 2026-12-11 경량화: 예전엔 환영(始める) → 동의 화면(끝까지 스크롤 + 체크 + 버튼) 2장이었다.
// 지금은 이 한 장에서 약관 링크를 보여 주고 「同意してはじめる」 한 번으로 동의까지 끝낸다.
// 약관 본문은 링크를 누르면 아래에서 올라오는 창으로 읽을 수 있다.
// onStart() = 동의 완료 → AppNavigator 가 환영·동의 두 플래그를 함께 저장한다.
// (약관 버전이 올라가 재동의가 필요한 기존 사용자는 여전히 PrivacyConsentScreen 을 본다)
export default function WelcomeScreen({ onStart }) {
  // 'privacy' | 'terms' | null — 열려 있는 약관 창
  const [doc, setDoc] = useState(null);

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" />

      <View style={styles.hero}>
        <Image
          source={require('../../../assets/icon.png')}
          style={styles.logo}
          resizeMode="contain"
        />
        <Text style={styles.brand}>UniOne</Text>
        <Text style={styles.tagline}>
          時間割・課題・お知らせを、{'\n'}ひとつに。
        </Text>
        <Text style={styles.sub}>
          大学生活に必要なことを、{'\n'}このアプリだけでまとめて。
        </Text>
      </View>

      <View style={styles.bottomArea}>
        <Text style={styles.agreeNote}>
          <Text style={styles.link} onPress={() => setDoc('terms')} accessibilityRole="link">
            利用規約
          </Text>
          と
          <Text style={styles.link} onPress={() => setDoc('privacy')} accessibilityRole="link">
            プライバシーポリシー
          </Text>
          をお読みのうえ、{'\n'}同意してご利用ください。
        </Text>
        <Button title="同意してはじめる" onPress={onStart} />
      </View>

      <BottomSheet visible={doc !== null} onClose={() => setDoc(null)} scrollable>
        <ScrollView style={styles.docScroll} contentContainerStyle={styles.docBody}>
          {doc === 'terms' ? <TermsOfServiceBody /> : <PrivacyPolicyBody />}
        </ScrollView>
        <TouchableOpacity
          style={styles.closeBtn}
          onPress={() => setDoc(null)}
          activeOpacity={0.7}
          accessibilityRole="button"
        >
          <Text style={styles.closeText}>閉じる</Text>
        </TouchableOpacity>
      </BottomSheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.white },
  hero: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  logo: {
    width: 96,
    height: 96,
    borderRadius: 22,
    marginBottom: spacing.xl,
  },
  brand: {
    ...typography.title1,
    fontSize: 34,
    letterSpacing: -1,
    color: colors.gray900,
    marginBottom: spacing.lg,
  },
  tagline: {
    ...typography.title2,
    color: colors.gray900,
    textAlign: 'center',
    lineHeight: 30,
    marginBottom: spacing.md,
  },
  sub: {
    ...typography.body1,
    color: colors.gray600,
    textAlign: 'center',
    lineHeight: 22,
  },
  bottomArea: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xxl,
    paddingTop: spacing.sm,
    gap: spacing.md,
  },
  agreeNote: {
    ...typography.caption,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  link: {
    color: colors.primary,
    fontWeight: '600',
  },
  docScroll: { flexGrow: 0, flexShrink: 1 },
  docBody: { paddingBottom: spacing.lg },
  closeBtn: {
    alignItems: 'center',
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.gray100,
  },
  closeText: { ...typography.body2, fontWeight: '600', color: colors.textPrimary },
});
