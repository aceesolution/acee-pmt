import type { BoardBackground } from "@/lib/board-backgrounds";

/** Sets --tone, a colour dark enough for card-coloured text on it. The board page washes it out. */
export const boardTone: Record<BoardBackground, string> = {
  green: "[--tone:oklch(0.43_0.085_155)]",
  blue: "[--tone:oklch(0.43_0.1_250)]",
  teal: "[--tone:oklch(0.43_0.07_205)]",
  purple: "[--tone:oklch(0.43_0.11_300)]",
  pink: "[--tone:oklch(0.47_0.13_350)]",
  orange: "[--tone:oklch(0.48_0.1_55)]",
  red: "[--tone:oklch(0.45_0.13_25)]",
  grey: "[--tone:oklch(0.42_0.012_170)]",
};
