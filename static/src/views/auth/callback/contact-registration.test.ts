import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { compileStyle, parse } from '@vue/compiler-sfc'

test('contact registration dark styles remain scoped to the form and submit button', () => {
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

  const css = result.code.replace(/\/\*[\s\S]*?\*\//g, '')
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  for (const declaration of ['--reg-surface:', 'color: #142039', 'background: #9ab0ff']) {
    const rule = rules.find((match) => match[1].includes('.dark') && match[2].includes(declaration))
    assert.ok(rule, `missing dark declaration: ${declaration}`)
    const selector = rule[1].trim()
    assert.ok(selector.startsWith('.dark .contact-registration'), selector)
    assert.ok(selector.includes('[data-v-registration-test]'), selector)
    if (!declaration.startsWith('--')) {
      assert.ok(selector.includes('.registration-submit'), selector)
    }
    if (declaration.startsWith('background:')) {
      assert.ok(selector.includes(':hover:not(:disabled)'), selector)
    }
  }
  assert.doesNotMatch(result.code, /(?:^|\})\s*\.dark\s*\{/)
})
