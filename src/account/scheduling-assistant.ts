import { addDays, asStop, visitDays, weekday, type Visit } from './calendar';
import type { Client } from './clients';
import { blockProblems, type TimeBlock } from './schedule';
import { planDay, plannedProblems, toMinutes, toTime } from './route';

export type ScheduleOption = {
  date: string;
  time: string;
  visits: number;
  addedDriving: number;
  known: boolean;
  savedDriving: number | null;
  editId: number | null;
  editOn: string | null;
};
/** A bounded comparison of recurring patterns, with no database or network writes. */
export function suggestClientSchedule(
  client: Client,
  visits: Visit[],
  blocks: TimeBlock[],
  from: string,
  to: string,
  home: string,
) {
  if (
    (client.flexibility === 'fixed' || client.flexibility === 'day') &&
    client.preferred_day === null
  )
    return {
      options: [] as ScheduleOption[],
      reason:
        'Set this client’s preferred day in their profile before comparing fixed-day options.',
    };
  const own = visits.filter(
    (visit) =>
      visit.client_id === client.id &&
      !visit.apple &&
      visit.on >= from &&
      visit.on <= to,
  );
  const series = new Set(own.map((visit) => visit.id));
  // A single proposal cannot safely represent several independent recurring series.
  if (series.size > 1)
    return {
      options: [] as ScheduleOption[],
      reason:
        'This client has more than one booking series. Review those visits separately.',
    };
  const first = own[0];
  const repeat = first?.repeats ?? client.frequency;
  const others = visits.filter(
    (visit) => !first || visit.id !== first.id || visit.apple,
  );
  const byDay = Map.groupBy(others, (visit) => visit.on);
  const starts = (day: string) => (byDay.get(day) ?? []).map(asStop);
  const dates = (date: string) =>
    visitDays(
      {
        starts_on: date,
        repeats: repeat,
        repeats_until: first?.repeats_until ?? null,
      },
      from,
      to,
    );
  const evaluate = (date: string, time: string) => {
    const days = dates(date);
    if (!days.length || (first && days.length !== own.length)) return null;
    let added = 0;
    let known = true;
    for (const day of days) {
      const before = planDay(starts(day), home);
      const candidate = {
        client: first?.client ?? client.name,
        address: first?.address ?? client.address,
        start: toMinutes(time),
        minutes: first?.minutes ?? client.minutes,
        planned: true,
      };
      if (candidate.start < 480 || candidate.start + candidate.minutes > 1080)
        return null;
      const after = planDay([...starts(day), candidate], home);
      if (
        plannedProblems(after).some(
          ({ problem }) => problem === 'overlap' || problem === 'tight',
        ) ||
        blockProblems(after, blocks, day).length
      )
        return null;
      added += after.driving - before.driving;
      known &&= !before.unknown && !after.unknown;
    }
    return { days, added, known };
  };
  const baseline = first ? evaluate(first.on, first.start_time) : null;
  const preferredDay =
    client.preferred_day ?? (first ? weekday(first.on) : null);
  const preferredTime = client.preferred_time || first?.start_time || '09:00';
  const firstDay = first ? addDays(first.on, -3) : from;
  const options: ScheduleOption[] = [];
  for (let offset = 0; offset < 7; offset++) {
    const date = addDays(firstDay, offset);
    if (date < from || date > to) continue;
    if (
      (client.flexibility === 'fixed' || client.flexibility === 'day') &&
      preferredDay !== null &&
      weekday(date) !== preferredDay
    )
      continue;
    const times =
      client.flexibility === 'fixed' || client.flexibility === 'time'
        ? [preferredTime]
        : [
            ...new Set([
              preferredTime,
              ...[480, 540, 600, 660, 720, 780, 840, 900].map(toTime),
            ]),
          ];
    for (const time of times) {
      if (first && date === first.on && time === first.start_time) continue;
      const value = evaluate(date, time);
      if (!value) continue;
      const saved =
        baseline?.known && value.known ? baseline.added - value.added : null;
      if (first && saved !== null && saved < 10) continue;
      options.push({
        date,
        time,
        visits: value.days.length,
        addedDriving: value.added,
        known: value.known,
        savedDriving: saved,
        editId: first?.id ?? null,
        editOn: first?.on ?? null,
      });
    }
  }
  options.sort(
    (a, b) =>
      Number(b.known) - Number(a.known) ||
      a.addedDriving - b.addedDriving ||
      a.date.localeCompare(b.date) ||
      a.time.localeCompare(b.time),
  );
  // Keep useful distinct days instead of filling the list with nearby times.
  const distinct = options
    .filter(
      (option, index) =>
        options.findIndex((other) => other.date === option.date) === index,
    )
    .slice(0, 3);
  return {
    options: distinct,
    reason: distinct.length
      ? ''
      : first
        ? 'No alternative checked here saves at least 10 estimated driving minutes while fitting the same number of visits.'
        : 'No checked pattern fits your current calendar and this client’s preferences.',
  };
}
