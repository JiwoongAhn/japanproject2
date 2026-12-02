// マイページ 설정 화면 공통 부품 (2026-11-26 iPhone 설정처럼 나눔)
//   SettingsScreen  : 뒤로가기 머리 + 스크롤 본문
//   SettingsGroup   : 흰 카드 묶음 (위에 작은 제목, 아래에 작은 설명을 붙일 수 있다)
//   SettingsRow     : 한 줄 (아이콘·제목·한 줄 설명·오른쪽 값/스위치/› )
import React from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Switch } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../constants/colors';
import { typography } from '../../constants/typography';
import { spacing, radius, shadow } from '../../constants/spacing';

export function SettingsScreen({ title, navigation, children, footer }) {
  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel="戻る"
        >
          <Ionicons name="chevron-back" size={26} color={colors.gray700} />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>{title}</Text>
        <View style={{ width: 26 }} />
      </View>
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {children}
        {footer}
        <View style={{ height: 100 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

export function SettingsGroup({ title, note, children, style }) {
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={[styles.group, style]}>
      {!!title && <Text style={styles.groupTitle}>{title}</Text>}
      <View style={styles.card}>
        {items.map((child, i) => (
          <React.Fragment key={i}>
            {i > 0 && <View style={styles.divider} />}
            {child}
          </React.Fragment>
        ))}
      </View>
      {!!note && (typeof note === 'string' ? <Text style={styles.note}>{note}</Text> : note)}
    </View>
  );
}

// accent: 동작 줄(파랑 글씨) · danger: 위험 동작(빨강 글씨)
// right: 'chevron'(기본, onPress 있을 때) | 'none' | React 노드
export function SettingsRow({
  icon, iconColor, label, hint, value, valueColor, onPress, right, switchValue, onSwitch,
  switchDisabled, danger, center, disabled, accessibilityLabel, labelLines, accent,
}) {
  const hasSwitch = typeof onSwitch === 'function';
  const content = (
    <View style={[styles.row, center && { justifyContent: 'center' }]}>
      {!!icon && (
        <View style={[styles.iconTile, { backgroundColor: iconColor || colors.gray600 }]}>
          <Ionicons name={icon} size={18} color={colors.white} />
        </View>
      )}
      <View style={[styles.rowText, center && { flex: 0 }]}>
        <Text style={[styles.label, accent && { color: colors.primary }, danger && { color: colors.danger }, center && { textAlign: 'center' }]} numberOfLines={labelLines}>{label}</Text>
        {!!hint && <Text style={styles.hint}>{hint}</Text>}
      </View>
      {value != null && <Text style={[styles.value, valueColor && { color: valueColor }]} numberOfLines={1}>{value}</Text>}
      {hasSwitch ? (
        <Switch
          value={!!switchValue}
          onValueChange={onSwitch}
          disabled={switchDisabled}
          trackColor={{ false: colors.gray300, true: colors.primary }}
          thumbColor={colors.white}
          accessibilityLabel={label}
        />
      ) : right && right !== 'chevron' && right !== 'none' ? right
        : onPress && right !== 'none' ? <Ionicons name="chevron-forward" size={18} color={colors.gray400} /> : null}
    </View>
  );
  if (!onPress || hasSwitch) return content;
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.6} disabled={disabled} accessibilityRole="button" accessibilityLabel={accessibilityLabel || label}>
      {content}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.white,
  },
  headerTitle: { ...typography.bodyStrong, color: colors.gray900, flex: 1, textAlign: 'center' },
  body: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  group: { marginTop: spacing.lg },
  groupTitle: { ...typography.captionStrong, color: colors.textSecondary, marginBottom: spacing.sm, paddingLeft: spacing.xs },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, paddingHorizontal: spacing.lg, ...shadow.card },
  divider: { height: 1, backgroundColor: colors.gray100 },
  note: { ...typography.caption, color: colors.textSecondary, paddingHorizontal: spacing.xs, marginTop: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingVertical: spacing.md, gap: spacing.md },
  iconTile: { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1 },
  label: { ...typography.body2, fontWeight: '600', color: colors.textPrimary },
  hint: { ...typography.small, fontWeight: '400', color: colors.textSecondary, marginTop: 3 },
  value: { ...typography.body2, color: colors.textSecondary, maxWidth: '55%', textAlign: 'right' },
});
