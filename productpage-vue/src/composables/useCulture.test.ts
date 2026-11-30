import { describe, expect, it } from 'vitest'
import { useCulture } from './useCulture'

// PEX-901, Devin on 4689805: a language switch to a shared name that was the
// old culture's variant name kept the page mounted, and Back to the variant's
// address ran the lookup on the new culture's product, where the name meant no
// variant. Only the selector's own navigation is a switch to look up.
describe('lastNavigationFromSelector', () => {
  const { markSelectorSwitch, settleNavigation, lastNavigationFromSelector } = useCulture()

  it("is the selector's navigation, and only that one", () => {
    markSelectorSwitch()
    settleNavigation()
    expect(lastNavigationFromSelector()).toBe(true)
    // The product page's own router.replace, or Back after it.
    settleNavigation()
    expect(lastNavigationFromSelector()).toBe(false)
  })

  it('is not Back or Forward', () => {
    settleNavigation()
    expect(lastNavigationFromSelector()).toBe(false)
  })
})
