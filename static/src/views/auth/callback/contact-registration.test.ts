import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { compileStyle, parse } from '@vue/compiler-sfc'

function compileRegistrationStyle() {
  const filename = new URL('./contact-registration.vue', import.meta.url)
  const { descriptor } = parse(readFileSync(filename, 'utf8'))
  const style = descriptor.styles.find((block) => block.scoped)
  assert.ok(style, 'registration styles must be scoped')

  const result = compileStyle({
    source: style.content,
    filename: filename.pathname,
    id: 'data-v-registration-test',
    scoped: true
  })
  assert.deepEqual(result.errors, [])
  return { source: style.content, code: result.code }
}

test('contact registration theme tokens bind to Element Plus variables', () => {
  const { source } = compileRegistrationStyle()
  const bindings: Array<[string, string]> = [
    ['--reg-surface:', 'var(--el-bg-color)'],
    ['--reg-text:', 'var(--el-text-color-primary)'],
    ['--reg-muted:', 'var(--el-text-color-regular)'],
    ['--reg-border:', 'var(--el-border-color)'],
    ['--reg-tint:', 'var(--el-fill-color-light)'],
    ['--reg-accent:', 'var(--el-color-primary)']
  ]
  const rootRule = source.match(/\.contact-registration\s*\{([^{}]*)\}/)
  assert.ok(rootRule, 'missing .contact-registration rule')
  for (const [property, value] of bindings) {
    assert.ok(
      rootRule[1].includes(`${property} ${value};`),
      `missing binding: ${property} ${value}`
    )
  }
  assert.ok(
    source.includes('color: var(--el-color-danger)'),
    'error color must use --el-color-danger'
  )
})

test('contact registration drops legacy hardcoded dark colors', () => {
  const { source } = compileRegistrationStyle()
  const legacyColors = [
    '#fff',
    '#203047',
    '#64748b',
    '#e2e8f0',
    '#f5f7fc',
    '#4665d5',
    '#1d2737',
    '#e6edf7',
    '#a3b2c7',
    '#344156',
    '#253146',
    '#7593ff',
    '#c33838',
    '#3854bd',
    '#d3454f',
    '#142039',
    '#9ab0ff'
  ]
  for (const color of legacyColors) {
    assert.ok(!source.includes(color), `legacy color must be removed: ${color}`)
  }
  assert.ok(!source.includes('.dark'), 'dark-mode overrides must be removed in favor of EP tokens')
  assert.ok(!source.includes('rgb(70 101 213'), 'legacy focus shadows must be removed')
})

test('contact registration scoped styles never leak a global .dark rule', () => {
  const { code } = compileRegistrationStyle()
  assert.doesNotMatch(code, /(?:^|\})\s*\.dark\s*\{/)
  for (const selector of [
    '.contact-registration',
    '.registration-submit',
    '.registration-error',
    '.registration-language'
  ]) {
    assert.ok(code.includes(selector), `missing scoped rule: ${selector}`)
  }
})
