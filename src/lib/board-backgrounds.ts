export const boardBackgrounds = ["green", "blue", "teal", "purple", "pink", "orange", "red", "grey"] as const;
export type BoardBackground = (typeof boardBackgrounds)[number];
