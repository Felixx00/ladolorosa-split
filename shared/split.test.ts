import { describe, expect, it } from 'vitest'
import { computeSplit } from './split'
import type { BillState, Claim, Item, Participant, SplitResult } from './types'

// ---------- helpers ----------

function bill(extraCents = 0): BillState['bill'] {
  return { id: 'b', title: 'Dinner', currency: 'EUR', extraCents, createdAt: '2026-01-01T00:00:00Z' }
}

function item(id: string, quantity: number, unitPriceCents: number, position = 0, name = id): Item {
  return { id, billId: 'b', name, quantity, unitPriceCents, position }
}

function people(...names: string[]): Participant[] {
  return names.map((n) => ({ id: n, billId: 'b', name: n }))
}

let claimSeq = 0
function claim(itemId: string, unit: number, participantId: string): Claim {
  return { id: `c${claimSeq++}`, itemId, unit, participantId }
}

function state(partial: Partial<BillState> & { extraCents?: number }): BillState {
  return {
    bill: bill(partial.extraCents ?? 0),
    items: partial.items ?? [],
    participants: partial.participants ?? [],
    claims: partial.claims ?? [],
  }
}

function byId(r: SplitResult, id: string) {
  const p = r.participants.find((x) => x.participantId === id)
  if (!p) throw new Error(`participant ${id} missing`)
  return p
}

function unclaimedExtra(r: SplitResult, s: BillState): number {
  return s.bill.extraCents - r.participants.reduce((a, p) => a + p.extraCents, 0)
}

// ---------- tests ----------

describe('computeSplit: item units', () => {
  it('splits 2x Nachos: three people on unit 0, four on unit 1 (uneven price)', () => {
    const s = state({
      items: [item('nachos', 2, 1001, 0, 'Nachos')],
      participants: people('A', 'B', 'C', 'D', 'E', 'F', 'G'),
      claims: [
        ...['A', 'B', 'C'].map((p) => claim('nachos', 0, p)),
        ...['D', 'E', 'F', 'G'].map((p) => claim('nachos', 1, p)),
      ],
    })
    const r = computeSplit(s)
    expect(r.participants.map((p) => p.itemsCents)).toEqual([334, 334, 333, 251, 250, 250, 250])
    expect(byId(r, 'A').lines).toEqual([
      { itemId: 'nachos', itemName: 'Nachos', unit: 0, sharedBy: 3, cents: 334 },
    ])
    expect(byId(r, 'G').lines).toEqual([
      { itemId: 'nachos', itemName: 'Nachos', unit: 1, sharedBy: 4, cents: 250 },
    ])
    expect(r.itemsTotalCents).toBe(2002)
    expect(r.assignedCents).toBe(2002)
    expect(r.remainingCents).toBe(0)
    expect(r.unclaimed).toEqual([])
  })

  it('gives a single-claimant unit entirely to that person', () => {
    const s = state({
      items: [item('burger', 1, 1250)],
      participants: people('A', 'B'),
      claims: [claim('burger', 0, 'A')],
    })
    const r = computeSplit(s)
    expect(byId(r, 'A').itemsCents).toBe(1250)
    expect(byId(r, 'A').lines[0]!.sharedBy).toBe(1)
    expect(byId(r, 'B')).toMatchObject({ itemsCents: 0, extraCents: 0, totalCents: 0, lines: [] })
    expect(r.remainingCents).toBe(0)
  })

  it('distributes leftover cents to the first claimants in participant order, not claim order', () => {
    const s = state({
      items: [item('x', 1, 100)],
      participants: people('A', 'B', 'C'),
      // claims arrive in reverse order
      claims: [claim('x', 0, 'C'), claim('x', 0, 'B'), claim('x', 0, 'A')],
    })
    const r = computeSplit(s)
    expect(r.participants.map((p) => p.itemsCents)).toEqual([34, 33, 33])
    expect(r.assignedCents).toBe(100)
  })

  it('remainder distribution sums exactly for many sizes', () => {
    for (const price of [1, 2, 7, 99, 100, 101, 999, 12345]) {
      for (let n = 1; n <= 9; n++) {
        const names = Array.from({ length: n }, (_, i) => `p${i}`)
        const s = state({
          items: [item('x', 1, price)],
          participants: people(...names),
          claims: names.map((p) => claim('x', 0, p)),
        })
        const parts = computeSplit(s).participants.map((p) => p.itemsCents)
        expect(parts.reduce((a, b) => a + b, 0)).toBe(price)
        expect(Math.max(...parts) - Math.min(...parts)).toBeLessThanOrEqual(1)
        // non-increasing: extra cents go to the first ones
        for (let i = 1; i < n; i++) expect(parts[i]!).toBeLessThanOrEqual(parts[i - 1]!)
      }
    }
  })

  it('orders lines by item position, then unit, and keeps participant order', () => {
    const s = state({
      items: [item('dessert', 2, 500, 3), item('starter', 1, 800, 1), item('main', 1, 1500, 2)],
      participants: people('Z', 'A'),
      claims: [
        claim('dessert', 1, 'A'),
        claim('main', 0, 'A'),
        claim('dessert', 0, 'A'),
        claim('starter', 0, 'A'),
      ],
    })
    const r = computeSplit(s)
    expect(r.participants.map((p) => p.participantId)).toEqual(['Z', 'A'])
    expect(byId(r, 'A').lines.map((l) => `${l.itemId}#${l.unit}`)).toEqual([
      'starter#0',
      'main#0',
      'dessert#0',
      'dessert#1',
    ])
  })
})

describe('computeSplit: extras', () => {
  it('apportions positive extras proportionally with largest remainder', () => {
    const s = state({
      extraCents: 100,
      items: [item('a', 1, 1000), item('b', 1, 2000)],
      participants: people('A', 'B', 'C'),
      claims: [claim('a', 0, 'A'), claim('b', 0, 'B')],
    })
    const r = computeSplit(s)
    expect(r.participants.map((p) => p.extraCents)).toEqual([33, 67, 0])
    expect(r.participants.map((p) => p.totalCents)).toEqual([1033, 2067, 0])
    expect(r.billTotalCents).toBe(3100)
    expect(r.assignedCents).toBe(3100)
    expect(r.remainingCents).toBe(0)
  })

  it('apportions a negative extra (discount) as the mirror image', () => {
    const s = state({
      extraCents: -100,
      items: [item('a', 1, 1000), item('b', 1, 2000)],
      participants: people('A', 'B', 'C'),
      claims: [claim('a', 0, 'A'), claim('b', 0, 'B')],
    })
    const r = computeSplit(s)
    expect(r.participants.map((p) => p.extraCents)).toEqual([-33, -67, 0])
    expect(r.billTotalCents).toBe(2900)
    expect(r.remainingCents).toBe(0)
  })

  it('breaks ties by participant order, for both signs', () => {
    const base = {
      items: [item('a', 3, 1000)],
      participants: people('A', 'B', 'C'),
      claims: [claim('a', 0, 'A'), claim('a', 1, 'B'), claim('a', 2, 'C')],
    }
    expect(computeSplit(state({ ...base, extraCents: 100 })).participants.map((p) => p.extraCents)).toEqual([34, 33, 33])
    expect(computeSplit(state({ ...base, extraCents: -100 })).participants.map((p) => p.extraCents)).toEqual([-34, -33, -33])
    expect(computeSplit(state({ ...base, extraCents: 2 })).participants.map((p) => p.extraCents)).toEqual([1, 1, 0])
  })

  it('puts the unclaimed bucket last on ties', () => {
    const s = state({
      extraCents: 1,
      items: [item('a', 1, 1000), item('b', 1, 1000)],
      participants: people('A'),
      claims: [claim('a', 0, 'A')],
    })
    const r = computeSplit(s)
    expect(byId(r, 'A').extraCents).toBe(1)
    expect(r.remainingCents).toBe(1000)
  })

  it('extras sum exactly with awkward numbers', () => {
    for (const extra of [1, 7, 333, 1001, -1, -7, -333, -1001]) {
      const s = state({
        extraCents: extra,
        items: [item('a', 1, 333), item('b', 1, 777), item('c', 1, 1)],
        participants: people('A', 'B', 'C'),
        claims: [claim('a', 0, 'A'), claim('b', 0, 'B'), claim('c', 0, 'C')],
      })
      const r = computeSplit(s)
      expect(r.participants.reduce((a, p) => a + p.extraCents, 0)).toBe(extra)
      expect(r.remainingCents).toBe(0)
      for (const p of r.participants) expect(Math.sign(p.extraCents) * Math.sign(extra)).not.toBe(-1)
    }
  })
})

describe('computeSplit: partial and degenerate bills', () => {
  it('partially claimed: remaining = unclaimed items + their share of extras', () => {
    const s = state({
      extraCents: 400,
      items: [item('x', 1, 1000, 0, 'X'), item('y', 2, 1500, 1, 'Y')],
      participants: people('A', 'B'),
      claims: [claim('x', 0, 'A'), claim('y', 1, 'B')],
    })
    const r = computeSplit(s)
    expect(byId(r, 'A')).toMatchObject({ itemsCents: 1000, extraCents: 100, totalCents: 1100 })
    expect(byId(r, 'B')).toMatchObject({ itemsCents: 1500, extraCents: 150, totalCents: 1650 })
    expect(r.unclaimed).toEqual([{ itemId: 'y', itemName: 'Y', unit: 0, cents: 1500 }])
    expect(r.itemsTotalCents).toBe(4000)
    expect(r.billTotalCents).toBe(4400)
    expect(r.assignedCents).toBe(2750)
    expect(r.remainingCents).toBe(1500 + 150)
  })

  it('handles an empty bill', () => {
    const s = state({ participants: people('A', 'B') })
    const r = computeSplit(s)
    expect(r).toEqual({
      participants: [
        { participantId: 'A', name: 'A', lines: [], itemsCents: 0, extraCents: 0, totalCents: 0 },
        { participantId: 'B', name: 'B', lines: [], itemsCents: 0, extraCents: 0, totalCents: 0 },
      ],
      unclaimed: [],
      itemsTotalCents: 0,
      billTotalCents: 0,
      assignedCents: 0,
      remainingCents: 0,
    })
  })

  it('empty bill with an extra keeps the extra in remaining', () => {
    const r = computeSplit(state({ extraCents: 500, participants: people('A') }))
    expect(byId(r, 'A').extraCents).toBe(0)
    expect(r.billTotalCents).toBe(500)
    expect(r.remainingCents).toBe(500)
  })

  it('handles a bill with no participants', () => {
    const s = state({
      extraCents: 300,
      items: [item('a', 2, 1000, 0, 'A')],
      claims: [claim('a', 0, 'ghost')],
    })
    const r = computeSplit(s)
    expect(r.participants).toEqual([])
    expect(r.unclaimed).toEqual([
      { itemId: 'a', itemName: 'A', unit: 0, cents: 1000 },
      { itemId: 'a', itemName: 'A', unit: 1, cents: 1000 },
    ])
    expect(r.assignedCents).toBe(0)
    expect(r.remainingCents).toBe(2300)
  })

  it('handles zero-priced items', () => {
    const s = state({
      extraCents: 50,
      items: [item('water', 2, 0), item('wine', 1, 2000)],
      participants: people('A', 'B'),
      claims: [claim('water', 0, 'A'), claim('water', 0, 'B'), claim('wine', 0, 'B')],
    })
    const r = computeSplit(s)
    expect(byId(r, 'A')).toMatchObject({ itemsCents: 0, extraCents: 0, totalCents: 0 })
    expect(byId(r, 'A').lines).toEqual([{ itemId: 'water', itemName: 'water', unit: 0, sharedBy: 2, cents: 0 }])
    expect(byId(r, 'B')).toMatchObject({ itemsCents: 2000, extraCents: 50, totalCents: 2050 })
    expect(r.unclaimed).toEqual([{ itemId: 'water', itemName: 'water', unit: 1, cents: 0 }])
    expect(r.remainingCents).toBe(0)
  })

  it('all-zero bill with extras: nobody gets extras', () => {
    const s = state({
      extraCents: 99,
      items: [item('free', 1, 0)],
      participants: people('A'),
      claims: [claim('free', 0, 'A')],
    })
    const r = computeSplit(s)
    expect(byId(r, 'A').extraCents).toBe(0)
    expect(r.remainingCents).toBe(99)
  })
})

describe('computeSplit: ignores bad data', () => {
  const base = () => ({
    items: [item('x', 2, 900, 0, 'X')],
    participants: people('A', 'B'),
  })

  it('ignores claims on unknown items', () => {
    const r = computeSplit(state({ ...base(), claims: [claim('nope', 0, 'A')] }))
    expect(byId(r, 'A').itemsCents).toBe(0)
    expect(r.unclaimed).toHaveLength(2)
  })

  it('ignores claims by unknown participants (they do not dilute the share)', () => {
    const r = computeSplit(state({ ...base(), claims: [claim('x', 0, 'A'), claim('x', 0, 'ghost')] }))
    expect(byId(r, 'A').itemsCents).toBe(900)
    expect(byId(r, 'A').lines[0]!.sharedBy).toBe(1)
  })

  it('ignores out-of-range and non-integer units', () => {
    const r = computeSplit(
      state({
        ...base(),
        claims: [
          claim('x', -1, 'A'),
          claim('x', 2, 'A'),
          claim('x', 0.5, 'A'),
          claim('x', Number.NaN, 'A'),
          claim('x', Number.POSITIVE_INFINITY, 'A'),
        ],
      }),
    )
    expect(byId(r, 'A').itemsCents).toBe(0)
    expect(byId(r, 'A').lines).toEqual([])
    expect(r.unclaimed.map((u) => u.unit)).toEqual([0, 1])
    expect(r.remainingCents).toBe(1800)
  })

  it('counts duplicate claims once', () => {
    const r = computeSplit(
      state({
        ...base(),
        claims: [claim('x', 0, 'A'), claim('x', 0, 'A'), claim('x', 0, 'B'), claim('x', 0, 'A')],
      }),
    )
    expect(byId(r, 'A').lines).toHaveLength(1)
    expect(byId(r, 'A').lines[0]!.sharedBy).toBe(2)
    expect(byId(r, 'A').itemsCents).toBe(450)
    expect(byId(r, 'B').itemsCents).toBe(450)
  })

  it('does not throw on any of it at once', () => {
    expect(() =>
      computeSplit(
        state({
          extraCents: 77,
          items: [item('x', 2, 901)],
          participants: people('A'),
          claims: [claim('x', 5, 'A'), claim('q', 0, 'A'), claim('x', 0, 'Q'), claim('x', 1, 'A'), claim('x', 1, 'A')],
        }),
      ),
    ).not.toThrow()
  })
})

// ---------- property-style ----------

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('computeSplit: randomized invariants', () => {
  it('holds all invariants over 500 seeded random bills', () => {
    const rand = mulberry32(20261117)
    const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1))

    for (let iter = 0; iter < 500; iter++) {
      const nItems = int(0, 6)
      const nPeople = int(0, 8)
      const fullyClaim = rand() < 0.4
      const items = Array.from({ length: nItems }, (_, i) =>
        item(`i${i}`, int(1, 4), rand() < 0.1 ? 0 : int(1, 50000), int(0, 10)),
      )
      const participants = people(...Array.from({ length: nPeople }, (_, i) => `p${i}`))
      const claims: Claim[] = []
      for (const it of items) {
        for (let u = 0; u < it.quantity; u++) {
          if (nPeople === 0) continue
          const claimers = participants.filter(() => rand() < 0.35)
          if (fullyClaim && claimers.length === 0) claimers.push(participants[int(0, nPeople - 1)]!)
          for (const p of claimers) claims.push(claim(it.id, u, p.id))
        }
      }
      // sprinkle noise: duplicates and bad claims
      for (let k = 0; k < int(0, 3); k++) {
        if (claims.length) claims.push({ ...claims[int(0, claims.length - 1)]!, id: `dup${k}` })
        claims.push(claim('missing', 0, 'p0'))
        if (items.length) claims.push(claim(items[0]!.id, 99, 'p0'))
      }
      const extraCents = int(-20000, 20000)
      const s = state({ extraCents, items, participants, claims })
      const r = computeSplit(s)

      // all values are integers
      const nums = [
        r.itemsTotalCents,
        r.billTotalCents,
        r.assignedCents,
        r.remainingCents,
        ...r.unclaimed.map((u) => u.cents),
        ...r.participants.flatMap((p) => [p.itemsCents, p.extraCents, p.totalCents, ...p.lines.map((l) => l.cents)]),
      ]
      for (const n of nums) expect(Number.isInteger(n)).toBe(true)

      // participants preserved in order
      expect(r.participants.map((p) => p.participantId)).toEqual(participants.map((p) => p.id))

      // per-unit parts sum to the unit price, and sharedBy matches the number of claimants
      const perUnit = new Map<string, { sum: number; count: number; sharedBy: number }>()
      for (const p of r.participants) {
        expect(p.itemsCents).toBe(p.lines.reduce((a, l) => a + l.cents, 0))
        expect(p.totalCents).toBe(p.itemsCents + p.extraCents)
        for (const l of p.lines) {
          const key = `${l.itemId}#${l.unit}`
          const e = perUnit.get(key) ?? { sum: 0, count: 0, sharedBy: l.sharedBy }
          e.sum += l.cents
          e.count += 1
          expect(l.sharedBy).toBe(e.sharedBy)
          perUnit.set(key, e)
        }
      }
      const priceOf = new Map(items.map((i) => [i.id, i.unitPriceCents]))
      for (const [key, e] of perUnit) {
        expect(e.sum).toBe(priceOf.get(key.split('#')[0]!))
        expect(e.count).toBe(e.sharedBy)
      }

      // every unit is either claimed or unclaimed, never both
      const totalUnits = items.reduce((a, i) => a + i.quantity, 0)
      expect(perUnit.size + r.unclaimed.length).toBe(totalUnits)
      for (const u of r.unclaimed) expect(perUnit.has(`${u.itemId}#${u.unit}`)).toBe(false)

      // totals
      expect(r.itemsTotalCents).toBe(items.reduce((a, i) => a + i.quantity * i.unitPriceCents, 0))
      expect(r.billTotalCents).toBe(r.itemsTotalCents + extraCents)
      expect(r.assignedCents).toBe(r.participants.reduce((a, p) => a + p.totalCents, 0))
      expect(r.assignedCents + r.remainingCents).toBe(r.billTotalCents)

      // extras: participants + unclaimed bucket = extraCents; unclaimed extra is 0 when everything is claimed
      const unclaimedItems = r.unclaimed.reduce((a, u) => a + u.cents, 0)
      const uExtra = unclaimedExtra(r, s)
      expect(r.remainingCents).toBe(unclaimedItems + uExtra)
      if (r.itemsTotalCents === 0) expect(r.participants.every((p) => p.extraCents === 0)).toBe(true)

      // each extra share is within 1 cent of the exact proportional share
      if (r.itemsTotalCents > 0) {
        for (const p of r.participants) {
          const exact = (extraCents * p.itemsCents) / r.itemsTotalCents
          expect(Math.abs(p.extraCents - exact)).toBeLessThan(1)
        }
      }

      if (fullyClaim && nPeople > 0) {
        expect(r.unclaimed).toEqual([])
        // Rule 4: with itemsTotalCents === 0 the extra stays in remaining even if all is claimed.
        expect(r.remainingCents).toBe(r.itemsTotalCents === 0 ? extraCents : 0)
      }
    }
  })
})
