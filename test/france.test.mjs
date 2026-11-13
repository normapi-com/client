// Invoices for France, against the built package. Run with `npm test`.
//
// fetch is the only thing replaced: it is the network. The parse answers are
// the real ones of the sample library, changed only where a French invoice
// differs: the profile the service names, the `france` object, the identifier
// schemes and the tax currency.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { Normapi, NormapiError, generateInvoicePdf } from '../dist/index.js'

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

/** A fetch that answers 200 with a document and remembers what it was asked. */
function generating(body, headers = {}) {
  const calls = []
  const fetch = async (url, init) => {
    calls.push({ url, init })
    return new Response(body, { status: 200, headers })
  }
  return { fetch, calls }
}

/** A deep copy with one change, for the answers the service might send. */
function altered(response, change) {
  const copy = structuredClone(response)
  change(copy)
  return copy
}

/** What a parse answer holds for a French invoice: the `france` object as the service reads it. */
const readFrance = {
  recipient: 'public',
  operation: 'services',
  stage: 'standard',
  vatOnDebits: true,
  vatFranchise: false,
  discountTerms: "Pas d'escompte pour paiement anticipé",
  latePenalty: 'Trois fois le taux d’intérêt légal',
  recoveryFee: 'Indemnité forfaitaire pour frais de recouvrement : 40 EUR',
  serviceCode: 'SERV-ACHATS',
  singleTaxablePerson: {
    memberId: '123456789',
    name: 'Groupe Exemple',
    vatId: 'FR37200000008',
    address: { street: '1 rue du Port', city: 'Lyon', postcode: '69002', country: 'FR' },
  },
}

/** The sample library's credit note, as the service would read it were it a French invoice. */
function frenchAnswer(change = () => {}) {
  return altered(responses['21-kartenzahlung-cii'], (answer) => {
    answer.profile = 'france'
    answer.invoice.taxCurrency = 'EUR'
    answer.invoice.vatTotalInTaxCurrency = 46.8
    answer.invoice.seller.identifierScheme = '0009'
    answer.invoice.buyer.identifierScheme = '0009'
    answer.invoice.france = structuredClone(readFrance)
    change(answer)
  })
}

/** A French request: a seller in Lyon, a business buyer, an invoice in dollars with the VAT in euros. */
const request = {
  invoiceNumber: 'FA-2026-0042',
  issueDate: '2026-11-12',
  dueDate: '2026-12-12',
  currency: 'USD',
  taxCurrency: 'EUR',
  vatTotalInTaxCurrency: '46.80',
  seller: {
    name: 'Atelier Exemple SAS',
    identifier: '12345678900019',
    identifierScheme: '0009',
    vatId: 'FR40123456789',
    registrationId: '123456789',
    registrationIdScheme: '0002',
    address: { street: '12 rue de la République', city: 'Lyon', postcode: '69002', country: 'FR' },
  },
  buyer: {
    name: 'Boulangerie Modèle SARL',
    registrationId: '987654321',
    registrationIdScheme: '0002',
    address: { city: 'Villeurbanne', postcode: '69100', country: 'FR' },
  },
  payment: { meansCode: '58', iban: 'FR7630006000011234567890189' },
  lines: [{ name: 'Conseil', quantity: 2, unit: 'HUR', unitPrice: '120.00', vatCategory: 'S', vatRate: 20 }],
  france: {
    recipient: 'business',
    operation: 'services',
    stage: 'standard',
    vatOnDebits: true,
    discountTerms: 'Pas d’escompte',
    singleTaxablePerson: {
      memberId: '123456789',
      name: 'Groupe Exemple',
      vatId: 'FR37200000008',
      address: { city: 'Lyon', postcode: '69002', country: 'FR' },
    },
    billingAddress: { street: '3 quai des Chartrons', city: 'Bordeaux', postcode: '33000', country: 'FR' },
  },
}

describe('profile france in a parse result', () => {
  it('acceptsFranceInAParseResult', async () => {
    const body = frenchAnswer()
    const { fetch } = answering(200, body)

    const result = await new Normapi({ fetch }).parse('<Invoice/>')

    assert.equal(result.profile, 'france')
    assert.deepEqual(result, { ...body, validation: null })
    assert.equal(result.invoice.france?.recipient, 'public')
    assert.equal(result.invoice.france?.operation, 'services')
    assert.equal(result.invoice.france?.stage, 'standard')
    assert.equal(result.invoice.france?.vatOnDebits, true)
    assert.equal(result.invoice.france?.serviceCode, 'SERV-ACHATS')
    assert.equal(result.invoice.france?.singleTaxablePerson?.memberId, '123456789')
    assert.equal(result.invoice.france?.singleTaxablePerson?.address?.city, 'Lyon')
    assert.equal(result.invoice.seller?.identifierScheme, '0009')
  })

  it('leaves the france object off the answer for a German invoice, as it is', async () => {
    const { fetch } = answering(200, responses['21-kartenzahlung-cii'])

    const result = await new Normapi({ fetch }).parse('<Invoice/>')

    assert.equal('france' in result.invoice, false)
    assert.equal('taxCurrency' in result.invoice, false)
    assert.equal(result.profile, 'xrechnung')
  })

  it('passes on a recipient, an operation and a stage it does not know', async () => {
    const body = frenchAnswer((answer) => {
      answer.invoice.france.recipient = 'marketplace'
      answer.invoice.france.operation = 'rental'
      answer.invoice.france.stage = 'partial'
    })
    const { fetch } = answering(200, body)

    const { invoice } = await new Normapi({ fetch }).parse('<Invoice/>')

    assert.equal(invoice.france?.recipient, 'marketplace')
    assert.equal(invoice.france?.operation, 'rental')
    assert.equal(invoice.france?.stage, 'partial')
  })

  it('reads a france object that holds only what the document stated', async () => {
    const body = frenchAnswer((answer) => {
      answer.invoice.france = {
        recipient: null,
        operation: 'goods',
        vatOnDebits: false,
        vatFranchise: false,
        singleTaxablePerson: { memberId: null, name: 'Groupe Exemple', vatId: null, address: null },
      }
    })
    const { fetch } = answering(200, body)

    const { invoice } = await new Normapi({ fetch }).parse('<Invoice/>')

    assert.equal(invoice.france?.recipient, null)
    assert.equal(invoice.france?.stage, undefined)
    assert.equal(invoice.france?.singleTaxablePerson?.vatId, null)
  })

  it('refuses a france object of another shape rather than guess', async () => {
    const broken = {
      'a france object that is no object': frenchAnswer((a) => {
        a.invoice.france = 'france'
      }),
      'a france object that is null': frenchAnswer((a) => {
        a.invoice.france = null
      }),
      'a recipient that is no text': frenchAnswer((a) => {
        a.invoice.france.recipient = 3
      }),
      'vatOnDebits as text': frenchAnswer((a) => {
        a.invoice.france.vatOnDebits = 'true'
      }),
      'a missing vatFranchise': frenchAnswer((a) => {
        delete a.invoice.france.vatFranchise
      }),
      'a service code that is no text': frenchAnswer((a) => {
        a.invoice.france.serviceCode = 12
      }),
      'a single taxable person without an address field': frenchAnswer((a) => {
        delete a.invoice.france.singleTaxablePerson.address
      }),
      'an identifier scheme that is no text': frenchAnswer((a) => {
        a.invoice.seller.identifierScheme = 9
      }),
      'a tax currency that is no text': frenchAnswer((a) => {
        a.invoice.taxCurrency = 978
      }),
      'a VAT total in the tax currency as text': frenchAnswer((a) => {
        a.invoice.vatTotalInTaxCurrency = '46.80'
      }),
    }
    for (const [name, body] of Object.entries(broken)) {
      const { fetch } = answering(200, body)
      await assert.rejects(new Normapi({ fetch }).parse('<Invoice/>'), NormapiError, name)
    }
  })
})

describe('the profile of a parse result', () => {
  it('toleratesAProfileItDoesNotKnow', async () => {
    const body = altered(responses['21-kartenzahlung-cii'], (answer) => {
      answer.profile = 'austria'
    })
    const { fetch } = answering(200, body)

    const result = await new Normapi({ fetch }).parse('<Invoice/>')

    assert.equal(result.profile, null)
    assert.deepEqual(result, { ...body, profile: null, validation: null })
  })

  it('names the three profiles it knows, and null for a declaration without one', async () => {
    for (const profile of ['xrechnung', 'en16931', 'france', null]) {
      const body = altered(responses['21-kartenzahlung-cii'], (answer) => {
        answer.profile = profile
      })
      const { fetch } = answering(200, body)

      const result = await new Normapi({ fetch }).parse('<Invoice/>')

      assert.equal(result.profile, profile)
    }
  })

  it('still refuses a profile that is no text', async () => {
    for (const profile of [1, true, {}, []]) {
      const body = altered(responses['21-kartenzahlung-cii'], (answer) => {
        answer.profile = profile
      })
      const { fetch } = answering(200, body)

      await assert.rejects(new Normapi({ fetch }).parse('<Invoice/>'), NormapiError, String(profile))
    }
  })

  it('still refuses an answer that lacks the profile', async () => {
    const body = altered(responses['21-kartenzahlung-cii'], (answer) => {
      delete answer.profile
    })
    const { fetch } = answering(200, body)

    await assert.rejects(new Normapi({ fetch }).parse('<Invoice/>'), NormapiError)
  })

  it('sends a French invoice back to generation as it came, under the profile it names', async () => {
    const parsed = answering(200, frenchAnswer())
    const { invoice, profile } = await new Normapi({ fetch: parsed.fetch }).parse('<Invoice/>')
    const generated = generating('<Invoice/>')

    await new Normapi({ fetch: generated.fetch }).generateInvoice(invoice, {
      syntax: 'cii',
      profile: profile ?? undefined,
    })

    assert.equal(generated.calls[0].url, 'https://api.normapi.de/v1/invoices?syntax=cii&profile=france')
    assert.deepEqual(JSON.parse(generated.calls[0].init.body), invoice)
  })
})

describe('generating a French invoice', () => {
  it('sendsTheFranceObject', async () => {
    const { fetch, calls } = generating('<Invoice/>', {
      'X-Normapi-Scenario': 'EN16931 (CII)',
    })

    await new Normapi({ fetch }).generateInvoice(request, { syntax: 'cii', profile: 'france' })

    assert.equal(calls[0].url, 'https://api.normapi.de/v1/invoices?syntax=cii&profile=france')
    assert.deepEqual(JSON.parse(calls[0].init.body), request)
  })

  it('sends the France object with a ZUGFeRD PDF too', async () => {
    const { fetch, calls } = generating('%PDF')

    await generateInvoicePdf(request, { fetch, profile: 'france' })

    assert.equal(calls[0].url, 'https://api.normapi.de/v1/invoices?syntax=zugferd&profile=france')
    assert.deepEqual(JSON.parse(calls[0].init.body), request)
  })

  it('sendsPdfLanguage', async () => {
    const { fetch, calls } = generating('%PDF')

    await new Normapi({ fetch }).generateInvoicePdf(request, { profile: 'france', pdfLanguage: 'de' })
    await generateInvoicePdf(request, { fetch, profile: 'france', pdfLanguage: 'fr', letterhead: 'none' })
    await new Normapi({ fetch }).generateInvoicePdf(request, { profile: 'france' })
    await new Normapi({ fetch }).generateInvoicePdf(request, { pdfLanguage: 'fr' })

    assert.equal(
      calls[0].url,
      'https://api.normapi.de/v1/invoices?syntax=zugferd&profile=france&pdfLanguage=de',
    )
    assert.equal(
      calls[1].url,
      'https://api.normapi.de/v1/invoices?syntax=zugferd&profile=france&letterhead=none&pdfLanguage=fr',
    )
    assert.equal(calls[2].url, 'https://api.normapi.de/v1/invoices?syntax=zugferd&profile=france')
    assert.equal(calls[3].url, 'https://api.normapi.de/v1/invoices?syntax=zugferd&pdfLanguage=fr')
  })

  it('sends pdfLanguage with the XML too, and reports it where the service ignored it', async () => {
    const { fetch, calls } = generating('<Invoice/>', {
      'X-Normapi-Ignored-Fields': 'pdfLanguage',
    })

    const result = await new Normapi({ fetch }).generateInvoice(request, {
      syntax: 'ubl',
      profile: 'france',
      pdfLanguage: 'fr',
    })

    assert.equal(
      calls[0].url,
      'https://api.normapi.de/v1/invoices?syntax=ubl&profile=france&pdfLanguage=fr',
    )
    assert.deepEqual(result.ignoredFields, ['pdfLanguage'])
  })
})

describe('the general fields of a parse result', () => {
  it('readsTheGeneralTaxCurrencyFields', async () => {
    const body = altered(responses['21-kartenzahlung-cii'], (answer) => {
      answer.invoice.currency = 'USD'
      answer.invoice.taxCurrency = 'EUR'
      answer.invoice.vatTotalInTaxCurrency = 46.8
      answer.invoice.seller.identifierScheme = '0160'
      answer.stated.vatAccountingCurrency = 'EUR'
      answer.stated.vatTotalInAccountingCurrency = '46.80'
    })
    const { fetch } = answering(200, body)

    const result = await new Normapi({ fetch }).parse('<Invoice/>')

    assert.equal(result.profile, 'xrechnung')
    assert.equal(result.invoice.taxCurrency, 'EUR')
    assert.equal(result.invoice.vatTotalInTaxCurrency, 46.8)
    assert.equal(result.invoice.seller?.identifierScheme, '0160')
    assert.equal(result.invoice.buyer?.identifierScheme, undefined)
    assert.equal('france' in result.invoice, false)
    assert.equal(result.stated.vatTotalInAccountingCurrency, '46.80')
    assert.deepEqual(result, { ...body, validation: null })
  })
})
