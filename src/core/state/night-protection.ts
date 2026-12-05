// The key of the night protection in the state (#519).

export type StateShape = {
  /** The time zone of the server (`TZ`, UTC without it): the zone of the hours of the night protection. */
  timeZone: string;
};
