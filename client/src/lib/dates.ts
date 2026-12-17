// Every displayed date goes through here: day first, numeric month ("Sat 24/10"). The year is shown
// only when it isn't the current one, unless the caller asks for it.

type DateInput = Date | string | number

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

function toDate(d: DateInput): Date {
  return d instanceof Date ? d : new Date(d)
}

export function weekdayName(d: DateInput, long = false): string {
  const name = WEEKDAYS[toDate(d).getDay()]
  return long ? name : name.slice(0, 3)
}

/** "November"; `long = false` gives "Nov". */
export function monthName(d: DateInput, long = true): string {
  const name = MONTHS[toDate(d).getMonth()]
  return long ? name : name.slice(0, 3)
}

/** "24/10", or "24/10/2027" outside the current year. */
export function shortDate(d: DateInput, withYear?: boolean): string {
  const x = toDate(d)
  const year = withYear ?? x.getFullYear() !== new Date().getFullYear()
  return `${x.getDate()}/${x.getMonth() + 1}${year ? `/${x.getFullYear()}` : ''}`
}

/** "Sat 24/10"; `long` gives "Saturday 24/10". */
export function weekdayDate(d: DateInput, long = false, withYear?: boolean): string {
  return `${weekdayName(d, long)} ${shortDate(d, withYear)}`
}

/** A local "yyyy-MM-dd" key for a day, the shape the server uses for date-only fields. */
export function dayKey(d: DateInput): string {
  const x = toDate(d)
  const z = (n: number) => String(n).padStart(2, '0')
  return `${x.getFullYear()}-${z(x.getMonth() + 1)}-${z(x.getDate())}`
}

/** Local midnight of a "yyyy-MM-dd" key (`new Date(key)` would read it as UTC). */
export function parseDayKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}
