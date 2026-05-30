import breakStartUrl from "./assets/sounds/sound_effect_1.mp3";

const breakStartSound = new Audio(breakStartUrl);

export function playBreakStartSound() {
  breakStartSound.currentTime = 0;
  void breakStartSound.play().catch(() => {});
}
