# @normapi/client

Validate, generate and read German e-invoices — **XRechnung** (UBL and CII)
and **ZUGFeRD / Factur-X** hybrid PDFs — against the official KoSIT rule set,
without running a Java toolchain yourself.

This is the client for [NormAPI](https://normapi.com). The service embeds the
official validator and the current XRechnung rule set; this package is a thin,
zero-dependency wrapper around one HTTP call.

```bash
npm install @normapi/client
```

## Validate an invoice

```ts
import { validate } from '@normapi/client'
import { readFile } from 'node:fs/promises'

const result = await validate(await readFile('invoice.xml'), {
  documentName: 'invoice.xml',
  language: 'de', // explanations in German, or 'fr' for French; English when omitted
})

if (result.acceptable) {
  console.log(`valid — checked as ${result.scenario}, rules ${result.rulesetVersion}`)
} else {
  for (const finding of result.findings) {
    console.log(`${finding.severity} ${finding.code}: ${finding.text}`)
    if (finding.explanation !== null) {
      console.log(`  ${finding.explanation.problem ?? finding.explanation.meaning}`)
      console.log(`  fix: ${finding.explanation.fix}`)
    }
  }
}
```

ZUGFeRD / Factur-X PDFs work the same way — pass the PDF bytes. The service
detects the content, extracts the embedded invoice XML, and validates that:

```ts
const result = await validate(await readFile('rechnung.pdf'))
```

Add `pdf: 'check'` to have the PDF itself examined as well (PDF/A-3 and its XMP
metadata); what it breaks comes back as warnings.

### A report for whoever issued the invoice: `validateReport`

Only the sender can correct an invoice. `validateReport` runs the same check and
returns a PDF to send them: which invoice it is, what is wrong and what a
correct invoice says, in plain words, then a part for their software with the
fix, the official rule text and the location of each point.

```ts
import { validateReport } from '@normapi/client'
import { readFile, writeFile } from 'node:fs/promises'

const report = await validateReport(await readFile('invoice.xml'), {
  documentName: 'invoice.xml', // printed in the report
  language: 'en', // or 'de', 'fr': the language of whoever reads it
})

if (report.acceptable === false) {
  await writeFile('check-report.pdf', report.pdf)
}
```

`acceptable` is `null` when no rules judged the document. The report is free
and never counted, takes `rules`, `pdf` and `customer` like `validate`, and is
made in memory and not stored. It holds the invoice's number, names and amounts,
so treat it like the invoice itself.

### French invoices: `rules: 'france'`

The German rules judge a document unless you choose otherwise. `rules: 'france'`
judges it by the French rules instead — FNFE's, the EN 16931 or profile rules
and then `BR-FR`:

```ts
const result = await validate(await readFile('facture.xml'), { rules: 'france' })

console.log(result.rules) // 'france'
console.log(result.notChecked) // what the French rules could not check
```

The French rules are chosen, never guessed from the document: a German invoice
fails them at once. `'france'` and `'peppol'` are the values (see
[Peppol BIS](#peppol-bis-rules-peppol-and-profile-peppol)); the service refuses
any other with a 400, and the rules the document declares apply when `rules` is
left out. Explanations come in French with `language: 'fr'`.

A Factur-X PDF is checked as a file as well, for the profiles France checks —
PDF/A-3 and the conformance level in its XMP metadata. Those findings are
errors, and they count towards `acceptable`: `origin: 'PDFA'` for the PDF/A
check, `'NORMAPI'` for a note NormAPI writes itself, such as an XMP level that
disagrees with the XML.

## Generate an invoice

Send invoice data, get back a validated XRechnung 3.0.2 (UBL). The server
computes every total in decimal arithmetic, and **no invoice leaves
unvalidated**: a resolved promise carries XML the official rule set accepted.

```ts
import { generateInvoice, InvoiceNotPermittedError } from '@normapi/client'
import { writeFile } from 'node:fs/promises'

try {
  const { xml, rulesetVersion, scenario } = await generateInvoice({
    invoiceNumber: 'RE-2026-0815',
    issueDate: '2026-08-13',
    dueDate: '2026-09-12',
    currency: 'EUR',
    buyerReference: '04011000-12345-03',
    seller: {
      name: 'Muster Software GmbH',
      vatId: 'DE123456789',
      address: { street: 'Beispielstraße 12', city: 'Berlin', postcode: '10115', country: 'DE' },
      contact: { name: 'Maria Muster', phone: '+49 30 1234567', email: 'maria@muster-software.de' },
    },
    buyer: {
      name: 'Beispiel Handel AG',
      address: { city: 'Hamburg', postcode: '20095', country: 'DE' },
    },
    payment: { meansCode: '58', iban: 'DE02120300000000202051' },
    lines: [
      { name: 'Softwarelizenz', quantity: 3, unit: 'C62', unitPrice: '199.00', vatCategory: 'S', vatRate: 19 },
    ],
  }, { apiKey: process.env.NORMAPI_API_KEY })
  await writeFile('rechnung.xml', xml)
  console.log(`generated — ${scenario}, rules ${rulesetVersion}`)
} catch (error) {
  if (error instanceof InvoiceNotPermittedError) {
    // the data describes an invoice German rules do not permit —
    // each finding names the violated rule (BR-DE-16, …) and the fields
    // of your data it concerns (seller.vatId, seller.taxNumber)
    for (const f of error.findings) console.error(`${f.code} [${f.fields.join(', ')}]: ${f.text}`)
    console.error('to correct:', error.fields) // the errors' fields, each once
  } else {
    throw error
  }
}
```

Money fields accept strings (`"199.00"`) as well as numbers — strings never
touch a float on their way to the server's BigDecimal.

A refusal's `fields` are paths into the data you sent, written like the
paths of a 400: `buyer.vatId`, `lines[1].unit`, indices from 0. A missing
field is named too — a missing Leitweg-ID names `buyerReference` — and a rule
about one field of every line keeps the position open:
`lines[].vatExemptionReason`. A finding names none where no field can be
told, such as a rule on the computed totals.

Prefer CII syntax? `generateInvoice(data, { syntax: 'cii' })`.

### Invoices to businesses: `profile: 'en16931'`

The default is XRechnung, which public-sector buyers require, and which adds
three things to the European norm: a buyer reference (the Leitweg-ID,
BR-DE-15), a seller contact (BR-DE-2) and an electronic address on both sides.
Between businesses § 14 UStG accepts the norm alone. Pass the profile and
leave those out:

```ts
await generateInvoice(
  {
    invoiceNumber: 'SM-2026-047',
    issueDate: '2026-10-20',
    dueDate: '2026-11-03',
    currency: 'EUR',
    seller: {
      name: 'Studio Muster Grafikdesign',
      vatId: 'DE312456789',
      address: { city: 'Freiburg im Breisgau', postcode: '79098', country: 'DE' },
    },
    buyer: {
      name: 'Beispiel Backstube GmbH',
      address: { city: 'Freiburg im Breisgau', postcode: '79104', country: 'DE' },
    },
    payment: { meansCode: '58', iban: 'DE31680501012345678901' },
    lines: [
      { name: 'Logo-Entwicklung', quantity: 1, unit: 'C62', unitPrice: '1200.00', vatCategory: 'S', vatRate: 19 },
    ],
  },
  { profile: 'en16931', apiKey: process.env.NORMAPI_API_KEY },
)
```

The document is then checked against EN 16931 itself (scenario
`EN16931 (UBL Invoice)`), and a ZUGFeRD PDF carries the profile EN 16931.

### Invoices from France: `profile: 'france'`

For a seller established in France, `profile: 'france'` writes the EN 16931
invoice with what French law adds to it, and checks it against FNFE's French
rules (`BR-FR`) before it is returned. What only France asks of an invoice goes
in the `france` object, which the profile requires: `recipient` (`'business'`,
`'abroad'`, `'consumer'` or `'public'`) and `operation` (`'goods'`,
`'services'` or `'mixed'`).

Upgrading from 0.10: the `Profile` type, and the `profile` of a parse result,
now include `'france'`. Code that switches over every profile, or keeps a
`Record<Profile, …>`, needs a `'france'` case before it compiles again.

```ts
await generateInvoice(
  {
    invoiceNumber: 'F2026-0002',
    issueDate: '2026-11-03',
    dueDate: '2026-12-03',
    invoicePeriod: { startDate: '2026-10-01', endDate: '2026-10-31' },
    currency: 'EUR',
    seller: {
      name: 'Atelier Exemple SAS',
      vatId: 'FR88100000009',
      registrationId: '100000009', // the SIREN
      registrationIdScheme: '0002',
      electronicAddress: 'facturation@atelier-riviere.example',
      address: { street: '12 rue des Tanneurs', city: 'Lyon', postcode: '69002', country: 'FR' },
    },
    buyer: {
      name: 'Maison Exemple SARL',
      vatId: 'FR37200000008',
      registrationId: '200000008',
      registrationIdScheme: '0002',
      address: { street: '55 avenue de la République', city: 'Nantes', postcode: '44000', country: 'FR' },
    },
    payment: { meansCode: '58', iban: 'FR2012542547256985425874698' },
    lines: [
      { name: 'Conseil en aménagement d’atelier', quantity: 18, unit: 'HUR', unitPrice: '85.00', vatCategory: 'S', vatRate: 20 },
    ],
    france: { recipient: 'business', operation: 'services' },
  },
  { profile: 'france', syntax: 'cii', apiKey: process.env.NORMAPI_API_KEY },
)
```

`france` also takes `stage`, `vatOnDebits`, `vatFranchise`, the notes
`discountTerms`, `latePenalty` and `recoveryFee`, a public buyer's
`serviceCode`, a `singleTaxablePerson` and a `billingAddress`: see
`FranceInput`. A party's identifier carries its scheme in `identifierScheme`
(`'0009'` for a SIRET), and an invoice in another currency whose VAT is stated
in euros gives `taxCurrency` and `vatTotalInTaxCurrency` — these two and the
scheme belong to every profile. A mistake in the request that the French rules
would refuse is a 400 whose `detail` names the field.

In a ZUGFeRD PDF the profile is EN 16931 and the page is in French;
`pdfLanguage: 'de'` gives it in German, `pdfLanguage: 'en'` in English, and
`pdfLanguage: 'fr'` in French under any profile. The French legal mentions stay
French on every page. The option is sent only when you give it. For `syntax: 'ubl'` and
`'cii'` there is no page: the service ignores it and names it in
`ignoredFields`.

```ts
const { pdf } = await generateInvoicePdf(invoiceData, {
  profile: 'france',
  pdfLanguage: 'fr',
  apiKey: process.env.NORMAPI_API_KEY,
})
```

NormAPI writes and checks the invoice and hands it back to you; what you do
with it afterwards is yours.

### Peppol BIS: `rules: 'peppol'` and `profile: 'peppol'`

A Peppol BIS Billing 3.0 document — its BT-24 names Peppol — is judged by
OpenPeppol's rules without asking: `result.rules` is `'peppol'`. Asking for
`rules: 'peppol'` on any other document returns a note saying so, not a verdict.
Explain a code of a Peppol verdict with `explainRule(code, { rules: 'peppol' })`:
the codes the Peppol rules share with KoSIT's read differently there.

Until 22 February 2027, when Peppol BIS Billing 3.1.0 becomes mandatory, a
Peppol result also says what that release would answer, without changing the
verdict:

```ts
const result = await validate(await readFile('invoice-peppol.xml'))

if (result.nextRelease && !result.nextRelease.acceptable) {
  // fix these before result.nextRelease.mandatoryFrom
  console.log(result.nextRelease.findings.map((finding) => finding.code))
}
```

`profile: 'peppol'` writes Peppol BIS Billing 3.0 as UBL, checked against
OpenPeppol's rules before it is returned. Both electronic addresses need a
scheme from Peppol's list (EAS), such as `0088` for a GLN or `9930` for a German
VAT number: there is no `EM` default. `syntax: 'cii'`, a PDF, a letterhead,
`pdfLanguage`, an electronic address without a scheme from that list, and more
than one document note unless seller and buyer are both in Germany are each a
400 naming the field; what else OpenPeppol's rules refuse is a 422 naming the
rule, as under every profile.

```ts
const generated = await generateInvoice(
  {
    invoiceNumber: 'P2026-0001',
    issueDate: '2026-12-18',
    dueDate: '2027-01-17',
    currency: 'EUR',
    buyerReference: 'PO-4711',
    seller: {
      name: 'Muster Software GmbH',
      vatId: 'DE123456789',
      electronicAddress: '4000001000005',
      electronicAddressScheme: '0088',
      address: { street: 'Hauptstraße 1', city: 'Freiburg', postcode: '79098', country: 'DE' },
    },
    buyer: {
      name: 'Beispiel Handel GmbH',
      vatId: 'ATU12345678',
      electronicAddress: 'ATU12345678',
      electronicAddressScheme: '9914', // an Austrian VAT number
      address: { street: 'Ring 5', city: 'Wien', postcode: '1010', country: 'AT' },
    },
    payment: { meansCode: '58', iban: 'DE02120300000000202051' },
    lines: [
      {
        name: 'Software licence, 12 months',
        quantity: 1,
        unit: 'ANN',
        unitPrice: '1200.00',
        vatCategory: 'AE',
        vatRate: 0,
        vatExemptionReason: 'Reverse charge',
      },
    ],
  },
  { profile: 'peppol', apiKey: process.env.NORMAPI_API_KEY },
)

console.log(generated.nextRelease) // what Peppol BIS 3.1.0 says, or null
```

`generated.nextRelease` carries the release, its date, its verdict and the
codes of what it adds (`findingCodes`). A parse result names the profile
`'peppol'` for a Peppol BIS document.

Upgrading from 0.13: `Profile` now includes `'peppol'`, so code that switches
over every profile, or keeps a `Record<Profile, …>`, needs a `'peppol'` case;
`GeneratedInvoice` gains `nextRelease`. `parse()` now answers `profile:
'peppol'` for a Peppol BIS document, where 0.13 answered `null`: code that
passes a parse result's `profile` back to `generateInvoice` now asks for
Peppol BIS, which needs both electronic addresses with a scheme from Peppol's
list.

### Attachments: a timesheet inside the invoice

Supporting documents (BG-24) travel inside the e-invoice as base64, or as a
link. PDF, PNG, JPEG, CSV, XLSX and ODS are permitted, up to 20 files and
3 MB together:

```ts
import { readFile } from 'node:fs/promises'

const timesheet = await readFile('stundennachweis-2026-09.pdf')

await generateInvoice({
  ...invoiceData,
  attachments: [
    {
      id: 'SN-2026-09',
      description: 'Stundennachweis September 2026',
      filename: 'stundennachweis-2026-09.pdf',
      mimeCode: 'application/pdf',
      content: timesheet.toString('base64'),
    },
    { id: 'Leistungsbeschreibung', url: 'https://www.example.com/leistungsbeschreibung.pdf' },
  ],
})
```

A type the rules do not permit, or a filename used twice, is an
`InvoiceNotPermittedError` naming BR-CL-24 or BR-DE-22. In a ZUGFeRD PDF the
files sit in the embedded XML, and the invoice page lists them.

### A payee, a tax representative, coded notes and further references

Since 0.13 the client types the rest of what EN 16931 carries, under every
profile — all of it optional:

```ts
await generateInvoice({
  ...invoiceData,
  salesOrderReference: 'AB-4711', // BT-14, your order confirmation
  tenderReference: 'LOS-3', // BT-17
  invoicedObject: 'ZAEHLER-0815', // BT-18, with its scheme in invoicedObjectScheme
  invoicedObjectScheme: 'AAA',
  buyerAccountingReference: 'KST-4711', // BT-19, the buyer's cost centre
  notes: [{ text: 'Es gelten unsere AGB.', subjectCode: 'REG' }],
  payee: { name: 'Beispiel Factoring GmbH', identifier: '4000001000012', identifierScheme: '0088' },
  taxRepresentative: {
    name: 'Steuervertretung Muster GmbH',
    vatId: 'DE987654321',
    address: { city: 'Köln', postcode: '50667', country: 'DE' },
  },
  payment: {
    meansCode: '58',
    iban: 'DE02120300000000202051',
    additionalAccounts: [{ iban: 'DE17100500000123456789', bic: 'BELADEBEXXX' }],
  },
})
```

- `note` stays the first note, without a subject code; `notes` holds the ones
  after it, each with a UNTDID 4451 `subjectCode` if it has one.
- The seller takes further identifiers in `additionalIdentifiers`; an address
  takes `line2`, `line3` and `countrySubdivision`.
- A line takes `attributes` (name and value), `originCountry`,
  `classifications` (code, scheme, version) and `netAmount`, the line net as
  your own program rounded it — summed into the totals in place of the
  computed one.
- `vatBreakdown` states the VAT you charged per category and rate, in place of
  the computed amount; it is refused with a 400 naming the field when it is 1.00
  or more away from the computed amount, or names a group without lines. See
  `StatedVatInput`.
- An address requires only its `country`, and `payment` may be left out — the
  European norm asks no more. XRechnung asks for city and postcode on seller,
  buyer and a delivery address, and for the payment (BR-DE-1): left out there,
  the invoice is an `InvoiceNotPermittedError` naming the rule. With
  `profile: 'en16931'` an invoice that is already settled can go without
  `payment`.

Upgrading from 0.12: `AddressInput.city` and `postcode`, and
`InvoiceInput.payment`, are optional now. Code that reads them off its own
`InvoiceInput` values may need a check for `undefined` before it compiles
again.

## Generate a ZUGFeRD hybrid PDF

The complete hybrid: a human-readable A4 invoice page as PDF/A-3 with the
validated CII invoice embedded — ready to email to any recipient, with or
without e-invoicing software.

```ts
import { generateInvoicePdf } from '@normapi/client'
import { writeFile } from 'node:fs/promises'

const { pdf, scenario } = await generateInvoicePdf(invoiceData, {
  apiKey: process.env.NORMAPI_API_KEY,
})
await writeFile('rechnung.pdf', pdf)
```

The embedded invoice is an XRechnung; `{ profile: 'en16931' }` makes the PDF a
ZUGFeRD EN 16931 hybrid for a business recipient, and `{ profile: 'france' }`
one for a seller in France, with its page in French.

### The page's language: `pdfLanguage`

The page is German, and French under `profile: 'france'`. `pdfLanguage: 'en'`
prints it in English: the labels, dates as `08 Dec 2026` and amounts as
`1,234.56`. `'de'` and `'fr'` choose the other two. The embedded XML is the
same in every language.

```ts
const { pdf } = await generateInvoicePdf(invoiceData, {
  profile: 'en16931',
  pdfLanguage: 'en',
  apiKey: process.env.NORMAPI_API_KEY,
})
```

### Your letterhead: `letterhead: 'none'`

The invoice page is printed on your account's letterhead when it has one,
uploaded in the dashboard at <https://normapi.com/konto/briefkopf>. There is
nothing to pass for that: `letterhead` defaults to `'auto'`, and `'none'` gives
the standard layout.

```ts
const { pdf, letterhead, letterheadSkipped } = await generateInvoicePdf(invoiceData, {
  apiKey: process.env.NORMAPI_API_KEY,
  letterhead: 'none',
})
// letterhead: the id of the letterhead the PDF is printed on, else null
// letterheadSkipped: why the account's letterhead was left out, else null —
// here 'requested', if the account has a letterhead
```

`auto` prints it on the letterhead unless the call is for one of your
customers (`customer`), the letterhead names a seller and the invoice's seller
is another, or the letterhead waits for confirmation in the dashboard or
failed its re-check. `letterheadSkipped` then says why: `customer-call`,
`seller-mismatch`, `needs-confirmation` or `recheck-failed`, and `requested`
for `'none'`; a reason a later service adds comes through as it was sent. An
account without a letterhead gets `null` for both. A letterhead is never named
by its id, and the client has no methods for managing one; that is done in the
dashboard.

## Read an incoming invoice

`parse` turns a received e-invoice into data — XRechnung or any EN 16931
invoice as UBL or CII, or a ZUGFeRD / Factur-X PDF, whose embedded XML is what
gets read. Free and never counted, like validation; no key needed.

```ts
import { parse } from '@normapi/client'
import { readFile } from 'node:fs/promises'

const { invoice, stated, notMapped } = await parse(await readFile('eingang.pdf'))

console.log(invoice.invoiceNumber, invoice.seller?.name, invoice.payment?.iban)
for (const [index, line] of invoice.lines.entries()) {
  console.log(line.name, line.quantity, line.unit, stated.lines[index]?.netAmount)
}
console.log(`due: ${stated.amountDue} ${invoice.currency}`)
```

- `invoice` has the shape `generateInvoice` takes, so a document can be read,
  changed and generated again — `generateInvoice(invoice, { profile })` with
  the `profile` the result names: `'xrechnung'`, `'en16931'`, `'france'` for an
  invoice read as French, `'peppol'` for a Peppol BIS document, or `null` for
  any other declaration, and for a profile this version does not know, so that a
  profile the service names later
  does not cost you the result. Every field is present, `null` where the
  document has no value — except `france` (what a French invoice carries, with
  `recipient`, `operation` and the rest), `taxCurrency`, `vatTotalInTaxCurrency`,
  a party's `identifierScheme`, and the terms of 0.13 above (`notes`, the four
  references, `payee`, `taxRepresentative`, `additionalIdentifiers`, the address
  lines, `additionalAccounts`, and a line's `attributes`, `originCountry` and
  `classifications`), which are absent or `null` where the document has none.
  These are read leniently, since a later service may add to them: every part
  of `france` is optional and may be `null`, a value of `recipient`,
  `operation` or `stage` this version does not know comes through as the text
  it was, a part it does not know stays as it came, and a part of the wrong
  type is read as absent. None of that costs you the result. A line's
  `netAmount` stays out: the stated net is in `stated`, below.
- `stated` holds what generation computes and the invoice shape therefore
  leaves out — the totals, the VAT breakdown, each line's net — as exact
  decimal strings, never a float: `"336.9"` stays `"336.9"`.
- `notMapped` lists every value of the document the result does not carry,
  each path with a count: a line's accounting reference (BT-133), a buyer's
  legal form, a date that is no date. Empty for an invoice NormAPI generated;
  nothing is dropped without a trace.
- `{ validate: true }` adds the KoSIT verdict as `validation`, exactly what
  `validate` returns. Without it no rules run, and `validation` is `null`.

A document with gaps is read as far as it goes. Only one that is no invoice at
all throws: a `NormapiError` with status 422 and a `detail` that says why —
not well-formed XML, a DOCTYPE, a root that is no invoice, a PDF without one.

## Invoicing for your own customers

Software that generates invoices for its own customers — accounting, a shop
system, a portal — names the customer each call is for. It stays one account
with one allowance; NormAPI counts each customer on its own, and you can hold
any customer to a monthly ceiling.

```ts
import { Normapi, CustomerQuotaExceededError } from '@normapi/client'

// One client per customer, or `{ customer }` on a single call (null for none).
const client = new Normapi({ apiKey: process.env.NORMAPI_KEY, customer: 'tenant-42' })

try {
  const { xml, customerQuota } = await client.generateInvoice(invoice)
  // customerQuota: { used, limit } when tenant-42 has a ceiling, else null
} catch (error) {
  if (error instanceof CustomerQuotaExceededError) {
    // tenant-42 generated its error.limit invoices this month; the others carry on
  }
}

await client.setCustomerAllowance('tenant-42', 500) // at most 500 invoices a month
await client.clearCustomerAllowance('tenant-42')

// The month, to bill each customer on what it generated:
for await (const row of client.customers({ month: '2026-10' })) {
  console.log(row.customer, row.generated, row.refused, row.monthlyInvoices)
}
```

- The reference is `X-Normapi-Customer`: 1–64 letters, digits and `. _ : -`,
  starting with a letter or digit, case-sensitive. Send your internal id,
  never a name or an email address — it is stored in the usage counters and
  the request log.
- It is sent with `validate`, `parse`, `generateInvoice` and
  `generateInvoicePdf`, and counts only on calls with a key.
- `CustomerQuotaExceededError` is a 429 but not a `RateLimitError`: its
  `retryAfterSeconds` runs to the start of the next month (`resetsAt`).
- `listCustomers({ month, limit, cursor })` reads one page; `customers()`
  walks them all; `getCustomer(ref)` reads one. These need a key that belongs
  to an account. A key bound to one customer in the account area counts for
  that customer without the header, sees only that customer, and cannot change
  a ceiling.

## Reading the result

- **`acceptable` is the verdict.** Base accept/reject decisions on this flag
  and nothing else.
- `schematronValid` is *not* a verdict: the German rule set emits
  informational advisories on perfectly valid invoices, and any advisory sets
  it false while `acceptable` stays true.
- `businessRulesEvaluated: false` means a schema failure stopped the pipeline
  early — an empty findings list then means "not checked", never "nothing
  wrong".
- `scenario` names the rules that judged the document: an XRechnung invoice
  gets the German CIUS (`EN16931 XRechnung (UBL Invoice)`), a plain EN 16931
  profile — typical for B2B ZUGFeRD — gets the European core rules
  (`EN16931 (CII)`). `scenario: null` means no rule scenario matched the
  declared profile: nothing was checked, and `acceptable: false` is a refusal
  to judge, not a judgement.
- Every result records `rulesetVersion`, so a verdict can always be traced to
  the rules in force when it was made.
- A generated invoice's `ignoredFields` lists what the data carried that no
  part of an invoice knows — `lines[0].articleNumber` sent for
  `sellerItemId` — and so went into no document. Empty when every field was
  used.
- `text` is the rule set's own wording. `explanation` says the same in plain
  language — `meaning`, `cause`, `fix`, and a `url` to where the rule is
  explained on normapi.com — in German, English or French
  (`language: 'de' | 'en' | 'fr'`, English by default). Every finding is
  explained, those of the XML schema and of the PDF check included. For a reader
  who has never seen a rule code it also has `problem`, what is wrong in one
  sentence, and `correction`, what a correct invoice says.
- `inThisInvoice` is what this very invoice says: "This invoice says EUR 999.99;
  by calculation it is EUR 336.90." It is left out where the service cannot name
  it for certain. It quotes the invoice, so keep it out of your logs.
- `rules` is `'france'` when the French rules judged the document, `'peppol'`
  when OpenPeppol's did, and is left out of every other result. That includes
  an EXTENDED-CTC-FR invoice you did not ask `rules: 'france'` for: its
  identifier is one only France uses, so the service judges it by the French
  rules anyway (its PDF, if it is one, is then not checked). A Peppol BIS
  Billing 3.0 document is judged by the Peppol rules unasked in the same way.
- `suggestedRules` is `'france'` when the document looks like a French invoice
  and was checked without the French rules. The verdict is the German rules';
  validate again with `rules: 'france'` to have France's judge it. Left out
  otherwise.
- `'france'` and `'peppol'` are the rule sets today, in `rules` and in
  `suggestedRules`. Both are typed `RuleSet`, `'france'`, `'peppol'` or any
  other text, so an editor suggests them and a rule set the service names later
  reaches you as its name rather than costing you the result: the client passes
  on any other non-empty value the service sends. (The option `rules` you send
  is `'france'` or `'peppol'`.)
- `notChecked` lists what a verdict does not cover, as fixed words. Under the
  French rules, what they could not check from the invoice alone:
  `siren-status`, `ppf-directory`, `invoice-number-uniqueness`,
  `rules-outside-schematron`, and `chorus-pro` for a public buyer. Under the
  Peppol rules: `participant-registration`, `peppol-envelope` and
  `receiver-rules`. A Peppol document the Peppol rules do not check — a
  Self-Billing document, an SBDH envelope, a Peppol invoice inside a PDF — is
  judged by the German rules with one word saying why: `peppol-self-billing`,
  `peppol-envelope-upload` or `peppol-in-pdf`. It is left out when empty. The
  words are typed as plain strings: a word added later reaches you instead of
  costing you the result.
- `nextRelease`, on a Peppol result until 22 February 2027, is what Peppol BIS
  Billing 3.1.0 would answer: its `rulesetVersion`, `mandatoryFrom`,
  `acceptable`, and the `findings` it adds. It never changes the verdict, and a
  `nextRelease` this version cannot read is left out rather than costing you
  the result.
- `origin` says what produced a finding: `SCHEMA` and `SCHEMATRON` for every
  invoice, `PDFA` (the PDF/A-3 check of a Factur-X PDF) in the results of the
  French rules, and `NORMAPI` (a note from NormAPI itself, such as a profile
  France does not accept, or a document the Peppol rules do not check) in the
  results of the French and the Peppol rules. `validate()` throws on a finding
  of any other origin rather than return a result with a finding missing.
- `test` is the assertion that failed, and is `null` for schema findings and
  for every finding of the Peppol rules: OpenPeppol's rule files run on
  NormAPI's server only.
- `rule` is the rule a finding belongs to, and it is present only in the
  results of the French rules. FNFE's French rules write one assert per rule and
  field, so the `code` `BR-FR-05_BT-22-1` belongs to the `rule` `BR-FR-05`, the
  code that carries the explanation. Everywhere else the rule is the `code` and
  `rule` is left out.

### What a finding's code means

Every finding carries a rule code — `BR-DE-15`, `BR-CO-16`,
`PEPPOL-EN16931-R010` — and the `text` beside it is the rule as the norm words
it, which states the requirement and not why your document broke it.

[**normapi-com/xrechnung-rules-explained**](https://github.com/normapi-com/xrechnung-rules-explained)
is an open reference for those codes: 132 rules in German and English, each
with the mapping habit that actually causes it and a wrong/right XML fragment.
Data under CC BY 4.0, so you can ship it inside your own error messages.

It also documents things the rule list does not — four rules that compile to
`true()` and can never fire, and the pairs of codes that are one check under
two names, so a single missing field reports twice.

### Explain a code you already have

A code from a log, or from another validator's report, gets the same
explanation a finding carries:

```ts
import { explainRule } from '@normapi/client'

const rule = await explainRule('br-de-15', { language: 'de' })
// { code: 'BR-DE-15', language: 'de',
//   explanation: { meaning, cause, fix, url, problem, correction } }
```

Case does not matter; the result spells the code as the rule set does. A French
assert id names its rule: `explainRule('BR-FR-05_BT-21', { language: 'fr' })`
answers with `code: 'BR-FR-05'`, explained in French. It
resolves to `null` for a code no rule has. The codes of the XML schema
(`cvc-*`) are no rules: only a finding carries their explanation.

## Errors

An **invalid invoice is not an error** — it is a successful validation with
`acceptable: false`. Errors are thrown only when the request itself could not
be processed:

```ts
import {
  validate,
  CustomerQuotaExceededError,
  RateLimitError,
  ValidatorBusyError,
  NormapiError,
} from '@normapi/client'

try {
  await validate(xml)
} catch (error) {
  if (error instanceof CustomerQuotaExceededError) {
    // generation only: this customer reached its monthly ceiling — raise it, or wait for the month
  } else if (error instanceof RateLimitError) {
    // over the per-client budget — wait error.retryAfterSeconds, then retry
  } else if (error instanceof ValidatorBusyError) {
    // every validation slot busy — retry after error.retryAfterSeconds
  } else if (error instanceof NormapiError) {
    // 400 empty body, 413 too large, 415 not XML/PDF, 422 unreadable PDF …
    console.error(error.status, error.detail)
  } else {
    throw error // network failure, abort, …
  }
}
```

## Your own deployment

```ts
import { Normapi } from '@normapi/client'

const client = new Normapi({ baseUrl: 'https://api.example.com' })
const result = await client.validate(xml)
```

## Requirements

Node 18+, or any runtime with global `fetch` (browsers, Deno, Bun). No
runtime dependencies.

## Fair use

The public endpoint is rate-limited per client (HTTP 429 with `Retry-After`)
and answers 503 when all validation slots are busy. Both are momentary —
back off and retry. Uploaded invoices are validated in memory and discarded;
see the [privacy policy](https://normapi.com/en/privacy).

## Getting an API key

Validation works without one, under anonymous rate limits — the examples above
need no account. Generating invoices does: create a free account at
[normapi.com](https://normapi.com/en/account) (50 generated invoices a month,
no card), make a key, and pass it as `apiKey`.

## Issues and questions

Bugs and questions belong in
[GitHub issues](https://github.com/normapi-com/client/issues) — that way the answer
helps whoever hits it next. Anything about your account or invoice data instead
goes to kontakt@normapi.de.

## License

MIT — see [LICENSE](./LICENSE).
