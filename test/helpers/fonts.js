export const FONTS = ['system-ui', "Verdana, 'DejaVu Sans'"];
export const useFont = (page, font) =>
  page.locator('html').evaluate((html, name) => html.style.setProperty('--font', name), font);
