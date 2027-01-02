/** The numbers of OpenTelemetry. */
const SEVERITIES = { debug: 5, info: 9, warn: 13, error: 17 } as const;

export type Level = keyof typeof SEVERITIES;

/** What `LOG_LEVEL` says. It never hides a warning. */
export function lowestLevel(setting: string): Level {
  if (!isLevel(setting)) {
    throw new WrongLogLevel(setting);
  }

  return setting === "error" ? "warn" : setting;
}

export function reaches(level: Level, lowest: Level): boolean {
  return SEVERITIES[level] >= SEVERITIES[lowest];
}

function isLevel(setting: string): setting is Level {
  return Object.hasOwn(SEVERITIES, setting);
}

class WrongLogLevel extends RangeError {
  constructor(setting: string) {
    super(`LOG_LEVEL is debug, info, warn or error, not "${setting}".`);
  }
}
