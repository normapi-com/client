// Explanations on findings, against the built package. Run with `npm test`.
//
// fetch is the only thing replaced: it is the network. Everything this package
// does on its side of it — the headers it sends, the parsing of what comes
// back — is what is under test.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { InvoiceNotPermittedError, NormapiError, Normapi, explainRule, validate } from '../dist/index.js'

const explanation = {
  meaning: 'Der Zahlbetrag (BT-115) muss rechnerisch aufgehen.',
  cause: 'Gleitkomma-Arithmetik im Quellsystem.',
  fix: 'Rechnen Sie Beträge durchgängig mit Dezimalarithmetik.',
  url: 'https://normapi.de/fehler/br-co-16',
}

const finding = {
  code: 'BR-CO-16',
  severity: 'ERROR',
  text: '[BR-CO-16]-Amount due for payment (BT-115) = ...',
  origin: 'SCHEMATRON',
  location: '/Q{urn:oasis:names:specification:ubl:schema:xsd:Invoice-2}Invoice[1]',
  line: null,
  column: null,
  test: null,
  explanation,
}

function result(findings) {
  return {
    acceptable: false,
    wellFormed: true,
    schemaValid: true,
    schematronValid: false,
    businessRulesEvaluated: true,
    rulesetVersion: 'v2026-08-31',
    scenario: 'EN16931 XRechnung (UBL Invoice)',
    findings,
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

describe('explanations', () => {
  it('asks for the configured language', async () => {
    const { fetch, calls } = answering(200, result([finding]))

    await new Normapi({ fetch, language: 'de' }).validate('<Invoice/>')

    assert.equal(new Headers(calls[0].init.headers).get('Accept-Language'), 'de')
  })

  it('passes the language through the one-shot validate()', async () => {
    const { fetch, calls } = answering(200, result([finding]))

    await validate('<Invoice/>', { fetch, language: 'en' })

    assert.equal(new Headers(calls[0].init.headers).get('Accept-Language'), 'en')
  })

  it('sends no language header when none is configured', async () => {
    const { fetch, calls } = answering(200, result([finding]))

    await new Normapi({ fetch }).validate('<Invoice/>')

    assert.equal(new Headers(calls[0].init.headers).get('Accept-Language'), null)
  })

  it('returns the explanation a finding carries', async () => {
    const { fetch } = answering(200, result([finding]))

    const parsed = await new Normapi({ fetch }).validate('<Invoice/>')

    assert.deepEqual(parsed.findings[0].explanation, explanation)
  })

  it('reads a finding from a deployment without explanations as unexplained', async () => {
    const { explanation: _dropped, ...older } = finding
    const { fetch } = answering(200, result([older]))

    const parsed = await new Normapi({ fetch }).validate('<Invoice/>')

    assert.equal(parsed.findings[0].explanation, null)
  })

  it('refuses an explanation whose link is not an https page', async () => {
    const hostile = { ...finding, explanation: { ...explanation, url: 'javascript:alert(1)' } }
    const { fetch } = answering(200, result([hostile]))

    await assert.rejects(new Normapi({ fetch }).validate('<Invoice/>'), NormapiError)
  })

  it('explains the findings of a refused generation', async () => {
    const { fetch, calls } = answering(422, {
      type: 'https://normapi.de/problems/invoice-not-permitted',
      title: 'Invoice not permitted by the rule set',
      status: 422,
      detail: 'The data describes an invoice the rule set does not permit.',
      rulesetVersion: 'v2026-08-31',
      findings: [finding],
    })

    const error = await new Normapi({ fetch, language: 'de' })
      .generateInvoice({})
      .catch((thrown) => thrown)

    assert.ok(error instanceof InvoiceNotPermittedError)
    assert.equal(error.findings[0].explanation.fix, explanation.fix)
    assert.equal(new Headers(calls[0].init.headers).get('Accept-Language'), 'de')
  })
})

describe('the fields of a refused generation', () => {
  function refusal(findings) {
    return {
      type: 'https://normapi.de/problems/invoice-not-permitted',
      title: 'Invoice not permitted by the rule set',
      status: 422,
      detail:
        'The data describes an invoice the rule set does not permit. Each finding names the violated rule and the request fields it concerns. Fields to correct: buyer.vatId (BR-CO-09).',
      rulesetVersion: 'v2026-08-31',
      findings,
    }
  }

  async function refused(body) {
    const { fetch } = answering(422, body)
    return new Normapi({ fetch }).generateInvoice({}).catch((thrown) => thrown)
  }

  it('names the request fields each finding concerns', async () => {
    const error = await refused(
      refusal([
        { ...finding, code: 'BR-CO-09', fields: ['buyer.vatId'] },
        { ...finding, code: 'BR-CL-23', severity: 'WARNING', fields: ['lines[1].unit'] },
      ]),
    )

    assert.ok(error instanceof InvoiceNotPermittedError)
    assert.deepEqual(error.findings[0].fields, ['buyer.vatId'])
    assert.deepEqual(error.findings[1].fields, ['lines[1].unit'])
  })

  it('collects the fields of the errors, each once, without the warnings’', async () => {
    const error = await refused(
      refusal([
        { ...finding, code: 'BR-DE-16', fields: ['seller.vatId', 'seller.taxNumber'] },
        { ...finding, code: 'BR-CO-26', fields: ['seller.identifier', 'seller.vatId'] },
        { ...finding, code: 'BR-CL-23', severity: 'WARNING', fields: ['lines[1].unit'] },
      ]),
    )

    assert.deepEqual(error.fields, ['seller.vatId', 'seller.taxNumber', 'seller.identifier'])
  })

  it('reads a refusal from a deployment without fields as naming none', async () => {
    const error = await refused(refusal([finding]))

    assert.deepEqual(error.findings[0].fields, [])
    assert.deepEqual(error.fields, [])
  })

  it('keeps a finding whose fields are not a list of names, and its names only', async () => {
    const error = await refused(
      refusal([
        { ...finding, fields: 'buyer.vatId' },
        { ...finding, fields: ['buyer.vatId', 7, null] },
      ]),
    )

    assert.equal(error.findings.length, 2)
    assert.deepEqual(error.findings[0].fields, [])
    assert.deepEqual(error.findings[1].fields, ['buyer.vatId'])
  })
})

describe('French, and the origins of the French rules', () => {
  const explanationFr = {
    meaning: 'Toute facture doit porter trois notes.',
    cause: 'Les mentions obligatoires manquent dans le système source.',
    fix: 'Ajoutez les notes PMT, PMD et AAB.',
    url: 'https://normapi.com/en/errors#BR-FR-05',
  }

  // What ?rules=france answers: the PDF/A findings and NormAPI's own notes carry
  // no explanation and no position, and every finding names its rule.
  const pdfa = {
    code: 'PDFA-6.2.11.4.1-2',
    severity: 'ERROR',
    text: 'The font program is not embedded (3×)',
    origin: 'PDFA',
    location: null,
    line: null,
    column: null,
    test: null,
    explanation: null,
    rule: 'PDFA-6.2.11.4.1-2',
  }
  const note = {
    code: 'NORMAPI-FX-XMP-MISSING',
    severity: 'ERROR',
    text: 'The PDF carries no Factur-X XMP metadata.',
    origin: 'NORMAPI',
    location: null,
    line: null,
    column: null,
    test: null,
    explanation: null,
    rule: 'NORMAPI-FX-XMP-MISSING',
  }
  const french = {
    ...finding,
    code: 'BR-FR-05_BT-22-1',
    rule: 'BR-FR-05',
    explanation: explanationFr,
  }

  it('sends Accept-Language: fr for language fr', async () => {
    const { fetch, calls } = answering(200, result([french]))

    await new Normapi({ fetch, language: 'fr' }).validate('<Invoice/>')

    assert.equal(new Headers(calls[0].init.headers).get('Accept-Language'), 'fr')
  })

  it('passes fr through the one-shot validate() and explainRule()', async () => {
    const validating = answering(200, result([french]))
    await validate('<Invoice/>', { fetch: validating.fetch, language: 'fr' })
    assert.equal(new Headers(validating.calls[0].init.headers).get('Accept-Language'), 'fr')

    const explaining = answering(200, { code: 'BR-FR-05', language: 'fr', explanation: explanationFr })
    await explainRule('BR-FR-05', { fetch: explaining.fetch, language: 'fr' })
    assert.equal(new Headers(explaining.calls[0].init.headers).get('Accept-Language'), 'fr')
  })

  it('reads a rule explained in French', async () => {
    const { fetch } = answering(200, {
      code: 'BR-FR-05',
      language: 'fr',
      explanation: explanationFr,
    })

    const info = await new Normapi({ fetch, language: 'fr' }).explainRule('BR-FR-05_BT-21')

    assert.deepEqual(info, { code: 'BR-FR-05', language: 'fr', explanation: explanationFr })
  })

  it('reads a French explanation on a finding, with the rule the finding belongs to', async () => {
    const { fetch } = answering(200, result([french]))

    const parsed = await new Normapi({ fetch, language: 'fr' }).validate('<Invoice/>')

    assert.equal(parsed.findings[0].code, 'BR-FR-05_BT-22-1')
    assert.equal(parsed.findings[0].rule, 'BR-FR-05')
    assert.deepEqual(parsed.findings[0].explanation, explanationFr)
  })

  it('keeps a result whole when it holds PDFA and NORMAPI findings', async () => {
    const { fetch } = answering(200, result([finding, pdfa, note, french]))

    const parsed = await new Normapi({ fetch }).validate('<Invoice/>')

    assert.deepEqual(
      parsed.findings.map((f) => f.origin),
      ['SCHEMATRON', 'PDFA', 'NORMAPI', 'SCHEMATRON'],
    )
    assert.equal(parsed.findings[1].rule, 'PDFA-6.2.11.4.1-2')
    assert.equal(parsed.findings[2].rule, 'NORMAPI-FX-XMP-MISSING')
    assert.equal(parsed.findings[1].explanation, null)
  })

  it('leaves rule off a finding of a German result, which does not send it', async () => {
    const { fetch } = answering(200, result([finding]))

    const parsed = await new Normapi({ fetch }).validate('<Invoice/>')

    assert.equal(parsed.findings[0].rule, undefined)
    assert.equal('rule' in parsed.findings[0], false)
  })

  it('still refuses an origin it does not know, and a rule that is not text', async () => {
    const unknown = answering(200, result([{ ...finding, origin: 'PEPPOL' }]))
    await assert.rejects(new Normapi({ fetch: unknown.fetch }).validate('<Invoice/>'), NormapiError)

    const odd = answering(200, result([{ ...finding, rule: 7 }]))
    await assert.rejects(new Normapi({ fetch: odd.fetch }).validate('<Invoice/>'), NormapiError)
  })
})
