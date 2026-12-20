import { describe, expect, it } from 'vitest'

import { menuPlugin, resolveMenu, sortSections, type StoredMenu } from '../src/index.js'
import { safeHref } from '../src/resolve.js'

const routes = [
  { value: 'taxa', label: 'Taxonomy', href: '/taxa' },
  { value: 'climate', label: 'Climate', href: '/climate' },
  { value: 'library', label: 'Library', href: '/library' },
  { value: 'shop', label: 'Shop', href: '/shop', when: ['shopOpen'] },
  { value: 'orders', label: 'My Orders', href: '/my-orders' },
  { value: 'gifts', label: 'My Contributions', href: '/my-contributions' },
  { value: 'admin', label: 'Admin', href: '/admin' },
]
const menu: StoredMenu = {
  items: [
    {
      type: 'dropdown',
      label: 'Learn',
      sortItems: true,
      children: [
        { route: 'taxa', icon: 'network' },
        { route: 'climate', icon: '🌡️' },
        { route: 'library' },
      ],
    },
    { route: 'shop' },
    {
      type: 'dropdown',
      label: 'My Account',
      audience: 'signedIn',
      sortItems: true,
      children: [
        { type: 'heading', label: 'Commerce' },
        { route: 'orders' },
        { route: 'gifts' },
        { type: 'heading', label: 'Account' },
        { route: 'admin', when: ['staff'] },
        { type: 'heading', label: 'Empty' },
      ],
    },
    { linkType: 'doc', doc: { relationTo: 'pages', value: { title: 'Support', path: '/support' } }, appearance: 'button' },
    { linkType: 'doc', doc: { relationTo: 'pages', value: 'unreadable-id' } },
  ],
}

describe('resolveMenu', () => {
  it('sorts within sections, keeps headings in place and drops empty ones', () => {
    const r = resolveMenu(menu, { routes, signedIn: true, conditions: {} })
    const labels = r.items.map((i) => (i.kind === 'dropdown' ? [i.label, i.items.map((c) => c.label)] : i.label))
    expect(labels).toEqual([['Learn', ['Climate', 'Library', 'Taxonomy']], ['My Account', ['Commerce', 'My Contributions', 'My Orders']], 'Support'])
  })

  it('applies audience and conditions (route conditions included)', () => {
    const out = resolveMenu(menu, { routes, signedIn: false, conditions: { shopOpen: true } })
    expect(out.items.map((i) => i.label)).toEqual(['Learn', 'Shop', 'Support'])
    const staff = resolveMenu(menu, { routes, signedIn: true, conditions: { staff: true } })
    const account = staff.items.find((i) => i.label === 'My Account')
    expect(account?.kind === 'dropdown' && account.items.map((c) => c.label)).toEqual(['Commerce', 'My Contributions', 'My Orders', 'Account', 'Admin'])
  })

  it('uses translated route labels and the visitor’s language for order', () => {
    const de: Record<string, string> = { taxa: 'Taxonomie', climate: 'Klima', library: 'Bibliothek' }
    const r = resolveMenu(menu, { routes, locale: 'de', routeLabel: (x) => de[x.value] })
    const learn = r.items[0]
    expect(learn?.kind === 'dropdown' && learn.items.map((c) => [c.label, c.icon])).toEqual([
      ['Bibliothek', null],
      ['Klima', '🌡️'],
      ['Taxonomie', 'network'],
    ])
  })

  it('sorts everything with sortAll', () => {
    const r = resolveMenu({ ...menu, sortAll: true, items: menu.items!.map((i) => ({ ...i, sortItems: false })) }, { routes, signedIn: true })
    expect(r.items.map((i) => i.label)).toEqual(['Learn', 'My Account', 'Support'])
    expect(r.items[0]?.kind === 'dropdown' && r.items[0].items[0]?.label).toBe('Climate')
  })
})

describe('menuPlugin', () => {
  it('adds the collection with route and condition options', () => {
    const config = menuPlugin({ routes, conditions: [{ value: 'staff', label: 'Staff' }], linkCollections: ['pages'] })({ collections: [] } as never)
    const c = config.collections!.find((x) => x.slug === 'menus')!
    const json = JSON.stringify(c.fields)
    for (const s of ['"route"', '"doc"', '"when"', '"children"', '"sortAll"', '"topLevelIcons"', '"icon"']) expect(json).toContain(s)
  })
})

describe('resolveMenu: visibility fails closed', () => {
  it('treats unknown or missing conditions as false, for entries, children and dropdowns', () => {
    const m: StoredMenu = {
      items: [
        { route: 'taxa', when: ['neverSet'] },
        { type: 'dropdown', label: 'Staff', when: ['staff'], children: [{ route: 'climate' }] },
        { type: 'dropdown', label: 'Learn', children: [{ route: 'climate', when: ['staff'] }, { route: 'library' }] },
      ],
    }
    const out = resolveMenu(m, { routes })
    expect(out.items.map((i) => i.label)).toEqual(['Learn'])
    expect(out.items[0]?.kind === 'dropdown' && out.items[0].items.map((c) => c.label)).toEqual(['Library'])
    // A condition that is present but not exactly true still hides the entry.
    expect(resolveMenu(m, { routes, conditions: { neverSet: 1 as never } }).items.map((i) => i.label)).toEqual(['Learn'])
  })

  it('hides signed-out entries from signed-in people, and a hidden dropdown hides its children', () => {
    const m: StoredMenu = {
      items: [
        { route: 'library', audience: 'signedOut', label: 'Sign up' },
        { type: 'dropdown', label: 'Account', audience: 'signedIn', children: [{ route: 'orders' }] },
      ],
    }
    expect(resolveMenu(m, { routes, signedIn: true }).items.map((i) => i.label)).toEqual(['Account'])
    expect(resolveMenu(m, { routes, signedIn: false }).items.map((i) => i.label)).toEqual(['Sign up'])
    expect(resolveMenu(m, { routes }).items.map((i) => i.label)).toEqual(['Sign up'])
  })

  it('keeps a route’s own conditions even when the entry sets none', () => {
    const m: StoredMenu = { items: [{ route: 'shop', audience: 'everyone', when: [] }] }
    expect(resolveMenu(m, { routes, conditions: { staff: true } }).items).toEqual([])
    expect(resolveMenu(m, { routes, conditions: { shopOpen: true } }).items.map((i) => i.label)).toEqual(['Shop'])
  })
})

describe('resolveMenu: link targets', () => {
  it('drops unknown routes, empty URLs and documents without an href', () => {
    const m: StoredMenu = {
      items: [
        { route: 'gone' },
        { linkType: 'url', url: '   ' },
        { linkType: 'doc', doc: { relationTo: 'pages', value: { title: 'No path' } } },
        { linkType: 'doc', doc: { relationTo: 'pages', value: { name: 'About', slug: 'about' } } },
        { linkType: 'url', url: ' https://example.org/a ', newTab: true },
      ],
    }
    const out = resolveMenu(m, { routes })
    expect(out.items).toEqual([
      { kind: 'link', id: '3', label: 'About', href: '/about', icon: null, newTab: false, appearance: 'link' },
      { kind: 'link', id: '4', label: 'https://example.org/a', href: 'https://example.org/a', icon: null, newTab: true, appearance: 'link' },
    ])
  })

  it('drops dropdowns without a label or without any visible link, and handles a missing menu', () => {
    const m: StoredMenu = {
      items: [
        { type: 'dropdown', label: '  ', children: [{ route: 'taxa' }] },
        { type: 'dropdown', label: 'Only headings', children: [{ type: 'heading', label: 'A' }, { route: 'admin', when: ['staff'] }] },
      ],
    }
    expect(resolveMenu(m, { routes }).items).toEqual([])
    expect(resolveMenu(null)).toEqual({ topLevelIcons: 'hide', items: [] })
  })
})

describe('menuPlugin: options', () => {
  const field = (fields: unknown[], name: string): Record<string, any> | undefined => { // eslint-disable-line @typescript-eslint/no-explicit-any
    for (const f of fields as Record<string, any>[]) { // eslint-disable-line @typescript-eslint/no-explicit-any
      if (f.name === name) return f
      const inner = f.fields && field(f.fields, name)
      if (inner) return inner
    }
    return undefined
  }

  it('reads publicly and passes the site’s write access through unchanged', () => {
    const isAdmin = () => false
    const c = menuPlugin({ access: { create: isAdmin, update: isAdmin, delete: isAdmin } })({ collections: [] } as never).collections![0]!
    expect((c.access!.read as () => boolean)()).toBe(true)
    expect(c.access).toMatchObject({ create: isAdmin, update: isAdmin, delete: isAdmin })
    const locked = menuPlugin({ access: { read: isAdmin } })({ collections: [] } as never).collections![0]!
    expect(locked.access!.read).toBe(isAdmin)
  })

  it('requires labels on dropdowns and headings only', () => {
    const c = menuPlugin({ routes })({ collections: [] } as never).collections![0]!
    const validate = field(c.fields, 'label')!.validate as (v: unknown, a: { siblingData: Record<string, unknown> }) => true | string
    expect(validate('', { siblingData: { type: 'dropdown' } })).toMatch(/label is needed/)
    expect(validate('  ', { siblingData: { type: 'heading' } })).toMatch(/label is needed/)
    expect(validate('', { siblingData: { type: 'link' } })).toBe(true)
    expect(validate('Learn', { siblingData: { type: 'dropdown' } })).toBe(true)
  })

  it('localizes labels when the site is localized, and applies slug, group and overrides', () => {
    const plain = menuPlugin()({ collections: [] } as never).collections![0]!
    expect(field(plain.fields, 'label')!.localized).toBe(false)
    const c = menuPlugin({ slug: 'navs', group: 'Layout', overrides: (x) => ({ ...x, admin: { ...x.admin, hidden: true } }) })({ collections: [], localization: { locales: ['en', 'de'], defaultLocale: 'en' } } as never).collections![0]!
    expect(c.slug).toBe('navs')
    expect(c.admin).toMatchObject({ group: 'Layout', hidden: true })
    expect(field(c.fields, 'label')!.localized).toBe(true)
  })
})

describe('resolveMenu: from the first test audit', () => {
  it('drops a document link when docHref says there is no URL, instead of guessing one', () => {
    const m: StoredMenu = { items: [{ linkType: 'doc', doc: { relationTo: 'pages', value: { title: 'Draft', slug: 'draft', path: '/draft' } } }] }
    expect(resolveMenu(m, { routes, docHref: () => null }).items).toEqual([])
    expect(resolveMenu(m, { routes, docHref: () => undefined }).items).toEqual([])
    expect(resolveMenu(m, { routes, docHref: (d) => String(d.path) }).items).toHaveLength(1)
  })

  it('drops links a browser would run or send off-site by trickery, and keeps ordinary ones', () => {
    const bad = ['javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,x', 'vbscript:x', '//evil.example', '/\\evil.example', 'java\tscript:x', 'not a url']
    const good = ['/about', '#top', '?q=1', 'https://example.org/a', 'http://example.org']
    const m: StoredMenu = { items: [...bad, ...good].map((url) => ({ linkType: 'url' as const, url })) }
    expect(resolveMenu(m, { routes }).items.map((i) => (i as { href: string }).href)).toEqual(good)
    const doc: StoredMenu = { items: [{ linkType: 'doc', doc: { relationTo: 'pages', value: { title: 'X' } } }] }
    expect(resolveMenu(doc, { routes, docHref: () => 'javascript:alert(1)' }).items).toEqual([])
  })

  it('refuses mailto and tel unless the site lists them, and lists only what it names', () => {
    const urls = ['mailto:hello@example.org', 'tel:+15555550100', 'https://example.org']
    const m: StoredMenu = { items: urls.map((url) => ({ linkType: 'url' as const, url })) }
    const hrefs = (o: Parameters<typeof resolveMenu>[1]) => resolveMenu(m, o).items.map((i) => (i as { href: string }).href)
    expect(hrefs({ routes })).toEqual(['https://example.org'])
    expect(hrefs({ routes, allowSchemes: [] })).toEqual(['https://example.org'])
    expect(hrefs({ routes, allowSchemes: ['mailto'] })).toEqual(['mailto:hello@example.org', 'https://example.org'])
    expect(hrefs({ routes, allowSchemes: ['mailto', 'tel'] })).toEqual(urls)
    // a list that is not an array counts as no list, and http and https still work
    expect(hrefs({ routes, allowSchemes: 'mailto' as never })).toEqual(['https://example.org'])
    expect(hrefs({ routes, allowSchemes: null as never })).toEqual(['https://example.org'])
    // the list cannot be stretched to run code, whatever it holds
    const bad: StoredMenu = { items: ['javascript:alert(1)', 'data:text/html,x'].map((url) => ({ linkType: 'url' as const, url })) }
    expect(resolveMenu(bad, { routes, allowSchemes: ['javascript', 'data', 'mailto'] as never }).items).toEqual([])
    const doc: StoredMenu = { items: [{ linkType: 'doc', doc: { relationTo: 'pages', value: { title: 'X' } } }] }
    expect(resolveMenu(doc, { routes, docHref: () => 'mailto:a@example.org' }).items).toEqual([])
    expect(resolveMenu(doc, { routes, docHref: () => 'mailto:a@example.org', allowSchemes: ['mailto'] }).items).toHaveLength(1)
  })
})

describe('menuPlugin: the fields it builds (test audit 2026-12-20)', () => {
  type F = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
  const find = (fields: unknown[], name: string, from = 0): F | undefined => {
    for (const f of fields as F[]) {
      if (f.name === name) return f
      const inner = f.fields && find(f.fields, name, from)
      if (inner) return inner
    }
    return undefined
  }
  const build = (o: Parameters<typeof menuPlugin>[0] = {}) => menuPlugin(o)({ collections: [{ slug: 'pages', fields: [] }] } as never).collections!.find((c) => c.slug === (o?.slug ?? 'menus'))!
  const values = (f: F | undefined) => (f?.options as { value: string }[] | undefined)?.map((x) => x.value)

  it('offers only a URL link type when the site names no routes or collections, and defaults to it', () => {
    const c = build()
    const type = find(c.fields, 'linkType')!
    expect(values(type)).toEqual(['url'])
    expect(type.defaultValue).toBe('url')
    expect(find(c.fields, 'route')).toBeUndefined()
    expect(find(c.fields, 'doc')).toBeUndefined()
  })

  it('adds site pages and documents as link types, with pages first and the default', () => {
    const c = build({ routes, linkCollections: ['pages', 'posts'] })
    const type = find(c.fields, 'linkType')!
    expect(values(type)).toEqual(['route', 'doc', 'url'])
    expect(type.defaultValue).toBe('route')
    expect(find(c.fields, 'route')!.options).toEqual(routes.map((r) => ({ label: r.label, value: r.value })))
    expect(find(c.fields, 'doc')!.relationTo).toEqual(['pages', 'posts'])
    const docOnly = build({ linkCollections: ['pages'] })
    expect(values(find(docOnly.fields, 'linkType'))).toEqual(['doc', 'url'])
    expect(find(docOnly.fields, 'linkType')!.defaultValue).toBe('doc')
  })

  it('has a required, indexed location with header and footer by default, or the site’s own list', () => {
    const loc = find(build().fields, 'location')!
    expect(loc).toMatchObject({ required: true, index: true })
    expect(values(loc)).toEqual(['header', 'footer'])
    const own = find(build({ locations: [{ label: 'Side', value: 'side' }] }).fields, 'location')!
    expect(values(own)).toEqual(['side'])
  })

  it('adds the "only when" choice only when the site has conditions, and lets several apply', () => {
    expect(find(build().fields, 'when')).toBeUndefined()
    const when = find(build({ conditions: [{ value: 'staff', label: 'Staff' }, { value: 'shopOpen', label: 'Shop open' }] }).fields, 'when')!
    expect(when.hasMany).toBe(true)
    expect(values(when)).toEqual(['staff', 'shopOpen'])
  })

  it('describes the icon field, by default and in the site’s words, and caps it at 40 characters', () => {
    const icon = find(build().fields, 'icon')!
    expect(icon.maxLength).toBe(40)
    expect(icon.admin.description).toMatch(/emoji/)
    expect(find(build({ iconDescription: 'Pick a glyph' }).fields, 'icon')!.admin.description).toBe('Pick a glyph')
  })

  it('shows the dropdown’s entries and the alphabetical choice only for dropdowns, and the button choice only for links', () => {
    const items = find(build().fields, 'items')!
    const children = find(items.fields, 'children')!
    expect(children.admin.condition({}, { type: 'dropdown' })).toBe(true)
    expect(children.admin.condition({}, { type: 'link' })).toBe(false)
    expect(find(items.fields, 'sortItems')!.admin.condition({}, { type: 'dropdown' })).toBe(true)
    expect(find(items.fields, 'sortItems')!.admin.condition({}, { type: 'link' })).toBe(false)
    const appearance = find(items.fields, 'appearance')!
    expect(appearance.admin.condition({}, { type: 'link' })).toBe(true)
    expect(appearance.admin.condition({}, { type: 'dropdown' })).toBe(false)
    expect(appearance.admin.condition({}, { type: 'heading' })).toBe(false)
  })

  it('lets a dropdown hold links and headings only: no nested dropdown, no button', () => {
    const children = find(find(build().fields, 'items')!.fields, 'children')!
    expect(values(find(children.fields, 'type'))).toEqual(['link', 'heading'])
    expect(find(children.fields, 'appearance')).toBeUndefined()
    expect(find(children.fields, 'children')).toBeUndefined()
  })

  it('puts the link fields away for dropdowns and headings, and the URL field only for URL links', () => {
    const items = find(build({ routes }).fields, 'items')!
    const row = (items.fields as F[]).find((f) => f.type === 'row' && f.admin?.condition)!
    expect(row.admin.condition({}, { type: 'link' })).toBe(true)
    expect(row.admin.condition({}, undefined)).toBe(true)
    expect(row.admin.condition({}, { type: 'dropdown' })).toBe(false)
    expect(row.admin.condition({}, { type: 'heading' })).toBe(false)
    const url = find(items.fields, 'url')!
    expect(url.admin.condition({}, { type: 'link', linkType: 'url' })).toBe(true)
    expect(url.admin.condition({}, { type: 'link', linkType: 'route' })).toBe(false)
    expect(url.admin.condition({}, { type: 'dropdown', linkType: 'url' })).toBe(false)
  })

  it('keeps other collections as they were and adds the menus last', () => {
    const out = menuPlugin()({ collections: [{ slug: 'pages', fields: [] }, { slug: 'posts', fields: [] }] } as never)
    expect(out.collections!.map((c) => c.slug)).toEqual(['pages', 'posts', 'menus'])
    expect(menuPlugin()({} as never).collections!.map((c) => c.slug)).toEqual(['menus'])
  })
})

describe('resolveMenu: smaller rules (test audit 2026-12-20)', () => {
  const hrefs = (m: StoredMenu, o: Parameters<typeof resolveMenu>[1] = { routes }) => resolveMenu(m, o).items.map((i) => (i as { href?: string }).href ?? (i as { label: string }).label)

  it('numbers inside labels sort as numbers and case is ignored', () => {
    const m: StoredMenu = { sortAll: true, items: ['Item 10', 'item 2', 'Banana', 'apple', 'Item 1'].map((label) => ({ linkType: 'url' as const, url: '/x', label })) }
    expect(resolveMenu(m, { routes }).items.map((i) => i.label)).toEqual(['apple', 'Banana', 'Item 1', 'item 2', 'Item 10'])
  })

  it('gives entries without an id a stable position id, and keeps a stored id', () => {
    const m: StoredMenu = {
      items: [
        { route: 'taxa' },
        { id: 'keep', route: 'climate' },
        { type: 'dropdown', label: 'More', children: [{ route: 'library' }, { id: 'c2', type: 'heading', label: 'H' }, { id: 'c3', route: 'admin' }] },
      ],
    }
    const out = resolveMenu(m, { routes }).items
    expect(out.map((i) => i.id)).toEqual(['0', 'keep', '2'])
    const drop = out[2] as { items: { id: string }[] }
    expect(drop.items.map((i) => i.id)).toEqual(['2.0', 'c2', 'c3'])
  })

  it('shows top-level icons as the menu asks, hidden when it says nothing', () => {
    expect(resolveMenu(undefined).topLevelIcons).toBe('hide')
    expect(resolveMenu({ topLevelIcons: null }).topLevelIcons).toBe('hide')
    expect(resolveMenu({ topLevelIcons: 'mobile' }).topLevelIcons).toBe('mobile')
    expect(resolveMenu({ topLevelIcons: 'show' }).topLevelIcons).toBe('show')
  })

  it('links inside a dropdown are always plain links, and only top-level entries can be buttons', () => {
    const m: StoredMenu = {
      items: [
        { route: 'taxa', appearance: 'button' },
        { type: 'dropdown', label: 'More', children: [{ route: 'library', appearance: 'button' } as never] },
      ],
    }
    const out = resolveMenu(m, { routes }).items
    expect((out[0] as { appearance: string }).appearance).toBe('button')
    expect(((out[1] as { items: { appearance: string }[] }).items[0])!.appearance).toBe('link')
    expect((resolveMenu({ items: [{ route: 'taxa', appearance: 'weird' as never }] }, { routes }).items[0] as { appearance: string }).appearance).toBe('link')
  })

  it('reads a route with no link type as a site page, and an unknown link type as nothing', () => {
    expect(hrefs({ items: [{ route: 'taxa' }] })).toEqual(['/taxa'])
    expect(hrefs({ items: [{ linkType: 'nonsense' as never, route: 'taxa', url: '/x' }] })).toEqual([])
    expect(hrefs({ items: [{ linkType: 'url' }] })).toEqual([])
    expect(hrefs({ items: [{ linkType: 'url', url: '   ' }] })).toEqual([])
  })

  it('labels: its own wins, a blank one is ignored, a URL falls back to its address, a route to its name or the site’s words', () => {
    const labels = (m: StoredMenu, o: Parameters<typeof resolveMenu>[1] = { routes }) => resolveMenu(m, o).items.map((i) => i.label)
    expect(labels({ items: [{ route: 'taxa', label: '  Plants  ' }] })).toEqual(['Plants'])
    expect(labels({ items: [{ route: 'taxa', label: '   ' }] })).toEqual(['Taxonomy'])
    expect(labels({ items: [{ linkType: 'url', url: '/about' }] })).toEqual(['/about'])
    expect(labels({ items: [{ route: 'taxa' }] }, { routes, routeLabel: () => 'Taxa (de)' })).toEqual(['Taxa (de)'])
    expect(labels({ items: [{ route: 'taxa' }] }, { routes, routeLabel: () => undefined })).toEqual(['Taxonomy'])
    expect(labels({ items: [{ route: 'taxa', label: 'Own' }] }, { routes, routeLabel: () => 'Taxa (de)' })).toEqual(['Own'])
  })

  it('trims dropdown and heading labels, and reports the link flag as a plain true or false', () => {
    const m: StoredMenu = { items: [{ type: 'dropdown', label: '  More  ', children: [{ type: 'heading', label: ' Head ' }, { route: 'taxa', newTab: true }, { route: 'climate', newTab: null }] }] }
    const d = resolveMenu(m, { routes }).items[0] as { label: string; items: { label: string; newTab?: boolean }[] }
    expect(d.label).toBe('More')
    expect(d.items.map((i) => i.label)).toEqual(['Head', 'Taxonomy', 'Climate'])
    expect(d.items.slice(1).map((i) => i.newTab)).toEqual([true, false])
  })

  it('a heading with nothing after it, or only another heading after it, is dropped, and a dropdown of headings disappears', () => {
    const h = (label: string) => ({ type: 'heading' as const, label })
    const m: StoredMenu = { items: [{ type: 'dropdown', label: 'A', children: [h('one'), h('two'), { route: 'taxa' }, h('three')] }, { type: 'dropdown', label: 'B', children: [h('only')] }] }
    const out = resolveMenu(m, { routes }).items as { label: string; items: { kind: string; label: string }[] }[]
    expect(out.map((d) => d.label)).toEqual(['A'])
    expect(out[0]!.items.map((i) => `${i.kind}:${i.label}`)).toEqual(['heading:two', 'link:Taxonomy'])
  })

  it('a hidden heading is dropped, and a heading hidden by audience does not protect the links under it', () => {
    const m: StoredMenu = { items: [{ type: 'dropdown', label: 'A', children: [{ type: 'heading', label: 'Staff', audience: 'signedIn' }, { route: 'taxa' }] }] }
    const out = resolveMenu(m, { routes, signedIn: false }).items[0] as { items: { kind: string }[] }
    expect(out.items.map((i) => i.kind)).toEqual(['link'])
    const inn = resolveMenu(m, { routes, signedIn: true }).items[0] as { items: { kind: string }[] }
    expect(inn.items.map((i) => i.kind)).toEqual(['heading', 'link'])
  })

  it('document links: the site’s label function, then title, then name; a path before a slug; an unsafe slug is dropped', () => {
    const doc = (value: Record<string, unknown>, extra: Record<string, unknown> = {}): StoredMenu => ({ items: [{ linkType: 'doc', doc: { relationTo: 'pages', value }, ...extra }] })
    const one = (m: StoredMenu, o: Parameters<typeof resolveMenu>[1] = { routes }) => resolveMenu(m, o).items[0] as { label: string; href: string } | undefined
    expect(one(doc({ title: 'T', name: 'N', slug: 's' }))).toMatchObject({ label: 'T', href: '/s' })
    expect(one(doc({ name: 'N', slug: 's' }))).toMatchObject({ label: 'N', href: '/s' })
    expect(one(doc({ title: 'T', path: '/p', slug: 's' }))).toMatchObject({ href: '/p' })
    expect(one(doc({ title: 'T', slug: 's' }), { routes, docLabel: () => 'From site' })).toMatchObject({ label: 'From site' })
    expect(one(doc({ title: 'T', slug: 's' }, { label: 'Own' }), { routes, docLabel: () => 'From site' })).toMatchObject({ label: 'Own' })
    expect(one(doc({ slug: 's' }))).toBeUndefined() // no label anywhere: nothing to show
    expect(one(doc({ title: 'T', slug: '/evil.example' }))).toBeUndefined() // would become //evil.example
    expect(one(doc({ title: 'T' }))).toBeUndefined() // no way to a URL
    expect(one({ items: [{ linkType: 'doc', doc: { relationTo: 'pages', value: 'a-bare-id' } }] })).toBeUndefined() // not populated
    expect(one({ items: [{ linkType: 'doc', doc: null }] })).toBeUndefined()
  })

  it('tells docHref which document and which collection', () => {
    const calls: unknown[] = []
    const m: StoredMenu = { items: [{ linkType: 'doc', doc: { relationTo: 'posts', value: { title: 'T', id: 7 } } }] }
    resolveMenu(m, { routes, docHref: (d, c) => (calls.push([d.id, c]), '/x') })
    expect(calls).toEqual([[7, 'posts']])
  })
})

describe('safeHref and sortSections (test audit 2026-12-20)', () => {
  it('keeps ordinary addresses, trimmed, and drops everything a browser would not follow as a page', () => {
    expect(safeHref(' /about ')).toBe('/about')
    expect(safeHref('HTTPS://EXAMPLE.ORG/a')).toBe('HTTPS://EXAMPLE.ORG/a')
    expect(safeHref('#top')).toBe('#top')
    expect(safeHref('?q=1')).toBe('?q=1')
    for (const bad of ['', '   ', 'foo/bar', 'about', 'ftp://example.org', 'file:///etc/passwd', 'mailto:a@example.org', 'tel:+15555550100', '//host', '/\\host', 'http://', 'a\u0000b', '/ok\nnot', 'java\u007fscript:x']) expect(safeHref(bad)).toBeNull()
    expect(safeHref('mailto:a@example.org', ['mailto'])).toBe('mailto:a@example.org')
    expect(safeHref('tel:+15555550100', ['mailto'])).toBeNull()
  })

  it('sorts each run between headings, leaves the headings where they were and does not change what it was given', () => {
    const c = new Intl.Collator('en')
    const e = (kind: string, label: string) => ({ kind, label })
    const input = [e('link', 'c'), e('link', 'a'), e('heading', 'H1'), e('link', 'z'), e('link', 'b'), e('heading', 'H2')]
    const copy = JSON.parse(JSON.stringify(input))
    expect(sortSections(input, c).map((x) => x.label)).toEqual(['a', 'c', 'H1', 'b', 'z', 'H2'])
    expect(input).toEqual(copy)
    expect(sortSections([], c)).toEqual([])
    expect(sortSections([e('heading', 'Only')], c)).toEqual([e('heading', 'Only')])
  })
})
