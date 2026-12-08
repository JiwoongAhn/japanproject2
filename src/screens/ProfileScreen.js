import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Modal,
  KeyboardAvoidingView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AppTextInput from '../components/AppTextInput';
import { colors } from '../constants/colors';
import LoadingDots from '../components/LoadingDots';
import { typography } from '../constants/typography';
import { spacing, radius, shadow } from '../constants/spacing';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/AuthProvider';
import { getUniversityInfo, findUniversityByEmail, getUniversityLinks } from '../utils/university';
import { supportsManaba } from '../constants/manaba';
import { clearCachedNotices } from '../utils/manabaCache';
import { clearAllSchoolSites } from '../utils/schoolLogout';
import { useConfirm } from '../hooks/useConfirm';
import { displayEmailOf } from '../hooks/useMyAccount';
import { getAppVersionLabel } from '../utils/appVersion';
import { useTabBarScroll } from '../navigation/TabBarScrollContext';
import { SettingsGroup, SettingsRow } from '../components/settings/SettingsUI';

// 네이티브 버전은 앱 실행 중 바뀌지 않으므로 모듈 로드 시 1회만 읽는다
const APP_VERSION_LABEL = getAppVersionLabel();

// 2026-11-26 사용자: 첫 화면부터 스크롤이 많아 번잡하다 → iPhone 설정처럼
//   첫 화면 = 프로필 + 5줄 목록(한 줄 설명) + ログアウト, 내용은 각 하위 화면(src/screens/profile/)으로
const MENU = [
  { key: 'AccountInfo', icon: 'person', color: colors.gray600, label: 'アカウント情報', hint: '大学・学籍番号・メールアドレス・退会' },
  { key: 'MyContent', icon: 'document-text', color: colors.primary, label: '自分の投稿', hint: '投稿・コメント・講義評価・保存した投稿' },
  { key: 'NotificationSettings', icon: 'notifications', color: colors.like, label: '通知', hint: '締切の通知・manabaのお知らせ', hintNoManaba: '締切の通知' },
  { key: 'SchoolPrivacy', icon: 'shield-checkmark', color: '#127C59', label: '学校とプライバシー', hint: '時間割の公開・ブロック・ログイン情報' },
  { key: 'AppSettings', icon: 'settings', color: colors.gray700, label: 'アプリ', hint: 'ホームの表示・使い方・利用規約' },
];

export default function ProfileScreen({ navigation }) {
  const { confirm, confirmElement } = useConfirm();
  const { refreshProfile } = useAuth();
  const { handleScroll } = useTabBarScroll();
  const [userEmail, setUserEmail]           = useState('');
  const [nickname, setNickname]             = useState('');
  const [universityName, setUniversityName] = useState('');
  // 내 학교의 링크 모음 (로그아웃 때 지울 로그인 주소를 고르는 데 쓴다)
  // ⚠️ getUniversityInfo 는 모르는 도메인을 国士舘으로 폴백하므로 여기선 findUniversityByEmail
  const links = getUniversityLinks(findUniversityByEmail(userEmail)?.id) ?? {};
  const usesManaba = supportsManaba(links.manabaUrl);
  const [loading, setLoading]               = useState(true);
  const [loggingOut, setLoggingOut]         = useState(false);
  const [userId, setUserId]                 = useState(null);
  // 닉네임 변경 모달
  const [nicknameModalVisible, setNicknameModalVisible] = useState(false);
  const [newNickname, setNewNickname]                   = useState('');
  const [savingNickname, setSavingNickname]             = useState(false);

  const fetchProfile = useCallback(async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      setUserEmail(user.email ?? '');
      setUserId(user.id);
      setUniversityName(getUniversityInfo(user.email).name);
      const { data: profile } = await supabase
        .from('profiles')
        .select('nickname')
        .eq('id', user.id)
        .maybeSingle();
      setNickname(profile?.nickname ?? '');
    } catch {
      // 조용히 실패
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchProfile();
  }, [fetchProfile]);

  // 닉네임 변경
  const handleNicknameEdit = () => {
    setNewNickname(nickname);
    setNicknameModalVisible(true);
  };

  const handleNicknameSave = async () => {
    const trimmed = newNickname.trim();
    if (trimmed.length < 2 || trimmed.length > 10 || /\s/.test(trimmed)) {
      Alert.alert('エラー', 'ニックネームは2〜10文字で入力してください（スペース不可）');
      return;
    }
    if (trimmed === nickname) {
      setNicknameModalVisible(false);
      return;
    }

    setSavingNickname(true);
    try {
      // 중복 확인
      const { data: existing } = await supabase
        .from('profiles')
        .select('id')
        .eq('nickname', trimmed)
        .maybeSingle();

      if (existing) {
        Alert.alert('重複', `「${trimmed}」はすでに使われています`);
        return;
      }

      const { error } = await supabase
        .from('profiles')
        .update({ nickname: trimmed })
        .eq('id', userId);

      if (error) {
        Alert.alert('エラー', '変更に失敗しました');
        return;
      }

      setNickname(trimmed);
      setNicknameModalVisible(false);
      // AuthProvider 프로필 상태도 최신으로 동기화
      await refreshProfile();
    } catch {
      Alert.alert('エラー', '通信エラーが発生しました');
    } finally {
      setSavingNickname(false);
    }
  };

  // 로그아웃
  const handleLogout = () => {
    confirm({
      kind: 'danger',
      icon: 'log-out-outline',
      title: 'UniOneからログアウトしますか？',
      message: 'ログアウトすると、この端末に保存されている学校サイトのID・パスワードとログイン状態も削除されます。時間割や投稿は消えません。',
      confirmText: 'ログアウト',
      onConfirm: async () => {
        setLoggingOut(true);
        // 학교 사이트 로그인까지 지운다 → 같은 폰에서 다른 사람이 로그인해도 앞 사람의 manaba 가 열리지 않게
        await clearAllSchoolSites(links);
        // manaba 공지 캐시 정리 → 다른 계정으로 로그인해도 옛 공지가 홈에 남지 않게
        await clearCachedNotices();
        // scope: 'local' → 서버 요청 실패해도 로컬 세션 강제 삭제
        await supabase.auth.signOut({ scope: 'local' });
      },
    });
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <LoadingDots fullscreen />
      </SafeAreaView>
    );
  }

  const displayEmail = displayEmailOf(userEmail);
  const studentId = displayEmail.split('@')[0]?.toUpperCase() ?? '';
  const avatarLetter = studentId[0] ?? 'U';

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView showsVerticalScrollIndicator={false} onScroll={handleScroll} scrollEventThrottle={16} contentContainerStyle={styles.scrollContent}>

        {/* ── 헤더 ── */}
        <View style={styles.pageHeader}>
          <Text style={styles.pageTitle}>マイページ</Text>
        </View>

        {/* ── 프로필 카드 ── */}
        <View style={styles.profileCard}>
          <View style={[styles.avatar, { backgroundColor: colors.primaryLight }]}>
            <Text style={styles.avatarText}>{avatarLetter}</Text>
          </View>
          <View style={styles.profileInfo}>
            <Text style={styles.nickname} numberOfLines={1}>{nickname || studentId}</Text>
            <Text style={styles.university}>{universityName}</Text>
            <Text style={styles.studentId}>{studentId}</Text>
          </View>
          <TouchableOpacity style={styles.editButton} onPress={handleNicknameEdit} activeOpacity={0.7}>
            <Text style={styles.editButtonText}>編集</Text>
          </TouchableOpacity>
        </View>

        {/* ── 닉네임 변경 모달 ── */}
        <Modal
          visible={nicknameModalVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setNicknameModalVisible(false)}
        >
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior="padding"
          >
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>ニックネームを変更</Text>
              <AppTextInput
                style={styles.modalInput}
                value={newNickname}
                onChangeText={setNewNickname}
                autoFocus
                maxLength={10}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="2〜10文字"
                placeholderTextColor={colors.textDisabled}
              />
              <Text style={styles.modalHint}>空き時間合わせで友達があなたを検索するIDになります</Text>
              <View style={styles.modalButtons}>
                <TouchableOpacity
                  style={[styles.modalBtn, styles.modalBtnCancel]}
                  onPress={() => setNicknameModalVisible(false)}
                >
                  <Text style={styles.modalBtnCancelText}>キャンセル</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modalBtn, styles.modalBtnSave]}
                  onPress={handleNicknameSave}
                  disabled={savingNickname}
                >
                  {savingNickname
                    ? <LoadingDots size={6} color="#FFFFFF" />
                    : <Text style={styles.modalBtnSaveText}>保存</Text>
                  }
                </TouchableOpacity>
              </View>
            </View>
          </View>
          </KeyboardAvoidingView>
        </Modal>

        {/* ── 메뉴 5줄 (누르면 각 화면으로) ── */}
        <SettingsGroup style={styles.menu}>
          {MENU.map((m) => (
            <SettingsRow
              key={m.key}
              icon={m.icon}
              iconColor={m.color}
              label={m.label}
              hint={!usesManaba && m.hintNoManaba ? m.hintNoManaba : m.hint}
              onPress={() => navigation.navigate(m.key)}
            />
          ))}
        </SettingsGroup>

        {/* ── 로그아웃 ── */}
        <View style={styles.section}>
          <TouchableOpacity
            style={styles.logoutButton}
            onPress={handleLogout}
            disabled={loggingOut}
            activeOpacity={0.8}
          >
            {loggingOut
              ? <LoadingDots size={7} color={colors.danger} />
              : <Text style={styles.logoutText}>ログアウト</Text>
            }
          </TouchableOpacity>
        </View>

        {APP_VERSION_LABEL && (
          <Text style={styles.versionText}>{APP_VERSION_LABEL}</Text>
        )}

        <View style={{ height: 100 }} />
      </ScrollView>
      {confirmElement}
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
    paddingBottom: 100,
  },
  pageHeader: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    marginBottom: spacing.xs,
  },
  pageTitle: {
    ...typography.title2,
    color: colors.textPrimary,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xl,
    borderRadius: radius.lg,
    gap: spacing.lg,
    ...shadow.card,
  },
  avatar: {
    width: 60,
    height: 60,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    ...typography.title2,
    fontWeight: '800',
    color: colors.primary,
  },
  profileInfo: {
    flex: 1,
  },
  nickname: {
    ...typography.subtitle,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 3,
  },
  editButton: {
    backgroundColor: colors.primaryLight,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
    borderRadius: radius.md,
  },
  editButtonText: {
    ...typography.body2,
    fontWeight: '700',
    color: colors.primary,
  },
  university: {
    ...typography.caption,
    color: colors.textSecondary,
    marginBottom: 2,
  },
  studentId: {
    ...typography.small,
    fontWeight: '400',
    color: colors.textSecondary,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xxl,
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.xxl,
    width: '100%',
    maxWidth: 360,
  },
  modalTitle: {
    ...typography.subtitle,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: spacing.lg,
  },
  modalInput: {
    backgroundColor: colors.background,
    borderRadius: radius.md,
    padding: spacing.md + 2,
    ...typography.body2,
    color: colors.textPrimary,
    marginBottom: spacing.sm,
  },
  modalHint: {
    ...typography.small,
    fontWeight: '400',
    color: colors.textSecondary,
    marginBottom: spacing.xl,
  },
  modalButtons: {
    flexDirection: 'row',
    gap: spacing.sm + 2,
  },
  modalBtn: {
    flex: 1,
    paddingVertical: spacing.md + 2,
    borderRadius: radius.md,
    alignItems: 'center',
  },
  modalBtnCancel: {
    backgroundColor: colors.background,
  },
  modalBtnCancelText: {
    ...typography.body2,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  modalBtnSave: {
    backgroundColor: colors.primary,
  },
  modalBtnSaveText: {
    ...typography.body2,
    fontWeight: '700',
    color: colors.white,
  },
  section: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.xl,
  },
  logoutButton: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    paddingVertical: spacing.lg,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.danger + '60',
  },
  logoutText: {
    ...typography.body1,
    fontWeight: '600',
    color: colors.danger,
  },
  versionText: {
    ...typography.small,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: spacing.sm,
  },
  menu: {
    marginHorizontal: spacing.lg,
    marginTop: 0,
    marginBottom: spacing.xl,
  },
});

