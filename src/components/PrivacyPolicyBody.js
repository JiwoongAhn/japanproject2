import React from 'react';
import { Text, StyleSheet } from 'react-native';
import { colors } from '../constants/colors';
import { spacing } from '../constants/spacing';
import { typography } from '../constants/typography';
import Card from './Card';

// 개인정보처리방침 본문 (전문).
// 프라이버시 정책 화면(PrivacyPolicyScreen)과 시작 시 동의 화면(PrivacyConsentScreen)이
// 같은 법적 문구를 공유하도록 한 곳에 모아둔다. 문구 수정은 이 파일만 고치면 양쪽에 반영된다.
export default function PrivacyPolicyBody() {
  return (
    <>
      {/* 상단 안내 카드 */}
      <Card padding="lg" radius="lg" style={styles.intro}>
        <Text style={styles.introTitle}>個人情報の取り扱いについて</Text>
        <Text style={styles.updated}>最終更新日：2026年12月3日</Text>
      </Card>

      <Section title="1. はじめに">
        {`UniOne（ユニワン）（以下「本アプリ」）は、日本の大学生のための学校生活支援アプリです。本プライバシーポリシーは、本アプリがお客様の個人情報をどのように収集・利用・保護するかについて説明します。\n\n本アプリをご利用いただくことで、本ポリシーに同意したものとみなします。`}
      </Section>

      <Section title="2. 収集する情報">
        {`本アプリは以下の情報を収集します。\n\n【アカウント情報】\n・学校メールアドレス（@ac.jp）\n・ニックネーム\n・所属大学名\n\n【利用データ】\n・時間割情報（科目名・曜日・時限）\n・課題情報（タイトル・期限）\n・掲示板への投稿・コメント\n・講義評価（評価・コメント）\n\n【技術情報】\n・アプリの利用ログ（エラー情報等）\n・アプリの利用状況（表示した画面・使った機能・端末の種類など。Google アナリティクスで収集）`}
      </Section>

      <Section title="3. 情報の利用目的">
        {`収集した情報は以下の目的で利用します。\n\n・アカウントの認証および管理\n・サービス機能の提供（時間割・課題・掲示板等）\n・在学生であることの確認\n・サービスの改善および不正利用の防止\n・重要なお知らせの送信`}
      </Section>

      <Section title="4. 情報の共有">
        {`本アプリは、以下の場合を除き、お客様の個人情報を第三者に提供しません。\n\n・お客様の同意がある場合\n・法令に基づく開示が必要な場合\n・サービス提供に必要な業務委託先への提供（Supabase等）`}
      </Section>

      <Section title="5. 利用するサービス">
        {`本アプリは以下の外部サービス（業務委託先）を利用しています。いずれも第三者への「提供」ではなく、サービス提供に必要な範囲での処理委託です。\n\n・Supabase（データベース・認証）\n  プライバシーポリシー: supabase.com/privacy\n\n・Expo（アプリ基盤・プッシュ通知）\n  プライバシーポリシー: expo.dev/privacy\n\n・Resend（メール配信：認証コードなど）\n  プライバシーポリシー: resend.com/legal/privacy-policy\n\n・Cloudflare（メール転送：manaba通知のプッシュ配信）\n  プライバシーポリシー: cloudflare.com/privacypolicy\n\n・Anthropic, PBC（米国）（AI処理：時間割の読み取り・お知らせの要約）\n  ご利用者が「時間割を読み取る」「AIで要約」を操作した時、または「通知にAI要約を表示」をオンにしている場合に新しいお知らせが届いた時に限り、時間割の内容またはお知らせの本文を送信します。送信した時間割の画像・内容はUniOneのサーバーには保存しません（お知らせの要約結果は、そのお知らせと一緒に保存します）。Anthropic社はAPI経由で受け取ったデータを自社AIモデルの学習に使用しないと定めており、同社の規約に従って取り扱われます。\n  プライバシーポリシー: anthropic.com/legal/privacy\n  ※ 外国（米国）にある事業者への提供となるため、ご利用前にアプリ内で同意を確認します。米国の個人情報保護制度については個人情報保護委員会（ppc.go.jp）の公表資料をご覧ください。\n\n・Google LLC（米国）（Firebase / Google アナリティクス：利用状況の分析）\n  アプリを改善するため、表示した画面・使った機能の回数、端末の種類、OSとアプリのバージョン、おおよその地域（国・都道府県程度）などの利用状況を、端末ごとの識別番号とともに送信します。氏名・メールアドレス・学籍番号・投稿や時間割の内容は送信しません。広告には使用しません。マイページ › アプリ の「利用状況の分析」をオフにすると送信を停止します。\n  プライバシーポリシー: policies.google.com/privacy\n  ※ 外国（米国）にある事業者への提供となります。米国の個人情報保護制度については個人情報保護委員会（ppc.go.jp）の公表資料をご覧ください。\n\n※ manaba通知のプッシュ配信機能では、学生ごとの専用転送アドレス宛に届くmanabaの通知メールのみを受信・解析します。学校のパスワード・認証情報をサーバーに保存することはありません。`}
      </Section>

      <Section title="6. データの保管期間">
        {`・アカウント情報：退会まで保持\n・掲示板の投稿：退会時に削除\n・時間割・課題：退会時に削除\n\n退会手続きを行うと、すべての個人データは速やかに削除されます。`}
      </Section>

      <Section title="7. アカウントの削除">
        {`お客様はいつでもアカウントを削除できます。\n\nアプリ内の「マイページ」→「退会する」から手続きが可能です。退会するとすべてのデータ（プロフィール・時間割・課題・投稿・コメント）が完全に削除され、復元できません。`}
      </Section>

      <Section title="8. セキュリティ">
        {`本アプリは以下のセキュリティ対策を実施しています。\n\n・通信の暗号化（HTTPS/TLS）\n・認証トークンのAES-256暗号化保存\n・Row Level Security（RLS）によるデータアクセス制御\n・学校メールアドレスによる在学生認証`}
      </Section>

      <Section title="9. お子様のプライバシー">
        {`本アプリは大学生（18歳以上）を対象としています。18歳未満の方の利用は想定しておりません。`}
      </Section>

      <Section title="10. プライバシーポリシーの変更">
        {`本ポリシーは必要に応じて更新されることがあります。重要な変更がある場合は、アプリ内でお知らせします。`}
      </Section>

      <Section title="11. お問い合わせ">
        {`個人情報の取り扱いに関するご質問・ご要望は、以下のメールアドレスまでお問い合わせください。\n\nメール: support@unipas.app`}
      </Section>

      <Text style={styles.footer}>
        本アプリは日本の個人情報保護法（個人情報の保護に関する法律）に準拠して個人情報を取り扱います。
      </Text>
    </>
  );
}

function Section({ title, children }) {
  return (
    <Card padding="lg" radius="lg" style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <Text style={styles.sectionBody}>{children}</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  intro: {
    marginBottom: spacing.md,
  },
  introTitle: {
    ...typography.title3,
    color: colors.textPrimary,
    marginBottom: spacing.sm,
  },
  updated: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  section: {
    marginBottom: spacing.md,
  },
  sectionTitle: {
    ...typography.bodyStrong,
    color: colors.textPrimary,
    marginBottom: spacing.sm,
  },
  sectionBody: {
    ...typography.body2,
    color: colors.gray700,
  },
  footer: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: spacing.lg,
    paddingHorizontal: spacing.md,
    textAlign: 'center',
  },
});
