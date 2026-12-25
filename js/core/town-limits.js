export const isOutside = (e) => (e.outside ?? e.kind === 'land') || e.kind === 'motorway' || e.kind === 'ramp';

export const isLit = (e) => e.lit ?? !isOutside(e);
