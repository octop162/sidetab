import { describe, expect, it } from 'vitest';
import { Selection } from './selection';

const order = [10, 20, 30, 40, 50];

describe('Selection', () => {
  it('click selects a single row', () => {
    const s = new Selection();
    s.select(20);
    s.select(40);
    expect(s.inOrder(order)).toEqual([40]);
  });

  it('Ctrl toggles rows in and out', () => {
    const s = new Selection();
    s.select(20);
    s.toggle(40);
    expect(s.inOrder(order)).toEqual([20, 40]);
    s.toggle(20);
    expect(s.inOrder(order)).toEqual([40]);
  });

  it('Shift selects the range from the anchor, in either direction', () => {
    const s = new Selection();
    s.select(40);
    s.extendTo(20, order);
    expect(s.inOrder(order)).toEqual([20, 30, 40]);
    // The anchor stays, so a second Shift+click replaces the range.
    s.extendTo(50, order);
    expect(s.inOrder(order)).toEqual([40, 50]);
  });

  it('Ctrl+Shift adds the range to the selection', () => {
    const s = new Selection();
    s.select(10);
    s.toggle(40);
    s.extendTo(50, order, true);
    expect(s.inOrder(order)).toEqual([10, 40, 50]);
  });

  it('Shift without an anchor selects just the row', () => {
    const s = new Selection();
    s.extendTo(30, order);
    expect(s.inOrder(order)).toEqual([30]);
  });

  it('select all, clear and prune', () => {
    const s = new Selection();
    s.selectAll(order);
    expect(s.size).toBe(5);
    s.prune(new Set([20, 30]));
    expect(s.inOrder(order)).toEqual([20, 30]);
    s.clear();
    expect(s.size).toBe(0);
  });

  it('pruning the anchor makes the next Shift a plain select', () => {
    const s = new Selection();
    s.select(20);
    s.prune(new Set([30, 40]));
    s.extendTo(40, order);
    expect(s.inOrder(order)).toEqual([40]);
  });
});
