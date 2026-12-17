// Reading invoices, against the built package. Run with `npm test`.
//
// fetch is the only thing replaced: it is the network. The bodies it answers
// with are real responses of POST /v1/parse — the sample library's credit
// note, direct debit, card payment, discounts, freight, delivery address,
// attachment and article numbers, the KoSIT sample with its verdict, a
// ZUGFeRD PDF, and the sample library's first invoice with every term added on
// 14 December 2026 (carried-fields-ubl: coded notes, the order, tender, object
// and accounting references, payee, tax representative, a second seller
// identifier and payee account, address lines, and a line's attribute, origin
// and classification) — captured from the service, so the shape checked here
// is the one it sends.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { NormapiError, Normapi, parse } from '../dist/index.js'

const responses = JSON.parse(
  readFileSync(new URL('./fixtures/parse-responses.json', import.meta.url), 'utf8'),
)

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

/** A deep copy with one change, for the shapes the service must never send. */
function altered(response, change) {
  const copy = structuredClone(response)
  change(copy)
  return copy
}

describe('parse', () => {
  it('accepts every real response, unchanged', async () => {
    for (const [name, response] of Object.entries(responses)) {
      const { fetch } = answering(200, response)
      const result = await new Normapi({ fetch }).parse('<Invoice/>')
      assert.deepEqual(result, response, name)
    }
  })

  it('posts the document and asks for no verdict unless told to', async () => {
    const { fetch, calls } = answering(200, responses['21-kartenzahlung-cii'])

    const result = await new Normapi({ fetch, language: 'de' }).parse('<Invoice/>')

    assert.equal(calls[0].url, 'https://api.normapi.de/v1/parse')
    assert.equal(calls[0].init.method, 'POST')
    assert.equal(calls[0].init.body, '<Invoice/>')
    assert.equal(calls[0].init.headers['Accept-Language'], 'de')
    assert.equal(result.validation, null)
    assert.equal(result.invoice.payment.card.number, '4821')
    assert.equal(result.invoice.payment.card.network, null)
  })

  it('asks for the verdict on request and reads it as validate() would', async () => {
    const { fetch, calls } = answering(200, responses['kosit-ubl-validate'])

    const result = await parse(new TextEncoder().encode('<Invoice/>'), { fetch, validate: true })

    assert.equal(calls[0].url, 'https://api.normapi.de/v1/parse?validate=true')
    assert.equal(result.validation.acceptable, true)
    assert.equal(result.validation.findings[0].code, 'BR-DE-TMP-32')
    assert.deepEqual(result.notMapped.map((entry) => entry.count), [1, 1])
  })

  it('keeps the stated amounts as the document wrote them', async () => {
    const { fetch } = answering(200, responses['24-rechnungsrabatt-cii'])

    const { invoice, stated } = await new Normapi({ fetch }).parse('<Invoice/>')

    assert.equal(typeof stated.grossTotal, 'string')
    assert.equal(stated.allowances.length, invoice.allowances.length)
    assert.equal(stated.lines.length, invoice.lines.length)
  })

  it('says which file of a PDF it read', async () => {
    const { fetch } = answering(200, responses['zugferd-01'])

    const { source, syntax } = await new Normapi({ fetch }).parse(new Uint8Array([0x25]))

    assert.deepEqual(source, { kind: 'pdf', attachment: 'xrechnung.xml' })
    assert.equal(syntax, 'cii')
  })

  it('sends a parsed invoice back to generation as it came', async () => {
    const parsed = answering(200, responses['33-innergemeinschaftliche-lieferung-cii'])
    const { invoice, profile } = await new Normapi({ fetch: parsed.fetch }).parse('<Invoice/>')
    const generated = []
    const fetch = async (url, init) => {
      generated.push({ url, init })
      return new Response('<Invoice/>', { status: 200 })
    }

    await new Normapi({ fetch }).generateInvoice(invoice, { syntax: 'cii', profile: profile ?? undefined })

    assert.equal(generated[0].url, 'https://api.normapi.de/v1/invoices?syntax=cii&profile=xrechnung')
    assert.deepEqual(JSON.parse(generated[0].init.body), invoice)
  })

  it('refuses a response of another shape rather than guess', async () => {
    const card = responses['21-kartenzahlung-cii']
    const broken = {
      'an amount as a string': altered(card, (r) => {
        r.invoice.lines[0].unitPrice = '95.00'
      }),
      'a missing field': altered(card, (r) => {
        delete r.invoice.seller.address.country
      }),
      'a stated amount as a number': altered(card, (r) => {
        r.stated.grossTotal = 336.9
      }),
      'an unknown syntax': altered(card, (r) => {
        r.syntax = 'zugferd'
      }),
      'a count that is no integer': altered(responses['kosit-ubl-validate'], (r) => {
        r.notMapped[0].count = 1.5
      }),
      'a verdict of another shape': altered(responses['kosit-ubl-validate'], (r) => {
        r.validation.acceptable = 'yes'
      }),
    }
    for (const [name, body] of Object.entries(broken)) {
      const { fetch } = answering(200, body)
      await assert.rejects(new Normapi({ fetch }).parse('<Invoice/>'), NormapiError, name)
    }
  })

  it('tolerates a field it does not know', async () => {
    const body = altered(responses['21-kartenzahlung-cii'], (r) => {
      r.invoice.lines[0].somethingNew = 'later'
    })
    const { fetch } = answering(200, body)

    const result = await new Normapi({ fetch }).parse('<Invoice/>')

    assert.equal(result.invoice.lines[0].name, body.invoice.lines[0].name)
  })

  it('reads the terms generation carries since 0.13', async () => {
    const { fetch } = answering(200, responses['carried-fields-ubl'])

    const { invoice, notMapped } = await new Normapi({ fetch }).parse('<Invoice/>')

    assert.match(invoice.note, /^Fiktive Beispielrechnung/)
    assert.deepEqual(
      invoice.notes.map((note) => note.subjectCode),
      ['AAI', 'REG'],
    )
    assert.equal(invoice.salesOrderReference, 'AB-4711')
    assert.equal(invoice.tenderReference, 'LOS-3')
    assert.equal(invoice.invoicedObject, 'ZAEHLER-0815')
    assert.equal(invoice.invoicedObjectScheme, 'AAA')
    assert.equal(invoice.buyerAccountingReference, 'KST-4711')
    assert.deepEqual(invoice.payee, {
      name: 'Beispiel Factoring GmbH',
      identifier: '4000001000012',
      identifierScheme: '0088',
      registrationId: 'HRB 98765',
    })
    assert.equal(invoice.taxRepresentative.vatId, 'DE987654321')
    assert.equal(invoice.taxRepresentative.address.city, 'Köln')
    assert.deepEqual(invoice.seller.additionalIdentifiers, [{ id: '123456789', scheme: '0060' }])
    assert.equal(invoice.seller.address.line2, 'Hinterhaus, 2. OG')
    assert.equal(invoice.seller.address.line3, 'Zugang über den Hof')
    assert.equal(invoice.seller.address.countrySubdivision, 'Berlin')
    assert.deepEqual(invoice.payment.additionalAccounts, [
      { iban: 'DE02120300000000202051', accountName: 'Beispiel Factoring GmbH' },
    ])
    assert.deepEqual(invoice.lines[0].attributes, [{ name: 'Abrechnung', value: 'nach Aufwand' }])
    assert.equal(invoice.lines[0].originCountry, 'DE')
    assert.deepEqual(invoice.lines[0].classifications, [
      { code: '81111500', scheme: 'TST', version: '19.0501' },
    ])
    // The stated line net stays with the stated amounts: generation would compute it.
    assert.equal('netAmount' in invoice.lines[0], false)
    assert.deepEqual(notMapped, [])
  })

  it('reads a later term of the wrong type as absent, and the rest as ever', async () => {
    const body = altered(responses['carried-fields-ubl'], (r) => {
      r.invoice.notes = 'AAI'
      r.invoice.salesOrderReference = 4711
      r.invoice.payee = 'Beispiel Factoring GmbH'
      r.invoice.taxRepresentative = { name: 'Steuervertretung Muster GmbH' }
      r.invoice.seller.additionalIdentifiers = [{ id: 123456789 }]
      r.invoice.seller.address.line2 = 2
      r.invoice.payment.additionalAccounts = {}
      r.invoice.lines[0].attributes = 'nach Aufwand'
      r.invoice.lines[0].classifications = [{ code: '81111500' }]
      r.invoice.lines[0].originCountry = 49
      r.invoice.lines[0].netAmount = '2280.00'
    })
    const { fetch } = answering(200, body)

    const { invoice } = await new Normapi({ fetch }).parse('<Invoice/>')

    for (const field of ['notes', 'salesOrderReference', 'payee', 'taxRepresentative']) {
      assert.equal(field in invoice, false, field)
    }
    assert.equal('additionalIdentifiers' in invoice.seller, false)
    assert.equal('line2' in invoice.seller.address, false)
    assert.equal('additionalAccounts' in invoice.payment, false)
    for (const field of ['attributes', 'classifications', 'originCountry', 'netAmount']) {
      assert.equal(field in invoice.lines[0], false, field)
    }
    assert.equal(invoice.tenderReference, 'LOS-3')
    assert.equal(invoice.seller.address.line3, 'Zugang über den Hof')
    assert.equal(invoice.lines[0].name, 'Softwareentwicklung ERP-Schnittstelle')
  })

  it('reads an address line of the wrong type as absent wherever the address is', async () => {
    const body = altered(responses['carried-fields-ubl'], (r) => {
      r.invoice.taxRepresentative.address.countrySubdivision = ['NRW']
      r.invoice.deliverTo = {
        name: 'Lager Nord',
        locationId: null,
        locationIdScheme: null,
        address: { street: null, city: 'Kiel', postcode: '24103', country: 'DE', line3: 3 },
      }
    })
    const { fetch } = answering(200, body)

    const { invoice } = await new Normapi({ fetch }).parse('<Invoice/>')

    assert.equal(invoice.taxRepresentative.name, 'Steuervertretung Muster GmbH')
    assert.equal('countrySubdivision' in invoice.taxRepresentative.address, false)
    assert.equal(invoice.deliverTo.address.city, 'Kiel')
    assert.equal('line3' in invoice.deliverTo.address, false)
  })

  it('passes on why a document is no invoice', async () => {
    const { fetch } = answering(422, {
      type: 'https://normapi.de/problems/invalid-document',
      title: 'Document could not be processed',
      status: 422,
      detail:
        'The root element is project (http://maven.apache.org/POM/4.0.0). An e-invoice is a UBL Invoice, a UBL CreditNote or a CII CrossIndustryInvoice.',
    })

    await assert.rejects(new Normapi({ fetch }).parse('<project/>'), (error) => {
      assert.ok(error instanceof NormapiError)
      assert.equal(error.status, 422)
      assert.match(error.detail, /root element is project/)
      return true
    })
  })
})
