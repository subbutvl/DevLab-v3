/** The next sort after clicking `value`: the same column flips, a new one starts its own way. */
export function nextSort<T extends string>(
  current: { sort: T; descending: boolean },
  value: T,
  startsDescending: (value: T) => boolean,
): { sort: T; descending: boolean } {
  if (current.sort === value) return { sort: value, descending: !current.descending };
  return { sort: value, descending: startsDescending(value) };
}
