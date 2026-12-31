// How loud I want each person, from 0 to 2, remembered between days.
import { LOUDEST } from './speaker.js';

const volumes = new Map(); // friend code, or the name of someone without one
try { for (const [who, v] of JSON.parse(localStorage.voiceVolumes || '[]')) if (v >= 0 && v <= LOUDEST) volumes.set(String(who), v); } catch { /* none */ }

export function readVolume(...keys) {
  for (const key of keys) if (volumes.has(key)) return volumes.get(key);
  return 1;
}
export function keepVolume(key, volume) {
  volumes.delete(key);
  if (volume !== 1) volumes.set(key, volume);
  localStorage.voiceVolumes = JSON.stringify([...volumes].slice(-200));
}
