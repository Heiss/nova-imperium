export const UNION_FUEL_HELP =
  'Beim Speichern wird der Treibstoff am Startort sofort abgebucht. Läuft die Planung ab oder wird der Verband vor der Ausführung aufgelöst, bekommst du ihn zurück. Das gilt auch, wenn du deinen Beitrag vor dem Start zurückziehst. Mit Beginn der Ausführung ist er verbraucht.';

export const UNION_RESERVATION_HELP =
  'Zugesagte Schiffe werden sofort reserviert. Sie sind für andere Aktionen gesperrt und verteidigen ihren Startort nicht.';

export const unionPlanningAnchor = (id: string): string =>
  'union-planning-' + id;

export function focusUnionPlanning(id: string): void {
  requestAnimationFrame(() => {
    const panel = document.getElementById(unionPlanningAnchor(id));
    panel?.focus({ preventScroll: true });
    panel?.scrollIntoView?.({ block: 'start' });
  });
}

/** The datetime-local control displays the local time of the browser. */
export function localArrival(time: number): string {
  const date = new Date(time);
  return new Date(time - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}
