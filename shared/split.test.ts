import { describe, expect, it } from 'vitest'
import { apportion, computeSplit } from './split.ts'
import { MAX_DENOMINATOR } from './types.ts'
import type { BillState, Claim, Item, Participant, SplitResult } from './types.ts'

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
function claim(itemId: string, participantId: string, numerator: number, denominator = 1): Claim {
  return { id: `c${claimSeq++}`, itemId, participantId, numerator, denominator }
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

function line(r: SplitResult, participantId: string, itemId: string) {
  return byId(r, participantId).lines.find((l) => l.itemId === itemId)
}

function status(r: SplitResult, itemId: string) {
  const s = r.items.find((x) => x.itemId === itemId)
  if (!s) throw new Error(`item ${itemId} missing`)
  return s
}

function lineSum(r: SplitResult, itemId: string): number {
  return r.participants.reduce((a, p) => a + p.lines.filter((l) => l.itemId === itemId).reduce((b, l) => b + l.cents, 0), 0)
}

function unclaimedExtra(r: SplitResult, s: BillState): number {
  return s.bill.extraCents - r.participants.reduce((a, p) => a + p.extraCents, 0)
}

// ---------- examples ----------

describe('computeSplit: portions', () => {
  it('Nachos: 3 x 1/3 + 4 x 1/4 of 2 units is exact and sums to 2p', () => {
    const three = ['a', 'b', 'c']
    const four = ['d', 'e', 'f', 'g']
    const s = state({
      items: [item('nachos', 2, 901)],
      participants: people(...three, ...four),
      claims: [...three.map((p) => claim('nachos', p, 1, 3)), ...four.map((p) => claim('nachos', p, 1, 4))],
    })
    const r = computeSplit(s)
    const st = status(r, 'nachos')
    expect(st.state).toBe('exact')
    expect([st.claimedNumerator, st.claimedDenominator]).toEqual([2, 1])
    expect(st.assignedCents).toBe(1802)
    expect(st.remainingCents).toBe(0)
    expect(lineSum(r, 'nachos')).toBe(1802)
    expect(st.participantIds).toEqual([...three, ...four])
    for (const p of three) {
      const l = line(r, p, 'nachos')!
      expect([l.numerator, l.denominator]).toEqual([1, 3])
      expect(Math.abs(l.cents - 901 / 3)).toBeLessThan(1)
    }
    for (const p of four) expect(Math.abs(line(r, p, 'nachos')!.cents - 901 / 4)).toBeLessThan(1)
    expect(r.remainingCents).toBe(0)
  })

  it('whole units: 2/1 of 6 beers', () => {
    const s = state({
      items: [item('beer', 6, 350)],
      participants: people('ana', 'bob'),
      claims: [claim('beer', 'ana', 2), claim('beer', 'bob', 4)],
    })
    const r = computeSplit(s)
    expect(line(r, 'ana', 'beer')).toMatchObject({ numerator: 2, denominator: 1, cents: 700 })
    expect(line(r, 'bob', 'beer')!.cents).toBe(1400)
    expect(status(r, 'beer').state).toBe('exact')
  })

  it('mixed portion 4/3 (one unit and a third)', () => {
    const s = state({
      items: [item('pizza', 2, 1200)],
      participants: people('a', 'b'),
      claims: [claim('pizza', 'a', 4, 3), claim('pizza', 'b', 2, 3)],
    })
    const r = computeSplit(s)
    expect(line(r, 'a', 'pizza')).toMatchObject({ numerator: 4, denominator: 3, cents: 1600 })
    expect(line(r, 'b', 'pizza')!.cents).toBe(800)
    expect(status(r, 'pizza').state).toBe('exact')
  })

  it('under-claimed plate: 3 people claim 1/4', () => {
    const s = state({
      items: [item('plate', 1, 1001)],
      participants: people('a', 'b', 'c'),
      claims: ['a', 'b', 'c'].map((p) => claim('plate', p, 1, 4)),
    })
    const r = computeSplit(s)
    const st = status(r, 'plate')
    expect(st.state).toBe('under')
    expect([st.claimedNumerator, st.claimedDenominator]).toEqual([3, 4])
    expect(st.assignedCents).toBe(751) // 750.75 rounded
    expect(st.remainingCents).toBe(250)
    expect(lineSum(r, 'plate')).toBe(st.assignedCents)
    expect(r.remainingCents).toBe(250)
    expect(r.assignedCents + r.remainingCents).toBe(r.billTotalCents)
  })

  it('over-claimed plate: 4 people claim 1/3', () => {
    const s = state({
      items: [item('plate', 1, 900)],
      participants: people('a', 'b', 'c', 'd'),
      claims: ['a', 'b', 'c', 'd'].map((p) => claim('plate', p, 1, 3)),
    })
    const r = computeSplit(s)
    const st = status(r, 'plate')
    expect(st.state).toBe('over')
    expect([st.claimedNumerator, st.claimedDenominator]).toEqual([4, 3])
    expect(st.assignedCents).toBe(1200)
    expect(st.remainingCents).toBe(-300)
    for (const p of ['a', 'b', 'c', 'd']) expect(line(r, p, 'plate')!.cents).toBe(300)
    expect(r.remainingCents).toBe(-300)
  })

  it('thirds of an amount not divisible by 3 sum exactly (ties by participant order)', () => {
    const s = state({
      items: [item('x', 1, 1000)],
      participants: people('a', 'b', 'c'),
      claims: [claim('x', 'c', 1, 3), claim('x', 'a', 1, 3), claim('x', 'b', 1, 3)],
    })
    const r = computeSplit(s)
    expect(r.participants.map((p) => p.itemsCents)).toEqual([334, 333, 333])
    expect(status(r, 'x').participantIds).toEqual(['a', 'b', 'c'])
  })

  it('a single portion larger than the quantity counts and makes the line over', () => {
    const s = state({
      items: [item('x', 1, 500)],
      participants: people('a'),
      claims: [claim('x', 'a', 3)],
    })
    const r = computeSplit(s)
    expect(status(r, 'x')).toMatchObject({ state: 'over', assignedCents: 1500, remainingCents: -1000 })
    expect(line(r, 'a', 'x')!.cents).toBe(1500)
  })

  it('reduces fractions to lowest terms (2/4 -> 1/2)', () => {
    const s = state({
      items: [item('x', 1, 800)],
      participants: people('a', 'b'),
      claims: [claim('x', 'a', 2, 4), claim('x', 'b', 3, 6)],
    })
    const r = computeSplit(s)
    expect(line(r, 'a', 'x')).toMatchObject({ numerator: 1, denominator: 2, cents: 400 })
    expect(line(r, 'b', 'x')).toMatchObject({ numerator: 1, denominator: 2, cents: 400 })
    expect(status(r, 'x')).toMatchObject({ claimedNumerator: 1, claimedDenominator: 1, state: 'exact' })
  })

  it('lists lines by item position and every item in position order', () => {
    const s = state({
      items: [item('late', 1, 100, 2), item('early', 1, 100, 1), item('nobody', 1, 50, 3)],
      participants: people('a', 'b'),
      claims: [claim('late', 'a', 1), claim('early', 'a', 1)],
    })
    const r = computeSplit(s)
    expect(byId(r, 'a').lines.map((l) => l.itemId)).toEqual(['early', 'late'])
    expect(byId(r, 'b')).toMatchObject({ lines: [], itemsCents: 0, extraCents: 0, totalCents: 0 })
    expect(r.items.map((i) => i.itemId)).toEqual(['early', 'late', 'nobody'])
    expect(status(r, 'nobody')).toMatchObject({
      claimedNumerator: 0,
      claimedDenominator: 1,
      state: 'under',
      assignedCents: 0,
      remainingCents: 50,
      participantIds: [],
    })
  })
})

describe('computeSplit: extras', () => {
  it('apportions a positive extra proportionally, exact sum', () => {
    const s = state({
      items: [item('x', 1, 1000), item('y', 1, 2000)],
      participants: people('a', 'b'),
      claims: [claim('x', 'a', 1), claim('y', 'b', 1)],
      extraCents: 100,
    })
    const r = computeSplit(s)
    expect(byId(r, 'a').extraCents).toBe(33)
    expect(byId(r, 'b').extraCents).toBe(67)
    expect(r.assignedCents).toBe(3100)
    expect(r.remainingCents).toBe(0)
  })

  it('apportions a negative extra as the mirror image', () => {
    const s = state({
      items: [item('x', 1, 1000), item('y', 1, 2000)],
      participants: people('a', 'b'),
      claims: [claim('x', 'a', 1), claim('y', 'b', 1)],
      extraCents: -100,
    })
    const r = computeSplit(s)
    expect(byId(r, 'a').extraCents).toBe(-33)
    expect(byId(r, 'b').extraCents).toBe(-67)
    expect(r.billTotalCents).toBe(2900)
    expect(r.remainingCents).toBe(0)
  })

  it('leaves the share of unclaimed lines in remainingCents', () => {
    const s = state({
      items: [item('x', 1, 1000), item('y', 1, 1000)],
      participants: people('a'),
      claims: [claim('x', 'a', 1)],
      extraCents: 201,
    })
    const r = computeSplit(s)
    expect(byId(r, 'a').extraCents).toBe(101) // tie: participant before the unclaimed bucket
    expect(unclaimedExtra(r, s)).toBe(100)
    expect(r.remainingCents).toBe(1100)
  })

  it('gives all the extra to participants when lines are over-claimed', () => {
    const s = state({
      items: [item('x', 1, 900)],
      participants: people('a', 'b', 'c', 'd'),
      claims: ['a', 'b', 'c', 'd'].map((p) => claim('x', p, 1, 3)),
      extraCents: 101,
    })
    const r = computeSplit(s)
    expect(r.participants.map((p) => p.extraCents)).toEqual([26, 25, 25, 25])
    expect(unclaimedExtra(r, s)).toBe(0)
  })

  it('apportion helper sums exactly and handles a zero total', () => {
    expect(apportion(10, [1, 1, 1], 3)).toEqual([4, 3, 3])
    expect(apportion(-10, [1, 1, 1], 3)).toEqual([-4, -3, -3])
    expect(apportion(10, [0, 0], 0)).toEqual([0, 0])
  })
})

describe('computeSplit: edge cases', () => {
  it('empty bill', () => {
    const r = computeSplit(state({}))
    expect(r).toEqual({
      participants: [],
      items: [],
      itemsTotalCents: 0,
      billTotalCents: 0,
      assignedCents: 0,
      remainingCents: 0,
    })
  })

  it('empty bill with an extra: nobody gets it', () => {
    const r = computeSplit(state({ participants: people('a'), extraCents: 500 }))
    expect(byId(r, 'a').extraCents).toBe(0)
    expect(r.remainingCents).toBe(500)
  })

  it('no participants', () => {
    const r = computeSplit(state({ items: [item('x', 2, 300)], extraCents: 50 }))
    expect(r.participants).toEqual([])
    expect(r.itemsTotalCents).toBe(600)
    expect(r.billTotalCents).toBe(650)
    expect(r.remainingCents).toBe(650)
    expect(status(r, 'x')).toMatchObject({ state: 'under', remainingCents: 600 })
  })

  it('zero-priced items', () => {
    const s = state({
      items: [item('water', 1, 0), item('x', 1, 1000)],
      participants: people('a', 'b'),
      claims: [claim('water', 'a', 1, 2), claim('water', 'b', 1, 2), claim('x', 'b', 1)],
      extraCents: 100,
    })
    const r = computeSplit(s)
    expect(line(r, 'a', 'water')).toMatchObject({ numerator: 1, denominator: 2, cents: 0 })
    expect(status(r, 'water')).toMatchObject({ state: 'exact', assignedCents: 0, remainingCents: 0 })
    expect(byId(r, 'a').extraCents).toBe(0)
    expect(byId(r, 'b').extraCents).toBe(100)
    expect(r.remainingCents).toBe(0)
  })

  it('quantity 0 with no claims is exact', () => {
    const r = computeSplit(state({ items: [item('x', 0, 100)] }))
    expect(status(r, 'x')).toMatchObject({ quantity: 0, state: 'exact', remainingCents: 0 })
  })

  it('tolerates malformed quantity and prices', () => {
    const s = state({
      items: [item('nan', Number.NaN, 100), item('frac', 2.7, 100.4), item('inf', 1, Number.POSITIVE_INFINITY)],
      participants: people('a'),
      claims: [claim('frac', 'a', 2), claim('nan', 'a', 1), claim('inf', 'a', 1)],
    })
    const r = computeSplit(s)
    expect(status(r, 'frac')).toMatchObject({ quantity: 2, state: 'exact', assignedCents: 200 })
    expect(status(r, 'nan')).toMatchObject({ quantity: 0, state: 'over', assignedCents: 100, remainingCents: -100 })
    expect(status(r, 'inf')).toMatchObject({ assignedCents: 0, remainingCents: 0 })
    expect(r.itemsTotalCents).toBe(200)
  })

  describe('ignores bad claims', () => {
    const base = { items: [item('x', 1, 1000)], participants: people('a', 'b') }
    const bad: [string, Claim][] = [
      ['unknown item', claim('nope', 'a', 1)],
      ['unknown participant', claim('x', 'zed', 1)],
      ['zero numerator', claim('x', 'a', 0, 1)],
      ['negative numerator', claim('x', 'a', -1, 2)],
      ['non-integer numerator', claim('x', 'a', 0.5, 1)],
      ['NaN numerator', claim('x', 'a', Number.NaN, 1)],
      ['infinite numerator', claim('x', 'a', Number.POSITIVE_INFINITY, 1)],
      ['zero denominator', claim('x', 'a', 1, 0)],
      ['negative denominator', claim('x', 'a', 1, -2)],
      ['non-integer denominator', claim('x', 'a', 1, 2.5)],
      ['infinite denominator', claim('x', 'a', 1, Number.POSITIVE_INFINITY)],
      ['denominator above MAX_DENOMINATOR', claim('x', 'a', 1, MAX_DENOMINATOR + 1)],
      ['string numerator', { ...claim('x', 'a', 1), numerator: '1' as unknown as number }],
    ]
    for (const [name, c] of bad) {
      it(name, () => {
        const r = computeSplit(state({ ...base, claims: [c] }))
        expect(r.participants.every((p) => p.lines.length === 0)).toBe(true)
        expect(status(r, 'x')).toMatchObject({ claimedNumerator: 0, state: 'under', assignedCents: 0 })
      })
    }

    it('accepts denominator equal to MAX_DENOMINATOR', () => {
      const r = computeSplit(state({ ...base, claims: [claim('x', 'a', 1, MAX_DENOMINATOR)] }))
      expect(line(r, 'a', 'x')!.denominator).toBe(MAX_DENOMINATOR)
    })

    it('null entries in claims', () => {
      const r = computeSplit(state({ ...base, claims: [null as unknown as Claim, claim('x', 'a', 1)] }))
      expect(line(r, 'a', 'x')!.cents).toBe(1000)
    })

    it('duplicates: the first claim for (item, participant) counts', () => {
      const r = computeSplit(state({ ...base, claims: [claim('x', 'a', 1, 2), claim('x', 'a', 1, 1)] }))
      expect(byId(r, 'a').lines).toHaveLength(1)
      expect(line(r, 'a', 'x')).toMatchObject({ numerator: 1, denominator: 2, cents: 500 })
      expect(status(r, 'x').state).toBe('under')
    })

    it('duplicate item ids: claims go to the first item', () => {
      const s = state({
        items: [item('x', 1, 1000, 0), item('x', 1, 500, 1)],
        participants: people('a'),
        claims: [claim('x', 'a', 1)],
      })
      const r = computeSplit(s)
      expect(r.items.map((i) => i.state)).toEqual(['exact', 'under'])
      expect(byId(r, 'a').itemsCents).toBe(1000)
    })
  })
})

// ---------- property test ----------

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

describe('computeSplit: properties', () => {
  it('holds the invariants on random bills', () => {
    const rnd = mulberry32(20261219)
    const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1))
    const pick = <T,>(xs: T[]): T => xs[int(0, xs.length - 1)]!
    let exactBills = 0

    for (let run = 0; run < 400; run++) {
      const items = Array.from({ length: int(0, 6) }, (_, i) =>
        item(`i${i}`, int(0, 6), rnd() < 0.1 ? 0 : int(1, 5000), int(0, 10)),
      )
      const participants = people(...Array.from({ length: int(0, 8) }, (_, i) => `p${i}`))
      const claims: Claim[] = []
      const makeExact = rnd() < 0.3
      if (makeExact) {
        // Split each item's quantity into random fractions across participants
        for (const it of items) {
          if (participants.length === 0 || it.quantity === 0) continue
          const d = int(1, 12)
          let left = it.quantity * d
          const shuffled = [...participants].sort(() => rnd() - 0.5)
          for (let k = 0; k < shuffled.length && left > 0; k++) {
            const n = k === shuffled.length - 1 ? left : int(1, left)
            claims.push(claim(it.id, shuffled[k]!.id, n, d))
            left -= n
          }
        }
      } else {
        const count = int(0, 25)
        for (let k = 0; k < count; k++) {
          const roll = rnd()
          const itemId = roll < 0.05 || items.length === 0 ? 'ghost' : pick(items).id
          const pid = roll > 0.95 || participants.length === 0 ? 'ghost' : pick(participants).id
          let num = int(1, 8)
          let den = int(1, MAX_DENOMINATOR)
          const bad = rnd()
          if (bad < 0.04) num = 0
          else if (bad < 0.08) den = MAX_DENOMINATOR + int(1, 5)
          else if (bad < 0.1) num = 1.5
          else if (bad < 0.12) den = -2
          claims.push(claim(itemId, pid, num, den))
        }
      }
      const s = state({ items, participants, claims, extraCents: rnd() < 0.2 ? 0 : int(-2000, 3000) })
      const r = computeSplit(s)

      // Reference: first valid claim per (item, participant), exact rationals.
      const firstItem = new Map<string, Item>()
      for (const it of [...items].sort((a, b) => a.position - b.position)) if (!firstItem.has(it.id)) firstItem.set(it.id, it)
      const valid = new Map<string, Claim>()
      for (const c of claims) {
        const ok =
          firstItem.has(c.itemId) &&
          participants.some((p) => p.id === c.participantId) &&
          Number.isInteger(c.numerator) && c.numerator >= 1 &&
          Number.isInteger(c.denominator) && c.denominator >= 1 && c.denominator <= MAX_DENOMINATOR
        const key = `${c.itemId}|${c.participantId}`
        if (ok && !valid.has(key)) valid.set(key, c)
      }

      const ints = [r.itemsTotalCents, r.billTotalCents, r.assignedCents, r.remainingCents]
      for (const p of r.participants) {
        ints.push(p.itemsCents, p.extraCents, p.totalCents, ...p.lines.map((l) => l.cents))
        expect(p.itemsCents).toBe(p.lines.reduce((a, l) => a + l.cents, 0))
        expect(p.totalCents).toBe(p.itemsCents + p.extraCents)
      }
      for (const st of r.items) ints.push(st.assignedCents, st.remainingCents)
      for (const x of ints) expect(Number.isInteger(x)).toBe(true)

      expect(r.participants.map((p) => p.participantId)).toEqual(participants.map((p) => p.id))
      expect(r.items).toHaveLength(items.length)

      for (const st of r.items) {
        const it = items.find((x) => x.id === st.itemId && x.quantity === st.quantity)!
        const lineValue = it.quantity * it.unitPriceCents
        expect(st.assignedCents + st.remainingCents).toBe(lineValue)
        const isFirst = firstItem.get(st.itemId) === it
        if (!isFirst) continue
        expect(lineSum(r, st.itemId)).toBe(st.assignedCents)

        const mine = [...valid.values()].filter((c) => c.itemId === st.itemId)
        let num = 0n
        let den = 1n
        for (const c of mine) {
          num = num * BigInt(c.denominator) + BigInt(c.numerator) * den
          den *= BigInt(c.denominator)
        }
        const q = BigInt(it.quantity) * den
        const expected = num === q ? 'exact' : num < q ? 'under' : 'over'
        expect(st.state).toBe(expected)
        expect(BigInt(st.claimedNumerator) * den).toBe(num * BigInt(st.claimedDenominator))
        if (expected === 'exact') expect(st.remainingCents).toBe(0)

        for (const c of mine) {
          const l = line(r, c.participantId, st.itemId)!
          expect(BigInt(l.numerator) * BigInt(c.denominator)).toBe(BigInt(c.numerator) * BigInt(l.denominator))
          expect(Math.abs(l.cents - (it.unitPriceCents * c.numerator) / c.denominator)).toBeLessThan(1)
        }
      }

      const extraUnclaimed = unclaimedExtra(r, s)
      // The unclaimed bucket gets its proportional share (within a cent).
      const claimedCents = r.participants.reduce((a, p) => a + p.itemsCents, 0)
      const bucket = Math.max(0, r.itemsTotalCents - claimedCents)
      const weightTotal = claimedCents + bucket
      if (weightTotal > 0) {
        expect(Math.abs(extraUnclaimed - (s.bill.extraCents * bucket) / weightTotal)).toBeLessThan(1)
        for (const p of r.participants)
          expect(Math.abs(p.extraCents - (s.bill.extraCents * p.itemsCents) / weightTotal)).toBeLessThan(1)
      } else {
        expect(r.participants.every((p) => p.extraCents === 0)).toBe(true)
      }
      expect(r.assignedCents + r.remainingCents).toBe(r.billTotalCents)
      if (r.items.length > 0 && r.items.every((i) => i.state === 'exact') && r.itemsTotalCents > 0) {
        exactBills++
        expect(r.remainingCents).toBe(0)
        expect(extraUnclaimed).toBe(0)
      }
    }
    expect(exactBills).toBeGreaterThan(20)
  })
})
