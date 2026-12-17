export function formatDelay(ms) {
  if (ms == null || !Number.isFinite(Number(ms))) return "—";
  const seconds = Math.floor(Number(ms) / 1000);
  if (seconds < 1) return "<1s";
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}
