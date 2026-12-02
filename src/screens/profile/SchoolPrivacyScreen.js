// マイページ › 学校とプライバシー — 時間割 공개 · 차단 목록 · 학교 로그인 정보 리셋 · 최근 접속 오류
import React, { useCallback, useEffect, useState } from 'react';
import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../../lib/supabase';
import { useConfirm } from '../../hooks/useConfirm';
import { useMyAccount } from '../../hooks/useMyAccount';
import { clearAllSchoolSites } from '../../utils/schoolLogout';
import { clearCachedNotices } from '../../utils/manabaCache';
import { readLoginFailures, getFailureCopy } from '../../utils/loginDiagnostics';
import { formatTimeAgo } from '../../utils/community';
import { SettingsScreen, SettingsGroup, SettingsRow } from '../../components/settings/SettingsUI';

export default function SchoolPrivacyScreen({ navigation }) {
  const { confirm, confirmElement } = useConfirm();
  const { userId, links } = useMyAccount();
  const [shareTimetable, setShareTimetable] = useState(false); // 空き時間合わせ 공개 여부
  const [loginFailures, setLoginFailures] = useState([]);

  useEffect(() => {
    if (!userId) return;
    supabase.from('profiles').select('share_timetable').eq('id', userId).maybeSingle()
      .then(({ data }) => setShareTimetable(data?.share_timetable ?? false));
  }, [userId]);

  // 최근 접속 실패 기록 — 기기 안에만 저장되며 서버로 보내지 않는다
  useEffect(() => {
    readLoginFailures(AsyncStorage).then(setLoginFailures).catch(() => {});
  }, []);

  const handleShareTimetableToggle = async (value) => {
    if (!userId) return;
    setShareTimetable(value);
    const { error } = await supabase.from('profiles').update({ share_timetable: value }).eq('id', userId);
    if (error) {
      setShareTimetable(!value);
      Alert.alert('保存できませんでした', 'しばらくしてからもう一度お試しください。');
    }
  };

  // 학교 로그인 정보 초기화 — 쿠키가 만료·오염된 채 굳어 로그인이 계속 실패할 때의 탈출구
  const handleResetSchoolLogin = useCallback(() => {
    confirm({
      kind: 'danger',
      icon: 'refresh-outline',
      title: '学校ログイン情報をリセットしますか？',
      message: '保存されたIDとパスワード、ログイン状態を削除します。次回は改めてログインが必要になります。',
      confirmText: 'リセット',
      onConfirm: async () => {
        await clearAllSchoolSites(links); // 이 학교에서 쓰는 모든 로그인 주소
        await clearCachedNotices();
        Alert.alert('完了', 'ログイン情報を削除しました。\nもう一度ログインしてお試しください。');
      },
    });
  }, [links, confirm]);

  const failureNote = loginFailures.length > 0
    ? '最近の接続エラー\n' + loginFailures.slice(0, 3)
      .map((f) => `・${formatTimeAgo(f.at)} — ${getFailureCopy(f.kind).title}${f.host ? `（${f.host}）` : ''}`)
      .join('\n')
    : null;

  return (
    <SettingsScreen title="学校とプライバシー" navigation={navigation}>
      <SettingsGroup>
        <SettingsRow
          label="時間割を公開する"
          hint="オンにすると、友達があなたの空き時間を確認できます"
          switchValue={shareTimetable}
          onSwitch={handleShareTimetableToggle}
        />
        <SettingsRow label="ブロックしたユーザー" hint="ブロックの確認・解除ができます" onPress={() => navigation.navigate('BlockedUsers')} />
      </SettingsGroup>
      <SettingsGroup title="学校サイト" note={failureNote}>
        <SettingsRow
          label="ログイン情報をリセット"
          hint="ログインがうまくいかないときにお試しください。保存されたIDとログイン状態を削除します"
          onPress={handleResetSchoolLogin}
        />
      </SettingsGroup>
      {confirmElement}
    </SettingsScreen>
  );
}
