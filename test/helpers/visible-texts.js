export const visibleTexts = (page, selector) =>
  page.evaluate(
    (sel) =>
      [...document.querySelectorAll(sel)]
        .filter((el) => el.checkVisibility({ visibilityProperty: true }) && el.textContent.trim())
        .map((el) => el.textContent.trim()),
    selector,
  );
