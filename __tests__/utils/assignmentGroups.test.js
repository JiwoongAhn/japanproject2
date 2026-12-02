import { groupAssignments, pendingSummary, deadlineMs } from '../../src/utils/assignmentGroups';

const NOW = new Date('2026-12-02T12:00:00+09:00');
const A = (id, extra) => ({ id, status: 'pending', ...extra });

describe('課題 목록 나누기', () => {
  it('AG-01 마감이 지난 것은 ended, 남은 것은 upcoming (상태와 무관)', () => {
    const list = [
      A('past', { due_date: '2026-11-30' }),
      A('pastSubmitted', { due_date: '2026-11-01', status: 'submitted' }),
      A('today', { due_date: '2026-12-02' }),            // 오늘 23:59 까지 → 아직 upcoming
      A('timePast', { due_date: '2026-12-02', due_at: '2026-12-02T10:00:00+09:00' }), // 오늘 10시 마감 → 지남
      A('future', { due_date: '2026-12-05' }),
    ];
    const { upcoming, ended } = groupAssignments(list, NOW);
    expect(upcoming.map((a) => a.id)).toEqual(['today', 'future']);
    expect(ended.map((a) => a.id)).toEqual(['timePast', 'past', 'pastSubmitted']); // 최근 순
  });

  it('AG-02 upcoming 은 실제 마감 시각 순 (시각 있는 것이 같은 날 23:59 보다 먼저)', () => {
    const list = [
      A('late', { due_date: '2026-12-03' }),
      A('early', { due_date: '2026-12-03', due_at: '2026-12-03T09:00:00+09:00' }),
    ];
    expect(groupAssignments(list, NOW).upcoming.map((a) => a.id)).toEqual(['early', 'late']);
  });

  it('AG-03 요약은 마감 전 未提出만 센다', () => {
    const list = [
      A('a', { due_date: '2026-12-04' }),
      A('b', { due_date: '2026-12-03', status: 'submitted' }),
      A('c', { due_date: '2026-11-20' }),
      A('d', { due_date: '2026-12-10' }),
    ];
    const s = pendingSummary(list, NOW);
    expect(s.count).toBe(2);
    expect(s.nearest.id).toBe('a');
    expect(pendingSummary([], NOW)).toEqual({ count: 0, nearest: null });
  });

  it('AG-04 마감일이 없으면 맨 뒤', () => {
    expect(deadlineMs({})).toBe(Number.MAX_SAFE_INTEGER);
  });
});
