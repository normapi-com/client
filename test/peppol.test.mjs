// Peppol BIS Billing 3.0 on the client's side, against the built package. Run
// with `npm test`.
//
// fetch is the only thing replaced: it is the network. A Peppol finding carries
// no test (`test: null`): OpenPeppol's rule files run on NormAPI's server only,
// and a result shows their messages but never their assertions.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { Normapi } from '../dist/index.js'

const NEXT = 'Peppol BIS Billing 3.1.0 (OpenPeppol, CEN 1.3.17)'

const R010 = {
  code: 'PEPPOL-EN16931-R010',
  severity: 'ERROR',
  text: 'Buyer electronic address MUST be provided',
  origin: 'SCHEMATRON',
  location: '/*:Invoice[1]',
  line: null,
  column: null,
  test: null,
  explanation: {
    meaning: 'The buyer needs an electronic address (BT-49).',
    cause: 'The invoice names no address the buyer receives Peppol invoices at.',
    fix: 'Add the buyer’s Peppol participant id with its scheme.',
    url: 'https://normapi.com/en/rules/peppol-en16931-r010',
  },
}

function result(extra = {}) {
  return {
    acceptable: true,
    wellFormed: true,
    schemaValid: true,
    schematronValid: true,
    businessRulesEvaluated: true,
    rulesetVersion: 'Peppol BIS Billing 3.0.22 (OpenPeppol, CEN 1.3.16)',
    scenario: 'Peppol BIS Billing 3.0 (UBL Invoice)',
    findings: [],
    rules: 'peppol',
    ...extra,
  }
}

/** A fetch that answers with one JSON body and remembers what it was asked. */
function answeringJson(status, body) {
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

/** A fetch that answers 200 with a document and headers, and remembers what it was asked. */
function answeringDocument(body, headers = {}) {
  const calls = []
  const fetch = async (url, init) => {
    calls.push({ url, init })
    return new Response(body, { status: 200, headers })
  }
  return { fetch, calls }
}

/** A Peppol BIS invoice: both electronic addresses carry a scheme from Peppol's list. */
const invoice = {
  invoiceNumber: 'P-2026-001',
  issueDate: '2026-12-18',
  currency: 'EUR',
  buyerReference: 'PO-4711',
  seller: {
    name: 'Studio Muster Grafikdesign',
    vatId: 'DE312456789',
    electronicAddress: '4000001000005',
    electronicAddressScheme: '0088',
    address: { city: 'Freiburg im Breisgau', postcode: '79098', country: 'DE' },
  },
  buyer: {
    name: 'Beispiel Handel GmbH',
    electronicAddress: 'ATU12345678',
    electronicAddressScheme: '9914',
    address: { city: 'Wien', postcode: '1010', country: 'AT' },
  },
  payment: { meansCode: '58', iban: 'DE31680501012345678901' },
  lines: [{ name: 'Logo', quantity: 1, unit: 'C62', unitPrice: '1200.00', vatCategory: 'AE', vatRate: 0 }],
}

const HEADERS = {
  'X-Normapi-Next-Ruleset': NEXT,
  'X-Normapi-Next-Ruleset-From': '2027-02-22',
  'X-Normapi-Next-Ruleset-Acceptable': 'true',
}

describe('validate under the Peppol rules', () => {
  it('sends ?rules=peppol for rules: peppol', async () => {
    const { fetch, calls } = answeringJson(200, result())

    await new Normapi({ fetch }).validate('<Invoice/>', { rules: 'peppol' })

    assert.equal(calls[0].url, 'https://api.normapi.de/v1/validate?rules=peppol')
  })

  it('reads nextRelease of a Peppol result', async () => {
    const nextRelease = {
      rulesetVersion: NEXT,
      mandatoryFrom: '2027-02-22',
      acceptable: false,
      findings: [R010],
    }
    const { fetch } = answeringJson(200, result({ nextRelease }))

    const parsed = await new Normapi({ fetch }).validate('<Invoice/>')

    assert.equal(parsed.rules, 'peppol')
    assert.deepEqual(parsed.nextRelease, nextRelease)
  })

  it('leaves nextRelease out when the service sends none', async () => {
    const { fetch } = answeringJson(200, result())

    const parsed = await new Normapi({ fetch }).validate('<Invoice/>')

    assert.equal('nextRelease' in parsed, false)
  })

  for (const [name, nextRelease] of [
    ['a nextRelease that is not one', { rulesetVersion: 3 }],
    ['a nextRelease that is null', null],
    [
      'a nextRelease whose finding has an origin the client does not know',
      {
        rulesetVersion: NEXT,
        mandatoryFrom: '2027-02-22',
        acceptable: false,
        findings: [{ ...R010, origin: 'PEPPOL-NETWORK' }],
      },
    ],
  ]) {
    it(`drops ${name}, keeping the verdict`, async () => {
      const { fetch } = answeringJson(
        200,
        result({ acceptable: false, findings: [R010], nextRelease }),
      )

      const parsed = await new Normapi({ fetch }).validate('<Invoice/>')

      assert.equal(parsed.acceptable, false)
      assert.deepEqual(parsed.findings, [R010])
      assert.equal('nextRelease' in parsed, false)
    })
  }
})

describe('generateInvoice with profile peppol', () => {
  it('sends profile=peppol', async () => {
    const { fetch, calls } = answeringDocument('<Invoice/>')

    await new Normapi({ fetch }).generateInvoice(invoice, { profile: 'peppol' })

    assert.equal(calls[0].url, 'https://api.normapi.de/v1/invoices?profile=peppol')
  })

  it('reads the next-release headers', async () => {
    const { fetch } = answeringDocument('<Invoice/>', {
      ...HEADERS,
      'X-Normapi-Next-Ruleset-Findings': 'PEPPOL-EN16931-R062',
    })

    const generated = await new Normapi({ fetch }).generateInvoice(invoice, { profile: 'peppol' })

    assert.deepEqual(generated.nextRelease, {
      rulesetVersion: NEXT,
      mandatoryFrom: '2027-02-22',
      acceptable: true,
      findingCodes: ['PEPPOL-EN16931-R062'],
    })
  })

  it('splits the findings header on commas', async () => {
    const { fetch } = answeringDocument('<Invoice/>', {
      ...HEADERS,
      'X-Normapi-Next-Ruleset-Acceptable': 'false',
      'X-Normapi-Next-Ruleset-Findings': 'PEPPOL-EN16931-R010, PEPPOL-EN16931-R020',
    })

    const generated = await new Normapi({ fetch }).generateInvoice(invoice, { profile: 'peppol' })

    assert.equal(generated.nextRelease?.acceptable, false)
    assert.deepEqual(generated.nextRelease?.findingCodes, [
      'PEPPOL-EN16931-R010',
      'PEPPOL-EN16931-R020',
    ])
  })

  it('has no finding codes without the findings header', async () => {
    const { fetch } = answeringDocument('<Invoice/>', HEADERS)

    const generated = await new Normapi({ fetch }).generateInvoice(invoice, { profile: 'peppol' })

    assert.deepEqual(generated.nextRelease?.findingCodes, [])
  })

  it('leaves nextRelease null without the headers', async () => {
    const { fetch } = answeringDocument('<Invoice/>')

    const generated = await new Normapi({ fetch }).generateInvoice(invoice, { profile: 'peppol' })

    assert.equal(generated.nextRelease, null)
  })

  for (const [name, headers] of [
    ['the ruleset alone', { 'X-Normapi-Next-Ruleset': NEXT }],
    [
      'the ruleset and its date without the verdict',
      { 'X-Normapi-Next-Ruleset': NEXT, 'X-Normapi-Next-Ruleset-From': '2027-02-22' },
    ],
    ['a verdict that is neither true nor false', { ...HEADERS, 'X-Normapi-Next-Ruleset-Acceptable': 'yes' }],
  ]) {
    it(`nextRelease is null when the headers are incomplete: ${name}`, async () => {
      const { fetch } = answeringDocument('<Invoice>kept</Invoice>', headers)

      const generated = await new Normapi({ fetch }).generateInvoice(invoice, { profile: 'peppol' })

      assert.equal(generated.nextRelease, null)
      assert.equal(generated.xml, '<Invoice>kept</Invoice>')
    })
  }
})

describe('parse', () => {
  it('reads profile peppol', async () => {
    const responses = JSON.parse(
      readFileSync(new URL('./fixtures/parse-responses.json', import.meta.url), 'utf8'),
    )
    const body = { ...structuredClone(responses['kosit-ubl-validate']), profile: 'peppol' }
    const { fetch } = answeringJson(200, body)

    const parsed = await new Normapi({ fetch }).parse('<Invoice/>')

    assert.equal(parsed.profile, 'peppol')
  })
})

describe('explainRule with the Peppol texts', () => {
  const rule = {
    code: 'PEPPOL-EN16931-R010',
    language: 'en',
    explanation: R010.explanation,
  }

  it('sends ?rules=peppol', async () => {
    const { fetch, calls } = answeringJson(200, { ...rule, rules: 'peppol' })

    await new Normapi({ fetch }).explainRule('PEPPOL-EN16931-R010', { rules: 'peppol' })

    assert.equal(
      calls[0].url,
      'https://api.normapi.de/v1/rules/PEPPOL-EN16931-R010?rules=peppol',
    )
  })

  it('reads which texts answered', async () => {
    const peppol = answeringJson(200, { ...rule, rules: 'peppol' })
    const shared = answeringJson(200, rule)

    const fromPeppol = await new Normapi({ fetch: peppol.fetch }).explainRule(
      'PEPPOL-EN16931-R010',
      { rules: 'peppol' },
    )
    const fromShared = await new Normapi({ fetch: shared.fetch }).explainRule('PEPPOL-EN16931-R010')

    assert.equal(fromPeppol?.rules, 'peppol')
    assert.equal(shared.calls[0].url, 'https://api.normapi.de/v1/rules/PEPPOL-EN16931-R010')
    assert.equal(fromShared !== null && 'rules' in fromShared, false)
  })

  for (const rules of [7, null, '']) {
    it(`keeps the explanation and leaves rules out when rules is ${JSON.stringify(rules)}`, async () => {
      const { fetch } = answeringJson(200, { ...rule, rules })

      const info = await new Normapi({ fetch }).explainRule('PEPPOL-EN16931-R010', {
        rules: 'peppol',
      })

      assert.deepEqual(info, rule)
    })
  }
})
