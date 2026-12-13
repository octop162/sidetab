/**
 * Multi-selection of tab rows, with the usual list semantics:
 * click selects one, Ctrl toggles, Shift selects the range from the anchor.
 */
export class Selection {
  private readonly ids = new Set<number>();
  /** Where Shift ranges start: the last row clicked without Shift. */
  private anchor: number | null = null;

  get size(): number {
    return this.ids.size;
  }

  has(id: number): boolean {
    return this.ids.has(id);
  }

  /** Select only `id`. */
  select(id: number): void {
    this.ids.clear();
    this.ids.add(id);
    this.anchor = id;
  }

  toggle(id: number): void {
    if (this.ids.has(id)) this.ids.delete(id);
    else this.ids.add(id);
    this.anchor = id;
  }

  /**
   * Select the rows between the anchor and `id` in `order` (the rows as shown).
   * With `additive` the range is added to the selection instead of replacing it.
   */
  extendTo(id: number, order: readonly number[], additive = false): void {
    const from = this.anchor === null ? -1 : order.indexOf(this.anchor);
    const to = order.indexOf(id);
    if (to === -1) return;
    if (from === -1) {
      this.select(id);
      return;
    }
    if (!additive) this.ids.clear();
    const [lo, hi] = from <= to ? [from, to] : [to, from];
    for (const rowId of order.slice(lo, hi + 1)) this.ids.add(rowId);
  }

  selectAll(order: readonly number[]): void {
    this.ids.clear();
    for (const id of order) this.ids.add(id);
    this.anchor = order[0] ?? null;
  }

  clear(): void {
    this.ids.clear();
    this.anchor = null;
  }

  /** Forget ids that are no longer listed (closed tabs, or hidden by a search). */
  prune(valid: ReadonlySet<number>): void {
    for (const id of this.ids) if (!valid.has(id)) this.ids.delete(id);
    if (this.anchor !== null && !valid.has(this.anchor)) this.anchor = null;
  }

  /** Selected ids in the order given. */
  inOrder(order: readonly number[]): number[] {
    return order.filter((id) => this.ids.has(id));
  }
}
