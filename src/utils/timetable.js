// 시간표 관련 순수 함수
// 테스트 대상: timetable.test.js

// 국사관대학 교시 시간 — 다른 학교에 periodRanges가 없을 경우 기본값으로 사용
export const PERIOD_RANGES = {
  1: { start: 9 * 60,       end: 10 * 60 + 30  }, // 9:00 ~ 10:30
  2: { start: 10 * 60 + 45, end: 12 * 60 + 15  }, // 10:45 ~ 12:15
  3: { start: 12 * 60 + 55, end: 14 * 60 + 25  }, // 12:55 ~ 14:25
  4: { start: 14 * 60 + 40, end: 16 * 60 + 10  }, // 14:40 ~ 16:10
  5: { start: 16 * 60 + 25, end: 17 * 60 + 55  }, // 16:25 ~ 17:55
  6: { start: 18 * 60 + 10, end: 19 * 60 + 40  }, // 18:10 ~ 19:40
  7: { start: 19 * 60 + 55, end: 21 * 60 + 25  }, // 19:55 ~ 21:25
  8: { start: 21 * 60 + 40, end: 23 * 60 + 10  }, // 21:40 ~ 23:10
};

// 학교별 교시 시간 반환 (universities.js의 periodRanges 필드 사용, 없으면 국사관 기본값)
export function getPeriodRanges(university) {
  return university?.periodRanges ?? PERIOD_RANGES;
}

// 교시 번호 → 시작 시간 문자열 반환 (예: 1 → '9:00')
export function getPeriodStartTimeStr(period, university) {
  const range = getPeriodRanges(university)[period];
  if (!range) return '';
  const h = Math.floor(range.start / 60);
  const m = range.start % 60;
  return `${h}:${String(m).padStart(2, '0')}`;
}

// 수업 목록에서 공강(빈 교시) 목록 계산
// courses: [{ day_of_week: 0~4, period: 1~8 }, ...]
// 반환값: [{ day: 0~4, period: 1~8 }, ...]
export function calculateFreePeriods(courses) {
  const occupied = new Set(courses.map(c => `${c.day_of_week}-${c.period}`));
  const free = [];
  for (let day = 0; day <= 4; day++) {
    for (let period = 1; period <= 6; period++) {
      if (!occupied.has(`${day}-${period}`)) {
        free.push({ day, period });
      }
    }
  }
  return free;
}

// 현재 시각(분)을 기준으로 수업 상태 반환
// period: 교시 번호 (1~8)
// nowMin: 자정 기준 현재 분수 (예: 9시30분 = 570)
// todayCoursesSorted: 오늘 수업 목록 (period 오름차순 정렬)
// university: 학교 객체 (없으면 국사관 기본값)
// 반환값: '進行中' | '次の授業' | '終了' | '未開始'
export function getCourseStatus(period, nowMin, todayCoursesSorted, university) {
  const ranges = getPeriodRanges(university);
  const range = ranges[period];
  if (!range) return '未開始';

  if (nowMin >= range.start && nowMin < range.end) return '進行中';
  if (nowMin >= range.end) return '終了';

  // 아직 시작 전 — 오늘 수업 중 다음 교시인지 판단
  const sortedPeriods = todayCoursesSorted.map(c => c.period);
  const futureIdx = sortedPeriods.filter(p => ranges[p]?.start > nowMin);
  if (futureIdx.length > 0 && futureIdx[0] === period) return '次の授業';
  return '未開始';
}

// 현재 날짜 기준 학기 판별 — 카에데 시간표는 春期(spring)/秋期(fall) 2개 행으로 나뉜다.
// 4~8월 = 春期, 9~3월 = 秋期 (일본 대학은 9월부터 秋学期 준비가 시작되므로 9월을 秋로 본다.
// 시간표 화면·미리보기에 수동 전환이 있어 경계가 어긋나도 사용자가 바로잡을 수 있다)
export function getCurrentTerm(date = new Date()) {
  const m = date.getMonth() + 1; // 1~12
  return (m >= 4 && m <= 8) ? 'spring' : 'fall';
}

// 주간 표에 몇 교시까지 그릴지 — 마지막 수업까지, 최소 4교시 (순수 함수)
export function lastPeriodOf(courses) {
  return Math.max(4, ...courses.map((c) => Number(c.period)).filter(Number.isFinite));
}

// 홈 화면에 보여줄 "오늘 수업"을 고른다 (순수 함수)
//
// 배경(실기 버그 ②: "시간표를 넣었는데 홈탭에 안 나온다"):
//   홈은 getCurrentTerm()으로 학기를 강제 고정해 조회했다. 반면 時間割 탭은 사용자가
//   고른 학기를 보여준다. 그래서 학기 경계(9월 등)에 등록해 둔 시간표가 時間割 탭에는
//   보이는데 홈에서만 사라지는 현상이 생겼다.
//
//   해결: 현재 학기를 우선 쓰되, 현재 학기 수업이 하나도 없고 다른 학기 수업만 있으면
//   그쪽을 보여주고 "어느 학기를 보여주는 중인지" 알려준다. 데이터가 있는데 홈이
//   비어 보이는 상황 자체를 없앤다.
//
// 반환: { courses, fallbackTerm }
//   fallbackTerm이 null이 아니면 "현재 학기가 아닌 학기를 보여주는 중"이라는 뜻
export function pickTodayCourses(allTodayCourses, currentTerm) {
  const list = Array.isArray(allTodayCourses) ? allTodayCourses : [];
  const current = list.filter(c => c.term === currentTerm);
  if (current.length > 0) return { courses: current, fallbackTerm: null };

  const others = list.filter(c => c.term && c.term !== currentTerm);
  if (others.length === 0) return { courses: [], fallbackTerm: null };

  // 다른 학기가 여러 개일 일은 없지만, 있다면 가장 수업이 많은 쪽을 택한다
  const byTerm = others.reduce((acc, c) => {
    (acc[c.term] = acc[c.term] || []).push(c);
    return acc;
  }, {});
  const [term, courses] = Object.entries(byTerm).sort((a, b) => b[1].length - a[1].length)[0];
  return { courses, fallbackTerm: term };
}

// 학기 코드 → 화면 표시용 일본어 라벨
export const TERM_LABELS = { spring: '春学期', fall: '秋学期' };
export function termLabel(term) {
  return TERM_LABELS[term] ?? '';
}

// 시간표 헤더용 "2026年 秋学期" 형식. 연도는 학기가 속한 학년도가 아니라 오늘 기준(단순 표기)
export function semesterLabel(term, date = new Date()) {
  return `${date.getFullYear()}年 ${termLabel(term)}`;
}

// 카에데 시간표 셀 id 해석
// 형식: "Cell{열}_{교시}_{Spring|Autumn}" (예: "Cell1_1_Spring" = 月曜1限 春期)
//   열  1~6 → 月火水木金土 → day_of_week 0~5
//   교시 1~7
//   학기 Spring=spring / Autumn=fall
// 형식이 안 맞으면 null 반환
export function parseKaedeCellId(id) {
  const m = /^Cell(\d+)_(\d+)_(Spring|Autumn)$/.exec(id || '');
  if (!m) return null;
  return {
    day: parseInt(m[1], 10) - 1,     // 1열(月)=0
    period: parseInt(m[2], 10),
    term: m[3] === 'Spring' ? 'spring' : 'fall',
  };
}

// 카에데 MY時間割에서 injectedJS로 긁어온 셀 배열 → 미리보기/저장용 항목으로 변환
// cells   : [{ id: 'Cell1_1_Spring', name, professor }, ...] (빈 칸은 injectedJS에서 이미 제외)
// options.term : 'spring'|'fall' 지정 시 해당 학기만 추출 (없으면 전체)
// 반환값 { parsed, unparsed } — BulkAddPreviewScreen / buildCourseRows가 그대로 사용하는 형식
export function parseKaedeTimetable(cells, options = {}) {
  const parsed = [];
  const unparsed = [];

  for (const cell of (cells || [])) {
    const pos = parseKaedeCellId(cell?.id);
    const name = typeof cell?.name === 'string' ? cell.name.trim() : '';

    if (!pos || !name) {
      // id 형식 불명 또는 과목명 없음
      if (name) unparsed.push({ rawText: name, reason: 'セル位置不明' });
      continue;
    }
    if (options.term && pos.term !== options.term) continue; // 다른 학기는 건너뜀

    parsed.push({
      name,
      day: pos.day,
      period: pos.period,
      term: pos.term,
      professor: (cell.professor && String(cell.professor).trim()) || null,
      confidence: 'high', // DOM 위치 기반이라 신뢰도 높음
    });
  }

  return { parsed, unparsed };
}

// 시간표 일괄 추가용 변환 함수
// 파서/미리보기가 만든 항목(items)을 courses 테이블 insert 행(rows)으로 변환한다.
//
// items     : [{ name, day, period, professor, ... }, ...] (파서 결과 형식)
// userId    : 로그인 사용자 id (각 행의 user_id에 채움)
// existing  : 이미 등록된 수업 [{ day_of_week, period }, ...] (중복 칸 검사용)
//
// 반환값 { rows, skipped }
//   rows    : supabase.from('courses').insert()에 그대로 넣을 수 있는 배열
//   skipped : 저장하지 못한 항목 [{ item, reason }] (reason: 'invalid' | 'occupied')
//
// 저장 규칙 (2026-05-24 확정):
//   - day_of_week 는 0~4(월~금), period 는 1~8 만 허용 → 미상·토요일(5)은 'invalid'
//   - 같은 요일+교시 칸이 이미 차 있으면 'occupied' 로 건너뜀(skip)
//   - 입력 안에서 같은 칸이 중복되면 첫 항목만 남기고 나머지도 'occupied'
//   - 学期(term): options.term('spring'|'fall', 기본 spring)으로 전부 통일 저장.
//     '通年'(year)처럼 다른 값이 파서에서 와도 선택한 학기로 넣는다 (사용자가 미리보기에서 고른 학기가 우선)
//   - 점유 검사는 같은 학기(term)의 기존 수업만 대상 — 봄·가을은 같은 칸을 따로 쓸 수 있다
//   - 학점·캠퍼스는 현재 스키마에 컬럼이 없어 저장하지 않음
export function buildCourseRows(items, userId, existing = [], options = {}) {
  const rows = [];
  const skipped = [];
  const term = options.term === 'fall' ? 'fall' : 'spring';

  // 이미 점유된 칸 집합 ("요일-교시" 문자열). 이번에 추가되는 칸도 누적해 입력 내 중복까지 막는다.
  // term 이 없는 옛 row(마이그레이션 전)는 안전하게 점유로 취급
  const occupied = new Set(
    (existing || [])
      .filter(c => !c.term || c.term === term)
      .map(c => `${c.day_of_week}-${c.period}`)
  );

  for (const item of (items || [])) {
    const name = typeof item?.name === 'string' ? item.name.trim() : '';
    const dayOk = Number.isInteger(item?.day) && item.day >= 0 && item.day <= 4;
    const periodOk = Number.isInteger(item?.period) && item.period >= 1 && item.period <= 8;

    // 이름 없음 / 요일·교시 미상 / 토요일 → 저장 불가
    if (!name || !dayOk || !periodOk) {
      skipped.push({ item, reason: 'invalid' });
      continue;
    }

    // 이미 차 있는 칸(기존 + 이번 추가분) → 건너뛰기
    const key = `${item.day}-${item.period}`;
    if (occupied.has(key)) {
      skipped.push({ item, reason: 'occupied' });
      continue;
    }
    occupied.add(key);

    // 사용자가 미리보기에서 고른 색(colorIndex)이 있으면 저장. 없으면 NULL → id 기반 자동색
    const colorIndex = Number.isInteger(item?.colorIndex) ? item.colorIndex : null;

    const row = {
      user_id: userId,
      name,
      day_of_week: item.day,
      period: item.period,
      professor_name: item.professor ? String(item.professor).trim() : null,
      color_index: colorIndex,
      term,
    };
    // 시라바스에서 채운 교실이 있을 때만 room 필드 포함(없으면 DB에 NULL)
    if (item.room && String(item.room).trim()) {
      row.room = String(item.room).trim();
    }
    rows.push(row);
  }

  return { rows, skipped };
}

// 친구와 겹치는 공강 칸을 계산한다 (순수 함수)
//
// 배경(실기 점검 ③: 시간표 비교 기능):
//   예전 코드는 친구의 수업 목록이 비어 있으면 "친구는 전 시간대가 공강"으로 계산해,
//   아직 시간표를 등록하지 않은 친구와 비교했을 때 모든 칸이 '공통 공강'으로 표시됐다.
//   사용자는 비교가 제대로 된 줄 알고 잘못된 약속을 잡게 된다.
//   → 친구 시간표가 0건이면 결과를 내지 않고 그 사실을 알리도록 분리했다.
//
// mySelectedKeys: 내가 고른 칸의 'day-period' 문자열 집합(Set 또는 배열)
// friendCourses:  친구 수업 [{ day_of_week, period }]
// periods:        학교별 교시 번호 배열 (예: [1,2,3,4,5,6])
// 반환: { friendHasTimetable, commonKeys }
export function computeCommonFreeCells(mySelectedKeys, friendCourses, periods) {
  const mine = new Set(mySelectedKeys ?? []);
  const courses = Array.isArray(friendCourses) ? friendCourses : [];

  // 시간표를 한 건도 등록하지 않은 친구는 비교 대상이 될 수 없다
  if (courses.length === 0) {
    return { friendHasTimetable: false, commonKeys: new Set() };
  }

  const friendClassSet = new Set(courses.map(c => `${c.day_of_week}-${c.period}`));
  const commonKeys = new Set();
  for (let day = 0; day <= 4; day += 1) {
    for (const period of (periods ?? [])) {
      const key = `${day}-${period}`;
      // 나도 비어 있고(내가 고른 칸) 친구도 수업이 없는 칸 = 공통 공강
      if (mine.has(key) && !friendClassSet.has(key)) commonKeys.add(key);
    }
  }
  return { friendHasTimetable: true, commonKeys };
}

// 一括取り込み 때 먼저 보여 줄 학기 (2026-12-11 경량화: 학기 고르는 창 없애기).
// 지금 학기에 수업이 있으면 지금 학기, 없으면 수업이 있는 다른 학기.
// other = 미리보기 위 탭으로 바꿀 수 있는 학기 (그 학기 수업이 0건이면 null)
export function pickImportTerm({ springCount = 0, fallCount = 0, current = getCurrentTerm() } = {}) {
  const count = { spring: springCount, fall: fallCount };
  const otherOf = (t) => (t === 'spring' ? 'fall' : 'spring');
  const term = count[current] > 0 ? current : otherOf(current);
  const other = otherOf(term);
  return { term, other: count[other] > 0 ? other : null };
}
