// The check report and the plain words on a finding, against the built package.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Normapi, NormapiError, RateLimitError, validateReport } from '../dist/index.js'

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0xff])

/** A fetch that answers with a report and remembers what it was asked. */
function reporting(headers = {}, body = PDF, status = 200) {
  const calls = []
  const fetch = async (url, init) => {
    calls.push({ url, init })
    return new Response(body, {
      status,
      headers: {
        'Content-Type': 'application/pdf',
        'X-Normapi-Acceptable': 'false',
        'X-Normapi-Ruleset': 'v2026-08-31',
        ...headers,
      },
    })
  }
  return { fetch, calls }
}

describe('validateReport', () => {
  it('returns the PDF, the verdict and the rule set', async () => {
    const { fetch, calls } = reporting()

    const report = await new Normapi({ fetch }).validateReport('<Invoice/>')

    assert.deepEqual(report, { pdf: PDF, acceptable: false, rulesetVersion: 'v2026-08-31' })
    assert.equal(calls[0].url, 'https://api.normapi.de/v1/validate/report')
    assert.equal(calls[0].init.method, 'POST')
    assert.equal(calls[0].init.body, '<Invoice/>')
  })

  it('reads a document that no rules judged as neither accepted nor refused', async () => {
    const accepted = reporting({ 'X-Normapi-Acceptable': 'true' })
    const unchecked = reporting({ 'X-Normapi-Acceptable': 'unchecked' })

    assert.equal((await new Normapi(accepted).validateReport('<a/>')).acceptable, true)
    assert.equal((await new Normapi(unchecked).validateReport('<a/>')).acceptable, null)
  })

  it('writes in the language of whoever reads it, not only in the client’s', async () => {
    const { fetch, calls } = reporting()
    const client = new Normapi({ fetch, language: 'de' })

    await client.validateReport('<a/>')
    await client.validateReport('<a/>', { language: 'fr' })
    await validateReport('<a/>', { fetch, language: 'en' })

    assert.deepEqual(
      calls.map((call) => new Headers(call.init.headers).get('Accept-Language')),
      ['de', 'fr', 'en'],
    )
  })

  it('passes the rules, the PDF check, the customer and a file name in any script', async () => {
    const { fetch, calls } = reporting()

    await new Normapi({ fetch, apiKey: 'k', customer: 't-1' }).validateReport(PDF, {
      rules: 'france',
      pdf: 'check',
      customer: 't-9',
      documentName: 'Müller Łódź.pdf',
    })

    assert.equal(calls[0].url, 'https://api.normapi.de/v1/validate/report?rules=france&pdf=check')
    const headers = new Headers(calls[0].init.headers)
    assert.equal(headers.get('X-Document-Name'), 'M%C3%BCller%20%C5%81%C3%B3d%C5%BA.pdf')
    assert.equal(headers.get('X-Normapi-Customer'), 't-9')
    assert.equal(headers.get('Authorization'), 'Bearer k')
  })

  it('sends a file name with a broken character rather than failing on it', async () => {
    const { fetch, calls } = reporting()
    await new Normapi({ fetch }).validateReport('<a/>', { documentName: 'a\uD800.xml' })
    assert.equal(new Headers(calls[0].init.headers).get('X-Document-Name'), 'a_.xml')
  })

  it('throws the errors validate() throws', async () => {
    const refused = reporting(
      { 'Content-Type': 'application/problem+json', 'Retry-After': '7' },
      JSON.stringify({ detail: 'slow down' }),
      429,
    )
    await assert.rejects(
      new Normapi(refused).validateReport('<a/>'),
      (error) => error instanceof RateLimitError && error.retryAfterSeconds === 7,
    )
  })

  it('refuses an answer that is no report', async () => {
    const page = reporting({ 'Content-Type': 'text/html' }, '<html>')
    const wordless = reporting({ 'X-Normapi-Acceptable': 'maybe' })

    await assert.rejects(new Normapi(page).validateReport('<a/>'), NormapiError)
    await assert.rejects(new Normapi(wordless).validateReport('<a/>'), NormapiError)
  })
})

describe('the plain words on a finding', () => {
  const explanation = {
    meaning: 'm',
    cause: 'c',
    fix: 'f',
    url: 'https://normapi.com/de/fehler#BR-CO-16',
  }
  const finding = {
    code: 'BR-CO-16',
    severity: 'ERROR',
    text: 't',
    origin: 'SCHEMATRON',
    location: null,
    line: null,
    column: null,
    test: null,
    explanation,
  }

  async function read(changed) {
    const fetch = async () =>
      Response.json({
        acceptable: false,
        wellFormed: true,
        schemaValid: true,
        schematronValid: false,
        businessRulesEvaluated: true,
        rulesetVersion: 'v2026-08-31',
        scenario: 'EN16931 (CII)',
        findings: [{ ...finding, ...changed }],
      })
    return (await new Normapi({ fetch }).validate('<a/>')).findings[0]
  }

  it('carries what is wrong, what a correct invoice says and this invoice’s own figures', async () => {
    const words = {
      problem: 'Der Zahlbetrag passt nicht zu den übrigen Summen der Rechnung.',
      correction: 'Der Zahlbetrag ist der Gesamtbetrag mit Umsatzsteuer.',
    }
    const inThisInvoice = 'In dieser Rechnung steht 999,99 EUR, rechnerisch sind es 336,90 EUR.'

    const parsed = await read({ explanation: { ...explanation, ...words }, inThisInvoice })

    assert.deepEqual(parsed.explanation, { ...explanation, ...words })
    assert.equal(parsed.inThisInvoice, inThisInvoice)
  })

  it('leaves them out where the service sends none, and drops one that is not text', async () => {
    const older = await read({})
    assert.deepEqual(older.explanation, explanation)
    assert.equal('inThisInvoice' in older, false)

    const odd = await read({ explanation: { ...explanation, problem: 7 }, inThisInvoice: null })
    assert.deepEqual(odd.explanation, explanation)
    assert.equal('inThisInvoice' in odd, false)
  })
})
