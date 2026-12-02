// 課題 목록 나누기 (2026-12-02 개편)
//   「期限超過」 빨간 표시를 없앴다 — 제출 메일이 기본으로 안 와서 실제로 낸 課題도 未提出 으로 남아
//   목록이 빨갛게 가득 찼다(운영 55건 중 40건). 앱은 냈는지 알 수 없으므로 「마감 지남 = 끝남」으로 본다.
//   upcoming : 마감 전 (가까운 순)   ended : 마감 지남 (최근 순, 화면에서는 접어 둔다)
import { isPastDue } from './assignment';

// 실제 마감 시각 — 시각이 있으면(manaba 자동 추가) 그것, 없으면 마감일 23:59:59 JST
export function deadlineMs(a) {
  if (a?.due_at) return new Date(a.due_at).getTime();
  if (!a?.due_date) return Number.MAX_SAFE_INTEGER;
  return new Date(`${a.due_date}T23:59:59+09:00`).getTime();
}

export function groupAssignments(list, now = new Date()) {
  const upcoming = [];
  const ended = [];
  (list ?? []).forEach((a) => (isPastDue(a, now) ? ended : upcoming).push(a));
  upcoming.sort((x, y) => deadlineMs(x) - deadlineMs(y));
  ended.sort((x, y) => deadlineMs(y) - deadlineMs(x));
  return { upcoming, ended };
}

// 시간표 화면 「課題」 버튼에 쓰는 요약 — 마감 전 未提出 개수와 가장 가까운 것
export function pendingSummary(list, now = new Date()) {
  const { upcoming } = groupAssignments(list, now);
  const pending = upcoming.filter((a) => a.status !== 'submitted');
  return { count: pending.length, nearest: pending[0] ?? null };
}
