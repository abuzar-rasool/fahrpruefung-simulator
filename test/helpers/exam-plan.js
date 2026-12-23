import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';

export const edgeOf = (st) => MAP.edges[st.out];
export const tasksOf = (plan) => plan.filter((st) => st.task).map((st) => st.task);

export function assertDrivable(from, plan, label) {
  let at = from;
  for (const st of plan) {
    const n = MAP.nodes[st.node];
    if (st.back) assert.equal(st.out, at.id, `${label}: turns round on ${at.id}`);
    else if (!st.ab)
      assert.ok(
        (n.connMap[at.id] || []).some((c) => c.out.id === st.out && !c.bike),
        `${label}: no way from ${at.id} over ${st.node} to ${st.out}`,
      );
    at = edgeOf(st);
  }
}
