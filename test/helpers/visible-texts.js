export const visibleTexts = (page, selector) =>
  page.evaluate(
    (sel) =>
      [...document.querySelectorAll(sel)]
        .filter((el) => el.checkVisibility({ visibilityProperty: true }) && el.textContent.trim())
        .map((el) => el.textContent.trim()),
    selector,
  );

export const visibleIds = (page, selector) =>
  page.evaluate(
    (sel) =>
      [...document.querySelectorAll(sel)]
        .filter((el) => el.checkVisibility({ visibilityProperty: true }))
        .map((el) => el.id),
    selector,
  );
