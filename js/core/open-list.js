export class OpenList {
  constructor() {
    this.items = [];
    this.far = [];
    this.seq = [];
    this.count = 0;
    this.d = 0;
  }
  get size() {
    return this.items.length;
  }
  push(item, d = item.d) {
    const { items, far, seq } = this;
    let k = items.length;
    while (k > 0) {
      const up = (k - 1) >> 1;
      if (far[up] <= d) break;
      items[k] = items[up];
      far[k] = far[up];
      seq[k] = seq[up];
      k = up;
    }
    items[k] = item;
    far[k] = d;
    seq[k] = this.count++;
  }
  pop() {
    const { items, far, seq } = this;
    const top = items[0];
    this.d = far[0];
    const item = items.pop();
    const d = far.pop();
    const mine = seq.pop();
    const n = items.length;
    if (!n) return top;
    let k = 0;
    for (let m = 1; m < n; m = 2 * k + 1) {
      const r = m + 1;
      if (r < n && (far[r] < far[m] || (far[r] === far[m] && seq[r] < seq[m]))) m = r;
      if (d < far[m] || (d === far[m] && mine < seq[m])) break;
      items[k] = items[m];
      far[k] = far[m];
      seq[k] = seq[m];
      k = m;
    }
    items[k] = item;
    far[k] = d;
    seq[k] = mine;
    return top;
  }
}
