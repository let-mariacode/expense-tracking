export const DATE_FORMATS = ["ISO", "DD.MM.YYYY", "DD/MM/YYYY", "MM/DD/YYYY"] as const;

export const DATE_FORMAT_KEY = {
  ISO: "iso",
  "DD.MM.YYYY": "dotDayFirst",
  "DD/MM/YYYY": "slashDayFirst",
  "MM/DD/YYYY": "slashMonthFirst",
} as const;
