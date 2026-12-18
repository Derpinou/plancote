// SPDX-License-Identifier: AGPL-3.0-or-later — see ADDITIONAL-TERMS
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const keys = (o: object, p = ''): string[] =>
  Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v, `${p}${k}.`) : [`${p}${k}`])).sort()
const load = (l: string) => JSON.parse(readFileSync(`i18n/locales/${l}.json`, 'utf8'))

it('every locale has exactly the French keys', () => {
  const ref = keys(load('fr'))
  for (const l of ['en', 'de', 'es']) expect(keys(load(l)), l).toEqual(ref)
})
