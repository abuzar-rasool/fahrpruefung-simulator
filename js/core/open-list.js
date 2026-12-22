export class OpenList {
  constructor() {
    this.heap = [];
    this.count = 0;
  }
  get size() {
    return this.heap.length;
  }
  before(a, b) {
    return a.d < b.d || (a.d === b.d && a.seq < b.seq);
  }
  push(item) {
    item.seq = this.count++;
    const h = this.heap;
    let k = h.length;
    h.push(item);
    while (k > 0) {
      const up = (k - 1) >> 1;
      if (!this.before(h[k], h[up])) break;
      [h[k], h[up]] = [h[up], h[k]];
      k = up;
    }
  }
  pop() {
    const h = this.heap;
    const top = h[0];
    const last = h.pop();
    if (h.length) {
      h[0] = last;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1;
        const r = l + 1;
        let m = k;
        if (l < h.length && this.before(h[l], h[m])) m = l;
        if (r < h.length && this.before(h[r], h[m])) m = r;
        if (m === k) break;
        [h[k], h[m]] = [h[m], h[k]];
        k = m;
      }
    }
    return top;
  }
}
