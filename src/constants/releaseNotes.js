// 업데이트 내용 — 새 기능을 배포할 때 맨 위에 하나 추가한다 (최신이 위)
//   popup: true 면 업데이트 뒤 처음 켤 때 한 번 「新しくなりました」 창을 띄운다. 버그 수정만 있으면 false
//   releasedAt: 배포하는 날(JST). 이 날 뒤에 가입한 사람에게는 창을 띄우지 않는다
//   icon: Ionicons 이름
export const RELEASE_NOTES = [
  // 2026-12-12 첫 설정 경량화 — 먼저 OTA 로 개발자 폰에서 실제 manaba 로 시험하는 단계라 창은 끔.
  // 시험이 끝나 1.0.6 으로 낼 때 popup: true 로 바꾸고 releasedAt 을 그날로.
  {
    id: '2026-12-setup',
    releasedAt: '2026-12-12',
    label: '2026年12月',
    popup: false,
    items: [
      { icon: 'notifications-outline', title: '通知は1回だけに', text: 'manabaの通知がメールと重ならないよう、アプリだけで受け取れます（マイページ → 通知）' },
      { icon: 'flash-outline', title: 'manabaの設定がかんたんに', text: 'アドレスと確認コードはアプリが入力します' },
      { icon: 'calendar-outline', title: '時間割の取り込みがかんたんに', text: '学期を選ばずに、そのまま取り込めます' },
    ],
  },
  // ⚠️ releasedAt 은 1.0.5 가 스토어에 나가는 날로 바꿀 것 (지금 값은 임시)
  {
    id: '2026-12-v105',
    releasedAt: '2026-12-09',
    label: '2026年12月',
    popup: true,
    items: [
      { icon: 'checkbox-outline', title: '課題が見やすく', text: '締切が過ぎた課題は自動でまとまり、まとめて削除もできます' },
      { icon: 'calendar-outline', title: '時間割から課題へ', text: '時間割の画面からすぐに課題を開けます' },
      { icon: 'person-circle-outline', title: 'マイページをすっきり', text: 'iPhoneの設定のように、項目ごとに開けます' },
      { icon: 'heart-outline', title: '反応がひと目で', text: 'いいね・コメントがある投稿に色がつきます' },
    ],
  },
  {
    id: '2026-11-home',
    releasedAt: '2026-11-26',
    label: '2026年11月',
    popup: true,
    items: [
      { icon: 'calendar-outline', title: 'ホームに時間割', text: '今日の授業か1週間の表か、好きな方を選べます' },
      { icon: 'star-outline', title: '講義評価にすぐ行ける', text: 'ホームのボタンから開けます' },
      { icon: 'eye-outline', title: '文字が見やすく', text: '時間割と説明の文字をはっきりさせました' },
      { icon: 'shield-checkmark-outline', title: '削除の前に分かりやすい確認', text: '元に戻せない操作は赤い画面でお知らせします' },
    ],
  },
  {
    id: '2026-10-assignment',
    releasedAt: '2026-10-27',
    label: '2026年10月',
    popup: false,
    items: [
      { icon: 'checkbox-outline', title: '課題の自動追加', text: 'manabaの課題が締切つきで自動で追加されます' },
      { icon: 'notifications-outline', title: '締切のお知らせ', text: '締切の3日前と前日、18時ごろに通知します' },
    ],
  },
];
