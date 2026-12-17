"use client";

/** Short notification sounds made with Web Audio (no sound files). The person can mute them from the bell. */

const KEY = "dms:sound";
export type ChimeTone = "info" | "good" | "bad";

let ctx: AudioContext | null = null;

export const soundOn = () => typeof window !== "undefined" && localStorage.getItem(KEY) !== "off";
export const setSoundOn = (on: boolean) => localStorage.setItem(KEY, on ? "on" : "off");

function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  return ctx;
}

/** Browsers only allow sound after the person has touched the page once: unlock audio on the first tap / key. */
export function unlockSound() {
  const on = () => {
    void audio()?.resume();
    window.removeEventListener("pointerdown", on);
    window.removeEventListener("keydown", on);
  };
  window.addEventListener("pointerdown", on);
  window.addEventListener("keydown", on);
  return on;
}

const NOTES: Record<ChimeTone, number[]> = {
  info: [880, 1174.66],
  good: [659.25, 880, 1318.51],
  bad: [523.25, 392],
};

export function chime(tone: ChimeTone = "info") {
  if (!soundOn()) return;
  const c = audio();
  if (!c) return;
  if (c.state === "suspended") void c.resume();
  const t0 = c.currentTime + 0.02;
  NOTES[tone].forEach((f, i) => {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = "sine";
    o.frequency.value = f;
    const s = t0 + i * 0.15;
    g.gain.setValueAtTime(0.0001, s);
    g.gain.exponentialRampToValueAtTime(0.3, s + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, s + 0.5);
    o.connect(g).connect(c.destination);
    o.start(s);
    o.stop(s + 0.55);
  });
  navigator.vibrate?.(150);
}
