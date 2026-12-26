export const brandFonts = {
  "BeVietnamPro-Regular": "Be Vietnam Pro",
  "BeVietnamPro-Bold": "Be Vietnam Pro đậm",
  "Roboto-Regular": "Roboto",
  "Roboto-Bold": "Roboto Medium",
};
export type FontChoice = keyof typeof brandFonts | "custom" | "none";
export type FontSettings = { choice: FontChoice; imageTitle: boolean; customName: string };
