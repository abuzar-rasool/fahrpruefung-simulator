export default async function* titleTimes(events) {
  const times = [];
  for await (const { type, data } of events)
    if (type === 'test:pass' && !data.nesting && !data.skip && data.details.type !== 'suite')
      times.push([data.name, data.details.duration_ms / 1000]);
  yield JSON.stringify(times);
}
