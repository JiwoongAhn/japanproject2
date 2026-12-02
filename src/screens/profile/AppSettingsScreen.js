// マイページ › アプリ — ホームの表示 · アップデート情報 · 使い方 · 規約 · バージョン
import React, { useState } from 'react';
import { useMyAccount } from '../../hooks/useMyAccount';
import HomeDisplaySheet from '../../components/HomeDisplaySheet';
import { getAppVersionLabel } from '../../utils/appVersion';
import { SettingsScreen, SettingsGroup, SettingsRow } from '../../components/settings/SettingsUI';

const APP_VERSION_LABEL = getAppVersionLabel();

export default function AppSettingsScreen({ navigation }) {
  const { usesManaba } = useMyAccount();
  const [homeDisplayVisible, setHomeDisplayVisible] = useState(false);
  return (
    <>
      <SettingsScreen title="アプリ" navigation={navigation}>
        <SettingsGroup>
          <SettingsRow label="ホームの表示" hint="ホームに表示するものを選べます" onPress={() => setHomeDisplayVisible(true)} />
          <SettingsRow label="アップデート情報" hint="新しくなったところを確認できます" onPress={() => navigation.navigate('ReleaseNotes')} />
          <SettingsRow label="使い方をもう一度見る" hint="最初に表示された紹介をもう一度確認できます" onPress={() => navigation.navigate('OnboardingReview')} />
        </SettingsGroup>
        <SettingsGroup note={APP_VERSION_LABEL || null}>
          <SettingsRow label="プライバシーポリシー" onPress={() => navigation.navigate('PrivacyPolicy')} />
          <SettingsRow label="利用規約" onPress={() => navigation.navigate('TermsOfService')} />
        </SettingsGroup>
      </SettingsScreen>
      <HomeDisplaySheet visible={homeDisplayVisible} onClose={() => setHomeDisplayVisible(false)} usesManaba={usesManaba} />
    </>
  );
}
