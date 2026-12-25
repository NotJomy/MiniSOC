// One way to write times everywhere: the visitor's time zone, 24 hours, English month names.
export type TimeValue = string | number;

export const formatTime = (value: TimeValue) => new Date(value).toLocaleTimeString("en-GB");

export const formatDay = (value: TimeValue) =>
  new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export function formatDuration(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000));
  if (seconds < 120) return seconds === 1 ? "1 second" : `${seconds} seconds`;
  const minutes = Math.round(seconds / 60);
  return minutes < 120 ? `${minutes} minutes` : `${Math.round(minutes / 60)} hours`;
}

/** "1 alert", "2 alerts". */
export const plural = (count: number, noun: string) =>
  `${count.toLocaleString("en")} ${noun}${count === 1 ? "" : "s"}`;
