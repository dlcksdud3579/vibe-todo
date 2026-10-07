// 한국 공휴일 표입니다.
// 설·추석은 음력, 대체공휴일은 요일에 따라 바뀌어서 자동 계산 대신 연도별로 적어 둡니다.
// 연 1회 갱신이 필요하고, 회사 휴무일도 같은 형식('YYYY-MM-DD': '이름')으로 추가하면 함께 반영됩니다.
const HOLIDAYS = {
  // 2026년
  '2026-01-01': '신정',
  '2026-02-16': '설날 연휴',
  '2026-02-17': '설날',
  '2026-02-18': '설날 연휴',
  '2026-03-01': '삼일절',
  '2026-03-02': '대체공휴일(삼일절)',
  '2026-05-05': '어린이날',
  '2026-05-24': '부처님오신날',
  '2026-05-25': '대체공휴일(부처님오신날)',
  '2026-06-03': '지방선거일',
  '2026-06-06': '현충일',
  '2026-08-15': '광복절',
  '2026-08-17': '대체공휴일(광복절)',
  '2026-09-24': '추석 연휴',
  '2026-09-25': '추석',
  '2026-09-26': '추석 연휴',
  '2026-10-03': '개천절',
  '2026-10-05': '대체공휴일(개천절)',
  '2026-10-09': '한글날',
  '2026-12-25': '성탄절',

  // 2027년 (확정 고시 전이라 대체공휴일은 규칙에 따른 예상치입니다)
  '2027-01-01': '신정',
  '2027-02-06': '설날 연휴',
  '2027-02-07': '설날',
  '2027-02-08': '설날 연휴',
  '2027-02-09': '대체공휴일(설날)',
  '2027-03-01': '삼일절',
  '2027-05-05': '어린이날',
  '2027-05-13': '부처님오신날',
  '2027-06-06': '현충일',
  '2027-08-15': '광복절',
  '2027-08-16': '대체공휴일(광복절)',
  '2027-09-14': '추석 연휴',
  '2027-09-15': '추석',
  '2027-09-16': '추석 연휴',
  '2027-10-03': '개천절',
  '2027-10-04': '대체공휴일(개천절)',
  '2027-10-09': '한글날',
  '2027-10-11': '대체공휴일(한글날)',
  '2027-12-25': '성탄절',
  '2027-12-27': '대체공휴일(성탄절)'
};

// 연휴 이름을 뽑을 때 쓰는 기준 이름입니다. ('추석 연휴', '대체공휴일(추석)' -> '추석')
function holidayBaseName(name) {
  return String(name || '')
    .replace(/^대체공휴일\((.+)\)$/, '$1')
    .replace(/\s*연휴$/, '')
    .trim();
}

function holidayName(key) {
  return HOLIDAYS[key] || '';
}

function isHoliday(key) {
  return Boolean(HOLIDAYS[key]);
}

function isWeekendKey(key) {
  const day = new Date(`${key}T00:00:00`).getDay();
  return day === 0 || day === 6;
}

// 쉬는 날(공휴일 또는 주말)인지 봅니다.
function isDayOff(key) {
  return isHoliday(key) || isWeekendKey(key);
}

function shiftKey(key, days) {
  const date = new Date(`${key}T00:00:00`);
  date.setDate(date.getDate() + days);
  return dateKey(date);
}

// 해당 날짜가 속한 연휴 구간을 찾습니다.
// 쉬는 날이 연달아 이어지는 구간을 양쪽으로 넓히고, 공휴일이 하나도 없으면(= 단순 주말) null입니다.
function holidayRange(key) {
  if (!isDayOff(key)) return null;

  let start = key;
  while (isDayOff(shiftKey(start, -1))) start = shiftKey(start, -1);
  let end = key;
  while (isDayOff(shiftKey(end, 1))) end = shiftKey(end, 1);

  const keys = [];
  for (let cursor = start; ; cursor = shiftKey(cursor, 1)) {
    keys.push(cursor);
    if (cursor === end) break;
  }

  const names = keys.map(holidayName).filter(Boolean);
  if (!names.length) return null;

  // 구간 안에서 가장 많이 나온 기준 이름을 연휴 이름으로 씁니다. (예: 추석 연휴)
  const counts = new Map();
  names.forEach((name) => {
    const base = holidayBaseName(name);
    counts.set(base, (counts.get(base) || 0) + 1);
  });
  const name = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];

  return { name, start, end, days: keys.length, keys };
}

// 요일 칸이나 경고 문구에 쓸 한 줄 설명을 만듭니다.
// 연휴(3일 이상)면 '추석 연휴 (9.24~9.27)', 하루짜리면 공휴일 이름입니다.
function holidayLabel(key) {
  const name = holidayName(key);
  const range = holidayRange(key);
  if (!name && !range) return '';
  if (range && range.days >= 3) {
    const span = `${range.start.slice(5).replace('-', '.')}~${range.end.slice(5).replace('-', '.')}`;
    return `${range.name} 연휴 (${span})`;
  }
  return name || `${range.name} 연휴`;
}
