// 課題 목록 (2026-12-02 개편)
//   - 「期限超過」 빨간 표시 없음: 마감이 지나면 아래 「終わった課題」로 접어 둔다 (utils/assignmentGroups)
//   - 왼쪽 ○ 를 누르면 바로 提出済 (확인 창 없이, 아래 「元に戻す」로 되돌림)
//   - 카드를 누르면 상세 창: 提出済 전환 · manabaで開く · 編集 · 削除
//   - 「選択」 → 여러 개 골라 한 번에 삭제 (사용자 요청 2026-12-02)
//   - manaba 학교: 제출 메일을 켜는 안내 (켜 두면 제출 시 자동으로 提出済)
import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useConfirm } from '../hooks/useConfirm';
import { useMyAccount } from '../hooks/useMyAccount';
import { colors } from '../constants/colors';
import { ListSkeleton } from '../components/Skeleton';
import { spacing, radius, shadow } from '../constants/spacing';
import { typography } from '../constants/typography';
import BottomSheet from '../components/BottomSheet';
import { supabase } from '../lib/supabase';
import { calcDday, formatDueLabel } from '../utils/assignment';
import { groupAssignments } from '../utils/assignmentGroups';
import { manabaUrlsFor, manabaOriginFrom } from '../constants/manaba';

// 제출 메일 안내를 닫았는지 (기기에만 저장)
const SUBMIT_TIP_KEY = 'assignment_submit_tip_dismissed';

// 남은 날을 사람 말로 (D-day 대신) — 3일 이내는 빨강
function dueText(a) {
  const d = calcDday(a.due_date);
  const n = Number(String(d.label).replace(/[^0-9]/g, '')) || 0;
  const label = d.label === 'D-Day' ? '今日まで' : n === 1 ? '明日まで' : `あと${n}日`;
  return { label, urgent: d.isUrgent };
}

const courseOf = (a) => a.courses?.name || a.course_label || '科目なし';

export default function AssignmentScreen({ navigation }) {
  const { confirm, confirmElement } = useConfirm('center');
  const { usesManaba, links } = useMyAccount();
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [endedOpen, setEndedOpen] = useState(false);
  const [detail, setDetail] = useState(null);          // 상세 창에 띄운 課題
  const [selecting, setSelecting] = useState(false);   // 여러 개 골라 삭제 모드
  const [selected, setSelected] = useState(() => new Set());
  const [undo, setUndo] = useState(null);              // { id, prevStatus, title }
  const undoTimer = useRef(null);
  const [tipDismissed, setTipDismissed] = useState(true);

  useEffect(() => {
    AsyncStorage.getItem(SUBMIT_TIP_KEY).then((v) => setTipDismissed(v === '1')).catch(() => setTipDismissed(false));
    return () => clearTimeout(undoTimer.current);
  }, []);

  const fetchAssignments = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('assignments')
        .select('*, courses(name), manaba_notices(notice_url)')
        .order('due_date');
      if (error) throw error;
      setAssignments(data ?? []);
    } catch {
      Alert.alert('お知らせ', '課題を読み込めませんでした');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchAssignments();
    const unsubscribe = navigation.addListener('focus', fetchAssignments);
    return unsubscribe;
  }, [navigation, fetchAssignments]);

  const { upcoming, ended } = useMemo(() => groupAssignments(assignments), [assignments]);

  // ── 提出済 ↔ 未提出 (먼저 화면에 반영, 실패하면 되돌림) ──
  const setStatus = useCallback(async (a, nextStatus, { withUndo = false } = {}) => {
    const prevStatus = a.status;
    setAssignments((prev) => prev.map((x) => (x.id === a.id ? { ...x, status: nextStatus } : x)));
    setDetail((d) => (d && d.id === a.id ? { ...d, status: nextStatus } : d));
    if (withUndo) {
      clearTimeout(undoTimer.current);
      setUndo({ id: a.id, prevStatus, nextStatus, title: a.title });
      undoTimer.current = setTimeout(() => setUndo(null), 6000);
    }
    const { error } = await supabase.from('assignments').update({ status: nextStatus }).eq('id', a.id);
    if (error) {
      setAssignments((prev) => prev.map((x) => (x.id === a.id ? { ...x, status: prevStatus } : x)));
      setUndo(null);
      Alert.alert('お知らせ', '状態を更新できませんでした');
    }
  }, []);

  const quickToggle = (a) => setStatus(a, a.status === 'submitted' ? 'pending' : 'submitted', { withUndo: true });

  const handleUndo = () => {
    if (!undo) return;
    const a = assignments.find((x) => x.id === undo.id);
    clearTimeout(undoTimer.current);
    setUndo(null);
    if (a) setStatus(a, undo.prevStatus);
  };

  // ── 삭제 (한 개 / 여러 개 공통) ──
  const deleteIds = useCallback(async (ids) => {
    setAssignments((prev) => prev.filter((a) => !ids.includes(a.id)));
    const { error } = await supabase.from('assignments').delete().in('id', ids);
    if (error) {
      fetchAssignments();
      Alert.alert('お知らせ', '削除できませんでした');
    }
  }, [fetchAssignments]);

  const askDeleteOne = (a) => {
    setDetail(null);
    confirm({
      kind: 'danger',
      title: '課題を削除しますか？',
      target: a.title,
      message: '元に戻せません。',
      confirmText: '削除する',
      onConfirm: () => deleteIds([a.id]),
    });
  };

  const askDeleteSelected = () => {
    const ids = [...selected];
    if (!ids.length) return;
    confirm({
      kind: 'danger',
      title: `${ids.length}件の課題を削除しますか？`,
      message: '元に戻せません。manabaから自動で追加された課題も、この端末とアカウントから消えます。',
      confirmText: '削除する',
      onConfirm: async () => {
        await deleteIds(ids);
        setSelecting(false);
        setSelected(new Set());
      },
    });
  };

  const askDeleteEnded = () => {
    if (!ended.length) return;
    confirm({
      kind: 'danger',
      title: `終わった課題${ended.length}件を削除しますか？`,
      message: '締切が過ぎた課題をまとめて削除します。元に戻せません。',
      confirmText: 'すべて削除',
      onConfirm: () => deleteIds(ended.map((a) => a.id)),
    });
  };

  const toggleSelect = (id) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const allIds = assignments.map((a) => a.id);
  const allSelected = selected.size > 0 && selected.size === allIds.length;
  const exitSelect = () => { setSelecting(false); setSelected(new Set()); };

  const openEdit = (a) => {
    setDetail(null);
    navigation.navigate('AssignmentAdd', {
      editId: a.id,
      courseName: courseOf(a) === '科目なし' ? '' : courseOf(a),
      title: a.title,
      dueDate: a.due_date,
      status: a.status,
    });
  };

  const openManaba = (a) => {
    const url = a.manaba_notices?.notice_url;
    if (!url) return;
    setDetail(null);
    navigation.navigate('Manaba', { screen: 'ManabaNoticeDetail', params: { url } });
  };

  const dismissTip = () => {
    setTipDismissed(true);
    AsyncStorage.setItem(SUBMIT_TIP_KEY, '1').catch(() => {});
  };
  const reminderUrl = manabaUrlsFor(manabaOriginFrom(links.manabaUrl))?.reminder;
  const hasAuto = assignments.some((a) => a.source === 'manaba');
  const showTip = !tipDismissed && usesManaba && hasAuto && !!reminderUrl && !selecting;

  // ── 카드 ──
  const renderCard = (a, isEnded) => {
    const submitted = a.status === 'submitted';
    const due = dueText(a);
    const checked = selected.has(a.id);
    return (
      <TouchableOpacity
        key={a.id}
        activeOpacity={0.8}
        onPress={() => (selecting ? toggleSelect(a.id) : setDetail(a))}
        style={[styles.card, isEnded && styles.cardEnded]}
        accessibilityRole="button"
        accessibilityLabel={`${courseOf(a)} ${a.title}`}
      >
        {selecting ? (
          <View style={styles.checkArea}>
            <Ionicons name={checked ? 'checkmark-circle' : 'ellipse-outline'} size={26} color={checked ? colors.danger : colors.gray400} />
          </View>
        ) : (
          <TouchableOpacity
            style={styles.checkArea}
            onPress={() => quickToggle(a)}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 6 }}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: submitted }}
            accessibilityLabel={submitted ? '未提出に戻す' : '提出済にする'}
          >
            <Ionicons
              name={submitted ? 'checkmark-circle' : 'ellipse-outline'}
              size={26}
              color={submitted ? colors.success : colors.gray400}
            />
          </TouchableOpacity>
        )}
        <View style={styles.cardBody}>
          <Text style={styles.course} numberOfLines={1}>{courseOf(a)}</Text>
          <Text style={[styles.title, submitted && styles.titleDone]} numberOfLines={2}>{a.title}</Text>
          <View style={styles.metaRow}>
            <Text style={styles.dueLabel}>{formatDueLabel(a)}</Text>
            {a.source === 'manaba' && (
              <View style={styles.autoTag}><Text style={styles.autoTagText}>manaba</Text></View>
            )}
          </View>
        </View>
        {!isEnded && (
          <Text style={[styles.dday, submitted ? styles.ddayDone : due.urgent && styles.ddayUrgent]}>
            {submitted ? '提出済' : due.label}
          </Text>
        )}
      </TouchableOpacity>
    );
  };

  const isEmpty = !loading && assignments.length === 0;

  return (
    <SafeAreaView style={styles.container}>
      {/* 상단 — 하단 탭이 아니라 모달이라 닫기(✕)가 꼭 필요 (안드로이드는 밀어서 닫기가 없음) */}
      <View style={styles.header}>
        {selecting ? (
          <>
            <TouchableOpacity onPress={exitSelect} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Text style={styles.headerLink}>キャンセル</Text>
            </TouchableOpacity>
            <Text style={styles.headerTitleCenter}>{selected.size}件選択</Text>
            <TouchableOpacity
              onPress={() => setSelected(allSelected ? new Set() : new Set(allIds))}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Text style={styles.headerLink}>{allSelected ? '選択解除' : 'すべて選択'}</Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            <TouchableOpacity
              style={styles.closeButton}
              onPress={() => navigation.goBack()}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="button"
              accessibilityLabel="閉じる"
            >
              <Ionicons name="close" size={26} color={colors.textPrimary} />
            </TouchableOpacity>
            <Text style={styles.headerTitle}>課題</Text>
            {assignments.length > 0 && (
              <TouchableOpacity onPress={() => setSelecting(true)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} style={styles.selectButton}>
                <Text style={styles.headerLink}>選択</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={styles.addButton} onPress={() => navigation.navigate('AssignmentAdd')} activeOpacity={0.85}>
              <Text style={styles.addButtonText}>＋ 追加</Text>
            </TouchableOpacity>
          </>
        )}
      </View>

      {loading ? (
        <ListSkeleton />
      ) : isEmpty ? (
        <View style={styles.emptyContainer}>
          <Ionicons name="document-text-outline" size={56} color={colors.textDisabled} style={{ marginBottom: spacing.lg }} />
          <Text style={styles.emptyTitle}>課題はまだありません</Text>
          <Text style={styles.emptySubtitle}>
            {usesManaba ? 'manabaで課題が出ると、ここに自動で追加されます' : '右上の「＋ 追加」から登録できます'}
          </Text>
          <TouchableOpacity style={styles.emptyButton} onPress={() => navigation.navigate('AssignmentAdd')} activeOpacity={0.85}>
            <Text style={styles.emptyButtonText}>＋ 課題を追加する</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); fetchAssignments(); }} tintColor={colors.primary} />}
        >
          {/* 제출 메일 안내 — 켜 두면 제출할 때 자동으로 提出済 (그래야 낸 課題에 마감 알림이 안 간다) */}
          {showTip && (
            <View style={styles.tip}>
              <Ionicons name="information-circle-outline" size={18} color={colors.gray500} />
              <View style={{ flex: 1 }}>
                <Text style={styles.tipText}>
                  manabaで「課題提出のお知らせ」を「受信する」にすると、提出した課題が自動で「提出済」になります。
                </Text>
                <TouchableOpacity
                  onPress={() => navigation.navigate('SchoolWeb', { url: reminderUrl, title: 'リマインダ設定', autoLogin: true })}
                  hitSlop={{ top: 6, bottom: 6 }}
                >
                  <Text style={styles.tipLink}>manabaの設定を開く ›</Text>
                </TouchableOpacity>
              </View>
              <TouchableOpacity onPress={dismissTip} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityLabel="閉じる">
                <Ionicons name="close" size={18} color={colors.gray500} />
              </TouchableOpacity>
            </View>
          )}

          <Text style={styles.sectionTitle}>これからの課題</Text>
          {upcoming.length === 0 ? (
            <View style={styles.sectionEmpty}>
              <Ionicons name="happy-outline" size={22} color={colors.gray500} />
              <Text style={styles.sectionEmptyText}>締切前の課題はありません</Text>
            </View>
          ) : (
            upcoming.map((a) => renderCard(a, false))
          )}

          {ended.length > 0 && (
            <>
              <View style={styles.endedHeader}>
                <TouchableOpacity style={styles.endedToggle} onPress={() => setEndedOpen((v) => !v)} activeOpacity={0.6}>
                  <Text style={styles.sectionTitleInline}>終わった課題（{ended.length}）</Text>
                  <Ionicons name={endedOpen || selecting ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textSecondary} />
                </TouchableOpacity>
                {!selecting && (
                  <TouchableOpacity onPress={askDeleteEnded} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                    <Text style={styles.deleteAllText}>すべて削除</Text>
                  </TouchableOpacity>
                )}
              </View>
              <Text style={styles.endedHint}>締切が過ぎた課題はここにまとまります</Text>
              {(endedOpen || selecting) && ended.map((a) => renderCard(a, true))}
            </>
          )}
          <View style={{ height: 120 }} />
        </ScrollView>
      )}

      {/* 여러 개 골라 삭제 */}
      {selecting && (
        <View style={styles.bottomBar}>
          <TouchableOpacity
            style={[styles.deleteButton, selected.size === 0 && styles.deleteButtonOff]}
            onPress={askDeleteSelected}
            disabled={selected.size === 0}
            activeOpacity={0.85}
          >
            <Text style={styles.deleteButtonText}>削除（{selected.size}）</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* ○ 를 눌렀을 때 — 확인 창 대신 되돌리기 */}
      {undo && !selecting && (
        <View style={styles.undoBar}>
          <Text style={styles.undoText} numberOfLines={1}>
            {undo.nextStatus === 'submitted' ? '提出済にしました' : '未提出に戻しました'}
          </Text>
          <TouchableOpacity onPress={handleUndo} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Text style={styles.undoLink}>元に戻す</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* 상세 창 */}
      <BottomSheet visible={!!detail} onClose={() => setDetail(null)}>
        {detail && (
          <View>
            <Text style={styles.sheetCourse}>{courseOf(detail)}</Text>
            <Text style={styles.sheetTitle}>{detail.title}</Text>
            <Text style={styles.sheetDue}>
              締切 {formatDueLabel(detail)}
              {groupAssignments([detail]).upcoming.length ? `（${dueText(detail).label}）` : '（締切済み）'}
            </Text>
            {detail.source === 'manaba' && <Text style={styles.sheetSource}>manabaのお知らせから自動で追加</Text>}
            <TouchableOpacity
              style={[styles.sheetPrimary, detail.status === 'submitted' && styles.sheetSecondary]}
              onPress={() => setStatus(detail, detail.status === 'submitted' ? 'pending' : 'submitted')}
              activeOpacity={0.85}
            >
              <Text style={[styles.sheetPrimaryText, detail.status === 'submitted' && styles.sheetSecondaryText]}>
                {detail.status === 'submitted' ? '未提出に戻す' : '提出済にする'}
              </Text>
            </TouchableOpacity>
            {!!detail.manaba_notices?.notice_url && (
              <TouchableOpacity style={styles.sheetSecondary} onPress={() => openManaba(detail)} activeOpacity={0.85}>
                <Text style={styles.sheetSecondaryText}>manabaで開く</Text>
              </TouchableOpacity>
            )}
            <View style={styles.sheetRow}>
              <TouchableOpacity style={styles.sheetSmall} onPress={() => openEdit(detail)} activeOpacity={0.7}>
                <Ionicons name="create-outline" size={18} color={colors.gray700} />
                <Text style={styles.sheetSmallText}>編集</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.sheetSmall} onPress={() => askDeleteOne(detail)} activeOpacity={0.7}>
                <Ionicons name="trash-outline" size={18} color={colors.dangerText} />
                <Text style={[styles.sheetSmallText, { color: colors.dangerText }]}>削除</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </BottomSheet>

      {confirmElement}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
    minHeight: 64,
    gap: spacing.md,
  },
  closeButton: { marginRight: spacing.xs },
  headerTitle: { ...typography.title2, color: colors.textPrimary, flex: 1 },
  headerTitleCenter: { ...typography.bodyStrong, color: colors.textPrimary, flex: 1, textAlign: 'center' },
  headerLink: { ...typography.bodyStrong, color: colors.primary },
  selectButton: { paddingHorizontal: spacing.xs },
  addButton: { backgroundColor: colors.primary, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.pill },
  addButtonText: { color: colors.white, ...typography.captionStrong },

  listContent: { paddingHorizontal: spacing.lg, paddingTop: spacing.xs },

  tip: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'flex-start',
    paddingHorizontal: spacing.xs,
    marginBottom: spacing.lg,
  },
  tipText: { ...typography.caption, color: colors.gray700 },
  tipLink: { ...typography.captionStrong, color: colors.primary, marginTop: 4 },

  sectionTitle: { ...typography.captionStrong, color: colors.textSecondary, marginBottom: spacing.sm, paddingLeft: spacing.xs },
  sectionTitleInline: { ...typography.captionStrong, color: colors.textSecondary },
  sectionEmpty: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginBottom: spacing.sm,
  },
  sectionEmptyText: { ...typography.body2, color: colors.textSecondary },

  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    paddingVertical: spacing.md,
    paddingRight: spacing.lg,
    marginBottom: spacing.sm,
    ...shadow.card,
  },
  cardEnded: { opacity: 0.75 },
  checkArea: { paddingHorizontal: spacing.md, alignSelf: 'stretch', justifyContent: 'center' },
  cardBody: { flex: 1, minWidth: 0 },
  course: { ...typography.caption, color: colors.textSecondary },
  title: { ...typography.bodyStrong, color: colors.textPrimary, marginTop: 1 },
  titleDone: { color: colors.textSecondary, textDecorationLine: 'line-through' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 4 },
  dueLabel: { ...typography.caption, color: colors.textSecondary },
  autoTag: { backgroundColor: colors.primaryLight, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 },
  autoTagText: { ...typography.micro, color: colors.primary, fontWeight: '700' },
  dday: { ...typography.captionStrong, color: colors.textSecondary, marginLeft: spacing.sm },
  ddayUrgent: { color: colors.dangerText },
  ddayDone: { color: '#127C59' },

  endedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.xl,
    paddingHorizontal: spacing.xs,
  },
  endedToggle: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: spacing.xs },
  endedHint: { ...typography.small, fontWeight: '400', color: colors.textSecondary, paddingHorizontal: spacing.xs, marginBottom: spacing.sm },
  deleteAllText: { ...typography.captionStrong, color: colors.dangerText },

  emptyContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xl, paddingBottom: 60 },
  emptyTitle: { ...typography.title3, color: colors.textPrimary, marginBottom: spacing.sm, textAlign: 'center' },
  emptySubtitle: { ...typography.body2, color: colors.textSecondary, textAlign: 'center', marginBottom: spacing.xxxl },
  emptyButton: { backgroundColor: colors.primary, paddingHorizontal: spacing.xxl, paddingVertical: spacing.md, borderRadius: radius.pill },
  emptyButtonText: { color: colors.white, ...typography.bodyStrong },

  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxxl,
    backgroundColor: colors.background,
  },
  deleteButton: { backgroundColor: colors.danger, borderRadius: radius.md, paddingVertical: spacing.lg, alignItems: 'center' },
  deleteButtonOff: { backgroundColor: colors.gray300 },
  deleteButtonText: { ...typography.bodyStrong, color: colors.white },

  undoBar: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    bottom: spacing.xxxl,
    backgroundColor: colors.gray900,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  undoText: { ...typography.body2, color: colors.white, flex: 1 },
  undoLink: { ...typography.bodyStrong, color: '#8DBBFF' },

  sheetCourse: { ...typography.caption, color: colors.textSecondary },
  sheetTitle: { ...typography.title3, color: colors.textPrimary, marginTop: 2 },
  sheetDue: { ...typography.body2, color: colors.textPrimary, marginTop: spacing.sm },
  sheetSource: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  sheetPrimary: { backgroundColor: colors.primary, borderRadius: radius.md, paddingVertical: spacing.md + 2, alignItems: 'center', marginTop: spacing.xl },
  sheetPrimaryText: { ...typography.bodyStrong, color: colors.white },
  sheetSecondary: { backgroundColor: colors.gray100, borderRadius: radius.md, paddingVertical: spacing.md + 2, alignItems: 'center', marginTop: spacing.sm },
  sheetSecondaryText: { ...typography.bodyStrong, color: colors.textPrimary },
  sheetRow: { flexDirection: 'row', justifyContent: 'center', gap: spacing.xxxl, marginTop: spacing.lg },
  sheetSmall: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: spacing.sm, paddingHorizontal: spacing.md },
  sheetSmallText: { ...typography.bodyStrong, color: colors.gray700 },
});
