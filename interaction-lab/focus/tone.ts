import { inQuietPeriod } from "../../shared/focus-values.ts";
import type { Preferences } from "../../shared/focus.ts";

// A short optional confirmation, played on this device only. A saved time entry
// always succeeds independently of the browser's audio policy.
export async function sampleTone(alerts: Preferences["alerts"], preview = false): Promise<boolean> {
  if (alerts.sound === "off" || (!preview && inQuietPeriod(alerts))) return false;
  let engine: AudioContext | undefined;
  try {
    engine = new AudioContext();
    if (engine.state === "suspended") {
      const started = await Promise.race([
        engine.resume().then(() => true),
        new Promise<boolean>((ok) => setTimeout(() => ok(false), 700)),
      ]);
      if (!started) {
        void engine.close().catch(() => {});
        return false;
      }
    }
    const out = engine,
      osc = out.createOscillator(),
      gain = out.createGain(),
      now = out.currentTime;
    osc.type = "sine";
    osc.frequency.value = 720;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime({ low: 0.022, medium: 0.054, high: 0.11 }[alerts.sound], now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.connect(gain);
    gain.connect(out.destination);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
      void out.close().catch(() => {});
    };
    osc.start(now);
    osc.stop(now + 0.18);
    return true;
  } catch {
    void engine?.close().catch(() => {});
    return false;
  }
}
