// The French rules on the request side (?rules=france) and the three fields a
// result adds for them, against the built package. Run with `npm test`.
//
// fetch is the only thing replaced: it is the network.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Normapi, NormapiError, validate } from '../dist/index.js'

function result(extra = {}) {
  return {
    acceptable: true,
    wellFormed: true,
    schemaValid: true,
    schematronValid: true,
    businessRulesEvaluated: true,
    rulesetVersion: 'v2026-08-31',
    scenario: 'EN16931 (CII)',
    findings: [],
    ...extra,
  }
}

/** A fetch that answers with one JSON body and remembers what it was asked. */
function answering(status, body) {
  const calls = []
  const fetch = async (url, init) => {
    calls.push({ url, init })
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  return { fetch, calls }
}

describe('the rules option', () => {
  it('sends ?rules=france for rules: france', async () => {
    const { fetch, calls } = answering(200, result({ rules: 'france' }))

    await new Normapi({ fetch }).validate('<Invoice/>', { rules: 'france' })

    assert.equal(calls[0].url, 'https://api.normapi.de/v1/validate?rules=france')
    assert.equal(calls[0].init.method, 'POST')
  })

  it('passes rules through the one-shot validate()', async () => {
    const { fetch, calls } = answering(200, result({ rules: 'france' }))

    await validate('<Invoice/>', { fetch, rules: 'france' })

    assert.equal(calls[0].url, 'https://api.normapi.de/v1/validate?rules=france')
  })

  it('sends no query when no rules are asked for', async () => {
    const { fetch, calls } = answering(200, result())

    await new Normapi({ fetch }).validate('<Invoice/>')

    assert.equal(calls[0].url, 'https://api.normapi.de/v1/validate')
  })

  it('throws the service’s refusal of rules it does not know', async () => {
    const { fetch } = answering(400, {
      type: 'about:blank',
      title: 'Bad Request',
      status: 400,
      detail: "Unknown rules 'spain'. Allowed: france.",
    })

    const error = await new Normapi({ fetch })
      .validate('<Invoice/>', { rules: 'spain' })
      .catch((thrown) => thrown)

    assert.ok(error instanceof NormapiError)
    assert.equal(error.status, 400)
    assert.match(error.detail, /Allowed: france/)
  })
})

describe('the fields of a result under the French rules', () => {
  const notChecked = ['siren-status', 'ppf-directory', 'invoice-number-uniqueness', 'rules-outside-schematron']

  it('reads rules and notChecked of a result the French rules judged', async () => {
    const { fetch } = answering(200, result({ rules: 'france', notChecked }))

    const parsed = await new Normapi({ fetch }).validate('<Invoice/>', { rules: 'france' })

    assert.equal(parsed.rules, 'france')
    assert.deepEqual(parsed.notChecked, notChecked)
    assert.equal('suggestedRules' in parsed, false)
  })

  it('reads suggestedRules of a German result', async () => {
    const { fetch } = answering(200, result({ suggestedRules: 'france' }))

    const parsed = await new Normapi({ fetch }).validate('<Invoice/>')

    assert.equal(parsed.suggestedRules, 'france')
    assert.equal('rules' in parsed, false)
    assert.equal('notChecked' in parsed, false)
  })

  it('passes on a rule set it does not know, in rules and in suggestedRules', async () => {
    const { fetch } = answering(200, result({ rules: 'austria', suggestedRules: 'austria' }))

    const parsed = await new Normapi({ fetch }).validate('<Invoice/>')

    assert.equal(parsed.rules, 'austria')
    assert.equal(parsed.suggestedRules, 'austria')
  })

  it('leaves all three off a result that does not send them', async () => {
    const { fetch } = answering(200, result())

    const parsed = await new Normapi({ fetch }).validate('<Invoice/>')

    assert.equal('rules' in parsed, false)
    assert.equal('suggestedRules' in parsed, false)
    assert.equal('notChecked' in parsed, false)
  })

  for (const [name, extra] of [
    ['rules that are not text', { rules: true }],
    ['rules that are null', { rules: null }],
    ['rules that are empty', { rules: '' }],
    ['suggestedRules that are not text', { suggestedRules: 1 }],
    ['suggestedRules that are null', { suggestedRules: null }],
    ['suggestedRules that are empty', { suggestedRules: '' }],
    ['notChecked that is not a list', { notChecked: 'siren-status' }],
    ['notChecked holding more than text', { notChecked: ['siren-status', 7] }],
  ]) {
    it(`refuses a result with ${name}`, async () => {
      const { fetch } = answering(200, result(extra))

      await assert.rejects(new Normapi({ fetch }).validate('<Invoice/>'), NormapiError)
    })
  }
})
