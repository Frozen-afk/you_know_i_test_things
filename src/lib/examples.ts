export interface Preset {
  name: string;
  blurb: string;
  start: string;
  targets: string;
  limit: string;
}

export const PRESETS: Preset[] = [
  {
    name: "Worked example",
    blurb: "The tiny example from the Data page (optimal: 4 instructions).",
    start: "3",
    targets: "1, 2, 5, 8",
    limit: "9",
  },
  {
    name: "Shared structure",
    blurb: "Targets share a common stride, so helpers get reused a lot.",
    start: "7, 11, 4",
    targets:
      "312, 319, 463, 470, 614, 621, 765, 772, 916, 923, 1067, 1074, 1218, 1225, 1369, 1376, 1520, 1527, 1671, 1678",
    limit: "100000",
  },
  {
    name: "Multiplicative",
    blurb: "Products of the starting values, limit up to 1e17.",
    start: "2, 3, 5",
    targets: "4, 6, 8, 9, 10, 12, 15, 16, 18, 20, 24, 25, 27, 30, 32, 36, 40, 45, 48, 50, 54, 60, 64, 72, 75, 81, 96, 100, 108, 125",
    limit: "100000000000000000",
  },
  {
    name: "Independent (hard)",
    blurb: "Random-looking targets: each one costs around two instructions.",
    start: "9, 14, 23",
    targets:
      "187, 412, 1033, 1590, 2216, 3141, 4802, 5359, 6644, 7381, 8123, 9007, 9876, 11250, 12611, 14090, 15733, 17001, 18444, 19999",
    limit: "20000",
  },
];
