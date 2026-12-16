// Resolve the entire candidate set before treating a saved ID as unavailable.
export async function loadOptionPages<T>(
  fetchPage: (current: number) => Promise<{ list: T[]; total: number }>
): Promise<T[]> {
  const items: T[] = []
  for (let current = 1; ; current++) {
    const page = await fetchPage(current)
    items.push(...(page.list ?? []))
    if (items.length >= page.total) return items
    if (!page.list?.length) throw new Error('Incomplete candidate page')
  }
}
