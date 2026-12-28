// The type surface of profile 'france', checked by the compiler and run by
// nothing: `npm run check` compiles this file against the sources. A line under
// `@ts-expect-error` must not compile; every other line must.

import type {
  CheckReport,
  ExplainRuleOptions,
  FranceInput,
  GeneratedInvoice,
  GeneratedNextRelease,
  GenerateOptions,
  GeneratePdfOptions,
  NextRelease,
  ReportOptions,
  RuleInfo,
  ValidateOptions,
  ValidationResult,
  InvoiceInput,
  LineInput,
  ParseResult,
  ParsedFrance,
  ParsedNote,
  ParsedTaxRepresentative,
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

// The check report: the options of a check, and a language of its own.

export const reportOptions: ReportOptions = { rules: 'france', pdf: 'check', language: 'fr' }
// @ts-expect-error the report is German, English or French
export const italianReport: ReportOptions = { language: 'it' }
export function verdictOf(report: CheckReport): boolean | null {
  return report.acceptable
}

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
// @ts-expect-error the billing address is an address: it has a country
export const noCountry: FranceInput = { recipient: 'business', operation: 'goods', billingAddress: { city: 'Bordeaux', postcode: '33000' } }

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

// The terms generation carries since the API of 14 December 2026 (0.13), and the stated VAT
// of 2 December: every one optional, for every profile.

export const software: LineInput = {
  name: 'Softwareentwicklung',
  quantity: 24,
  unit: 'HUR',
  unitPrice: '95.00',
  vatCategory: 'S',
  vatRate: 19,
  netAmount: '2280.00',
  originCountry: 'DE',
  attributes: [{ name: 'Abrechnung', value: 'nach Aufwand' }],
  classifications: [{ code: '81111500', scheme: 'TST', version: '19.0501' }, { code: '8471', scheme: 'HS' }],
}

export const carried: InvoiceInput = {
  invoiceNumber: 'RE-2026-9001',
  issueDate: '2026-12-17',
  currency: 'EUR',
  salesOrderReference: 'AB-4711',
  tenderReference: 'LOS-3',
  invoicedObject: 'ZAEHLER-0815',
  invoicedObjectScheme: 'AAA',
  buyerAccountingReference: 'KST-4711',
  note: 'Fiktive Beispielrechnung',
  notes: [{ text: 'Lieferung in zwei Teilen.', subjectCode: 'AAI' }, { text: 'Ohne Code' }],
  seller: {
    name: 'Muster Software GmbH',
    identifier: '4000001000005',
    identifierScheme: '0088',
    additionalIdentifiers: [{ id: '123456789', scheme: '0060' }, { id: 'K-77' }],
    address: {
      street: 'Beispielstraße 12',
      line2: 'Hinterhaus, 2. OG',
      line3: 'Zugang über den Hof',
      city: 'Berlin',
      postcode: '10115',
      countrySubdivision: 'Berlin',
      country: 'DE',
    },
  },
  buyer: { name: 'Beispiel Handel AG', address: { country: 'DE' } },
  payee: { name: 'Beispiel Factoring GmbH', identifier: '4000001000012', identifierScheme: '0088', registrationId: 'HRB 98765' },
  taxRepresentative: { name: 'Steuervertretung Muster GmbH', vatId: 'DE987654321', address: { city: 'Köln', country: 'DE' } },
  payment: {
    meansCode: '58',
    iban: 'DE17100500000123456789',
    additionalAccounts: [{ iban: 'DE02120300000000202051', accountName: 'Beispiel Factoring GmbH', bic: 'BELADEBEXXX' }],
  },
  vatBreakdown: [{ category: 'S', rate: 19, vatAmount: '558.60' }],
  lines: [software],
}

// EN 16931 asks for no payment (an invoice already settled) and of an address only its country.
const { payment: _payment, ...unpaid } = carried
export const settled: InvoiceInput = unpaid
// @ts-expect-error an address has its country
export const noAddressCountry: PartyInput = { name: 'Beispiel Handel AG', address: { city: 'Hamburg' } }
// @ts-expect-error a note has its text
export const codeAlone: InvoiceInput = { ...carried, notes: [{ subjectCode: 'AAI' }] }
// @ts-expect-error a payee has a name
export const namelessPayee: InvoiceInput = { ...carried, payee: { identifier: '4000001000012' } }
// @ts-expect-error a tax representative has a VAT id
export const noRepresentativeVat: InvoiceInput = { ...carried, taxRepresentative: { name: 'S', address: { country: 'DE' } } }
// @ts-expect-error a further account has its IBAN
export const noIban: InvoiceInput = { ...carried, payment: { meansCode: '58', additionalAccounts: [{ bic: 'BELADEBEXXX' }] } }
// @ts-expect-error a classification names its scheme
export const schemeless: LineInput = { ...software, classifications: [{ code: '8471' }] }
// @ts-expect-error a stated VAT amount names the group it is for
export const groupless: InvoiceInput = { ...carried, vatBreakdown: [{ vatAmount: 1 }] }

// The same terms as a parse result reads them: absent where the document has none.

export const notes: readonly ParsedNote[] | null | undefined = result.invoice.notes
export const subject: string | null | undefined = result.invoice.notes?.[0]?.subjectCode
export const salesOrder: string | null | undefined = result.invoice.salesOrderReference
export const accounting: string | null | undefined = result.invoice.buyerAccountingReference
export const payeeName: string | undefined = result.invoice.payee?.name
export const representative: ParsedTaxRepresentative | null | undefined = result.invoice.taxRepresentative
export const representativeCity: string | null | undefined = result.invoice.taxRepresentative?.address.city
export const furtherId: string | undefined = result.invoice.seller?.additionalIdentifiers?.[0]?.id
export const line2: string | null | undefined = result.invoice.seller?.address?.line2
export const furtherIban: string | undefined = result.invoice.payment?.additionalAccounts?.[0]?.iban
export const origin: string | null | undefined = result.invoice.lines[0]?.originCountry
export const classScheme: string | undefined = result.invoice.lines[0]?.classifications?.[0]?.scheme
export const attribute: string | undefined = result.invoice.lines[0]?.attributes?.[0]?.value
export const lineNet: number | null | undefined = result.invoice.lines[0]?.netAmount
// @ts-expect-error a note's text is text
export const numericNote: number | undefined = result.invoice.notes?.[0]?.text

// Peppol BIS Billing 3.0: a profile, a rule set, the next release beside a
// verdict and a generation, and the Peppol texts of a rule.

export const peppol: Profile = 'peppol'
export const peppolRules: ValidateOptions = { rules: 'peppol' }
// @ts-expect-error the service checks the French or the Peppol rules on request, no other
export const belgianRules: ValidateOptions = { rules: 'belgium' }
export const peppolTexts: ExplainRuleOptions = { rules: 'peppol' }
// @ts-expect-error only the Peppol texts are asked for by name
export const frenchTexts: ExplainRuleOptions = { rules: 'france' }

declare const verdict: ValidationResult
declare const generated: GeneratedInvoice
declare const rule: RuleInfo
export const nextReleaseOfVerdict: NextRelease | undefined = verdict.nextRelease
export const laterFindings: readonly string[] | undefined = verdict.nextRelease?.findings.map((finding) => finding.code)
export const next: GeneratedNextRelease | null = generated.nextRelease
export const nextCodes: readonly string[] | undefined = generated.nextRelease?.findingCodes
export const answeredBy: string | undefined = rule.rules
