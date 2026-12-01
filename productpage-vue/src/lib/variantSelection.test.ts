import { describe, expect, it } from 'vitest'
import {
  NONE, canChoose, canClear, cheapestBuyable, choose, clearSelection, facetCodes, facetRows, facetsOf, isBuyable,
  isChoiceOpen, showsSelector, startSelection, valueKey, variantInAddress, type Facets, type Selection,
  type VariantLike,
} from './variantSelection'

// StatusId only to show that the selection does not read it.
type V = VariantLike & { PartNo: string; StatusId?: number }

// A variant with these facet values. Buyable unless told otherwise. The values
// are parametrics that are not lists, so the key is the Value itself; list
// values, keyed on ValueId, have tests of their own under valueKey.
function variant(partNo: string, facets: Facets, extra: Partial<V> = {}): V {
  return {
    PartNo: partNo,
    UniqueName: partNo.toLowerCase(),
    StatusId: 1,
    IsBuyable: true,
    Price: 100,
    VariantParametrics: Object.entries(facets).map(([Code, Value]) => ({ Code, Name: Code, Value })),
    ...extra,
  }
}

// Every chip the page shows, from facetRows as the page reads it. The tests
// click only these, so a chip facetRows drops is a chip no test can reach.
const allChips = (variants: V[]) =>
  facetRows(variants).flatMap(row => row.values.map(v => [row.code, v.key] as [string, string]))

const isShown = (variants: V[], code: string, key: string) =>
  allChips(variants).some(([c, k]) => c === code && k === key)

// Clicks in order, as the page does: only a chip the page shows, and not a
// disabled one, so a click on either fails the test instead of being ignored.
function click(variants: V[], selection: Selection<V>, ...chips: [string, string][]) {
  return chips.reduce((s, [code, key]) => {
    expect(isShown(variants, code, key), `${code}=${key} is shown`).toBe(true)
    expect(canChoose(variants, s, code, key), `${code}=${key} can be clicked`).toBe(true)
    return choose(variants, s, code, key)
  }, selection)
}

// The same without an expect per click, for the exhaustive loops.
function walk(variants: V[], selection: Selection<V>, chips: [string, string][]) {
  const shown = allChips(variants)
  return chips.reduce((s, [code, key]) => {
    if (!shown.some(([c, k]) => c === code && k === key)) throw new Error(`${code}=${key} is not shown`)
    if (!canChoose(variants, s, code, key)) throw new Error(`${code}=${key} cannot be clicked`)
    return choose(variants, s, code, key)
  }, selection)
}

const partNo = (s: Selection<V>) => s.variant?.PartNo ?? null

// The chips that select a variant: its value in every row, NONE where it has
// no facet - the same chips a link to it starts with.
const chipsOf = (variants: V[], target: V) =>
  Object.entries(startSelection(variants, target.UniqueName!).choices) as [string, string][]

// Devin's sparse catalog on the PR: every pair differs in two facets.
const sparse = [
  variant('BSM', { Color: 'black', Size: 'S', Finish: 'matte' }),
  variant('BLG', { Color: 'black', Size: 'L', Finish: 'gloss' }),
  variant('WSG', { Color: 'white', Size: 'S', Finish: 'gloss' }),
  variant('WLM', { Color: 'white', Size: 'L', Finish: 'matte' }),
]

// Every combination of the given values, one variant each. An undefined value
// is a variant without that facet.
function catalog(colors: (string | undefined)[], sizes: (string | undefined)[], finishes: (string | undefined)[]): Facets[] {
  return colors.flatMap(Color => sizes.flatMap(Size => finishes.map(Finish => {
    const f: Facets = {}
    if (Color !== undefined) f.Color = Color
    if (Size !== undefined) f.Size = Size
    if (Finish !== undefined) f.Finish = Finish
    return f
  })))
}

// Every sparse subset of these catalogs is tried. The later ones have variants
// without a facet, down to one with none at all (rule 6).
const catalogs: [string, Facets[]][] = [
  ['3 colors × 2 sizes × 2 finishes', catalog(['black', 'white', 'red'], ['S', 'L'], ['matte', 'gloss'])],
  ['2 colors × 2 sizes × finish or none', catalog(['black', 'white'], ['S', 'L'], ['matte', 'gloss', undefined])],
  ['color or none × 2 sizes × gloss or none', catalog(['black', 'white', undefined], ['S', 'L'], ['gloss', undefined])],
  ['color, size and finish, each or none', catalog(['red', undefined], ['M', undefined], ['gloss', undefined])],
]

// The variants of one subset of a catalog. With `someUnbuyable`, every fourth
// one cannot be bought.
function variantsOf(combos: Facets[], mask: number, someUnbuyable = false): V[] {
  return combos
    .filter((_, i) => mask & (1 << i))
    .map((f, i) => variant(Object.values(f).join('/') || 'none', f, someUnbuyable && i % 4 === 3 ? { IsBuyable: false } : {}))
}

// The buyable variants the chips and Clear selection reach from a state,
// used only while the selector shows.
function reachable(variants: V[], from: Selection<V>): Set<V> {
  const chips = allChips(variants)
  const seen = new Set<string>()
  const found = new Set<V>()
  const queue = [from]
  while (queue.length) {
    const s = queue.pop()!
    const id = JSON.stringify([s.choices, partNo(s)])
    if (seen.has(id)) continue
    seen.add(id)
    if (isBuyable(s.variant)) found.add(s.variant!)
    if (!showsSelector(variants, s)) continue
    if (canClear(s)) queue.push(clearSelection(variants))
    for (const [code, key] of chips) if (canChoose(variants, s, code, key)) queue.push(choose(variants, s, code, key))
  }
  return found
}

describe('start', () => {
  const variants = [
    variant('SINGLE', { Pack: '1' }, { UniqueName: 'hoof-oil-450-ml' }),
    variant('FOUR', { Pack: '4' }, { UniqueName: 'hoof-oil-450-ml-4-pack' }),
  ]

  it('selects the variant the address names, with its chips on', () => {
    const s = startSelection(variants, 'hoof-oil-450-ml-4-pack')
    expect(partNo(s)).toBe('FOUR')
    expect(s.choices).toEqual({ Pack: '4' })
  })

  it('matches the name case-insensitively, as Norce does', () => {
    expect(partNo(startSelection(variants, 'Hoof-Oil-450-ML-4-Pack'))).toBe('FOUR')
  })

  it('starts on the first buyable variant for the shared name', () => {
    const withUnbuyableFirst = [variant('GONE', { Pack: '2' }, { IsBuyable: false }), ...variants]
    expect(partNo(startSelection(withUnbuyableFirst, 'hoof-oil-leovet-450-ml'))).toBe('SINGLE')
  })

  // Devin, "Wrong variant on default-name links": a variant's default name in
  // another culture matches no UniqueName in Variants, and Norce's answer does
  // not say which variant it meant, so it opens like the shared name.
  it('opens a default name from another culture like the shared name', () => {
    const swedish = variants.map(v => ({ ...v, UniqueName: `hovolja-${v.UniqueName}` }))
    expect(partNo(startSelection(swedish, 'hoof-oil-450-ml-4-pack'))).toBe('SINGLE')
  })

  it('starts with nothing selected when nothing can be bought', () => {
    const s = startSelection([variant('GONE', { Pack: '2' }, { IsBuyable: false })], 'shared')
    expect(s).toEqual({ choices: {}, variant: null })
  })
})

describe('rule 1: a click on a value the buyable selected variant has does nothing', () => {
  it('keeps the selection as it is', () => {
    const s = startSelection(sparse, 'wlm')
    expect(choose(sparse, s, 'Size', 'L')).toBe(s)
  })

  // Devin on 4e63917: an active chip could hand the selection to another
  // variant that tied with it.
  it('keeps a linked variant when another one with the same values comes first', () => {
    const twins = [variant('FIRST', { Color: 'red' }), variant('LINKED', { Color: 'red' }), variant('BLUE', { Color: 'blue' })]
    const s = startSelection(twins, 'linked')
    expect(partNo(choose(twins, s, 'Color', 'red'))).toBe('LINKED')
  })
})

describe('rule 2: every buyable variant can be reached from any state', () => {
  // Devin on dd54c27, "Unreachable buyable variants in picker": from
  // black/S/matte, white/L/matte could not be reached.
  it("reaches every variant of Devin's sparse catalog: clear, then its values", () => {
    for (const target of sparse) {
      expect(partNo(click(sparse, clearSelection(sparse), ...chipsOf(sparse, target)))).toBe(target.PartNo)
    }
  })

  it('clears every chip whatever the state', () => {
    expect(clearSelection(sparse)).toEqual({ choices: {}, variant: null })
  })

  for (const [name, combos] of catalogs) {
    // Clear selection, then the target's chips, None included, in every order.
    it(`reaches every variant in every sparse ${name} catalog, in any click order`, () => {
      let paths = 0
      for (let mask = 1; mask < 1 << combos.length; mask++) {
        const variants = variantsOf(combos, mask)
        for (const target of variants) {
          // A variant with the same values as an earlier one is that one.
          const expected = variants.find(v => JSON.stringify(chipsOf(variants, v)) === JSON.stringify(chipsOf(variants, target)))
          for (const order of permutations(chipsOf(variants, target))) {
            if (walk(variants, clearSelection(variants), order).variant !== expected) {
              throw new Error(`${order.map(c => c.join('=')).join(', ')} missed ${target.PartNo}`)
            }
            paths++
          }
        }
      }
      expect(paths).toBeGreaterThan(30)
    }, 60_000)

    // Rule 2 as the page offers it: from every start - each variant's link and
    // the shared name - the chips and Clear selection, used only while the
    // selector shows, reach every buyable variant the chips can tell apart.
    it(`reaches every buyable variant from every start in every sparse ${name} catalog`, () => {
      for (let mask = 1; mask < 1 << combos.length; mask++) {
        const variants = variantsOf(combos, mask, true)
        const key = (v: V) => JSON.stringify(chipsOf(variants, v))
        const wanted = new Map<string, V>()
        for (const v of variants.filter(isBuyable)) if (!wanted.has(key(v))) wanted.set(key(v), v)

        const fromCleared = reachable(variants, clearSelection(variants))
        for (const start of [startSelection(variants, 'shared'), ...variants.map(v => startSelection(variants, v.UniqueName!))]) {
          const where = `${partNo(start)} in ${variants.map(v => v.PartNo).join(' ')}`
          if (!showsSelector(variants, start)) {
            // Hidden only on the one buyable variant there is.
            expect([...wanted.values()].map(v => v.PartNo), where).toEqual([partNo(start)])
            continue
          }
          expect(canClear(start), where).toBe(true)
          const reached = new Set(fromCleared)
          if (isBuyable(start.variant)) reached.add(start.variant!)
          for (const v of wanted.values()) if (!reached.has(v)) throw new Error(`${v.PartNo} unreachable from ${where}`)
        }
      }
    }, 120_000)
  }
})

describe('rule 3: a chip without a buyable combination cannot be clicked', () => {
  it('disables every other chip when no buyable variant differs in one facet', () => {
    const s = startSelection(sparse, 'bsm')
    const enabled = [['Color', 'white'], ['Size', 'L'], ['Finish', 'gloss']].filter(([c, k]) => canChoose(sparse, s, c, k))
    expect(enabled).toEqual([])
    expect(['Color', 'Size', 'Finish'].every(c => canChoose(sparse, s, c, s.choices[c]))).toBe(true)
  })

  // Copilot on 0cd8cb2: chips of a facet no buyable variant has were enabled.
  it('disables every chip when nothing can be bought', () => {
    const variants = [variant('A', { Color: 'red' }, { IsBuyable: false }), variant('B', { Color: 'blue' }, { Price: 0 })]
    const s = startSelection(variants, 'a')
    expect(canChoose(variants, s, 'Color', 'red')).toBe(false)
    expect(canChoose(variants, s, 'Color', 'blue')).toBe(false)
    expect(choose(variants, s, 'Color', 'blue')).toBe(s)
  })

  it('disables a size whose variant in this color cannot be bought', () => {
    const variants = [
      variant('S', { Size: 'S' }), variant('M', { Size: 'M' }, { IsBuyable: false }), variant('L', { Size: 'L' }),
    ]
    const s = startSelection(variants, 'l')
    expect(canChoose(variants, s, 'Size', 'M')).toBe(false)
    expect(partNo(click(variants, s, ['Size', 'S']))).toBe('S')
  })

  // From every state a shopper can reach, a click changes the clicked chip
  // and nothing else, and the selected variant has exactly the chips' values.
  it('never changes a chip the shopper did not click', () => {
    const combos = catalog(['black', 'white', 'red'], ['S', 'L'], ['matte', 'gloss', undefined])
    const variants = combos.filter((_, i) => i % 3 !== 1).map(f => variant(Object.values(f).join('/'), f))
    const chips = allChips(variants)
    const seen = new Set<string>()
    const queue: Selection<V>[] = [clearSelection(variants), ...variants.map(v => startSelection(variants, v.UniqueName!))]
    while (queue.length) {
      const s = queue.pop()!
      const id = JSON.stringify([s.choices, partNo(s)])
      if (seen.has(id)) continue
      seen.add(id)
      for (const [code, key] of chips) {
        if (!canChoose(variants, s, code, key)) continue
        const next = choose(variants, s, code, key)
        if (next === s) continue
        expect(next.choices).toEqual({ ...s.choices, [code]: key })
        if (next.variant) expect(Object.fromEntries(chipsOf(variants, next.variant))).toEqual(next.choices)
        queue.push(next)
      }
    }
    expect(seen.size).toBeGreaterThan(20)
  })
})

describe('rule 4: a linked variant starts selected, and a color change keeps the size', () => {
  // Devin on 6d27103, "Color changes discard the linked size", and Copilot on
  // 6d27103: green/L, then XL, gave black/XL.
  const jackets = [
    variant('RED-S', { Color: 'red', Size: 'S' }),
    variant('BLUE-L', { Color: 'blue', Size: 'L' }),
    variant('BLACK-XL', { Color: 'black', Size: 'XL' }),
    variant('RED-L', { Color: 'red', Size: 'L' }),
    variant('BLUE-XL', { Color: 'blue', Size: 'XL' }),
  ]

  it('shows the linked variant\'s values', () => {
    expect(startSelection(jackets, 'blue-l').choices).toEqual({ Color: 'blue', Size: 'L' })
  })

  it('keeps the size when the color changes', () => {
    expect(partNo(click(jackets, startSelection(jackets, 'blue-l'), ['Color', 'red']))).toBe('RED-L')
  })

  it('keeps the color when the size changes', () => {
    expect(partNo(click(jackets, startSelection(jackets, 'blue-l'), ['Size', 'XL']))).toBe('BLUE-XL')
  })

  it('disables a color that lacks the size instead of changing the size', () => {
    expect(canChoose(jackets, startSelection(jackets, 'blue-l'), 'Color', 'black')).toBe(false)
  })
})

describe('rule 5: a linked variant that cannot be bought is left at the first click', () => {
  // Devin on 1bc466a, "Enabled chips leave unavailable variants selected".
  const variants = [
    variant('RED-M', { Color: 'red', Size: 'M' }, { IsBuyable: false }),
    variant('BLUE-M', { Color: 'blue', Size: 'M' }),
    variant('RED-L', { Color: 'red', Size: 'L' }),
  ]
  const linked = startSelection(variants, 'red-m')

  it('starts on it, with its chips on', () => {
    expect(partNo(linked)).toBe('RED-M')
    expect(linked.choices).toEqual({ Color: 'red', Size: 'M' })
  })

  it('moves to the buyable variant with the clicked value', () => {
    expect(partNo(click(variants, linked, ['Color', 'blue']))).toBe('BLUE-M')
    expect(partNo(click(variants, linked, ['Size', 'L']))).toBe('RED-L')
  })

  // Devin expected M to give blue/M. That would change the color the shopper
  // sees without a click on it, which rule 3 rules out, so M is disabled: no
  // buyable variant is red/M.
  it('disables its own chips when no buyable variant has the same values', () => {
    expect(canChoose(variants, linked, 'Size', 'M')).toBe(false)
    expect(canChoose(variants, linked, 'Color', 'red')).toBe(false)
  })

  it('moves to a buyable twin when its own chip is clicked', () => {
    const twins = [...variants, variant('RED-M-2', { Color: 'red', Size: 'M' })]
    expect(partNo(click(twins, startSelection(twins, 'red-m'), ['Size', 'M']))).toBe('RED-M-2')
  })
})

describe('rule 6: a variant without a facet has its None chip on in that row', () => {
  // Devin on 0cd8cb2, "Missing options override selected chips": with Finish
  // before Color, black/S without a finish, then L, gave white/L.
  const variants = [
    variant('B-S', { Color: 'black', Size: 'S' }),
    variant('B-L-GLOSS', { Finish: 'gloss', Color: 'black', Size: 'L' }),
    variant('W-L', { Color: 'white', Size: 'L' }),
  ]
  const start = startSelection(variants, 'b-s')

  it('starts with None on in the row it lacks', () => {
    expect(start.choices).toEqual({ Color: 'black', Size: 'S', Finish: NONE })
  })

  it('never switches the color for a size: L is disabled, since no black/L lacks a finish', () => {
    expect(canChoose(variants, start, 'Size', 'L')).toBe(false)
  })

  it('is reached with None like any other value', () => {
    const s = click(variants, clearSelection(variants), ['Color', 'white'], ['Size', 'L'])
    expect(s.variant).toBeNull()
    expect(partNo(click(variants, s, ['Finish', NONE]))).toBe('W-L')
  })

  it('never matches a chip with a value in the row it lacks', () => {
    const glossy = click(variants, clearSelection(variants), ['Finish', 'gloss'])
    expect(canChoose(variants, glossy, 'Color', 'white')).toBe(false)
  })

  // Devin's flag on a5cb324 and Copilot on 99b7023: variants that differ only
  // in whether they have a facet hid the selector, and one could not be reached.
  describe('when variants differ only in having a facet', () => {
    const bare = [variant('PLAIN', {}), variant('RED', { Color: 'red' })]
    const finish = [variant('GLOSS', { Color: 'black', Finish: 'gloss' }), variant('BLACK', { Color: 'black' })]

    it('shows the selector on either of them', () => {
      for (const vs of [bare, finish]) {
        for (const v of vs) expect(showsSelector(vs, startSelection(vs, v.UniqueName!))).toBe(true)
      }
    })

    it('reaches the other one with a single click', () => {
      expect(partNo(click(bare, startSelection(bare, 'plain'), ['Color', 'red']))).toBe('RED')
      expect(partNo(click(bare, startSelection(bare, 'red'), ['Color', NONE]))).toBe('PLAIN')
      expect(partNo(click(finish, startSelection(finish, 'gloss'), ['Finish', NONE]))).toBe('BLACK')
      expect(partNo(click(finish, startSelection(finish, 'black'), ['Finish', 'gloss']))).toBe('GLOSS')
    })

    it('reaches both after Clear selection', () => {
      expect(partNo(click(bare, clearSelection(bare), ['Color', NONE]))).toBe('PLAIN')
      expect(partNo(click(bare, clearSelection(bare), ['Color', 'red']))).toBe('RED')
      expect(partNo(click(finish, clearSelection(finish), ['Finish', NONE], ['Color', 'black']))).toBe('BLACK')
      expect(partNo(click(finish, clearSelection(finish), ['Color', 'black'], ['Finish', 'gloss']))).toBe('GLOSS')
    })
  })
})

describe('showsSelector: whether there is a buyable variant to go to', () => {
  // Copilot on a5cb324: a linked variant that cannot be bought, with a buyable
  // twin with the same values, hid the selector, since no facet differs.
  it('shows it for a linked variant that cannot be bought, next to a buyable twin', () => {
    const twins = [variant('RED-M', { Color: 'red', Size: 'M' }, { IsBuyable: false }), variant('RED-M-2', { Color: 'red', Size: 'M' })]
    const linked = startSelection(twins, 'red-m')
    expect(showsSelector(twins, linked)).toBe(true)
    expect(partNo(click(twins, linked, ['Color', 'red']))).toBe('RED-M-2')
    // Devin and Copilot on 00ead70: after Clear selection nothing was selected,
    // the selector hid again, and with it the chips that lead to the twin.
    const cleared = clearSelection(twins)
    expect(showsSelector(twins, cleared)).toBe(true)
    expect(partNo(click(twins, cleared, ['Size', 'M'], ['Color', 'red']))).toBe('RED-M-2')
  })

  it('shows it, with Clear selection, when no variant has facets at all', () => {
    const plain = [variant('FOUR', {}, { IsBuyable: false }), variant('SINGLE', {})]
    const linked = startSelection(plain, 'four')
    expect(showsSelector(plain, linked)).toBe(true)
    expect(canClear(linked)).toBe(true)
    expect(partNo(clearSelection(plain))).toBe('SINGLE')
  })

  it('hides it on the only buyable variant, or when nothing can be bought', () => {
    const twins = [variant('A', { Color: 'red' }), variant('B', { Color: 'red' }, { IsBuyable: false })]
    expect(showsSelector(twins, startSelection(twins, 'a'))).toBe(false)
    const others = [variant('A', { Color: 'red' }), variant('B', { Color: 'blue' }, { IsBuyable: false })]
    expect(showsSelector(others, startSelection(others, 'a'))).toBe(false)
    const none = [variant('A', { Color: 'red' }, { Price: 0 })]
    expect(showsSelector(none, startSelection(none, 'a'))).toBe(false)
  })

  // The hoof oil on the open demo: a single bottle and a 4-pack, both without
  // VariantParametrics. The chips cannot tell them apart, so there is nothing
  // to show; each is reached by its own link.
  it('hides it between buyable variants the chips cannot tell apart', () => {
    const hoofOil = [variant('SINGLE', {}), variant('FOUR', {})]
    expect(showsSelector(hoofOil, startSelection(hoofOil, 'four'))).toBe(false)
  })
})

// Copilot and Devin on 6caa811: a parametric left empty on every variant made
// a row of one disabled None chip, since the page built its rows on its own.
describe('facetRows: the rows the page shows', () => {
  it('has a row for each facet the selection knows, and none for an empty parametric', () => {
    const variants = [
      variant('A', { Color: 'red', Note: '' }),
      variant('B', { Color: 'blue', Note: '' }),
      variant('C', { Note: '' }),
    ]
    const rows = facetRows(variants)
    expect(rows.map(r => r.code)).toEqual(facetCodes(variants))
    expect(rows).toEqual([{ code: 'Color', name: 'Color', values: [
      { key: 'blue', name: 'blue' }, { key: 'red', name: 'red' }, { key: NONE, name: '' },
    ] }])
  })

  it('shows no chip the selection cannot choose in some state', () => {
    for (const [, combos] of catalogs) {
      const variants = variantsOf(combos, (1 << combos.length) - 1)
      const shown = facetRows(variants).flatMap(r => r.values.map(v => `${r.code}=${v.key}`))
      const choosable = shown.filter(c => {
        const [code, key] = c.split('=')
        return canChoose(variants, clearSelection(variants), code, key)
      })
      expect(choosable).toEqual(shown)
    }
  })
})

// Copilot on a5cb324: the basket button read only IsBuyable. It uses
// isBuyable, the chips' own test.
describe('isBuyable, for the chips and the basket button alike', () => {
  it("needs Norce's IsBuyable and a price above 0", () => {
    expect(isBuyable(variant('OK', {}))).toBe(true)
    expect(isBuyable(variant('FREE', {}, { Price: 0 }))).toBe(false)
    expect(isBuyable(variant('UNPRICED', {}, { Price: null }))).toBe(false)
    expect(isBuyable(variant('BLOCKED', {}, { IsBuyable: false }))).toBe(false)
    expect(isBuyable(variant('UNKNOWN', {}, { IsBuyable: null }))).toBe(false)
    expect(isBuyable(null)).toBe(false)
  })

  // PEX-901: isBuyable required StatusId 1, so an Expiring item (status 3),
  // which Norce still sells until its stock runs out, could not be bought. The
  // open demo's winter jacket in green/L opened with the button off.
  it('lets an Expiring item be bought, as Norce does', () => {
    expect(isBuyable(variant('EXPIRING', {}, { StatusId: 3 }))).toBe(true)
  })

  it('reads IsBuyable, not the status', () => {
    expect(isBuyable(variant('ACTIVE-BLOCKED', {}, { StatusId: 1, IsBuyable: false }))).toBe(false)
  })

  it('lets the chips select and reach an Expiring variant', () => {
    const jacket = [
      variant('GREEN-M', { Color: 'green', Size: 'M' }),
      variant('GREEN-L', { Color: 'green', Size: 'L' }, { StatusId: 3 }),
      variant('BLACK-L', { Color: 'black', Size: 'L' }),
    ]
    const linked = startSelection(jacket, 'green-l')
    expect(partNo(linked)).toBe('GREEN-L')
    expect(isBuyable(linked.variant)).toBe(true)
    expect(partNo(click(jacket, startSelection(jacket, 'green-m'), ['Size', 'L']))).toBe('GREEN-L')
    expect(partNo(click(jacket, clearSelection(jacket), ['Size', 'L'], ['Color', 'green']))).toBe('GREEN-L')
    expect(partNo(startSelection([jacket[1]], 'shared'))).toBe('GREEN-L')
    expect(cheapestBuyable([{ ...jacket[1], PriceIncVat: 125 }])?.PartNo).toBe('GREEN-L')
  })
})

// PEX-901: a language switch from a variant without a name in the new culture
// went to the product list. /api/uniquename now answers with the product's name
// and the variant's Id, which the page puts in the address as ?variant=<Id>.
describe('variantInAddress: the variant an address names', () => {
  const jacket = [
    variant('GREEN-M', { Color: 'green', Size: 'M' }, { Id: 11, UniqueName: 'jacket-green-m' }),
    variant('GREEN-L', { Color: 'green', Size: 'L' }, { Id: 12, UniqueName: null }),
  ]

  it('is the variant by its own name', () => {
    expect(variantInAddress(jacket, 'jacket-green-m')?.PartNo).toBe('GREEN-M')
    expect(variantInAddress(jacket, 'jacket-green-m', 12)?.PartNo).toBe('GREEN-M')
  })

  it('is the variant by its Id on the shared name, when it has no name', () => {
    expect(variantInAddress(jacket, 'jacket', 12)?.PartNo).toBe('GREEN-L')
  })

  it('is none for the shared name alone, or an Id that is no variant of it', () => {
    expect(variantInAddress(jacket, 'jacket')).toBeNull()
    expect(variantInAddress(jacket, 'jacket', 99)).toBeNull()
  })

  it('is where the page starts, with its chips on', () => {
    const s = startSelection(jacket, 'jacket', 12)
    expect(partNo(s)).toBe('GREEN-L')
    expect(s.choices).toEqual({ Color: 'green', Size: 'L' })
    expect(partNo(startSelection(jacket, 'jacket', 99))).toBe('GREEN-M')
  })
})

// PEX-901: after Clear selection and a click in one of two rows, the stock line
// showed the whole product's stock next to a From price for the chips that were
// on. The page hides PartNo and stock while isChoiceOpen.
describe('isChoiceOpen: the chips name no variant yet', () => {
  const jacket = [
    variant('GREEN-M', { Color: 'green', Size: 'M' }),
    variant('BLACK-L', { Color: 'black', Size: 'L' }),
  ]

  it('is open after Clear selection, and while some rows are still open', () => {
    const cleared = clearSelection(jacket)
    expect(isChoiceOpen(jacket, cleared)).toBe(true)
    expect(isChoiceOpen(jacket, click(jacket, cleared, ['Color', 'green']))).toBe(true)
  })

  it('is closed once every row has a chip on', () => {
    const chosen = click(jacket, clearSelection(jacket), ['Color', 'green'], ['Size', 'M'])
    expect(isChoiceOpen(jacket, chosen)).toBe(false)
    expect(isChoiceOpen(jacket, startSelection(jacket, 'black-l'))).toBe(false)
  })

  it('is never open for a product without variants', () => {
    expect(isChoiceOpen([], { choices: {}, variant: null })).toBe(false)
  })
})

// Devin on a5cb324: with no variant selected the page struck through the
// root's price ex VAT. It shows the cheapest buyable variant's price instead.
describe('cheapestBuyable', () => {
  it('is the buyable variant with the lowest price incl. VAT', () => {
    const variants = [
      variant('DEAR', {}, { PriceIncVat: 300 } as any),
      variant('GONE', {}, { PriceIncVat: 50, IsBuyable: false } as any),
      variant('CHEAP', {}, { PriceIncVat: 125 } as any),
    ]
    expect(cheapestBuyable(variants)?.PartNo).toBe('CHEAP')
    expect(cheapestBuyable([variants[1]])).toBeNull()
  })

  // Devin on 00ead70: with Blue on, the "From" price was a cheaper red one's.
  it('has every chip that is on', () => {
    const variants = [
      variant('RED-S', { Color: 'red', Size: 'S' }, { PriceIncVat: 100 } as any),
      variant('BLUE-S', { Color: 'blue', Size: 'S' }, { PriceIncVat: 200 } as any),
      variant('BLUE-L', { Color: 'blue', Size: 'L' }, { PriceIncVat: 150 } as any),
    ]
    expect(cheapestBuyable(variants, { Color: 'blue' })?.PartNo).toBe('BLUE-L')
    expect(cheapestBuyable(variants, { Color: 'blue', Size: 'S' })?.PartNo).toBe('BLUE-S')
  })
})

// PEX-901: valueKey read ValueKey ?? Value ?? ValueId ?? ValueCode. ValueKey and
// ValueCode are not Norce fields, so a list value was keyed on Value, its text
// in the requested culture.
describe('valueKey: a list value is keyed on ValueId', () => {
  const color = (Value: string, ValueId: number) => ({ Code: 'p_color', Name: 'Color', Value, ValueId })

  it('gives the same key in every culture', () => {
    expect(valueKey(color('Grön', 31))).toBe(valueKey(color('Green', 31)))
    expect(valueKey(color('Green', 31))).toBe('31')
  })

  it('tells two values with the same text apart', () => {
    expect(valueKey(color('Green', 31))).not.toBe(valueKey(color('Green', 33)))
  })

  it('keys a parametric that is not a list on its Value', () => {
    expect(valueKey({ Code: 'p_length', Value: '120 cm', ValueId: null })).toBe('120 cm')
  })

  it('selects the same variant and chips in either culture', () => {
    const jacket = (green: string, black: string) => [
      { PartNo: 'GREEN', UniqueName: 'green', IsBuyable: true, Price: 100, VariantParametrics: [color(green, 31)] },
      { PartNo: 'BLACK', UniqueName: 'black', IsBuyable: true, Price: 100, VariantParametrics: [color(black, 32)] },
    ]
    const sv = startSelection(jacket('Grön', 'Svart'), 'black')
    const en = startSelection(jacket('Green', 'Black'), 'black')
    expect(sv.choices).toEqual(en.choices)
    expect(facetRows(jacket('Grön', 'Svart'))[0].values).toEqual([{ key: '31', name: 'Grön' }, { key: '32', name: 'Svart' }])
  })
})

// PEX-909: a multi-select has no ValueId, so it was keyed on Value, the texts
// of its values in the requested culture. Norce gives their ids in ValueIdSeed,
// and an empty ValueIdSeed for every parametric that is not a multi-select.
describe('valueKey: a multi-select is keyed on the ids in ValueIdSeed', () => {
  const material = (Value: string, ValueIdSeed: string) =>
    ({ Code: 'p_material', Name: 'Material', Value, ValueId: null, ValueIdSeed })

  it('gives the same key in every culture', () => {
    expect(valueKey(material('Bomull, Siden', '50, 60'))).toBe(valueKey(material('Cotton, Silk', '50, 60')))
    expect(valueKey(material('Cotton, Silk', '50, 60'))).toBe('50,60')
  })

  it('tells two sets of values with the same text apart', () => {
    expect(valueKey(material('Cotton, Silk', '50, 60'))).not.toBe(valueKey(material('Cotton, Silk', '50, 61')))
  })

  it('gives the same values the same key in either order', () => {
    expect(valueKey(material('Silk, Cotton', '60, 50'))).toBe(valueKey(material('Cotton, Silk', '50, 60')))
  })

  it('keys a parametric with an empty ValueIdSeed on its Value', () => {
    expect(valueKey({ Code: 'p_length', Value: '120 cm', ValueId: null, ValueIdSeed: '' })).toBe('120 cm')
  })

  it('selects the same variant and chips in either culture', () => {
    const shirt = (blend: string, cotton: string) => [
      { PartNo: 'BLEND', UniqueName: 'blend', IsBuyable: true, Price: 100, VariantParametrics: [material(blend, '50, 60')] },
      { PartNo: 'COTTON', UniqueName: 'cotton', IsBuyable: true, Price: 100, VariantParametrics: [material(cotton, '50')] },
    ]
    const sv = startSelection(shirt('Bomull, Siden', 'Bomull'), 'blend')
    const en = startSelection(shirt('Cotton, Silk', 'Cotton'), 'blend')
    expect(sv.choices).toEqual(en.choices)
    expect(sv.variant?.PartNo).toBe('BLEND')
    expect(facetRows(shirt('Bomull, Siden', 'Bomull'))[0].values)
      .toEqual([{ key: '50', name: 'Bomull' }, { key: '50,60', name: 'Bomull, Siden' }])
  })
})

function permutations<T>(items: T[]): T[][] {
  if (items.length <= 1) return [items]
  return items.flatMap((item, i) => permutations([...items.slice(0, i), ...items.slice(i + 1)]).map(rest => [item, ...rest]))
}
