'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { createContext, runInContext } = require('node:vm');

// Use the host Date constructor so the resolvers accept local Date test inputs.
const window = {};
const context = createContext({ window, Date });
for (const file of ['calendar.js', 'calendar-1962.js']) {
  const filename = join(__dirname, '..', file);
  runInContext(readFileSync(filename, 'utf8'), context, { filename });
}
const calendars = {
  modern: window.RESOLVE_DAY_MODERN,
  '1962': window.RESOLVE_DAY_1962,
};

let checks = 0;
function checkDay(calendar, date, expected, input = date) {
  const day = calendars[calendar](input);
  for (const [field, value] of Object.entries({ date, ...expected })) {
    assert.equal(day[field], value, `${calendar} ${date}: ${field}`);
    checks++;
  }
}

// Dates checked against the USCCB calendars and GCatholic's 1962 Missal calendars.
// Modern: https://www.usccb.org/resources/liturgical-calendar-dioceses-united-states-america
// 1962: https://gcatholic.org/calendar/2024/Extraordinary-en
//       https://gcatholic.org/calendar/2025/Extraordinary-en
//       https://gcatholic.org/calendar/2026/Extraordinary-en
// The modern calendar keeps Epiphany and Ascension on Sunday, as most US dioceses do.
const sharedDays = [
  // Chant key, season, color, Sunday, dates in 2024, 2025, and 2026
  ['misereris',      'lent',   'violet', false, ['2024-02-14', '2025-03-05', '2026-02-18']], // Ash Wednesday
  ['laetare',        'lent',   'rose',   true,  ['2024-03-10', '2025-03-30', '2026-03-15']],
  ['resurrexi',      'easter', 'white',  true,  ['2024-03-31', '2025-04-20', '2026-04-05']], // Easter
  ['spiritus-domini', 'easter', 'red',   true,  ['2024-05-19', '2025-06-08', '2026-05-24']], // Pentecost
  ['ad-te-levavi',   'advent', 'violet', true,  ['2024-12-01', '2025-11-30', '2026-11-29']], // Advent I
  ['gaudete',        'advent', 'rose',   true,  ['2024-12-15', '2025-12-14', '2026-12-13']],
];
for (const [dayKey, season, color, isSunday, dates] of sharedDays) {
  for (const date of dates) {
    for (const calendar of Object.keys(calendars)) {
      checkDay(calendar, date, { dayKey, season, color, isSunday });
    }
  }
}

// A, B, and C select different propers in the modern calendar.
for (const [date, cycle] of [['2024-03-10', 'B'], ['2025-03-30', 'C'], ['2026-03-15', 'A']]) {
  checkDay('modern', date, { cycle });
  checkDay('1962', date, { cycle: undefined });
}

// Compare the two results on the same civil date. The Sunday observance of
// Corpus Christi in the modern resolver follows the USCCB dates above.
const differentDays = [
  // Date, modern chant key, 1962 chant key
  ['2026-01-04', 'ecce-advenit', 'holy-name'],
  ['2026-01-06', null,         'ecce-advenit'], // 1962 Epiphany
  ['2024-05-09', null,         'viri-galilaei'], // 1962 Ascension
  ['2025-05-29', null,         'viri-galilaei'],
  ['2026-05-14', 'common-apostles', 'viri-galilaei'], // St. Matthias in the modern calendar
  ['2026-05-17', 'viri-galilaei', 'sunday-after-ascension'],
  ['2026-02-01', 'ot-4',       'septuagesima'],
  ['2026-02-08', 'ot-5',       'sexagesima'],
  ['2026-02-15', 'ot-6',       'quinquagesima'],
  ['2026-03-22', 'lent-5',     'passion'],
  ['2026-06-04', null,         'cibavit'], // 1962 Corpus Christi
  ['2026-06-07', 'cibavit',    'pent-2'],  // Modern Corpus Christi
  ['2026-10-25', 'ot-30',      'christ-king'],
  ['2026-11-22', 'christ-king', 'pent-23'], // Last Sunday after Pentecost in 1962
];
for (const [date, modernKey, missalKey] of differentDays) {
  checkDay('modern', date, { dayKey: modernKey });
  checkDay('1962', date, { dayKey: missalKey });
}

// Baptism of the Lord: the Sunday after Epiphany, or Monday when Epiphany is Jan 7 or 8.
for (const [date, dayKey] of [['2024-01-07', 'ecce-advenit'], ['2024-01-08', 'baptism-lord'],
  ['2025-01-05', 'ecce-advenit'], ['2025-01-12', 'baptism-lord'], ['2026-01-11', 'baptism-lord'],
  ['2024-05-12', 'viri-galilaei'], ['2025-06-01', 'viri-galilaei']]) {
  checkDay('modern', date, { dayKey, color: 'white' });
}

// Mary, Mother of the Church, on Pentecost Monday, has a full set of chants.
for (const date of ['2024-05-20', '2026-05-25', '2027-05-17']) {
  checkDay('modern', date, { dayKey: 'mary-mother-of-the-church', color: 'white' });
}
for (const name of ['introits', 'propers']) {
  const filename = join(__dirname, '..', 'data', name + '.js');
  runInContext(readFileSync(filename, 'utf8'), context, { filename });
}
assert.equal(window.INTROITS['mary-mother-of-the-church'].title, 'Salve sancta Parens');
assert.deepEqual(Object.keys(window.PROPERS['mary-mother-of-the-church']), ['gradual', 'alleluia', 'offertory', 'communion']);
checks += 2;

// Check Palm Sunday and the days of the Triduum without Mass before the Vigil.
// Good Friday and Holy Saturday lack day and Sunday keys to avoid borrowing chants.
for (const calendar of Object.keys(calendars)) {
  for (const date of ['2024-03-24', '2025-04-13', '2026-03-29']) {
    checkDay(calendar, date, { dayKey: 'palm', season: 'lent', isSunday: true });
  }
  for (const date of ['2026-04-03', '2026-04-04']) {
    checkDay(calendar, date, { dayKey: null, sundayKey: null, seasonKey: 'season-triduum-aliturgical' });
  }
}

for (const calendar of Object.keys(calendars)) {
  checkDay(calendar, '2026-04-05', { dayKey: 'resurrexi' }, new Date(2026, 3, 5, 0, 15));
  checkDay(calendar, '2025-11-30', { dayKey: 'ad-te-levavi' }, new Date(2025, 10, 30, 23, 45));
}

console.log(`${checks} calendar model checks passed.`);
