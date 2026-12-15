const reminderDays = [0, 1, 3, 7] as const;
const dayMs = 86_400_000;

export function birthdayReminder(birthDate: string | undefined, today: string) {
  const date = birthDate?.slice(0, 10);
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const birth = new Date(date + "T00:00:00Z");
  if (Number.isNaN(+birth) || birth.toISOString().slice(0, 10) !== date || date > today) return null;

  const current = Date.parse(today + "T00:00:00Z");
  const month = birth.getUTCMonth();
  const day = birth.getUTCDate();
  function birthdayIn(year: number) {
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return Date.UTC(year, month, Math.min(day, lastDay));
  }

  const year = Number(today.slice(0, 4));
  const thisYear = birthdayIn(year);
  const next = thisYear >= current ? thisYear : birthdayIn(year + 1);
  const days = reminderDays.find((offset) => next - current === offset * dayMs);
  return days === undefined ? null : { days, date: new Date(next).toISOString().slice(0, 10) };
}