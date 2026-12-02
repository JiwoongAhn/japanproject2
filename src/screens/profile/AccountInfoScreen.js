// マイページ › アカウント情報 — 보기 전용 정보 + 退会
import React from 'react';
import { Alert } from 'react-native';
import { supabase } from '../../lib/supabase';
import { useConfirm } from '../../hooks/useConfirm';
import { useMyAccount } from '../../hooks/useMyAccount';
import { clearAllSchoolSites } from '../../utils/schoolLogout';
import { clearCachedNotices } from '../../utils/manabaCache';
import { SettingsScreen, SettingsGroup, SettingsRow } from '../../components/settings/SettingsUI';

export default function AccountInfoScreen({ navigation }) {
  const { confirm, confirmElement } = useConfirm();
  const me = useMyAccount();

  const confirmDeleteAccount = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const res = await fetch(`${process.env.EXPO_PUBLIC_SUPABASE_URL}/functions/v1/delete-account`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      });
      const result = await res.json();
      if (!res.ok || result.error) {
        Alert.alert('エラー', '退会処理に失敗しました。しばらくしてからもう一度お試しください。');
        return;
      }
      // 계정 삭제 성공 → 학교 로그인·manaba 캐시 정리(다른 계정에 섞임 방지) → 세션 정리 → 로그인 화면
      await clearAllSchoolSites(me.links);
      await clearCachedNotices();
      await supabase.auth.signOut();
    } catch (e) {
      Alert.alert('エラー', `通信エラーが発生しました。\n${e.message}`);
    }
  };

  // 탈퇴 — 체크해야 버튼이 켜진다
  const handleDeleteAccount = () => {
    confirm({
      kind: 'all',
      title: '退会しますか？',
      message: '時間割・課題・投稿など、すべてのデータが完全に削除されます。',
      checkText: 'すべてのデータが消え、元に戻せないことを理解しました',
      confirmText: '退会する',
      onConfirm: confirmDeleteAccount,
    });
  };

  return (
    <SettingsScreen title="アカウント情報" navigation={navigation}>
      <SettingsGroup>
        <SettingsRow label="大学" value={me.universityName} />
        <SettingsRow label="学籍番号" value={me.studentId} />
        <SettingsRow label="メールアドレス" value={me.displayEmail} />
      </SettingsGroup>
      <SettingsGroup style={{ marginTop: 32 }} note="時間割・課題・投稿など、すべてのデータが削除されます。">
        <SettingsRow label="退会する" danger center onPress={handleDeleteAccount} right="none" />
      </SettingsGroup>
      {confirmElement}
    </SettingsScreen>
  );
}
