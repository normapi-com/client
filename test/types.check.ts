// The type surface of profile 'france', checked by the compiler and run by
// nothing: `npm run check` compiles this file against the sources. A line under
// `@ts-expect-error` must not compile; every other line must.

import type {
  FranceInput,
  GenerateOptions,
  GeneratePdfOptions,
  InvoiceInput,
  ParseResult,
  ParsedFrance,
  PartyInput,
  PdfLanguage,
  Profile,
  SingleTaxablePersonInput,
  generateInvoice,
} from '../src/index.js'

// The profiles a caller can ask for, and the language of the page.

export const profiles: readonly Profile[] = ['xrechnung', 'en16931', 'france']
// @ts-expect-error a profile the service does not write
export const unknownProfile: Profile = 'austria'

export const languages: readonly PdfLanguage[] = ['de', 'en', 'fr']
// @ts-expect-error the page is German, English or French
export const italian: PdfLanguage = 'it'
// @ts-expect-error the two letters, in lower case
export const britishEnglish: PdfLanguage = 'en-GB'

export const pdfOptions: GeneratePdfOptions = { profile: 'france', pdfLanguage: 'fr' }
export const xmlOptions: GenerateOptions = { syntax: 'cii', profile: 'france', pdfLanguage: 'de' }
export const englishPage: GeneratePdfOptions = { pdfLanguage: 'en' }
// @ts-expect-error the page is German, English or French
export const italianPage: GeneratePdfOptions = { pdfLanguage: 'it' }
// @ts-expect-error a profile the service does not write
export const unknownProfileOption: GenerateOptions = { profile: 'austria' }

// The france object: the recipient and the operation are the two required parts.

export const least: FranceInput = { recipient: 'business', operation: 'goods' }

export const taxablePerson: SingleTaxablePersonInput = {
  memberId: '123456789',
  name: 'Groupe Exemple',
  vatId: 'FR37200000008',
  address: { city: 'Lyon', postcode: '69002', country: 'FR' },
}

export const most: FranceInput = {
  recipient: 'public',
  operation: 'mixed',
  stage: 'final',
  vatOnDebits: true,
  vatFranchise: false,
  discountTerms: 'Pas d’escompte',
  latePenalty: 'Trois fois le taux d’intérêt légal',
  recoveryFee: 'Indemnité forfaitaire : 40 EUR',
  serviceCode: 'SERV-ACHATS',
  singleTaxablePerson: taxablePerson,
  billingAddress: { street: '3 quai des Chartrons', city: 'Bordeaux', postcode: '33000', country: 'FR' },
}

// @ts-expect-error the recipient is required
export const noRecipient: FranceInput = { operation: 'goods' }
// @ts-expect-error the operation is required
export const noOperation: FranceInput = { recipient: 'business' }
// @ts-expect-error not a recipient
export const person: FranceInput = { recipient: 'person', operation: 'goods' }
// @ts-expect-error not an operation
export const rental: FranceInput = { recipient: 'business', operation: 'rental' }
// @ts-expect-error not a stage
export const partial: FranceInput = { recipient: 'business', operation: 'goods', stage: 'partial' }
// @ts-expect-error vatOnDebits is a flag
export const debits: FranceInput = { recipient: 'business', operation: 'services', vatOnDebits: 'yes' }
// @ts-expect-error a single taxable person has an address
export const noAddress: SingleTaxablePersonInput = { memberId: '1', name: 'G', vatId: 'FR1' }
// @ts-expect-error the billing address is an address: it has a city
export const noCity: FranceInput = { recipient: 'business', operation: 'goods', billingAddress: { postcode: '1', country: 'FR' } }

// The general fields, for every profile: the identifier scheme, BT-6 and BT-111.

export const schemed: PartyInput = {
  name: 'Atelier Exemple SAS',
  identifier: '12345678900019',
  identifierScheme: '0009',
  address: { city: 'Lyon', postcode: '69002', country: 'FR' },
}

export const french: InvoiceInput = {
  invoiceNumber: 'FA-2026-0042',
  issueDate: '2026-11-12',
  currency: 'USD',
  taxCurrency: 'EUR',
  vatTotalInTaxCurrency: '46.80',
  seller: schemed,
  buyer: { name: 'Boulangerie Modèle SARL', address: { city: 'Villeurbanne', postcode: '69100', country: 'FR' } },
  payment: { meansCode: '58' },
  lines: [{ name: 'Conseil', quantity: 2, unit: 'HUR', unitPrice: '120.00', vatCategory: 'S', vatRate: 20 }],
  france: most,
}

export const withNumber: InvoiceInput = { ...french, vatTotalInTaxCurrency: 46.8 }
// @ts-expect-error the tax currency is a code
export const numericCurrency: InvoiceInput = { ...french, taxCurrency: 978 }
// @ts-expect-error the france object has its own shape
export const frenchAsText: InvoiceInput = { ...french, france: 'france' }

// A parse result: the profile this version knows or null, and the French fields as
// read. Whatever the service leaves out or sends as null is read as absent or null,
// and a value of a list this version does not know is a string.

declare const result: ParseResult

export const profile: Profile | null = result.profile
export const read: ParsedFrance | null | undefined = result.invoice.france
export const empty: ParsedFrance = {}
export const nothing: ParsedFrance = {
  recipient: null,
  operation: null,
  stage: null,
  vatOnDebits: null,
  vatFranchise: null,
  discountTerms: null,
  latePenalty: null,
  recoveryFee: null,
  serviceCode: null,
  singleTaxablePerson: null,
  billingAddress: null,
}
export const later: ParsedFrance = { recipient: 'marketplace', operation: 'rental', stage: 'partial' }
export const partialPerson: ParsedFrance = { singleTaxablePerson: { name: 'Groupe Exemple', address: { city: 'Lyon' } } }
export const recipient: string | null | undefined = result.invoice.france?.recipient
export const stage: string | null | undefined = result.invoice.france?.stage
export const flag: boolean | null | undefined = result.invoice.france?.vatOnDebits
export const memberId: string | null | undefined = result.invoice.france?.singleTaxablePerson?.memberId
export const city: string | null | undefined = result.invoice.france?.singleTaxablePerson?.address?.city
export const billing: string | null | undefined = result.invoice.france?.billingAddress?.city
export const scheme: string | null | undefined = result.invoice.seller?.identifierScheme
export const taxCurrency: string | null | undefined = result.invoice.taxCurrency
export const vatTotal: number | null | undefined = result.invoice.vatTotalInTaxCurrency
// @ts-expect-error the recipient is text, never a number
export const numericRecipient: ParsedFrance = { recipient: 3 }
// @ts-expect-error a flag is a flag, or null
export const textFlag: ParsedFrance = { vatOnDebits: 'yes' }
// @ts-expect-error the profile is a name, never a number
export const numericProfile: number | null = result.profile

// What was read goes back to generation as it is.

export const backAgain: Parameters<typeof generateInvoice>[0] = result.invoice
