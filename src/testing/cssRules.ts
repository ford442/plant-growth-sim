/**
 * Just enough CSS reading for `modes.test.ts` to check the cascade between the sheets of this app:
 * style rules inside `@media` or not, no string holding a brace, no id selectors, no nesting. Not a
 * general parser.
 */
export interface CssRule {
  /** The `@media` condition around the rule, or `''`. */
  media: string
  /** One selector: a selector list gives one rule per selector. */
  selector: string
  /** The longhands the rule sets (a shorthand also sets, or resets, every longhand under it). */
  sets: Set<string>
}

const SIDES = ['top', 'right', 'bottom', 'left']
const BORDER = ['width', 'style', 'color']

/** As far as these sheets use shorthands. */
function longhands(property: string): string[] {
  const side = /^border-(top|right|bottom|left)$/.exec(property)?.[1]
  if (property === 'border') return SIDES.flatMap((s) => BORDER.map((part) => `border-${s}-${part}`))
  if (side) return BORDER.map((part) => `border-${side}-${part}`)
  const part = /^border-(width|style|color)$/.exec(property)?.[1]
  if (part) return SIDES.map((s) => `border-${s}-${part}`)
  if (property === 'padding' || property === 'margin') return SIDES.map((s) => `${property}-${s}`)
  if (property === 'padding-block' || property === 'margin-block') return [`${property.split('-')[0]}-top`, `${property.split('-')[0]}-bottom`]
  if (property === 'padding-inline' || property === 'margin-inline') return [`${property.split('-')[0]}-left`, `${property.split('-')[0]}-right`]
  if (property === 'inset') return SIDES
  if (property === 'background') return ['color', 'image', 'position', 'size', 'repeat', 'attachment', 'origin', 'clip'].map((p) => `background-${p}`)
  if (property === 'font') return ['font-family', 'font-size', 'font-style', 'font-variant-numeric', 'font-weight', 'line-height']
  if (property === 'flex') return ['flex-basis', 'flex-grow', 'flex-shrink']
  if (property === 'gap') return ['column-gap', 'row-gap']
  if (property === 'overflow') return ['overflow-x', 'overflow-y']
  if (property === 'outline') return ['outline-color', 'outline-style', 'outline-width']
  return [property]
}

export function parseCss(text: string): CssRule[] {
  const css = text.replace(/\/\*[\s\S]*?\*\//g, '')
  const rules: CssRule[] = []
  const open: string[] = []
  let from = 0
  for (const brace of css.matchAll(/[{}]/g)) {
    const chunk = css.slice(from, brace.index).trim()
    from = brace.index + 1
    if (brace[0] === '{') {
      open.push(chunk)
      continue
    }
    const head = open.pop() ?? ''
    if (head.startsWith('@') || open.some((o) => o.startsWith('@keyframes'))) continue
    const sets = new Set(chunk.split(';').flatMap((d) => (d.includes(':') ? longhands(d.slice(0, d.indexOf(':')).trim()) : [])))
    const media = open.filter((o) => o.startsWith('@media')).join(' and ')
    for (const selector of head.split(/,(?![^()]*\))/)) rules.push({ media, selector: selector.trim(), sets })
  }
  return rules
}

/** Classes, attributes and pseudo-classes weigh 100; elements and pseudo-elements weigh 1. */
export function specificity(selector: string): number {
  const flat = selector.replace(/:(?:not|has)\(/g, ' ').replace(/\)/g, ' ')
  const pseudoElements = flat.match(/::[\w-]+/g)?.length ?? 0
  const rest = flat.replace(/::[\w-]+/g, '')
  const simple = /\.[\w-]+|\[[^\]]*\]|:[\w-]+/g
  const classes = rest.match(simple)?.length ?? 0
  const elements = rest.replace(simple, '').match(/(?:^|[\s>+~])[a-z][\w-]*/gi)?.length ?? 0
  return classes * 100 + elements + pseudoElements
}

/** What a selector's last compound asks of the element it styles. */
function subject(selector: string) {
  let bare = selector
  // innermost brackets first: what is inside `:has()` or `:not()` is not asked of the subject
  while (/\([^()]*\)/.test(bare)) bare = bare.replace(/\([^()]*\)/g, '')
  const last = bare.trim().split(/\s*[\s>+~]\s*/).pop()!
  return {
    classes: (last.match(/\.[\w-]+/g) ?? []) as string[],
    element: /^[a-z][\w-]*/i.exec(last)?.[0] ?? '',
    pseudoElement: /::[\w-]+/.exec(last)?.[0] ?? '',
  }
}

/** Whether the two could style the same element: a class in common or, without classes, the same element name. */
function mayMeet(a: string, b: string): boolean {
  const x = subject(a)
  const y = subject(b)
  if (x.pseudoElement !== y.pseudoElement) return false
  if (x.classes.length && y.classes.length) return x.classes.some((c) => y.classes.includes(c))
  return x.element !== '' && x.element === y.element
}

/**
 * Where `later`, a sheet that loads after `earlier`, would take a property from it on a tie: the two
 * selectors weigh the same, may style one element and set the same longhand. A tie that a third,
 * heavier rule of `earlier` settles (same `@media`, the same classes) does not count.
 */
export function lostTies(earlier: CssRule[], later: CssRule[]): string[] {
  const lost: string[] = []
  for (const a of earlier) {
    for (const b of later) {
      const weight = specificity(b.selector)
      if (specificity(a.selector) !== weight || !mayMeet(a.selector, b.selector)) continue
      let shared = [...a.sets].filter((p) => b.sets.has(p))
      for (const c of earlier) {
        const covers = c.media === a.media && specificity(c.selector) > weight && mayMeet(c.selector, b.selector)
        if (covers && (b.selector.match(/\.[\w-]+/g) ?? []).every((name) => c.selector.includes(name))) {
          shared = shared.filter((p) => !c.sets.has(p))
        }
      }
      if (shared.length) lost.push(`${a.selector} ${a.media} — loses ${shared.join(', ')} to ${b.selector}`)
    }
  }
  return lost
}
