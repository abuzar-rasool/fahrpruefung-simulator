import { faultTitle } from './faulttitles.js';
import { rankFaults } from './verdict.js';

const WIDTH = 640;
const PAD = 48;
const LINE = 38;
const TOOTH = 14;
const TEETH = 20;
const MOST_LINES = 8;
const FONT = 'ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace';
const PAPER = '#f4f5f2';
const INK = '#1b1e22';
const RULE = '#9a9d97';

const STAMP = {
  pass: ['BESTANDEN', 'PASSED'],
  border: ['KNAPP', 'BORDERLINE'],
  fail: ['NICHT BESTANDEN', 'NOT PASSED'],
};

const short = (text, most) => (text.length > most ? text.slice(0, most - 1).trimEnd() + '…' : text);

export function receiptText(faults, { state, seed, place, when, address = '' }, lang) {
  const at = lang === 'en' ? 1 : 0;
  const say = (de, en) => [de, en][at];
  const free = say('0,00', '0.00');
  const ranked = rankFaults(faults);
  const items = ranked.slice(0, MOST_LINES).map((group) => {
    const title = faultTitle(group.fault);
    return [short(group.count + ' × ' + say(title.de, title.en), 26), free];
  });
  const more = ranked.slice(MOST_LINES).reduce((sum, group) => sum + group.count, 0);
  if (more) items.push([say(more + ' × Sonstiges', more + ' × other'), free]);
  if (!items.length) items.push([say('Fehler: keine', 'Mistakes: none'), free]);
  const count = ranked.reduce((sum, group) => sum + group.count, 0);
  const thanks = !count
    ? say('Null Fehler. Respekt!', 'No mistakes. Respect!')
    : count === 1
      ? say('Vielen Dank für deinen Fehler!', 'Thank you for your mistake!')
      : say('Vielen Dank für deine Fehler!', 'Thank you for your mistakes!');
  return {
    head: ['GLOWLANE', place[at], say('Strecke Nr. ', 'Route no. ') + seed + ' · ' + when],
    items,
    sum: [say('Zu zahlen', 'To pay'), say('0,00 €', '€0.00')],
    stamp: STAMP[state] ? STAMP[state][at] : '',
    thanks,
    address,
  };
}

const receiptHeight = (text) => PAD * 2 + LINE * (text.items.length + (text.stamp ? 9 : 7.6)) + TOOTH;

export function drawReceipt(canvas, text) {
  const height = receiptHeight(text);
  canvas.width = WIDTH;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, WIDTH, height);
  ctx.fillStyle = PAPER;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(WIDTH, 0);
  for (let i = TEETH; i >= 0; i--) ctx.lineTo((WIDTH * i) / TEETH, i % 2 ? height : height - TOOTH);
  ctx.closePath();
  ctx.fill();
  let y = PAD + 18;
  const write = (value, x, align, size, weight = 400) => {
    ctx.fillStyle = INK;
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.textAlign = align;
    ctx.fillText(value, x, y);
  };
  const row = ([left, right], size, weight) => {
    write(left, PAD, 'left', size, weight);
    write(right, WIDTH - PAD, 'right', size, weight);
  };
  const rule = () => {
    ctx.strokeStyle = RULE;
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.moveTo(PAD, y);
    ctx.lineTo(WIDTH - PAD, y);
    ctx.stroke();
    y += LINE;
  };
  write(text.head[0], WIDTH / 2, 'center', 36, 700);
  y += LINE;
  for (const line of text.head.slice(1)) {
    write(line, WIDTH / 2, 'center', 24);
    y += LINE * 0.85;
  }
  rule();
  for (const item of text.items) {
    row(item, 26);
    y += LINE;
  }
  y -= LINE * 0.4;
  rule();
  row(text.sum, 32, 700);
  y += LINE * 1.4;
  if (text.stamp) {
    write(text.stamp, WIDTH / 2, 'center', 32, 700);
    y += LINE * 1.4;
  }
  write(text.thanks, WIDTH / 2, 'center', 24);
  y += LINE * 1.3;
  write(text.address, WIDTH / 2, 'center', 17);
}
