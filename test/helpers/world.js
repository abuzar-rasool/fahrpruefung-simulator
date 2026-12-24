export function gridTown(width = 9, height = 5) {
  const nodes = [];
  const edges = [];
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const k = nodes.length;
      nodes.push([i * 150 - 60, j * 145 - 20, i === 4 && j === 2 ? 1 : 0]);
      if (i) edges.push([k - 1, k, j === 2 ? 'main' : 'zone', 0, j === 2 ? 50 : 30, 0, []]);
      if (j) edges.push([k - width, k, 'town', 0, 50, 1, []]);
    }
  return {
    id: 'seams',
    style: 'vorstadt',
    geo: [50, 8.7, 0, 0],
    nodes,
    edges,
    names: ['Weg', 'Straße'],
    start: [65, 4],
    lanes: [[0, 2, 2]],
    bikes: [1, 3],
    streetPoints: [['crossing', 125, 270]],
  };
}

export function twoCentres() {
  const graph = gridTown(24, 3);
  graph.areas = [['Centre', ...graph.start]];
  for (const n of graph.nodes) n[2] = 0;
  graph.starts = [
    { id: 'west', at: graph.start, exam: true, exits: { a: [10, 30] } },
    { id: 'east', at: [2970, 4], exam: true, exits: { b: [3100, 30] } },
    { id: 'other', at: [1700, 4], exam: false },
  ];
  return graph;
}

export function joinedCities() {
  const graph = twoCentres();
  const [west, east, other] = graph.starts;
  const box = (from, to) => [[from, -400, to, -400, to, 700, from, 700]];
  graph.id = 'rhein-main';
  graph.starts = [
    { ...west, id: 'tuev-offenbach', city: 'offenbach' },
    { ...east, id: 'tuev-kalbach', city: 'frankfurt' },
    { ...other, id: 'frankfurt-start', city: 'frankfurt' },
    { id: 'offenbach-start', city: 'offenbach', at: [365, 4], exam: false },
  ];
  graph.areas = [
    ['West', 65, 4],
    ['East', 2970, 4],
  ];
  graph.cities = [
    { id: 'frankfurt', name: 'Frankfurt', outline: box(1450, 4000) },
    { id: 'offenbach', name: 'Offenbach', outline: box(-400, 1450) },
  ];
  return graph;
}
