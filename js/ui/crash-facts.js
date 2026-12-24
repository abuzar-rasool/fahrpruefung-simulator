const LESS = 10;
const WORTH_SAYING = 20;

export function crashFacts(speed) {
  const now = Math.round((speed || 0) * 3.6);
  if (now < 1) return null;
  const facts = { de: `Du warst ${now} km/h schnell.`, en: `You were driving at ${now} km/h.` };
  if (now < WORTH_SAYING) return facts;
  const slower = now - LESS;
  const saved = Math.round((1 - (slower / now) ** 2) * 100);
  facts.de += ` Mit ${slower} km/h wäre der Aufprall etwa ${saved} % schwächer gewesen.`;
  facts.en += ` At ${slower} km/h, the impact would have been about ${saved}% weaker.`;
  return facts;
}
