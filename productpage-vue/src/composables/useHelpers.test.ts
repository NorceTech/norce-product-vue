import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

// PEX-940: an import through Norce Connect sets a file's Path to the name of
// the file it downloaded. fileUrl preferred Path, so a PDF button on an
// imported product opened a file name instead of the file.
//
// The media host is read when the module loads, so it is set before the import.
const HOST = 'https://norce-open-demo.playground.cdn-norce.tech'
let fileUrl: typeof import('./useHelpers').fileUrl

beforeAll(async () => {
  vi.stubEnv('VITE_MEDIA_CDN_HOST', HOST)
  ;({ fileUrl } = await import('./useHelpers'))
})

afterAll(() => {
  vi.unstubAllEnvs()
})

describe('fileUrl', () => {
  it('addresses a stored file by its Key, whatever its Path holds', () => {
    expect(fileUrl({ Type: 3, Key: 'c5b1eb12-e9ce-494b-985d-8253d17e93c3', Path: 'datasheet.pdf' }))
      .toBe(`${HOST}/c5b1eb12-e9ce-494b-985d-8253d17e93c3`)
  })

  it("takes an embedded file's address from its Path", () => {
    expect(fileUrl({ Type: 6, Key: null, Path: 'https://www.youtube.com/watch?v=-_eNKFw9HRA' }))
      .toBe('https://www.youtube.com/watch?v=-_eNKFw9HRA')
  })

  it('gives a stored file without a Key no address, rather than its Path', () => {
    expect(fileUrl({ Type: 3, Key: null, Path: 'datasheet.pdf' })).toBe('')
  })
})
