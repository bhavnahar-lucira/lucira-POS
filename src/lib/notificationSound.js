'use client';

// A short two-note chime for the header's notification bell, made with the Web Audio API — no audio file
// to host, cache or allow in the CSP. Browsers only let a page start sound after the user has interacted
// with it; the POS is clicked constantly (login, catalog, cart), so the audio context is created/resumed
// on the first click or key press, and a chime requested before that plays on the next interaction.
// The sound is always on — there is deliberately no way for an operator to mute it.

// Set at login, taken by the bell once its feed loads, so every login gets one reminder chime.
const LOGIN_CHIME_KEY = 'pos.loginChimePending';

// ── To change the chime ───────────────────────────────────────────────────────
// CHIME_VOLUME: 0–1 (1 = full scale; above ~0.6 a pure tone starts to sound harsh).
// CHIME_NOTES: [frequency Hz, start offset s, length s] — higher notes cut through store noise better.
// To use a recorded sound instead, put the file in public/sounds/ and see CHIME_FILE below.
const CHIME_VOLUME = 0.6;
const CHIME_NOTES = [
  [880, 0, 0.35],      // A5
  [1318.5, 0.18, 0.55], // E6
];
// e.g. '/sounds/notification.mp3' — when set, this file is played instead of the generated tone.
const CHIME_FILE = null;

let ctx = null;
let pending = false;
let listening = false;

function audioContext() {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const Ctx = window.AudioContext ?? window.webkitAudioContext;
    if (!Ctx) return null;
    ctx = new Ctx();
  }
  return ctx;
}

function tone(context, frequency, start, duration, volume) {
  const osc = context.createOscillator();
  const gain = context.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(frequency, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(gain).connect(context.destination);
  osc.start(start);
  osc.stop(start + duration + 0.05);
}

function ring(context) {
  if (CHIME_FILE) {
    const audio = new Audio(CHIME_FILE);
    audio.volume = Math.min(1, CHIME_VOLUME * 2);
    audio.play().catch(() => {});
    return;
  }
  const t = context.currentTime + 0.02;
  for (const [frequency, offset, length] of CHIME_NOTES) tone(context, frequency, t + offset, length, CHIME_VOLUME);
}

function onInteraction() {
  const context = audioContext();
  if (!context) return;
  context.resume().then(() => {
    if (pending) {
      pending = false;
      ring(context);
    }
  }).catch(() => {});
}

/** Starts listening for the first user interaction, which browsers require before any sound. */
export function primeNotificationSound() {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('pointerdown', onInteraction, { capture: true, passive: true });
  window.addEventListener('keydown', onInteraction, { capture: true });
}

/** Called on a successful login: the bell plays one reminder chime once its feed has loaded. */
export function markLoginChime() {
  try {
    sessionStorage.setItem(LOGIN_CHIME_KEY, '1');
  } catch {}
}

/** True once per login (and clears the flag). */
export function takeLoginChime() {
  try {
    if (sessionStorage.getItem(LOGIN_CHIME_KEY) !== '1') return false;
    sessionStorage.removeItem(LOGIN_CHIME_KEY);
    return true;
  } catch {
    return false;
  }
}

/** Plays the chime now, or on the next click/key press if the browser hasn't allowed sound yet. */
export function playNotificationSound() {
  const context = audioContext();
  if (!context) return;
  if (context.state === 'running') {
    ring(context);
    return;
  }
  pending = true;
  context.resume().then(() => {
    if (context.state === 'running' && pending) {
      pending = false;
      ring(context);
    }
  }).catch(() => {});
}
