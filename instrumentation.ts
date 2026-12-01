// Local development has no scheduler and no public URL for push notifications, so when LOCAL_TICK=1 the server
// runs the background check itself every 15 seconds (timers, reminders, and reading creators' replies from Gmail).
// On Vercel this stays off: cron-job.org pings /api/tick instead.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.LOCAL_TICK !== "1") return;
  const g = globalThis as typeof globalThis & { __carrotTimer?: ReturnType<typeof setInterval>; __carrotBusy?: boolean };
  if (g.__carrotTimer) return;
  g.__carrotTimer = setInterval(async () => {
    if (g.__carrotBusy) return;
    g.__carrotBusy = true;
    try {
      const { tick } = await import("@/lib/orchestrate/engine");
      await tick();
    } catch {
      // never let the background check crash the server
    } finally {
      g.__carrotBusy = false;
    }
  }, 15_000);
}
