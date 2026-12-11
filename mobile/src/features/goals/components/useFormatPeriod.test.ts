import { formatPeriod } from './useFormatPeriod';

const open = (m: string) => `${m}+`;

describe('periods by month', () => {
  test('two months this year: no year', () => {
    expect(formatPeriod({ likely: '2026-08-05', late: '2026-09-21' }, 'ja', 2026, open)).toBe(
      '8月〜9月',
    );
    expect(formatPeriod({ likely: '2026-08-05', late: '2026-09-21' }, 'en', 2026, open)).toBe(
      'Aug–Sep',
    );
  });
  test('another year: the year once', () => {
    expect(formatPeriod({ likely: '2027-08-05', late: '2027-10-08' }, 'ja', 2026, open)).toBe(
      '2027年8月〜10月',
    );
    expect(formatPeriod({ likely: '2027-08-05', late: '2027-10-08' }, 'en', 2026, open)).toBe(
      'Aug–Oct 2027',
    );
  });
  test('across a new year: each month with its year when not this year', () => {
    expect(formatPeriod({ likely: '2026-12-20', late: '2027-02-03' }, 'ja', 2026, open)).toBe(
      '12月〜2027年2月',
    );
    expect(formatPeriod({ likely: '2026-12-20', late: '2027-02-03' }, 'en', 2026, open)).toBe(
      'Dec–Feb 2027',
    );
  });
  test('one month, and an open end', () => {
    expect(formatPeriod({ likely: '2027-04-03', late: '2027-04-29' }, 'ja', 2026, open)).toBe(
      '2027年4月',
    );
    expect(formatPeriod({ likely: '2027-04-03', late: null }, 'ja', 2026, open)).toBe('2027年4月+');
  });
  test('the first and last day of a month stay in their months (no time-zone shift)', () => {
    expect(formatPeriod({ likely: '2026-08-01', late: '2026-08-31' }, 'ja', 2026, open)).toBe(
      '8月',
    );
  });
});
