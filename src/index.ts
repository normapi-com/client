/**
 * Client for the NormAPI service — https://normapi.de: validate, generate and
 * read German e-invoices.
 *
 * Zero dependencies. Uses the global fetch, so it runs unchanged in Node 18+,
 * browsers, Deno, and Bun. The response is verified at runtime before it is
 * returned as typed data: this library never asserts a network payload into a
 * type it has not checked.
 */

/** One finding from the rule set — a violation, warning, or notice. */
export interface Finding {
  /** Rule identifier, e.g. `BR-CO-16`, or a `cvc-*` XML schema constraint. */
  readonly code: string
  readonly severity: 'ERROR' | 'WARNING' | 'INFORMATION'
  /** The rule set's own explanation text (German for BR-DE rules). */
  readonly text: string
  /**
   * What produced the finding: the XML schema, the Schematron rules, the PDF/A
   * check of a Factur-X PDF under the French rules (`PDFA`), or a note from
   * NormAPI itself that belongs to no rule set (`NORMAPI`) — under the French
   * rules, and under the Peppol rules (`NORMAPI-PEPPOL-PROFILE` when they were
   * asked for on a document they do not check, `NORMAPI-PEPPOL-INCOMPLETE` when
   * they could not be applied in full).
   */
  readonly origin: 'SCHEMA' | 'SCHEMATRON' | 'PDFA' | 'NORMAPI'
  /** XPath of the offending node; null for schema findings. */
  readonly location: string | null
  /** Line in the document; null for Schematron findings. */
  readonly line: number | null
  /** Column in the document; null for Schematron findings. */
  readonly column: number | null
  /**
   * The assertion that failed; null for schema findings, and for every finding
   * of the Peppol rules, whose rule files run on NormAPI's server only.
   */
  readonly test: string | null
  /**
   * The rule the finding belongs to. Sent under the French rules only, where
   * FNFE writes one assert per rule and field, so `code` is `BR-FR-05_BT-22-1`
   * and `rule` is `BR-FR-05`, the code {@link Normapi.explainRule} takes.
   * Absent from every other result, where the rule is the `code`.
   */
  readonly rule?: string
  /**
   * The rule in plain language, in the language the client asked for (see
   * {@link ClientOptions.language}). Every finding is explained; null comes
   * from a deployment from before explanations existed, or before those of
   * schema findings.
   */
  readonly explanation: Explanation | null
  /**
   * What this very invoice says, in the language asked for: `This invoice says
   * EUR 999.99; by calculation it is EUR 336.90.` Left out where the service
   * cannot name it for certain. It quotes the invoice, so treat it like one:
   * it does not belong in a log.
   */
  readonly inThisInvoice?: string
}

/**
 * A finding of a refused generation: the finding, and the fields of the
 * request it concerns — the caller sent data, not the XML that
 * {@link Finding.location} points into.
 */
export interface RefusedFinding extends Finding {
  /**
   * Paths into the request, e.g. `buyer.vatId` or `lines[1].unit` (indices
   * from 0). A missing field is named too: a missing Leitweg-ID names
   * `buyerReference`. A rule about one field of every line keeps the position
   * open, `lines[].vatExemptionReason`. Empty when no field can be told, as
   * for a rule on the computed totals, and from a deployment before fields
   * existed.
   */
  readonly fields: readonly string[]
}

/** What a rule requires, why it typically fires, and how to fix it. */
export interface Explanation {
  /** What the rule actually requires, in ordinary language. */
  readonly meaning: string
  /** Why an invoice typically trips it. */
  readonly cause: string
  /** What to change to make it pass. */
  readonly fix: string
  /** The page with the full explanation and an XML example. */
  readonly url: string
  /**
   * What is wrong with the invoice, in one sentence for a reader who has never
   * seen a rule code: `The amount due does not match the invoice's other
   * totals.` Left out by a deployment from before December 2026.
   */
  readonly problem?: string
  /** What a correct invoice says instead, for the same reader. */
  readonly correction?: string
}

/**
 * A rule set the service names in a result: `france` or `peppol` today. Typed
 * so that an editor suggests them, and open so that a rule set the service
 * learns later reaches you as its name instead of costing you the whole result.
 */
export type RuleSet = 'france' | 'peppol' | (string & {})

/**
 * What the next OpenPeppol release says of a Peppol BIS document while it is
 * published but not yet mandatory — Peppol BIS Billing 3.1.0 until
 * 22 February 2027. It never changes the verdict.
 */
export interface NextRelease {
  /** The release, e.g. `Peppol BIS Billing 3.1.0 (OpenPeppol, CEN 1.3.17)`. */
  readonly rulesetVersion: string
  /** The day it starts judging, in UTC, e.g. `2027-02-22`. */
  readonly mandatoryFrom: string
  /** The verdict it would give. */
  readonly acceptable: boolean
  /** Only its findings the result's own list lacks: what to fix before that day. */
  readonly findings: readonly Finding[]
}

export interface ValidationResult {
  /** The verdict — the one flag to base an accept/reject decision on. */
  readonly acceptable: boolean
  readonly wellFormed: boolean
  readonly schemaValid: boolean
  /**
   * Whether the business rules produced no findings at all. Not a verdict:
   * informational advisories set this false on perfectly valid invoices.
   */
  readonly schematronValid: boolean
  /**
   * False when a schema failure stopped the run early — an empty findings
   * list then means "not checked", never "nothing wrong".
   */
  readonly businessRulesEvaluated: boolean
  /** The rule set release that produced this verdict, e.g. `v2026-01-31`. */
  readonly rulesetVersion: string
  /**
   * Which rule scenario judged the document — e.g. `EN16931 XRechnung (UBL
   * Invoice)` or `EN16931 (CII)`. Null when no scenario matched, in which
   * case nothing was checked and `acceptable: false` is a refusal to judge.
   */
  readonly scenario: string | null
  readonly findings: readonly Finding[]
  /**
   * `france` when the French rules judged the document, `peppol` when
   * OpenPeppol's did; left out otherwise, so a German result reads as it always
   * has. Asked for with {@link ValidateOptions.rules}, or chosen by the
   * service: the French rules for an EXTENDED-CTC-FR invoice, the Peppol rules
   * for a Peppol BIS Billing 3.0 document (its BT-24 names Peppol).
   */
  readonly rules?: RuleSet
  /**
   * `france` when the document looks like a French invoice but was checked
   * without the French rules: the verdict is the German rules', and checking
   * again with `rules: 'france'` would judge it by France's. Left out
   * otherwise.
   */
  readonly suggestedRules?: RuleSet
  /**
   * What the result did not check, as fixed words. A passing verdict does not
   * cover these. Left out when empty.
   *
   * Under the French rules, what no validator can check from the invoice
   * alone: `siren-status`, `ppf-directory`, `invoice-number-uniqueness`,
   * `rules-outside-schematron`, and `chorus-pro` for a public buyer.
   *
   * Under the Peppol rules: `participant-registration` (whether seller and
   * buyer are registered in the Peppol network), `peppol-envelope` (the SBDH
   * the invoice travels in) and `receiver-rules` (rules a receiver sets beyond
   * Peppol BIS).
   *
   * A Peppol document NormAPI recognises but does not check by the Peppol
   * rules is judged by the German ones, and its result carries one word saying
   * why: `peppol-self-billing` (a Peppol Self-Billing document),
   * `peppol-envelope-upload` (an SBDH envelope sent around the invoice) or
   * `peppol-in-pdf` (a Peppol BIS document taken out of a PDF).
   */
  readonly notChecked?: readonly string[]
  /**
   * For a Peppol BIS document while the next OpenPeppol release is published
   * but not yet mandatory: what it would say. Left out otherwise.
   */
  readonly nextRelease?: NextRelease
}

/** The service rejected or could not process the request (4xx/5xx). */
export class NormapiError extends Error {
  readonly status: number
  /** RFC 9457 problem detail from the response body, when one was sent. */
  readonly detail: string

  constructor(message: string, status: number, detail: string) {
    super(message)
    this.name = 'NormapiError'
    this.status = status
    this.detail = detail
  }
}

/** 429 — this client is over its request budget. Wait and retry. */
export class RateLimitError extends NormapiError {
  /** Seconds to wait before retrying, from the Retry-After header. */
  readonly retryAfterSeconds: number

  constructor(detail: string, retryAfterSeconds: number) {
    super('rate limit exceeded', 429, detail)
    this.name = 'RateLimitError'
    this.retryAfterSeconds = retryAfterSeconds
  }
}

/**
 * 429 from generation — the customer named in X-Normapi-Customer reached the
 * monthly ceiling the account set for it. Not a rate limit, and deliberately
 * not a {@link RateLimitError}: waiting {@link retryAfterSeconds} means waiting
 * until the month turns. The account's other customers, and validation, carry
 * on; raise the ceiling with {@link Normapi.setCustomerAllowance} to go on now.
 */
export class CustomerQuotaExceededError extends NormapiError {
  readonly customer: string
  /** Invoices the customer generated this month. */
  readonly used: number
  /** The ceiling. */
  readonly limit: number
  /** When the next month starts, from the problem's `resetsAt`; null if it was absent. */
  readonly resetsAt: Date | null
  readonly retryAfterSeconds: number

  constructor(
    detail: string,
    customer: string,
    used: number,
    limit: number,
    resetsAt: Date | null,
    retryAfterSeconds: number,
  ) {
    super('customer ceiling reached', 429, detail)
    this.name = 'CustomerQuotaExceededError'
    this.customer = customer
    this.used = used
    this.limit = limit
    this.resetsAt = resetsAt
    this.retryAfterSeconds = retryAfterSeconds
  }
}

/** 503 — every validation slot is busy. Retrying shortly is the fix. */
export class ValidatorBusyError extends NormapiError {
  readonly retryAfterSeconds: number

  constructor(detail: string, retryAfterSeconds: number) {
    super('validator at capacity', 503, detail)
    this.name = 'ValidatorBusyError'
    this.retryAfterSeconds = retryAfterSeconds
  }
}

/**
 * 422 from generation — the data describes an invoice the official rule set
 * does not permit. Not a bug and not a malformed request: each finding names
 * the violated rule (e.g. BR-DE-16), exactly as the validation endpoint
 * would report it, and the request fields it concerns.
 */
export class InvoiceNotPermittedError extends NormapiError {
  readonly findings: readonly RefusedFinding[]
  readonly rulesetVersion: string
  /**
   * The fields to correct: those of the ERROR findings, each once, in the
   * order the findings name them. A warning's fields are on the finding
   * alone — a warning did not refuse the invoice.
   */
  readonly fields: readonly string[]

  constructor(detail: string, findings: readonly RefusedFinding[], rulesetVersion: string) {
    super('invoice not permitted by the rule set', 422, detail)
    this.name = 'InvoiceNotPermittedError'
    this.findings = findings
    this.rulesetVersion = rulesetVersion
    this.fields = [
      ...new Set(
        findings
          .filter((finding) => finding.severity === 'ERROR')
          .flatMap((finding) => finding.fields),
      ),
    ]
  }
}

export interface ValidateOptions {
  /** Filename echoed into the report; never interpreted. */
  readonly documentName?: string
  /**
   * `france` judges the document by FNFE's French rules instead of the German
   * ones, and for a Factur-X PDF checks the PDF as well, as errors. The French
   * rules are chosen, never guessed: a German invoice fails them at once.
   *
   * `peppol` judges it by OpenPeppol's rules for Peppol BIS Billing 3.0. A
   * Peppol BIS document gets them without asking; any other document gets a
   * note saying so, and no verdict.
   *
   * Left out, the rules the document declares judge it: the German ones, or
   * OpenPeppol's for Peppol BIS. The service refuses any other word with a 400.
   */
  readonly rules?: 'france' | 'peppol'
  /**
   * `check` also examines a ZUGFeRD PDF as a file: PDF/A-3 and its XMP
   * metadata. What it breaks comes back as warnings of the origins `PDFA` and
   * `NORMAPI`. Under `rules: 'france'` a PDF is always examined.
   */
  readonly pdf?: 'check'
  /**
   * The customer this call is for, overriding the client's `customer`; null
   * sends none. See {@link ClientOptions.customer}.
   */
  readonly customer?: string | null
  readonly signal?: AbortSignal
}

export interface ReportOptions extends ValidateOptions {
  /**
   * The file's name, printed in the report. Any script: it is sent
   * percent-encoded.
   */
  readonly documentName?: string
  /**
   * The language of the report, for whoever will read it. The client's
   * {@link ClientOptions.language} when absent, and English without either.
   */
  readonly language?: 'de' | 'en' | 'fr'
}

/** The check as a PDF — what {@link Normapi.validateReport} resolves to. */
export interface CheckReport {
  /** The PDF. It holds the invoice's number, names and amounts. */
  readonly pdf: Uint8Array
  /** The verdict; null when no rules judged the document, or it is no readable XML. */
  readonly acceptable: boolean | null
  /** The rule set release that produced this verdict, e.g. `v2026-08-31`. */
  readonly rulesetVersion: string | null
}

export interface ExplainRuleOptions {
  /**
   * `peppol` for the texts written for OpenPeppol's rules, as a Peppol BIS
   * verdict carries them. The codes the Peppol rules share with KoSIT's, such
   * as PEPPOL-EN16931-R010, read differently there. A code only the Peppol
   * texts explain, a German country rule like DE-R-015, is answered from them
   * without it.
   */
  readonly rules?: 'peppol'
  readonly signal?: AbortSignal
}

/** One rule, explained — what {@link Normapi.explainRule} resolves to. */
export interface RuleInfo {
  /** The code as the rule set spells it, e.g. `BR-DE-23-a`. */
  readonly code: string
  /** The language the explanation is written in. */
  readonly language: 'de' | 'en' | 'fr'
  readonly explanation: Explanation
  /** `peppol` when the texts written for OpenPeppol's rules answered; left out otherwise. */
  readonly rules?: RuleSet
}

/**
 * The rules a generated invoice follows. `xrechnung` (the server's default) is
 * the German CIUS public-sector buyers require: it adds a buyer reference
 * (BR-DE-15), a seller contact (BR-DE-2) and both electronic addresses to
 * EN 16931. `en16931` is the norm alone, which § 14 UStG accepts between
 * businesses; in a ZUGFeRD PDF it is the profile EN 16931.
 *
 * `france` writes EN 16931 for a seller established in France, with what
 * French law adds to it — the cadre de facturation, the coded notes, the legal
 * mentions — taken from the {@link InvoiceInput.france} object, which it
 * requires. The invoice is checked against FNFE's French rules (BR-FR) before
 * it is returned, and a mistake in the request that those rules would refuse
 * is a 400 naming the field. It declares the same specification as `en16931`,
 * so a ZUGFeRD PDF carries the profile EN 16931 as well, with its page in
 * French unless {@link GeneratePdfOptions.pdfLanguage} says otherwise.
 *
 * `peppol` writes Peppol BIS Billing 3.0, the format of the Peppol network,
 * as UBL only, checked against OpenPeppol's rules before it is returned. Both
 * electronic addresses need a scheme from Peppol's list of electronic address
 * schemes (EAS), such as `0088` for a GLN or `9930` for a German VAT number:
 * there is no `EM` (e-mail) default. `syntax: 'cii'`, a PDF, a letterhead,
 * `pdfLanguage`, an electronic address without a scheme from that list
 * (PEPPOL-EN16931-CL008), and more than one document note unless seller and
 * buyer are both in Germany (PEPPOL-EN16931-R002) are each a 400 naming the
 * field; what else OpenPeppol's rules refuse is a 422, as under every
 * profile. Until 22 February 2027 the document is also checked against Peppol
 * BIS Billing 3.1.0, which never refuses it and is reported in
 * {@link GeneratedInvoice.nextRelease}.
 */
export type Profile = 'xrechnung' | 'en16931' | 'france' | 'peppol'

/** The language of the page of a ZUGFeRD PDF: its words, dates and numbers. */
export type PdfLanguage = 'de' | 'en' | 'fr'

export interface GenerateOptions {
  /** Output syntax: UBL (default) or UN/CEFACT CII. */
  readonly syntax?: 'ubl' | 'cii'
  /** XRechnung when absent. */
  readonly profile?: Profile
  /**
   * The language of a ZUGFeRD PDF's page; see {@link GeneratePdfOptions.pdfLanguage}.
   * UBL and CII have no page: the service ignores the option there and names it
   * in `ignoredFields` — except under `profile: 'peppol'`, which refuses it
   * with a 400. Sent only when given.
   */
  readonly pdfLanguage?: PdfLanguage
  /**
   * The customer this call is for, overriding the client's `customer`; null
   * sends none. See {@link ClientOptions.customer}.
   */
  readonly customer?: string | null
  readonly signal?: AbortSignal
}

/**
 * The invoice to generate — the JSON body of {@code POST /v1/invoices}.
 *
 * Send lines; every total is computed server-side in decimal arithmetic. Money
 * fields accept strings as well as numbers: {@code "19.90"} survives JSON
 * without ever touching a float, which is the safest way to carry an amount.
 *
 * Structural minimums are typed here; whether a *combination* is permitted is
 * the rule set's verdict — violations surface as {@link InvoiceNotPermittedError}
 * naming the exact rule, not as client-side guesses.
 */
export interface InvoiceInput {
  /** BT-1. */
  readonly invoiceNumber: string
  /** BT-2, as YYYY-MM-DD. */
  readonly issueDate: string
  /**
   * BT-3, UNTDID 1001; "380" when absent. "381" credit note, "384" corrected
   * invoice, "326" partial, "389" self-billed, "875"–"877" construction.
   */
  readonly typeCode?: string
  /** BG-3, the invoices this one corrects, credits or settles. CII carries one. */
  readonly precedingInvoices?: readonly PrecedingInvoiceInput[]
  /** BT-9. Payable invoices need this or paymentTerms (BR-CO-25). */
  readonly dueDate?: string
  /** BT-72. Omitting it and invoicePeriod draws an advisory from the rule set. */
  readonly deliveryDate?: string
  /** BG-13: where the supply went. Category K needs its country (BR-IC-12). */
  readonly deliverTo?: DeliverToInput
  /** BG-14, the period a monthly or yearly invoice covers. */
  readonly invoicePeriod?: PeriodInput
  /** BT-5, ISO 4217 — e.g. "EUR". */
  readonly currency: string
  /**
   * BT-10 — the Leitweg-ID for public-sector buyers, else the buyer's own
   * reference. Mandatory in XRechnung (BR-DE-15), optional in EN 16931.
   */
  readonly buyerReference?: string
  /** BT-13, the buyer's purchase order number. */
  readonly orderReference?: string
  /** BT-12. */
  readonly contractReference?: string
  /** BT-11. */
  readonly projectReference?: string
  /** BT-16, the delivery note (Lieferschein). */
  readonly despatchAdviceReference?: string
  /**
   * BT-14, the seller's own order number — the order confirmation. UBL writes it
   * beside the buyer's order number, and `NA` there when `orderReference` is absent.
   */
  readonly salesOrderReference?: string
  /** BT-17, the tender or lot the invoice belongs to. */
  readonly tenderReference?: string
  /** BT-18, what is billed, by its number — a meter, a subscription, a vehicle. */
  readonly invoicedObject?: string
  /**
   * BT-18-1, the UNTDID 1153 code of `invoicedObject`, e.g. "AAA". Only with an
   * `invoicedObject`: alone it is a 400.
   */
  readonly invoicedObjectScheme?: string
  /** BT-19, where the buyer books the invoice — a cost centre, an account. */
  readonly buyerAccountingReference?: string
  /** BG-24, supporting documents: at most 20, their files 3 MB together. */
  readonly attachments?: readonly AttachmentInput[]
  /** BT-22, the first note, which has no subject code (BT-21); a note with one goes in `notes`. */
  readonly note?: string
  /**
   * BG-1, further notes after `note`, each with what it is about; at most 50.
   * With `profile: 'france'` none may have the subject code PMT, PMD, AAB, BAR,
   * ADN or TXD: the `france` object writes those notes, and one here is a 400.
   */
  readonly notes?: readonly NoteInput[]
  readonly seller: PartyInput
  readonly buyer: PartyInput
  /**
   * BG-10, who is paid when it is not the seller — a factoring company that
   * bought the claim. The ZUGFeRD page names it above the bank account.
   */
  readonly payee?: PayeeInput
  /**
   * BG-11, the seller's tax representative. With `profile: 'france'` it takes
   * the place {@link FranceInput.singleTaxablePerson} would: the two together
   * are a 400.
   */
  readonly taxRepresentative?: TaxRepresentativeInput
  /**
   * BG-16. Required by XRechnung (BR-DE-1): without it an XRechnung is a 422.
   * With `profile: 'en16931'` it may be left out, for an invoice already paid or
   * settled another way.
   */
  readonly payment?: PaymentInput
  /** BT-20. */
  readonly paymentTerms?: string
  /** BG-20, allowances on the whole document. */
  readonly allowances?: readonly AllowanceChargeInput[]
  /** BG-21, charges on the whole document — freight, packaging. */
  readonly charges?: readonly AllowanceChargeInput[]
  /** BT-113, already paid; the amount due is the total less this. */
  readonly prepaidAmount?: number | string
  readonly lines: readonly LineInput[]
  /**
   * The VAT you charged per VAT category and rate (BT-117), in place of the
   * computed round2(taxable × rate / 100), under every profile; at most 100.
   * Every entry needs a line, allowance or charge in its group; a group without
   * an entry keeps the computed amount. Leaving it out, or sending an empty
   * list, changes nothing. See {@link StatedVatInput} for what is refused.
   */
  readonly vatBreakdown?: readonly StatedVatInput[]
  /**
   * BT-6, the currency the VAT is accounted in when it is not the invoice's
   * `currency`, ISO 4217: French law lets an invoice be in any currency if its
   * VAT is stated in euros. Under every profile it comes with
   * `vatTotalInTaxCurrency` and is another currency than `currency` — one
   * without the other, or the invoice's own currency, is a 400 (BR-53). Written
   * only when given. With `profile: 'france'` it must be `EUR` (BR-FR-CO-12),
   * and is `EUR` when you give none for an invoice in another currency.
   */
  readonly taxCurrency?: string
  /**
   * BT-111, the invoice's VAT total in `taxCurrency`, two decimals. You state
   * it: an exchange rate is a fact about the day, not arithmetic. With
   * `profile: 'france'`, an invoice whose `currency` is not EUR needs it
   * (BR-FR-CO-12).
   */
  readonly vatTotalInTaxCurrency?: number | string
  /**
   * What only France asks of an invoice: required with `profile: 'france'`, and
   * a 400 naming `france` with any other profile.
   */
  readonly france?: FranceInput
}

export interface PrecedingInvoiceInput {
  /** BT-25. */
  readonly number: string
  /** BT-26, as YYYY-MM-DD. */
  readonly issueDate?: string
}

/** BG-1, one note. */
export interface NoteInput {
  /** BT-22. */
  readonly text: string
  /**
   * BT-21, UNTDID 4451: "AAI" general information, "REG" regulatory
   * information, "ABL" legal information. UBL writes it as `#CODE#` at the
   * start of the note.
   */
  readonly subjectCode?: string
}

/** BG-10, the payee when it is not the seller. */
export interface PayeeInput {
  /** BT-59. */
  readonly name: string
  /** BT-60. */
  readonly identifier?: string
  /** BT-60-1, the ISO 6523 ICD of `identifier`. Only with an `identifier`. */
  readonly identifierScheme?: string
  /** BT-61, the register entry. */
  readonly registrationId?: string
  /** BT-61-1, the ISO 6523 ICD of `registrationId`. Only with a `registrationId`. */
  readonly registrationIdScheme?: string
}

/** BG-11, the seller's tax representative. */
export interface TaxRepresentativeInput {
  /** BT-62. */
  readonly name: string
  /** BT-63. */
  readonly vatId: string
  /** BG-12. */
  readonly address: AddressInput
}

/**
 * One entry of {@link InvoiceInput.vatBreakdown}: the VAT charged on one VAT
 * category and rate. The service refuses it with a 400 naming the field when
 * the category is not one of the nine (`vatBreakdown[i].category`); the rate
 * has more than two decimals (`vatBreakdown[i].rate`); the group has no line,
 * allowance or charge, or is stated twice (`vatBreakdown[i]`); the amount has
 * more than two decimals, is not 0 for Z, E, AE, K, G or O, is 1.00 or more
 * away from the computed amount (BR-S-09 and its siblings), or has the
 * opposite sign (`vatBreakdown[i].vatAmount`).
 */
export interface StatedVatInput {
  /** BT-118 of the group this states. */
  readonly category: 'S' | 'Z' | 'E' | 'AE' | 'K' | 'G' | 'O' | 'L' | 'M'
  /** BT-119 of the group, percent, two decimals at most; 20 and "20.00" are one rate. */
  readonly rate: number | string
  /** BT-117, the VAT charged on the group, two decimals at most. */
  readonly vatAmount: number | string
}

/** Either end may stand alone (BR-CO-19, BR-CO-20). */
export interface PeriodInput {
  /** BT-73 / BT-134, as YYYY-MM-DD. */
  readonly startDate?: string
  /** BT-74 / BT-135, as YYYY-MM-DD. */
  readonly endDate?: string
}

export interface DeliverToInput {
  /** BT-70, who received the goods. */
  readonly name?: string
  /** BT-71, e.g. a GLN. */
  readonly locationId?: string
  /** BT-71-1, ISO 6523 ICD: "0088" for a GLN. */
  readonly locationIdScheme?: string
  /** BG-15. */
  readonly address?: AddressInput
}

/**
 * BG-24, one supporting document: a file inside the invoice (content with
 * filename and mimeCode), a link (url), or a reference alone. BR-CL-24
 * permits PDF, PNG, JPEG, CSV, XLSX and ODS; BR-DE-22 one use of a filename.
 */
export interface AttachmentInput {
  /** BT-122; the filename when absent (BR-52). */
  readonly id?: string
  /** BT-123. */
  readonly description?: string
  /** BT-125-2. */
  readonly filename?: string
  /** BT-125-1, e.g. "application/pdf". */
  readonly mimeCode?: string
  /** BT-125, the file as base64 — of the type mimeCode names. */
  readonly content?: string
  /** BT-124, an http(s) address the buyer can fetch the document from. */
  readonly url?: string
}

/** BG-20 / BG-21. Give amount or percent, exactly one; reason or reasonCode. */
export interface AllowanceChargeInput extends LineAllowanceChargeInput {
  /** BT-95 / BT-102, UNTDID 5305. */
  readonly vatCategory: 'S' | 'Z' | 'E' | 'AE' | 'K' | 'G' | 'O' | 'L' | 'M'
  /** BT-96 / BT-103, percent. */
  readonly vatRate?: number | string
  /** BT-120, as on a line. */
  readonly vatExemptionReason?: string
}

/** BG-27 / BG-28: changes the line net, in the line's VAT category. */
export interface LineAllowanceChargeInput {
  readonly amount?: number | string
  readonly percent?: number | string
  /** What the percentage is taken of; only with percent (PEPPOL-EN16931-R042). */
  readonly baseAmount?: number | string
  readonly reason?: string
  /** UNTDID 5189 for an allowance (95 discount), UNTDID 7161 for a charge (FC freight). */
  readonly reasonCode?: string
}

export interface PartyInput {
  /** BT-27 / BT-44 — the legal name. */
  readonly name: string
  /**
   * BT-29 / BT-46. Sellers without a VAT id need this for BR-CO-26 — the tax
   * number alone satisfies only BR-DE-16; repeating it here is fine.
   */
  readonly identifier?: string
  /**
   * BT-29-1 / BT-46-1, the ISO 6523 ICD of `identifier`: "0009" for a French
   * SIRET, "0160" for a GTIN. Under every profile it is written only when given,
   * and it comes with an `identifier`: alone it is a 400. With
   * `profile: 'france'` an identifier needs its scheme (BR-FR-CO-10). The
   * seller's "0231" is not given here: it comes from
   * {@link FranceInput.singleTaxablePerson}.
   */
  readonly identifierScheme?: string
  /** BT-31 / BT-48, e.g. "DE123456789". */
  readonly vatId?: string
  /** BT-32 — the German Steuernummer. */
  readonly taxNumber?: string
  /** BT-34 / BT-49, usually an email address. XRechnung requires both sides'. */
  readonly electronicAddress?: string
  /**
   * EAS code for the electronic address; defaults to "EM" (email). Under
   * `profile: 'peppol'` there is no default: a code from Peppol's list, such
   * as "0088" for a GLN or "9930" for a German VAT number.
   */
  readonly electronicAddressScheme?: string
  readonly address: AddressInput
  /** BG-6 — XRechnung requires it on the seller, all three parts (BR-DE-2 through 7). */
  readonly contact?: ContactInput
  /** BT-28 / BT-45, the name traded under beside the legal one. */
  readonly tradingName?: string
  /** BT-30 / BT-47, the register entry — "HRB 123456" for a GmbH. */
  readonly registrationId?: string
  /** BT-30-1 / BT-47-1, ISO 6523 ICD: none for German registers, "0002" for a SIREN. */
  readonly registrationIdScheme?: string
  /**
   * BT-33, seller only: seat, register court and managing directors, as
   * § 35a GmbHG wants on business letters.
   */
  readonly legalInformation?: string
  /**
   * The seller's further identifiers, after `identifier` (BT-29 repeats); at
   * most 10. The buyer has one (BT-46): on the buyer it is a 400.
   */
  readonly additionalIdentifiers?: readonly IdentifierInput[]
}

/** One more identifier of the seller (BT-29 repeats). */
export interface IdentifierInput {
  /** BT-29. */
  readonly id: string
  /** BT-29-1, the ISO 6523 ICD of `id`, e.g. "0088" for a GLN. */
  readonly scheme?: string
}

/**
 * A postal address: the seller's (BG-5), the buyer's (BG-8), the tax
 * representative's (BG-12) or the delivery's (BG-15). EN 16931 requires only
 * the country. XRechnung requires city and postcode on the seller and the
 * buyer (BR-DE-3/4, BR-DE-8/9), and on a delivery address that is given
 * (BR-DE-10/11); without them an XRechnung is a 422.
 */
export interface AddressInput {
  /** BT-35 / BT-50 / BT-64 / BT-75, the first address line. */
  readonly street?: string
  /** BT-36 / BT-51 / BT-65 / BT-76, a second line — a building, a floor. */
  readonly line2?: string
  /** BT-162 / BT-163 / BT-164 / BT-165, a third line. */
  readonly line3?: string
  /** BT-37 / BT-52 / BT-66 / BT-77. */
  readonly city?: string
  /** BT-38 / BT-53 / BT-67 / BT-78. */
  readonly postcode?: string
  /** BT-39 / BT-54 / BT-68 / BT-79, a region or state, e.g. "Bayern". */
  readonly countrySubdivision?: string
  /** BT-40 / BT-55 / BT-69 / BT-80, ISO 3166-1 alpha-2, e.g. "DE". */
  readonly country: string
}

export interface ContactInput {
  /** BT-41. */
  readonly name?: string
  /** BT-42. */
  readonly phone?: string
  /** BT-43. */
  readonly email?: string
}

export interface PaymentInput {
  /**
   * BT-81, UNTDID 4461 — "58" SEPA credit transfer, "30" credit transfer,
   * "59" SEPA direct debit, "48"/"54"/"55" card, "10" cash.
   */
  readonly meansCode: string
  /** BT-82, the means in words. */
  readonly meansText?: string
  /** BT-84 — required by BR-DE-23-a for transfer codes. */
  readonly iban?: string
  /** BT-85, the payee account holder. */
  readonly accountName?: string
  /** BT-86. */
  readonly bic?: string
  /** BT-83 — remittance information. */
  readonly reference?: string
  /** BG-18, with means 48, 54 or 55. */
  readonly card?: CardInput
  /** BG-19, with means 59; leave out the payee IBAN (BR-DE-25-b). */
  readonly directDebit?: DirectDebitInput
  /**
   * Further payee accounts (BG-17), under the same `meansCode`; at most 10. Each
   * is written as payment means of its own, with the same code.
   */
  readonly additionalAccounts?: readonly AccountInput[]
}

/** BG-17, one more account the payer may pay into. */
export interface AccountInput {
  /** BT-84. */
  readonly iban: string
  /** BT-85. */
  readonly accountName?: string
  /** BT-86. */
  readonly bic?: string
}

export interface CardInput {
  /** BT-87: at most the first 6 and last 4 digits, without mask characters. */
  readonly number: string
  /** BT-88. */
  readonly holder?: string
  /** VISA, MasterCard …; UBL writes NA when absent. */
  readonly network?: string
}

export interface DirectDebitInput {
  /** BT-89. */
  readonly mandateReference?: string
  /** BT-90, the SEPA creditor identifier. */
  readonly creditorId?: string
  /** BT-91, the buyer IBAN debited. */
  readonly debitedAccount?: string
}

export interface LineInput {
  /** BT-126; assigned 1..n when absent. */
  readonly id?: string
  /** BT-153. */
  readonly name: string
  /** BT-154. */
  readonly description?: string
  /** BT-129, up to six decimals. */
  readonly quantity: number | string
  /** BT-130, UN/ECE Rec 20 — "C62" piece, "HUR" hour … */
  readonly unit: string
  /** BT-146, net, up to four decimals — per `baseQuantity` units when one is given. */
  readonly unitPrice: number | string
  /** BT-151, UNTDID 5305. */
  readonly vatCategory: 'S' | 'Z' | 'E' | 'AE' | 'K' | 'G' | 'O' | 'L' | 'M'
  /** BT-152, percent — required for category S. */
  readonly vatRate?: number | string
  /** BT-120 — demanded by the rule set for the exempt-family categories. */
  readonly vatExemptionReason?: string
  /** BG-27. */
  readonly allowances?: readonly LineAllowanceChargeInput[]
  /** BG-28. */
  readonly charges?: readonly LineAllowanceChargeInput[]
  /** BG-26, the period this line covers. */
  readonly period?: PeriodInput
  /** BT-132, the line of the buyer's purchase order this one bills. */
  readonly orderLineReference?: string
  /** BT-127, free text on this line. */
  readonly note?: string
  /** BT-155, the seller's article number. */
  readonly sellerItemId?: string
  /** BT-156, the buyer's own number for the article. */
  readonly buyerItemId?: string
  /** BT-157, e.g. the GTIN (EAN) on the packaging. */
  readonly standardItemId?: string
  /** BT-157-1, the ISO 6523 ICD of `standardItemId`; "0160" (GTIN) when absent. */
  readonly standardItemIdScheme?: string
  /** BT-148, the price before the discount, at least `unitPrice`; BT-147 is the difference. */
  readonly listPrice?: number | string
  /** BT-149, how many units `unitPrice` and `listPrice` are for — 100 for a price per hundred. */
  readonly baseQuantity?: number | string
  /** BG-32, the item's attributes — a colour, a size, an edition; at most 50. */
  readonly attributes?: readonly AttributeInput[]
  /** BT-159, where the item comes from, ISO 3166-1 alpha-2. */
  readonly originCountry?: string
  /** BT-158, the item's class in one or more schemes; at most 10. */
  readonly classifications?: readonly ClassificationInput[]
  /**
   * BT-131 as the seller states it, two decimals at most: written in place of
   * quantity × unit price ÷ base quantity less the line's allowances plus its
   * charges, and summed into the totals. For keeping another program's line
   * net, rounded its own way; XRechnung warns beyond 0.02 of difference from
   * the line's own figures (PEPPOL-EN16931-R120) and refuses nothing for it.
   * A parse result leaves it out: the stated net is in `stated.lines[i].netAmount`.
   */
  readonly netAmount?: number | string
}

/** BG-32, one attribute of an item. */
export interface AttributeInput {
  /** BT-160, e.g. "Farbe". */
  readonly name: string
  /** BT-161, e.g. "Blau". */
  readonly value: string
}

/** BT-158, the item's class in one scheme. */
export interface ClassificationInput {
  /** BT-158, e.g. "43232408". */
  readonly code: string
  /** BT-158-1, UNTDID 7143: "TST" for UNSPSC, "IB" for an ISBN, "HS" for the customs tariff. */
  readonly scheme: string
  /** BT-158-2, the scheme's version. */
  readonly version?: string
}

/**
 * Who an invoice for France is for. It decides the note BAR or ADN, which of
 * the buyer's identifiers are required, and the VAT categories possible.
 * `business`: a business in France (note BAR = B2B), whose SIREN is required.
 * `abroad`: a business outside France (BAR = B2BINT), with its own address and
 * scheme; the only recipient for the categories K and G. `consumer`: a private
 * person (BAR = B2C). `public`: a French public buyer (note ADN = B2G), whose
 * SIREN and SIRET are required and to whom Chorus Pro's limits apply.
 */
export type FranceRecipient = 'business' | 'abroad' | 'consumer' | 'public'

/**
 * What is invoiced: the first letter of BT-23, the cadre de facturation
 * (BR-FR-08). `goods` is B, `services` S, `mixed` M — goods and services that
 * are not incidental to one another.
 */
export type FranceOperation = 'goods' | 'services' | 'mixed'

/**
 * What kind of invoice it is in its life: the digit of BT-23. `standard` is 1;
 * `paid` is 2, an invoice already paid, whose `dueDate` is the payment date and
 * whose BT-113 is the whole total (BR-FR-CO-09); `final` is 4, the invoice after
 * a prepayment (BR-FR-CO-08).
 */
export type FranceStage = 'standard' | 'paid' | 'final'

/**
 * What only France asks of an invoice — the `france` field of the request,
 * required with `profile: 'france'`. What France shares with the rest of
 * EN 16931 has a field of its own: a SIREN is `registrationId` with
 * `registrationIdScheme` "0002", BT-34 and BT-49 are `electronicAddress` with
 * their scheme, BG-15 is `deliverTo`, BT-13 — a public buyer's engagement
 * number — is `orderReference`.
 *
 * The request is checked before anything is written, and the first mistake
 * found is a 400 whose `detail` names the field, and the rule or article it
 * comes from where one applies (a BR-FR rule, a CGI article).
 */
export interface FranceInput {
  /** Who the invoice is for. */
  readonly recipient: FranceRecipient
  /** What is invoiced: the first letter of BT-23. */
  readonly operation: FranceOperation
  /** The digit of BT-23: `standard` (an ordinary invoice) when absent. */
  readonly stage?: FranceStage
  /**
   * The option to pay VAT on debits (BT-8); the invoice then says so in the
   * prescribed words. Only for services: with `operation: 'goods'` it is a 400
   * naming `france.vatOnDebits`. False when absent.
   */
  readonly vatOnDebits?: boolean
  /**
   * The seller does not charge VAT (franchise en base, CGI 293 B): every line,
   * allowance and charge is category E, and a line in another category is a 400
   * naming it. BT-121 is `VATEX-FR-FRANCHISE`, and BT-120 the prescribed words
   * unless you give a `vatExemptionReason`. False when absent.
   */
  readonly vatFranchise?: boolean
  /**
   * The discount for early payment, or its absence, in words: the note AAB.
   * Left out, the note says there is no discount.
   */
  readonly discountTerms?: string
  /**
   * The rate of the late-payment penalty in words: the note PMD. Left out, the
   * note gives the legal rate.
   */
  readonly latePenalty?: string
  /**
   * The fixed fee for the cost of recovering a late payment, in words: the note
   * PMT. Left out, EUR 40, as D441-5 sets it.
   */
  readonly recoveryFee?: string
  /**
   * The code service of a public buyer, BT-46 under scheme "0224" (BR-FR-CPRO-11),
   * which Chorus Pro may require for a given buyer, as it may require an
   * engagement number in `orderReference` instead. Letters, digits, hyphen,
   * underscore and point. It is written in CII only: with `syntax: 'ubl'` or a
   * ZUGFeRD PDF it is a 400 naming `france.serviceCode`.
   */
  readonly serviceCode?: string
  /** The single taxable person (assujetti unique) the seller is a member of. */
  readonly singleTaxablePerson?: SingleTaxablePersonInput
  /**
   * The address the buyer is billed at, when it is not the buyer's own
   * (L441-9). Printed on the page only: EN 16931 has no term for it, so the XML
   * does not carry it.
   */
  readonly billingAddress?: AddressInput
}

/**
 * The single taxable person (assujetti unique) a seller is a member of, CGI 242
 * nonies A 5° bis: BG-11 with its name, address and VAT number, and the
 * seller's own identifier as a member. The service writes that identifier
 * (scheme "0231") and the note TXD from it.
 */
export interface SingleTaxablePersonInput {
  /** The seller's own identifier as a member, 9 digits: BT-29 under scheme "0231". */
  readonly memberId: string
  /** BT-62, the single taxable person's name. */
  readonly name: string
  /** BT-63, its VAT number. */
  readonly vatId: string
  /** BG-12, its address. */
  readonly address: AddressInput
}

/** What generation returns: the document, plus the provenance headers. */
export interface GeneratedInvoice {
  /** The XML document, exactly as the API returned it. */
  readonly xml: string
  /** The rule set that validated the document before it left, e.g. "v2026-01-31". */
  readonly rulesetVersion: string | null
  /** The scenario the document passed, e.g. "EN16931 XRechnung (UBL Invoice)". */
  readonly scenario: string | null
  /**
   * Fields of the invoice data that no part of an invoice knows, so they are in no
   * document — "lines[0].articleNumber". Empty when every field was used.
   */
  readonly ignoredFields: readonly string[]
  /** The customer the invoice was counted for, as the service sent it back; null without one. */
  readonly customer: string | null
  /** For a customer with a monthly ceiling: its invoices this month before this one, and the ceiling. */
  readonly customerQuota: CustomerQuota | null
  /**
   * Under `profile: 'peppol'`, while the next OpenPeppol release is published
   * but not yet mandatory: what it says of the document. It never refused it.
   * Null otherwise, and when the service's headers are incomplete.
   */
  readonly nextRelease: GeneratedNextRelease | null
}

/**
 * The next OpenPeppol release's word on a generated Peppol BIS document, from
 * the X-Normapi-Next-Ruleset headers.
 */
export interface GeneratedNextRelease {
  /** The release, e.g. `Peppol BIS Billing 3.1.0 (OpenPeppol, CEN 1.3.17)`. */
  readonly rulesetVersion: string
  /** The day it starts judging, in UTC, e.g. `2027-02-22`. */
  readonly mandatoryFrom: string
  /** The verdict it would give: false means fix the data before that day. */
  readonly acceptable: boolean
  /**
   * The codes of what it adds, errors and warnings, each once — explain each
   * with {@link Normapi.explainRule} and `rules: 'peppol'`. Empty when it adds
   * nothing.
   */
  readonly findingCodes: readonly string[]
}

/** A customer's ceiling as a generation reports it. */
export interface CustomerQuota {
  readonly used: number
  readonly limit: number
}

export interface GeneratePdfOptions {
  /**
   * XRechnung when absent; `en16931` makes it a ZUGFeRD EN 16931 hybrid, and so
   * does `france`, with the page in French. `peppol` is refused with a 400:
   * Peppol BIS is UBL only, see {@link Normapi.generateInvoice}.
   */
  readonly profile?: Profile
  /**
   * The language of the page: its words, dates and numbers. French under
   * `profile: 'france'` and German under every other profile when absent — the
   * seller's country does not decide, so a French seller's XRechnung keeps its
   * German page. `'en'` prints it in English, with dates as `08 Dec 2026` and
   * amounts as `1,234.56`. The language changes the words only: the French
   * legal mentions of a `france` invoice stand in French on a German or English
   * page too, with that page's labels around them. A value other than `'de'`,
   * `'en'` or `'fr'` is a 400 naming `pdfLanguage`. Sent only when given.
   */
  readonly pdfLanguage?: PdfLanguage
  /**
   * Whether the PDF is printed on your account's letterhead, uploaded in the
   * dashboard at https://normapi.com/konto/briefkopf. `auto` (the service's
   * default when absent) prints it there unless the call is for one of your
   * customers, the letterhead names a seller and the invoice's seller is
   * another, or the letterhead waits for confirmation in the dashboard or
   * failed its re-check; `none` gives the standard layout. A letterhead is
   * never named by its id. Sent only when given. The result's
   * {@link GeneratedInvoicePdf.letterhead} says what happened.
   */
  readonly letterhead?: 'auto' | 'none'
  /**
   * The customer this call is for, overriding the client's `customer`; null
   * sends none. See {@link ClientOptions.customer}.
   */
  readonly customer?: string | null
  readonly signal?: AbortSignal
}

/** A ZUGFeRD hybrid: the readable PDF with the validated invoice embedded. */
export interface GeneratedInvoicePdf {
  /** PDF/A-3 bytes — write them to a file and the invoice is ready to send. */
  readonly pdf: Uint8Array
  readonly rulesetVersion: string | null
  /** The rules the embedded invoice passed, e.g. "EN16931 XRechnung (CII)". */
  readonly scenario: string | null
  /** As for {@link GeneratedInvoice}: the fields no document took up. */
  readonly ignoredFields: readonly string[]
  /**
   * The id of the letterhead the PDF is printed on (`X-Normapi-Letterhead`);
   * null when it is not, and for an account without a letterhead, which the
   * service sends no header for. See {@link GeneratedInvoicePdf.letterheadSkipped}.
   */
  readonly letterhead: string | null
  /**
   * Why an account's letterhead was left out (`X-Normapi-Letterhead-Skipped`):
   * `requested` (`letterhead: 'none'`), `customer-call` (a call for one of your
   * customers), `seller-mismatch` (the letterhead names another seller than the
   * invoice's), `needs-confirmation` (its warnings wait for confirmation in the
   * dashboard) or `recheck-failed` (it failed the check that follows an update
   * of NormAPI). Null when the PDF is printed on it and when the account has
   * none. A reason a later service adds comes through as the service sent it.
   */
  readonly letterheadSkipped: string | null
  readonly customer: string | null
  readonly customerQuota: CustomerQuota | null
}

/** A customer's numbers for a month — generated is what to bill it on. */
export interface CustomerCounts {
  /** Invoices generated (2xx). */
  readonly generated: number
  /** Generations refused with a 4xx: the data, a limit or the ceiling. */
  readonly refused: number
  /** Calls per endpoint, every status: `generate`, `validate`, and any other. */
  readonly calls: Readonly<Record<string, number>>
}

export interface CustomerMonth extends CustomerCounts {
  readonly customer: string
  /** The ceiling in force now, or null without one. */
  readonly monthlyInvoices: number | null
}

/** One page of {@link Normapi.listCustomers}. */
export interface CustomerPage {
  /** `YYYY-MM`. */
  readonly month: string
  /** Most invoices generated first. */
  readonly customers: readonly CustomerMonth[]
  /** The calls that named no customer; null for a key bound to a customer. */
  readonly withoutCustomer: CustomerCounts | null
  /** Pass as `cursor` for the next page; null on the last. */
  readonly nextCursor: string | null
}

export interface CustomerAllowance {
  readonly customer: string
  readonly monthlyInvoices: number
}

export interface ListCustomersOptions {
  /** The calendar month, `YYYY-MM`; the current one when absent. */
  readonly month?: string
  /** Customers per page, 1–1000; the service's default is 100. */
  readonly limit?: number
  /** The previous page's `nextCursor`. */
  readonly cursor?: string
  readonly signal?: AbortSignal
}

export interface GetCustomerOptions {
  /** The calendar month, `YYYY-MM`; the current one when absent. */
  readonly month?: string
  readonly signal?: AbortSignal
}

export interface CustomerAllowanceOptions {
  readonly signal?: AbortSignal
}

export interface ParseOptions {
  /**
   * Also run the KoSIT validation and return its verdict as `validation` —
   * exactly what {@link Normapi.validate} would return. Off by default: reading
   * an invoice does not need the rule set, and is much faster without it.
   */
  readonly validate?: boolean
  /**
   * The customer this call is for, overriding the client's `customer`; null
   * sends none. See {@link ClientOptions.customer}.
   */
  readonly customer?: string | null
  readonly signal?: AbortSignal
}

/**
 * An incoming invoice, read — what {@link Normapi.parse} resolves to.
 *
 * `invoice` is in the shape {@link Normapi.generateInvoice} takes, so a document
 * can be read, changed and generated again. The amounts generation computes are
 * not part of that shape; `stated` has them as the document states them.
 * `notMapped` lists every value of the document that this result does not
 * carry: nothing is lost without a trace.
 */
export interface ParseResult {
  readonly syntax: 'ubl' | 'cii'
  /** UBL says so by its root element; in CII the type code (BT-3) decides. */
  readonly documentKind: 'invoice' | 'creditNote'
  readonly source: ParseSource
  /** BT-24, the rules the document declares. */
  readonly specificationId: string | null
  /** BT-23. */
  readonly businessProcess: string | null
  /**
   * The {@link Profile} that declares exactly this BT-24 — what to pass to
   * generate the invoice again under the same rules. `france` for an invoice
   * the service reads as French, whose `invoice.france` then holds what France
   * adds. `peppol` for Peppol BIS Billing 3.0's BT-24, whatever its BT-23 says.
   * Null for any other declaration: XRechnung 2.x, a ZUGFeRD BASIC or
   * EXTENDED profile … — and for a profile this version of the client does not
   * know, which a later service may name: the rest of the result is still read.
   */
  readonly profile: Profile | null
  readonly invoice: ParsedInvoiceData
  readonly stated: StatedAmounts
  readonly notMapped: readonly NotMappedValue[]
  /** With {@link ParseOptions.validate}, the verdict; otherwise null. */
  readonly validation: ValidationResult | null
}

export interface ParseSource {
  readonly kind: 'xml' | 'pdf'
  /** For a PDF, the embedded file the invoice was read from, e.g. "factur-x.xml". */
  readonly attachment: string | null
}

/**
 * A value of the document that the result does not carry: one the invoice
 * shape has no place for (a line's accounting reference, a buyer's legal form),
 * one that cannot be read as what it should be (a date that is no date), or a
 * repetition of something the shape holds once — the first is read, the rest
 * listed here.
 */
export interface NotMappedValue {
  /** Where, without positions: `/Invoice/cac:InvoiceLine/cbc:AccountingCost`. */
  readonly path: string
  /** How often — once per line for a line-level element. */
  readonly count: number
}

/**
 * The amounts the document states that generation computes, exactly as
 * written: `"336.9"` stays `"336.9"`, and none of them passed through a float.
 * Null where the document states none. Whether they add up is the rule set's
 * question — ask with {@link ParseOptions.validate}.
 */
export interface StatedAmounts {
  /** BT-106, the sum of the line nets. */
  readonly lineTotal: string | null
  /** BT-107. */
  readonly allowanceTotal: string | null
  /** BT-108. */
  readonly chargeTotal: string | null
  /** BT-109, the total without VAT. */
  readonly netTotal: string | null
  /** BT-110, in the invoice currency. */
  readonly vatTotal: string | null
  /** BT-6, when VAT is also accounted in another currency. */
  readonly vatAccountingCurrency: string | null
  /** BT-111, the VAT total in that currency. */
  readonly vatTotalInAccountingCurrency: string | null
  /** BT-112, the total with VAT. */
  readonly grossTotal: string | null
  /** BT-113 — also in `invoice.prepaidAmount`. */
  readonly prepaidAmount: string | null
  /** BT-114. */
  readonly roundingAmount: string | null
  /** BT-115. */
  readonly amountDue: string | null
  /** BG-23, one entry per VAT category and rate. */
  readonly vatBreakdown: readonly StatedVatBreakdown[]
  /** One per entry of `invoice.lines`, in the same order. */
  readonly lines: readonly StatedLine[]
  /** One per entry of `invoice.allowances`. */
  readonly allowances: readonly StatedAdjustment[]
  /** One per entry of `invoice.charges`. */
  readonly charges: readonly StatedAdjustment[]
}

export interface StatedVatBreakdown {
  /** BT-118. */
  readonly category: string | null
  /** BT-119. */
  readonly rate: string | null
  /** BT-116. */
  readonly taxableAmount: string | null
  /** BT-117. */
  readonly vatAmount: string | null
  /** BT-120 — also on every line, allowance and charge of the group. */
  readonly exemptionReason: string | null
  /** BT-121, which the invoice shape does not carry. */
  readonly exemptionReasonCode: string | null
}

export interface StatedLine {
  /** BT-131. */
  readonly netAmount: string | null
  /** BT-147 — the invoice shape derives it from listPrice and unitPrice. */
  readonly priceDiscount: string | null
  /** One per entry of the line's allowances. */
  readonly allowances: readonly StatedAdjustment[]
  /** One per entry of the line's charges. */
  readonly charges: readonly StatedAdjustment[]
}

export interface StatedAdjustment {
  /** As stated — where the invoice has a percentage, the amount the document derived from it. */
  readonly amount: string | null
}

/**
 * {@link InvoiceInput} as a document holds it: every field present, null where
 * the document has no value. An incoming invoice can lack what generation
 * requires, so the required fields are nullable here too; send it back as it
 * is and the service names the first gap in a 400. Amounts are JSON numbers;
 * the exact decimals are in {@link StatedAmounts}.
 *
 * The fields that came after the first release may be absent or null where the
 * document has none: `france`, `taxCurrency` and `vatTotalInTaxCurrency` here,
 * and a party's `identifierScheme`; since 0.13 the notes, references, payee and
 * tax representative here, a party's `additionalIdentifiers`, an address's
 * `line2`, `line3` and `countrySubdivision`, the payment's `additionalAccounts`,
 * and a line's `attributes`, `originCountry`, `classifications` and `netAmount`.
 * A German invoice has no `france`. They are read leniently: one of the wrong
 * type is read as absent, and never costs you the result.
 */
export interface ParsedInvoiceData {
  readonly invoiceNumber: string | null
  readonly issueDate: string | null
  /** "380" when the document states none, as in a request. */
  readonly typeCode: string
  readonly precedingInvoices: readonly ParsedPrecedingInvoice[]
  readonly dueDate: string | null
  readonly deliveryDate: string | null
  readonly deliverTo: ParsedDeliverTo | null
  readonly invoicePeriod: ParsedPeriod | null
  readonly currency: string | null
  readonly buyerReference: string | null
  readonly orderReference: string | null
  readonly contractReference: string | null
  readonly projectReference: string | null
  readonly despatchAdviceReference: string | null
  /** BT-14. */
  readonly salesOrderReference?: string | null
  /** BT-17. */
  readonly tenderReference?: string | null
  /** BT-18. */
  readonly invoicedObject?: string | null
  /** BT-18-1. */
  readonly invoicedObjectScheme?: string | null
  /** BT-19. */
  readonly buyerAccountingReference?: string | null
  readonly attachments: readonly ParsedAttachment[]
  /** The first note when it has no subject code, else null; every other note is in `notes`. */
  readonly note: string | null
  /**
   * BG-1, the notes after `note`, each with its subject code. In a French
   * invoice the notes the `france` object holds are not here.
   */
  readonly notes?: readonly ParsedNote[] | null
  readonly seller: ParsedParty | null
  readonly buyer: ParsedParty | null
  /** BG-10. */
  readonly payee?: ParsedPayee | null
  /** BG-11. */
  readonly taxRepresentative?: ParsedTaxRepresentative | null
  readonly payment: ParsedPayment | null
  readonly paymentTerms: string | null
  readonly allowances: readonly ParsedAllowanceCharge[]
  readonly charges: readonly ParsedAllowanceCharge[]
  readonly prepaidAmount: number | null
  readonly lines: readonly ParsedLine[]
  /** BT-6, when VAT is also accounted in another currency; also in `stated.vatAccountingCurrency`. */
  readonly taxCurrency?: string | null
  /** BT-111, in `taxCurrency`; the exact decimals are in `stated.vatTotalInAccountingCurrency`. */
  readonly vatTotalInTaxCurrency?: number | null
  /**
   * What the document says that only France asks of an invoice: its cadre de
   * facturation (BT-23), its coded notes, its single taxable person. Present
   * for an invoice the service reads as French, with the profile `france`;
   * absent from every other answer, a German invoice's included.
   */
  readonly france?: ParsedFrance | null
}

/**
 * A value of a closed list of the service, typed with the values this version
 * knows, so that an editor suggests them, and open, so that a value the service
 * adds later reaches you as it was sent instead of costing you the result.
 */
type Open<Known extends string> = Known | (string & {})

/**
 * {@link FranceInput} as a document holds it. Every part may be absent or null:
 * what the service leaves out, or the document does not say, is not a failure,
 * and a part a later service adds is kept as it was sent. The values of the
 * three closed lists come through as text whatever they are. A part of the
 * wrong type is read as absent, never as a reason to refuse the result.
 */
export interface ParsedFrance {
  /** Who the invoice is for. */
  readonly recipient?: Open<FranceRecipient> | null
  /** The letter of BT-23. */
  readonly operation?: Open<FranceOperation> | null
  /** The digit of BT-23. */
  readonly stage?: Open<FranceStage> | null
  /** BT-8. */
  readonly vatOnDebits?: boolean | null
  /** BT-121 `VATEX-FR-FRANCHISE`. */
  readonly vatFranchise?: boolean | null
  /** The note AAB. */
  readonly discountTerms?: string | null
  /** The note PMD. */
  readonly latePenalty?: string | null
  /** The note PMT. */
  readonly recoveryFee?: string | null
  /** BT-46 under scheme "0224". */
  readonly serviceCode?: string | null
  /** BG-11, and the seller's identifier under scheme "0231". */
  readonly singleTaxablePerson?: ParsedSingleTaxablePerson | null
  /** The address the buyer is billed at, when it is not its own: EN 16931 has no term for it, so a document has none. */
  readonly billingAddress?: Partial<ParsedAddress> | null
}

/** BG-11, read as leniently as {@link ParsedFrance}: every part may be absent or null. */
export interface ParsedSingleTaxablePerson {
  /** The seller's identifier under scheme "0231". */
  readonly memberId?: string | null
  /** BT-62. */
  readonly name?: string | null
  /** BT-63. */
  readonly vatId?: string | null
  /** BG-12. */
  readonly address?: Partial<ParsedAddress> | null
}

export interface ParsedPrecedingInvoice {
  readonly number: string | null
  readonly issueDate: string | null
}

/** {@link NoteInput} as a document holds it. */
export interface ParsedNote {
  readonly text: string
  /** Absent for a note without one. */
  readonly subjectCode?: string | null
}

/** {@link PayeeInput} as a document holds it; a payee without a name is not read (BR-17). */
export interface ParsedPayee {
  readonly name: string
  readonly identifier: string | null
  readonly identifierScheme?: string | null
  readonly registrationId: string | null
  readonly registrationIdScheme?: string | null
}

/** {@link TaxRepresentativeInput} as a document holds it: read only when name, VAT id and address are all there. */
export interface ParsedTaxRepresentative {
  readonly name: string
  readonly vatId: string
  readonly address: ParsedAddress
}

/** {@link IdentifierInput} as a document holds it. */
export interface ParsedIdentifier {
  readonly id: string
  readonly scheme?: string | null
}

/** {@link AccountInput} as a document holds it. */
export interface ParsedAccount {
  readonly iban: string
  readonly accountName?: string | null
  readonly bic?: string | null
}

/** {@link AttributeInput} as a document holds it. */
export interface ParsedAttribute {
  readonly name: string
  readonly value: string
}

/** {@link ClassificationInput} as a document holds it. */
export interface ParsedClassification {
  readonly code: string
  readonly scheme: string
  readonly version?: string | null
}

export interface ParsedPeriod {
  readonly startDate: string | null
  readonly endDate: string | null
}

export interface ParsedDeliverTo {
  readonly name: string | null
  readonly locationId: string | null
  readonly locationIdScheme: string | null
  readonly address: ParsedAddress | null
}

export interface ParsedAttachment {
  readonly id: string | null
  readonly description: string | null
  readonly filename: string | null
  readonly mimeCode: string | null
  /** The file as base64. */
  readonly content: string | null
  readonly url: string | null
}

export interface ParsedParty {
  readonly name: string | null
  readonly identifier: string | null
  /** BT-29-1 / BT-46-1, the ISO 6523 ICD of `identifier`; absent or null where the document has none. */
  readonly identifierScheme?: string | null
  readonly vatId: string | null
  readonly taxNumber: string | null
  readonly electronicAddress: string | null
  readonly electronicAddressScheme: string | null
  readonly address: ParsedAddress | null
  readonly contact: ParsedContact | null
  readonly tradingName: string | null
  readonly registrationId: string | null
  readonly registrationIdScheme: string | null
  readonly legalInformation: string | null
  /** The seller's further identifiers; the buyer has none. */
  readonly additionalIdentifiers?: readonly ParsedIdentifier[] | null
}

export interface ParsedAddress {
  readonly street: string | null
  readonly city: string | null
  readonly postcode: string | null
  readonly country: string | null
  readonly line2?: string | null
  readonly line3?: string | null
  readonly countrySubdivision?: string | null
}

export interface ParsedContact {
  readonly name: string | null
  readonly phone: string | null
  readonly email: string | null
}

export interface ParsedPayment {
  readonly meansCode: string | null
  readonly iban: string | null
  readonly reference: string | null
  readonly meansText: string | null
  readonly accountName: string | null
  readonly bic: string | null
  readonly card: ParsedCard | null
  readonly directDebit: ParsedDirectDebit | null
  /** Further accounts, from further payment means of the same code that hold an account and nothing else. */
  readonly additionalAccounts?: readonly ParsedAccount[] | null
}

export interface ParsedCard {
  readonly number: string | null
  readonly holder: string | null
  /** Null in CII, which has no place for it. */
  readonly network: string | null
}

export interface ParsedDirectDebit {
  readonly mandateReference: string | null
  readonly creditorId: string | null
  readonly debitedAccount: string | null
}

/** With a percentage, `percent` and `baseAmount` are set and `amount` is null. */
export interface ParsedLineAllowanceCharge {
  readonly amount: number | null
  readonly percent: number | null
  readonly baseAmount: number | null
  readonly reason: string | null
  readonly reasonCode: string | null
}

export interface ParsedAllowanceCharge extends ParsedLineAllowanceCharge {
  readonly vatCategory: string | null
  readonly vatRate: number | null
  readonly vatExemptionReason: string | null
}

export interface ParsedLine {
  readonly id: string | null
  readonly name: string | null
  readonly description: string | null
  readonly quantity: number | null
  readonly unit: string | null
  readonly unitPrice: number | null
  readonly vatCategory: string | null
  readonly vatRate: number | null
  readonly vatExemptionReason: string | null
  readonly allowances: readonly ParsedLineAllowanceCharge[]
  readonly charges: readonly ParsedLineAllowanceCharge[]
  readonly period: ParsedPeriod | null
  readonly orderLineReference: string | null
  readonly note: string | null
  readonly sellerItemId: string | null
  readonly buyerItemId: string | null
  readonly standardItemId: string | null
  readonly standardItemIdScheme: string | null
  readonly listPrice: number | null
  readonly baseQuantity: number | null
  readonly attributes?: readonly ParsedAttribute[] | null
  readonly originCountry?: string | null
  /** A classification is read when its scheme has the form of a code (one to three capitals or digits); any other is in `notMapped`. */
  readonly classifications?: readonly ParsedClassification[] | null
  /**
   * Absent from what the service reads: the stated line net is in
   * `stated.lines[i].netAmount`, and generation computes its own unless you
   * copy the stated one in.
   */
  readonly netAmount?: number | null
}

export interface ClientOptions {
  /** Defaults to the public service. Point at your own deployment to override. */
  readonly baseUrl?: string
  /**
   * Your NormAPI key (`nk_live_…`), sent as a Bearer token. Generation needs
   * one; validation and rule lookups work without it under anonymous limits,
   * and with it under your key's.
   */
  readonly apiKey?: string
  /** Custom fetch, e.g. for proxies or instrumentation. Defaults to global fetch. */
  readonly fetch?: typeof fetch
  /**
   * The language of the findings' explanations, sent as Accept-Language.
   * The service answers in English when none is given. The rule set's own
   * `text` is never translated.
   */
  readonly language?: 'de' | 'en' | 'fr'
  /**
   * For software that invoices on behalf of its own customers: your reference
   * for the customer, sent as X-Normapi-Customer with every validation, parse
   * and generation of this client — one client per customer, or set it per
   * call instead. 1–64 letters, digits and `. _ : -`, starting with a letter or
   * digit; your own id, never a name or an email address. The service counts
   * each customer on its own and can hold it to a monthly ceiling; it ignores
   * the header on calls without a key.
   */
  readonly customer?: string
}

const PUBLIC_BASE_URL = 'https://api.normapi.de'

export class Normapi {
  private readonly baseUrl: string
  private readonly fetchImpl: typeof fetch
  private readonly language: 'de' | 'en' | 'fr' | undefined
  private readonly apiKey: string | undefined
  private readonly customer: string | undefined

  constructor(options: ClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? PUBLIC_BASE_URL).replace(/\/+$/, '')
    this.fetchImpl = options.fetch ?? fetch
    this.language = options.language
    this.apiKey = options.apiKey
    this.customer = options.customer
  }

  /**
   * Request headers, with the explanation language and key when configured,
   * and the customer: the call's own, else the client's; null sends none.
   */
  private headers(contentType?: string, customer?: string | null): Record<string, string> {
    const headers: Record<string, string> = {}
    if (contentType !== undefined) {
      headers['Content-Type'] = contentType
    }
    const named = customer === undefined ? this.customer : customer
    if (named !== undefined && named !== null && named !== '') {
      headers['X-Normapi-Customer'] = named
    }
    if (this.language !== undefined) {
      headers['Accept-Language'] = this.language
    }
    if (this.apiKey !== undefined && this.apiKey !== '') {
      headers['Authorization'] = `Bearer ${this.apiKey}`
    }
    return headers
  }

  /**
   * Explain one rule by its code — the same text a finding carries, for a
   * code you already have: from a log, from another validator's report.
   *
   * The code is matched without regard to case; the result names it as the
   * rule set spells it. Resolves to null when no rule by that code is
   * explained — schema findings (`cvc-*`) never are.
   */
  async explainRule(code: string, options: ExplainRuleOptions = {}): Promise<RuleInfo | null> {
    const query = options.rules === undefined ? '' : `?rules=${options.rules}`
    const response = await this.fetchImpl(
      `${this.baseUrl}/v1/rules/${encodeURIComponent(code.trim())}${query}`,
      { method: 'GET', headers: this.headers(), signal: options.signal ?? null },
    )

    const body: unknown = await response.json().catch(() => null)

    if (response.status === 404) {
      return null
    }
    if (!response.ok) {
      throw errorFor(response, body)
    }

    const info = parseRuleInfo(body)
    if (info === null) {
      throw new NormapiError('unexpected response shape from the rules service', response.status, '')
    }
    return info
  }

  /**
   * Validate one invoice document.
   *
   * Accepts XRechnung XML (UBL or CII) as a string or bytes, or a
   * ZUGFeRD/Factur-X hybrid PDF as bytes — the service detects the kind from
   * the content, never from a declared type.
   *
   * An invalid invoice is a *successful* call: the verdict is in
   * `result.acceptable`. Errors are thrown only when the request itself
   * could not be processed.
   */
  async validate(
    document: string | Uint8Array | ArrayBuffer,
    options: ValidateOptions = {},
  ): Promise<ValidationResult> {
    const headers = this.headers('application/xml', options.customer)
    if (options.documentName !== undefined) {
      headers['X-Document-Name'] = options.documentName
    }

    const response = await this.fetchImpl(`${this.baseUrl}/v1/validate${checkQuery(options)}`, {
      method: 'POST',
      headers,
      body: toBody(document),
      signal: options.signal ?? null,
    })

    const body: unknown = await response.json().catch(() => null)

    if (!response.ok) {
      throw errorFor(response, body)
    }

    const result = parseValidationResult(body)
    if (result === null) {
      throw new NormapiError(
        'unexpected response shape from the validation service',
        response.status,
        '',
      )
    }
    return result
  }

  /**
   * Validate one invoice document and get the result as a PDF for whoever
   * issued it: which invoice it is, what is wrong and what a correct invoice
   * says, in plain words, then the fix, the official rule text and the location
   * of each point for their software. In German, English or French.
   *
   * The same check as {@link validate}, with the same documents and errors.
   * Free and never counted. The service makes the report in memory and does not
   * store it.
   */
  async validateReport(
    document: string | Uint8Array | ArrayBuffer,
    options: ReportOptions = {},
  ): Promise<CheckReport> {
    const headers = this.headers('application/xml', options.customer)
    if (options.documentName !== undefined) {
      // Half a surrogate pair cannot be encoded, and one must not cost the report.
      headers['X-Document-Name'] = encodeURIComponent(options.documentName.replace(/\p{Cs}/gu, '_'))
    }
    if (options.language !== undefined) {
      headers['Accept-Language'] = options.language
    }

    const response = await this.fetchImpl(
      `${this.baseUrl}/v1/validate/report${checkQuery(options)}`,
      { method: 'POST', headers, body: toBody(document), signal: options.signal ?? null },
    )

    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null)
      throw errorFor(response, body)
    }

    const verdict = response.headers.get('X-Normapi-Acceptable')
    const type = response.headers.get('Content-Type') ?? ''
    if (
      !type.startsWith('application/pdf') ||
      (verdict !== 'true' && verdict !== 'false' && verdict !== 'unchecked')
    ) {
      throw new NormapiError(
        'unexpected response shape from the report service',
        response.status,
        '',
      )
    }
    return {
      pdf: new Uint8Array(await response.arrayBuffer()),
      acceptable: verdict === 'unchecked' ? null : verdict === 'true',
      rulesetVersion: response.headers.get('X-Normapi-Ruleset'),
    }
  }

  /**
   * Read an incoming invoice into data: the same documents {@link validate}
   * takes — XRechnung or any EN 16931 invoice as UBL or CII, a ZUGFeRD/Factur-X
   * PDF — detected from the content. Free and never counted, like validation.
   *
   * A document with gaps is read as far as it goes: what it lacks is null, and
   * what cannot be read as its type is null and listed in `notMapped`. Only a
   * document that is no invoice at all throws — a 422 whose `detail` says why
   * (not well-formed, a DOCTYPE, the wrong root element, a PDF without one).
   */
  async parse(
    document: string | Uint8Array | ArrayBuffer,
    options: ParseOptions = {},
  ): Promise<ParseResult> {
    const search = options.validate === true ? '?validate=true' : ''
    const response = await this.fetchImpl(`${this.baseUrl}/v1/parse${search}`, {
      method: 'POST',
      headers: this.headers('application/xml', options.customer),
      body: toBody(document),
      signal: options.signal ?? null,
    })

    const body: unknown = await response.json().catch(() => null)

    if (!response.ok) {
      throw errorFor(response, body)
    }

    const result = parseParseResult(body)
    if (result === null) {
      throw new NormapiError('unexpected response shape from the parse service', response.status, '')
    }
    return result
  }

  /**
   * Generate a validated e-invoice from invoice data: an XRechnung (UBL) unless
   * the options say otherwise.
   *
   * The server computes every total and validates the generated document
   * against the official rule set before responding — a resolved promise
   * carries XML that passed. Data the rules reject throws
   * {@link InvoiceNotPermittedError} with the findings.
   *
   * A {@link ParseResult.invoice} may be sent as it came, changed or not: what
   * generation requires and the document lacked comes back as a 400 that names
   * the field.
   */
  async generateInvoice(
    invoice: InvoiceInput | ParsedInvoiceData,
    options: GenerateOptions = {},
  ): Promise<GeneratedInvoice> {
    const query = new URLSearchParams()
    if (options.syntax !== undefined) query.set('syntax', options.syntax)
    if (options.profile !== undefined) query.set('profile', options.profile)
    if (options.pdfLanguage !== undefined) query.set('pdfLanguage', options.pdfLanguage)
    const search = query.toString() === '' ? '' : `?${query.toString()}`
    const response = await this.fetchImpl(`${this.baseUrl}/v1/invoices${search}`, {
      method: 'POST',
      headers: this.headers('application/json', options.customer),
      body: JSON.stringify(invoice),
      signal: options.signal ?? null,
    })

    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null)
      throw generationErrorFor(response, body)
    }

    return {
      xml: await response.text(),
      rulesetVersion: response.headers.get('X-Normapi-Ruleset'),
      scenario: response.headers.get('X-Normapi-Scenario'),
      ignoredFields: ignoredFieldsOf(response),
      customer: response.headers.get('X-Normapi-Customer'),
      customerQuota: customerQuotaOf(response),
      nextRelease: nextReleaseOf(response),
    }
  }

  /**
   * Generate a complete ZUGFeRD hybrid: a PDF/A-3 with a human-readable invoice page and
   * the validated CII invoice embedded. Same guarantee as {@link generateInvoice} — the
   * embedded document passed the official rule set before the response existed.
   *
   * The page is printed on the account's letterhead when it has one, uploaded in
   * the dashboard; `letterhead: 'none'` gives the standard layout, and the
   * result's `letterhead` and `letterheadSkipped` say which it was and why.
   */
  async generateInvoicePdf(
    invoice: InvoiceInput | ParsedInvoiceData,
    options: GeneratePdfOptions = {},
  ): Promise<GeneratedInvoicePdf> {
    const profile = options.profile === undefined ? '' : `&profile=${options.profile}`
    const letterhead = options.letterhead === undefined ? '' : `&letterhead=${options.letterhead}`
    const pdfLanguage =
      options.pdfLanguage === undefined ? '' : `&pdfLanguage=${options.pdfLanguage}`
    const query = `syntax=zugferd${profile}${letterhead}${pdfLanguage}`
    const response = await this.fetchImpl(`${this.baseUrl}/v1/invoices?${query}`, {
      method: 'POST',
      headers: this.headers('application/json', options.customer),
      body: JSON.stringify(invoice),
      signal: options.signal ?? null,
    })

    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null)
      throw generationErrorFor(response, body)
    }

    return {
      pdf: new Uint8Array(await response.arrayBuffer()),
      rulesetVersion: response.headers.get('X-Normapi-Ruleset'),
      scenario: response.headers.get('X-Normapi-Scenario'),
      ignoredFields: ignoredFieldsOf(response),
      letterhead: letterheadOf(response),
      letterheadSkipped: response.headers.get('X-Normapi-Letterhead-Skipped'),
      customer: response.headers.get('X-Normapi-Customer'),
      customerQuota: customerQuotaOf(response),
    }
  }

  /**
   * The account's customers in a month, most invoices generated first, one
   * page at a time: pass the page's `nextCursor` as `cursor` for the next.
   * Needs a key that belongs to an account; a key bound to a customer sees
   * that customer only. Not counted.
   */
  async listCustomers(options: ListCustomersOptions = {}): Promise<CustomerPage> {
    const query = new URLSearchParams()
    if (options.month !== undefined) query.set('month', options.month)
    if (options.limit !== undefined) query.set('limit', String(options.limit))
    if (options.cursor !== undefined) query.set('cursor', options.cursor)
    const search = query.toString() === '' ? '' : `?${query.toString()}`
    const body = await this.customerCall(`/v1/customers${search}`, 'GET', options.signal)
    if (!isCustomerPage(body)) {
      throw new NormapiError('unexpected response shape from the customers service', 200, '')
    }
    return body
  }

  /** Every page of {@link listCustomers}, in order, for a month's billing run. */
  async *customers(
    options: Omit<ListCustomersOptions, 'cursor'> = {},
  ): AsyncGenerator<CustomerMonth, void, undefined> {
    let cursor: string | undefined
    const seen = new Set<string>()
    do {
      const page = await this.listCustomers(
        cursor === undefined ? options : { ...options, cursor },
      )
      yield* page.customers
      cursor = page.nextCursor ?? undefined
      if (cursor !== undefined && seen.has(cursor)) return
      if (cursor !== undefined) seen.add(cursor)
    } while (cursor !== undefined)
  }

  /** One customer's month — zeros for a customer that has not called yet. */
  async getCustomer(customer: string, options: GetCustomerOptions = {}): Promise<CustomerMonth> {
    const search =
      options.month === undefined ? '' : `?${new URLSearchParams({ month: options.month }).toString()}`
    const body = await this.customerCall(
      `/v1/customers/${encodeURIComponent(customer)}${search}`,
      'GET',
      options.signal,
    )
    if (!isCustomerMonth(body)) {
      throw new NormapiError('unexpected response shape from the customers service', 200, '')
    }
    return body
  }

  /**
   * Sets or replaces the most invoices the customer may generate in a calendar
   * month (1 to 10,000,000), at once and for the whole month. Past it,
   * generation for that customer throws {@link CustomerQuotaExceededError}.
   */
  async setCustomerAllowance(
    customer: string,
    monthlyInvoices: number,
    options: CustomerAllowanceOptions = {},
  ): Promise<CustomerAllowance> {
    const body = await this.customerCall(
      `/v1/customers/${encodeURIComponent(customer)}/allowance`,
      'PUT',
      options.signal,
      { monthlyInvoices },
    )
    if (!isCustomerAllowance(body)) {
      throw new NormapiError('unexpected response shape from the customers service', 200, '')
    }
    return body
  }

  /** Removes the customer's ceiling; resolves whether there was one or not. */
  async clearCustomerAllowance(
    customer: string,
    options: CustomerAllowanceOptions = {},
  ): Promise<void> {
    await this.customerCall(
      `/v1/customers/${encodeURIComponent(customer)}/allowance`,
      'DELETE',
      options.signal,
    )
  }

  /**
   * A call to /v1/customers. Without X-Normapi-Customer, whatever the client
   * names: the path says which customer, and the header would count the call
   * for one.
   */
  private async customerCall(
    path: string,
    method: 'GET' | 'PUT' | 'DELETE',
    signal: AbortSignal | undefined,
    json?: unknown,
  ): Promise<unknown> {
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method,
      headers: this.headers(json === undefined ? undefined : 'application/json', null),
      ...(json === undefined ? {} : { body: JSON.stringify(json) }),
      signal: signal ?? null,
    })
    if (response.status === 204) {
      return null
    }
    const body: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      throw errorFor(response, body)
    }
    return body
  }
}

/** X-Normapi-Customer-Used and -Limit, present for a customer with a ceiling. */
function customerQuotaOf(response: Response): CustomerQuota | null {
  const used = Number.parseInt(response.headers.get('X-Normapi-Customer-Used') ?? '', 10)
  const limit = Number.parseInt(response.headers.get('X-Normapi-Customer-Limit') ?? '', 10)
  return Number.isFinite(used) && Number.isFinite(limit) ? { used, limit } : null
}

/**
 * X-Normapi-Next-Ruleset and its -From, -Acceptable and -Findings headers,
 * present on a Peppol BIS document while a release is pending. All three of
 * the first are needed, with -Acceptable exactly `true` or `false`: anything
 * less is no next release, and the document is returned as ever.
 */
function nextReleaseOf(response: Response): GeneratedNextRelease | null {
  const rulesetVersion = response.headers.get('X-Normapi-Next-Ruleset')
  const mandatoryFrom = response.headers.get('X-Normapi-Next-Ruleset-From')
  const acceptable = response.headers.get('X-Normapi-Next-Ruleset-Acceptable')
  if (
    rulesetVersion === null ||
    rulesetVersion === '' ||
    mandatoryFrom === null ||
    mandatoryFrom === '' ||
    (acceptable !== 'true' && acceptable !== 'false')
  ) {
    return null
  }
  const findings = response.headers.get('X-Normapi-Next-Ruleset-Findings') ?? ''
  return {
    rulesetVersion,
    mandatoryFrom,
    acceptable: acceptable === 'true',
    findingCodes: findings
      .split(',')
      .map((code) => code.trim())
      .filter((code) => code !== ''),
  }
}

/**
 * X-Normapi-Ignored-Fields as a list. The service names at most 20 and then
 * "+N more", which stays in the list as it came.
 */
function ignoredFieldsOf(response: Response): readonly string[] {
  const header = response.headers.get('X-Normapi-Ignored-Fields')
  return header === null || header === '' ? [] : header.split(', ')
}

/**
 * X-Normapi-Letterhead: the letterhead's id, or null for `none` and for no
 * header — an account without a letterhead gets neither.
 */
function letterheadOf(response: Response): string | null {
  const header = response.headers.get('X-Normapi-Letterhead')
  return header === null || header === '' || header === 'none' ? null : header
}

/** One-shot convenience against the public service. */
export async function validate(
  document: string | Uint8Array | ArrayBuffer,
  options: ValidateOptions & ClientOptions = {},
): Promise<ValidationResult> {
  return new Normapi(clientOptionsOf(options)).validate(document, options)
}

/** One-shot convenience against the public service. */
export async function validateReport(
  document: string | Uint8Array | ArrayBuffer,
  options: ReportOptions & ClientOptions = {},
): Promise<CheckReport> {
  return new Normapi(clientOptionsOf(options)).validateReport(document, options)
}

/** One-shot convenience against the public service. */
export async function parse(
  document: string | Uint8Array | ArrayBuffer,
  options: ParseOptions & ClientOptions = {},
): Promise<ParseResult> {
  return new Normapi(clientOptionsOf(options)).parse(document, options)
}

/** One-shot convenience against the public service. */
export async function explainRule(
  code: string,
  options: ExplainRuleOptions & ClientOptions = {},
): Promise<RuleInfo | null> {
  return new Normapi(clientOptionsOf(options)).explainRule(code, options)
}

/** One-shot convenience against the public service. */
export async function generateInvoice(
  invoice: InvoiceInput | ParsedInvoiceData,
  options: GenerateOptions & ClientOptions = {},
): Promise<GeneratedInvoice> {
  return new Normapi(clientOptionsOf(options)).generateInvoice(invoice, options)
}

/** One-shot convenience against the public service. */
export async function generateInvoicePdf(
  invoice: InvoiceInput | ParsedInvoiceData,
  options: GeneratePdfOptions & ClientOptions = {},
): Promise<GeneratedInvoicePdf> {
  return new Normapi(clientOptionsOf(options)).generateInvoicePdf(invoice, options)
}

function clientOptionsOf(options: ClientOptions): ClientOptions {
  return {
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    ...(options.baseUrl === undefined ? {} : { baseUrl: options.baseUrl }),
    ...(options.language === undefined ? {} : { language: options.language }),
    ...(options.apiKey === undefined ? {} : { apiKey: options.apiKey }),
    ...(options.customer === undefined ? {} : { customer: options.customer }),
  }
}

/** The query of a check: what a validation and its report are asked with alike. */
function checkQuery(options: ValidateOptions): string {
  const query = new URLSearchParams()
  if (options.rules !== undefined) query.set('rules', options.rules)
  if (options.pdf !== undefined) query.set('pdf', options.pdf)
  const search = query.toString()
  return search === '' ? '' : `?${search}`
}

function toBody(document: string | Uint8Array | ArrayBuffer): string | Uint8Array<ArrayBuffer> {
  if (typeof document === 'string') {
    return document
  }
  if (document instanceof ArrayBuffer) {
    return new Uint8Array(document)
  }
  // Copied rather than passed through: fetch's BodyInit requires a plain
  // ArrayBuffer backing, and a Uint8Array<ArrayBufferLike> could be backed by
  // a SharedArrayBuffer. Invoices are a few kilobytes; the copy is free.
  const copy = new Uint8Array(document.byteLength)
  copy.set(document)
  return copy
}

/** Generation adds one refinement: a 422 with findings names the violated rules. */
function generationErrorFor(response: Response, body: unknown): NormapiError {
  if (response.status === 422 && isRecord(body) && Array.isArray(body['findings'])) {
    const findings: RefusedFinding[] = []
    for (const candidate of body['findings']) {
      const parsed = parseFinding(candidate)
      if (parsed !== null) {
        const fields = isRecord(candidate) ? parseFields(candidate['fields']) : []
        findings.push({ ...parsed, fields })
      }
    }
    const rulesetVersion =
      typeof body['rulesetVersion'] === 'string' ? body['rulesetVersion'] : ''
    return new InvoiceNotPermittedError(problemDetail(body), findings, rulesetVersion)
  }
  return errorFor(response, body)
}

function errorFor(response: Response, body: unknown): NormapiError {
  const detail = problemDetail(body)
  const retryAfter = retryAfterSeconds(response)
  if (response.status === 429 && isCustomerQuotaProblem(body)) {
    const resetsAt = typeof body.resetsAt === 'string' ? new Date(body.resetsAt) : null
    return new CustomerQuotaExceededError(
      detail,
      body.customer,
      body.used,
      body.limit,
      resetsAt !== null && Number.isNaN(resetsAt.getTime()) ? null : resetsAt,
      retryAfter,
    )
  }
  if (response.status === 429) {
    return new RateLimitError(detail, retryAfter)
  }
  if (response.status === 503) {
    return new ValidatorBusyError(detail, retryAfter)
  }
  return new NormapiError(
    detail.length > 0 ? detail : `request failed with status ${response.status}`,
    response.status,
    detail,
  )
}

function retryAfterSeconds(response: Response): number {
  const header = response.headers.get('Retry-After')
  if (header === null) {
    return 5
  }
  const parsed = Number.parseInt(header, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 5
}

function problemDetail(body: unknown): string {
  if (isRecord(body) && typeof body['detail'] === 'string') {
    return body['detail']
  }
  return ''
}

// ---------------------------------------------------------------------------
// Runtime verification of the response shape. Hand-rolled rather than pulled
// in as a dependency: this package promises zero runtime dependencies.
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stringOrNull(value: unknown): string | null | undefined {
  if (value === null || typeof value === 'string') {
    return value
  }
  return undefined
}

function intOrNull(value: unknown): number | null | undefined {
  if (value === null || (typeof value === 'number' && Number.isInteger(value))) {
    return value
  }
  return undefined
}

function parseFinding(value: unknown): Finding | null {
  if (!isRecord(value)) {
    return null
  }
  const { code, severity, text, origin } = value
  if (typeof code !== 'string' || typeof text !== 'string') {
    return null
  }
  if (severity !== 'ERROR' && severity !== 'WARNING' && severity !== 'INFORMATION') {
    return null
  }
  if (
    origin !== 'SCHEMA' &&
    origin !== 'SCHEMATRON' &&
    origin !== 'PDFA' &&
    origin !== 'NORMAPI'
  ) {
    return null
  }
  const location = stringOrNull(value['location'])
  const line = intOrNull(value['line'])
  const column = intOrNull(value['column'])
  const test = stringOrNull(value['test'])
  const rule = stringOrNull(value['rule'] ?? null)
  const explanation = parseExplanation(value['explanation'])
  // Words beside the finding, never part of it: anything but text is left out.
  const inThisInvoice = value['inThisInvoice']
  if (
    location === undefined ||
    line === undefined ||
    column === undefined ||
    test === undefined ||
    rule === undefined ||
    explanation === undefined
  ) {
    return null
  }
  return {
    code,
    severity,
    text,
    origin,
    location,
    line,
    column,
    test,
    ...(rule === null ? {} : { rule }),
    explanation,
    ...(isString(inThisInvoice) ? { inThisInvoice } : {}),
  }
}

/**
 * The names in a refused finding's `fields`. Anything else names nothing
 * rather than costing the finding: absent from a deployment before fields
 * existed, and the rule it names is worth more than a malformed list.
 */
function parseFields(value: unknown): readonly string[] {
  if (!Array.isArray(value)) {
    return []
  }
  return value.filter((field): field is string => typeof field === 'string')
}

/**
 * Absent and null both mean "not explained": a deployment from before
 * explanations existed simply does not send the field. Anything else must be
 * a complete explanation whose link is an https page — it ends up in markup.
 */
function parseExplanation(value: unknown): Explanation | null | undefined {
  if (value === undefined || value === null) {
    return null
  }
  if (!isRecord(value)) {
    return undefined
  }
  const { meaning, cause, fix, url } = value
  if (
    typeof meaning !== 'string' ||
    typeof cause !== 'string' ||
    typeof fix !== 'string' ||
    typeof url !== 'string' ||
    !isHttpsUrl(url)
  ) {
    return undefined
  }
  const { problem, correction } = value
  return {
    meaning,
    cause,
    fix,
    url,
    ...(isString(problem) ? { problem } : {}),
    ...(isString(correction) ? { correction } : {}),
  }
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

function parseRuleInfo(value: unknown): RuleInfo | null {
  if (!isRecord(value)) {
    return null
  }
  const { code, language } = value
  if (typeof code !== 'string' || (language !== 'de' && language !== 'en' && language !== 'fr')) {
    return null
  }
  const explanation = parseExplanation(value['explanation'])
  if (explanation === null || explanation === undefined) {
    return null
  }
  // Which texts answered is a note on the explanation, never a reason to lose it.
  const rules = value['rules']
  return { code, language, explanation, ...(isRuleSet(rules) ? { rules } : {}) }
}

function isRuleSet(value: unknown): value is RuleSet {
  return typeof value === 'string' && value !== ''
}

function parseValidationResult(value: unknown): ValidationResult | null {
  if (!isRecord(value)) {
    return null
  }
  const {
    acceptable,
    wellFormed,
    schemaValid,
    schematronValid,
    businessRulesEvaluated,
    rulesetVersion,
    findings,
  } = value
  if (
    typeof acceptable !== 'boolean' ||
    typeof wellFormed !== 'boolean' ||
    typeof schemaValid !== 'boolean' ||
    typeof schematronValid !== 'boolean' ||
    typeof businessRulesEvaluated !== 'boolean' ||
    typeof rulesetVersion !== 'string' ||
    !Array.isArray(findings)
  ) {
    return null
  }
  const scenario = stringOrNull(value['scenario'])
  if (scenario === undefined) {
    return null
  }
  // The three fields of the French rules are absent from a German result, and
  // the service never sends them as null. A rule set's name is passed on
  // whatever it is — `suggestedRules` can arrive unasked, and a name this
  // version has not met must not cost the verdict — but it is a name: anything
  // but non-empty text, or a list of words, costs the result.
  const rules = value['rules']
  const suggestedRules = value['suggestedRules']
  const notChecked = value['notChecked']
  if (
    (rules !== undefined && !isRuleSet(rules)) ||
    (suggestedRules !== undefined && !isRuleSet(suggestedRules)) ||
    (notChecked !== undefined && !listOf(isString)(notChecked))
  ) {
    return null
  }
  const parsedFindings = parseFindings(findings)
  if (parsedFindings === null) {
    return null
  }
  const nextRelease = parseNextRelease(value['nextRelease'])
  return {
    acceptable,
    wellFormed,
    schemaValid,
    schematronValid,
    businessRulesEvaluated,
    rulesetVersion,
    scenario,
    findings: parsedFindings,
    ...(rules === undefined ? {} : { rules }),
    ...(suggestedRules === undefined ? {} : { suggestedRules }),
    ...(notChecked === undefined ? {} : { notChecked }),
    ...(nextRelease === null ? {} : { nextRelease }),
  }
}

function parseFindings(values: readonly unknown[]): Finding[] | null {
  const parsed: Finding[] = []
  for (const value of values) {
    const finding = parseFinding(value)
    if (finding === null) {
      return null
    }
    parsed.push(finding)
  }
  return parsed
}

/**
 * The next OpenPeppol release's word, or null — for a result without one, and
 * for one this version cannot read. It is advice beside the verdict, never part
 * of it, so a shape this version does not know (a finding of a new origin, say)
 * drops it and keeps the verdict: the whole-result refusal of the main fields is
 * what made 0.9.0 throw away verdicts over one finding (spec 2026-12-18 § 5).
 */
function parseNextRelease(value: unknown): NextRelease | null {
  if (!isRecord(value)) {
    return null
  }
  const { rulesetVersion, mandatoryFrom, acceptable, findings } = value
  if (
    typeof rulesetVersion !== 'string' ||
    typeof mandatoryFrom !== 'string' ||
    typeof acceptable !== 'boolean' ||
    !Array.isArray(findings)
  ) {
    return null
  }
  const parsedFindings = parseFindings(findings)
  return parsedFindings === null
    ? null
    : { rulesetVersion, mandatoryFrom, acceptable, findings: parsedFindings }
}

// The parse result. Its invoice is wide — some 150 fields — so it is checked
// by guards composed from a shape rather than written out field by field. A
// guard returns the payload it checked, unknown fields included, so a newer
// service that sends more still verifies. Each guard is declared against the
// exported interface: a field the interface has and the shape lacks fails to
// compile — for an optional field the interface only has to agree with the
// shape's second list, which names the fields the service leaves out where the
// document has none: they may be absent, but never null.

type Guard<T> = (value: unknown) => value is T

type Guarded<S> = { readonly [K in keyof S]: S[K] extends Guard<infer T> ? T : never }

function shape<
  S extends Record<string, Guard<unknown>>,
  O extends Record<string, Guard<unknown>> = Record<never, never>,
>(fields: S, optionalFields?: O): Guard<Guarded<S> & Partial<Guarded<O>>> {
  const optionalGuards: [string, Guard<unknown>][] =
    optionalFields === undefined ? [] : Object.entries(optionalFields)
  return (value: unknown): value is Guarded<S> & Partial<Guarded<O>> =>
    isRecord(value) &&
    Object.entries(fields).every(([key, guard]) => guard(value[key])) &&
    optionalGuards.every(([key, guard]) => !(key in value) || guard(value[key]))
}

function nullable<T>(guard: Guard<T>): Guard<T | null> {
  return (value: unknown): value is T | null => value === null || guard(value)
}

function listOf<T>(guard: Guard<T>): Guard<readonly T[]> {
  return (value: unknown): value is readonly T[] => Array.isArray(value) && value.every(guard)
}

function isString(value: unknown): value is string {
  return typeof value === 'string'
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean'
}

const text = nullable(isString)
const amount = nullable(isFiniteNumber)

const isPeriod: Guard<ParsedPeriod> = shape({ startDate: text, endDate: text })

const addressLines = { line2: text, line3: text, countrySubdivision: text }

const isAddress: Guard<ParsedAddress> = shape(
  {
    street: text,
    city: text,
    postcode: text,
    country: text,
  },
  addressLines,
)

const isIdentifier: Guard<ParsedIdentifier> = shape({ id: isString }, { scheme: text })

const isParty: Guard<ParsedParty> = shape(
  {
    name: text,
    identifier: text,
    vatId: text,
    taxNumber: text,
    electronicAddress: text,
    electronicAddressScheme: text,
    address: nullable(isAddress),
    contact: nullable(shape({ name: text, phone: text, email: text })),
    tradingName: text,
    registrationId: text,
    registrationIdScheme: text,
    legalInformation: text,
  },
  { identifierScheme: text, additionalIdentifiers: nullable(listOf(isIdentifier)) },
)

// What France adds, and the general fields that came with it, are read
// leniently: the service may leave a part out, send it as null, or send a part
// or a value of a list this version has not met, and none of that may cost the
// result — the plan for this version is that a later API never breaks an
// installed client. So every part is optional and nullable, the values of the
// closed lists are plain text, and extra fields stay as they came. The one
// thing a part cannot be is of the wrong type: such a part is read as absent
// (see `tidyInvoice`, which runs before the strict guard of the rest).
const isLenientAddress = shape(
  {},
  { street: text, city: text, postcode: text, country: text, ...addressLines },
)

const franceParts = {
  recipient: text,
  operation: text,
  stage: text,
  vatOnDebits: nullable(isBoolean),
  vatFranchise: nullable(isBoolean),
  discountTerms: text,
  latePenalty: text,
  recoveryFee: text,
  serviceCode: text,
  singleTaxablePerson: nullable(
    shape({}, { memberId: text, name: text, vatId: text, address: nullable(isLenientAddress) }),
  ),
  billingAddress: nullable(isLenientAddress),
}

const isFrance: Guard<ParsedFrance> = shape({}, franceParts)

/** What becomes of one field of a payload: itself, tidied, or `undefined` — left out. */
type Tidy = (value: unknown) => unknown

function keeping(guard: Guard<unknown>): Tidy {
  return (value) => (guard(value) ? value : undefined)
}

/**
 * A record tidied field by field, as `fields` say; a field they do not name,
 * an unknown one included, stays as it came. A value that is no record is
 * returned as it is.
 */
function tidyRecord(fields: Readonly<Record<string, Tidy>>): Tidy {
  const tidies = new Map(Object.entries(fields))
  return (value) => {
    if (!isRecord(value)) {
      return value
    }
    return Object.fromEntries(
      Object.entries(value).flatMap<[string, unknown]>(([key, entry]) => {
        const tidy = tidies.get(key)
        const tidied = tidy === undefined ? entry : tidy(entry)
        return tidied === undefined ? [] : [[key, tidied]]
      }),
    )
  }
}

/** Null or a record, tidied; anything else is left out. */
function orLeftOut(tidy: Tidy): Tidy {
  return (value) => (value === null || isRecord(value) ? tidy(value) : undefined)
}

/** Tidied, then kept if the guard takes it, else left out. */
function keepingTidied(tidy: Tidy, guard: Guard<unknown>): Tidy {
  return (value) => {
    const tidied = tidy(value)
    return guard(tidied) ? tidied : undefined
  }
}

/** Each entry of a list tidied; a value that is no list is returned as it is. */
function eachOf(tidy: Tidy): Tidy {
  return (value) => (Array.isArray(value) ? value.map(tidy) : value)
}

const tidyFrance = tidyRecord(
  Object.fromEntries(Object.entries(franceParts).map(([key, guard]) => [key, keeping(guard)])),
)

const tidyAddress = tidyRecord(
  Object.fromEntries(Object.entries(addressLines).map(([key, guard]) => [key, keeping(guard)])),
)

const tidyParty = tidyRecord({
  identifierScheme: keeping(text),
  additionalIdentifiers: keeping(nullable(listOf(isIdentifier))),
  address: tidyAddress,
})

const isAccount: Guard<ParsedAccount> = shape({ iban: isString }, { accountName: text, bic: text })

const isPayment: Guard<ParsedPayment> = shape(
  {
    meansCode: text,
    iban: text,
    reference: text,
    meansText: text,
    accountName: text,
    bic: text,
    card: nullable(shape({ number: text, holder: text, network: text })),
    directDebit: nullable(
      shape({ mandateReference: text, creditorId: text, debitedAccount: text }),
    ),
  },
  { additionalAccounts: nullable(listOf(isAccount)) },
)

const tidyPayment = tidyRecord({ additionalAccounts: keeping(nullable(listOf(isAccount))) })

const isNote: Guard<ParsedNote> = shape({ text: isString }, { subjectCode: text })

const isPayee: Guard<ParsedPayee> = shape(
  { name: isString, identifier: text, registrationId: text },
  { identifierScheme: text, registrationIdScheme: text },
)

const isTaxRepresentative: Guard<ParsedTaxRepresentative> = shape({
  name: isString,
  vatId: isString,
  address: isAddress,
})

const isAttribute: Guard<ParsedAttribute> = shape({ name: isString, value: isString })

const isClassification: Guard<ParsedClassification> = shape(
  { code: isString, scheme: isString },
  { version: text },
)

const lineTerms = {
  attributes: nullable(listOf(isAttribute)),
  originCountry: text,
  classifications: nullable(listOf(isClassification)),
  netAmount: amount,
}

const tidyLine = tidyRecord(
  Object.fromEntries(Object.entries(lineTerms).map(([key, guard]) => [key, keeping(guard)])),
)

/**
 * The invoice of a parse answer, with the fields that came after the first
 * release read as absent where they are of a type this version cannot read. The
 * fields of the first release are left as they came, for the guard to refuse.
 */
const tidyInvoice = tidyRecord({
  taxCurrency: keeping(text),
  vatTotalInTaxCurrency: keeping(amount),
  france: orLeftOut(tidyFrance),
  seller: tidyParty,
  buyer: tidyParty,
  deliverTo: tidyRecord({ address: tidyAddress }),
  payment: tidyPayment,
  lines: eachOf(tidyLine),
  notes: keeping(nullable(listOf(isNote))),
  salesOrderReference: keeping(text),
  tenderReference: keeping(text),
  invoicedObject: keeping(text),
  invoicedObjectScheme: keeping(text),
  buyerAccountingReference: keeping(text),
  payee: keeping(nullable(isPayee)),
  taxRepresentative: keepingTidied(
    tidyRecord({ address: tidyAddress }),
    nullable(isTaxRepresentative),
  ),
})

const lineAdjustment = {
  amount,
  percent: amount,
  baseAmount: amount,
  reason: text,
  reasonCode: text,
}

const isLineAllowanceCharge: Guard<ParsedLineAllowanceCharge> = shape(lineAdjustment)

const isAllowanceCharge: Guard<ParsedAllowanceCharge> = shape({
  ...lineAdjustment,
  vatCategory: text,
  vatRate: amount,
  vatExemptionReason: text,
})

const isLine: Guard<ParsedLine> = shape(
  {
    id: text,
    name: text,
    description: text,
    quantity: amount,
    unit: text,
    unitPrice: amount,
    vatCategory: text,
    vatRate: amount,
    vatExemptionReason: text,
    allowances: listOf(isLineAllowanceCharge),
    charges: listOf(isLineAllowanceCharge),
    period: nullable(isPeriod),
    orderLineReference: text,
    note: text,
    sellerItemId: text,
    buyerItemId: text,
    standardItemId: text,
    standardItemIdScheme: text,
    listPrice: amount,
    baseQuantity: amount,
  },
  lineTerms,
)

const isInvoiceData: Guard<ParsedInvoiceData> = shape(
  {
    invoiceNumber: text,
    issueDate: text,
    typeCode: isString,
    precedingInvoices: listOf(shape({ number: text, issueDate: text })),
    dueDate: text,
    deliveryDate: text,
    deliverTo: nullable(
      shape({
        name: text,
        locationId: text,
        locationIdScheme: text,
        address: nullable(isAddress),
      }),
    ),
    invoicePeriod: nullable(isPeriod),
    currency: text,
    buyerReference: text,
    orderReference: text,
    contractReference: text,
    projectReference: text,
    despatchAdviceReference: text,
    attachments: listOf(
      shape({
        id: text,
        description: text,
        filename: text,
        mimeCode: text,
        content: text,
        url: text,
      }),
    ),
    note: text,
    seller: nullable(isParty),
    buyer: nullable(isParty),
    payment: nullable(isPayment),
    paymentTerms: text,
    allowances: listOf(isAllowanceCharge),
    charges: listOf(isAllowanceCharge),
    prepaidAmount: amount,
    lines: listOf(isLine),
  },
  {
    taxCurrency: text,
    vatTotalInTaxCurrency: amount,
    france: nullable(isFrance),
    notes: nullable(listOf(isNote)),
    salesOrderReference: text,
    tenderReference: text,
    invoicedObject: text,
    invoicedObjectScheme: text,
    buyerAccountingReference: text,
    payee: nullable(isPayee),
    taxRepresentative: nullable(isTaxRepresentative),
  },
)

const isAdjustments = listOf(shape({ amount: text }))

const isStated: Guard<StatedAmounts> = shape({
  lineTotal: text,
  allowanceTotal: text,
  chargeTotal: text,
  netTotal: text,
  vatTotal: text,
  vatAccountingCurrency: text,
  vatTotalInAccountingCurrency: text,
  grossTotal: text,
  prepaidAmount: text,
  roundingAmount: text,
  amountDue: text,
  vatBreakdown: listOf(
    shape({
      category: text,
      rate: text,
      taxableAmount: text,
      vatAmount: text,
      exemptionReason: text,
      exemptionReasonCode: text,
    }),
  ),
  lines: listOf(
    shape({
      netAmount: text,
      priceDiscount: text,
      allowances: isAdjustments,
      charges: isAdjustments,
    }),
  ),
  allowances: isAdjustments,
  charges: isAdjustments,
})

const isSource: Guard<ParseSource> = shape({
  kind: (value: unknown): value is 'xml' | 'pdf' => value === 'xml' || value === 'pdf',
  attachment: text,
})

const isNotMapped = listOf(
  shape({
    path: isString,
    count: (value: unknown): value is number => Number.isInteger(value),
  }),
)

function isProfile(value: string): value is Profile {
  return value === 'xrechnung' || value === 'en16931' || value === 'france' || value === 'peppol'
}

/**
 * The profile a parse answer names: one this version knows, or null — which a
 * profile the service names later also is, since `profile` is what to pass to
 * generate and this version has nothing it could pass, and the rest of the
 * answer is as good as ever. Anything else than text or null is another shape:
 * undefined, which costs the answer.
 */
function parseProfile(value: unknown): Profile | null | undefined {
  if (value === null) {
    return null
  }
  if (typeof value !== 'string') {
    return undefined
  }
  return isProfile(value) ? value : null
}

function parseParseResult(value: unknown): ParseResult | null {
  if (!isRecord(value)) {
    return null
  }
  const { syntax, documentKind, source, specificationId, businessProcess } = value
  const { stated, notMapped } = value
  const invoice = tidyInvoice(value['invoice'])
  const profile = parseProfile(value['profile'])
  if (
    (syntax !== 'ubl' && syntax !== 'cii') ||
    (documentKind !== 'invoice' && documentKind !== 'creditNote') ||
    profile === undefined ||
    !text(specificationId) ||
    !text(businessProcess) ||
    !isSource(source) ||
    !isInvoiceData(invoice) ||
    !isStated(stated) ||
    !isNotMapped(notMapped)
  ) {
    return null
  }
  // The verdict goes through the same parsing validate() applies, explanations
  // and all; absent is as good as null for a deployment that predates it.
  const verdict = value['validation']
  const validation =
    verdict === null || verdict === undefined ? null : parseValidationResult(verdict)
  if (validation === null && verdict !== null && verdict !== undefined) {
    return null
  }
  return {
    syntax,
    documentKind,
    source,
    specificationId,
    businessProcess,
    profile,
    invoice,
    stated,
    notMapped,
    validation,
  }
}

// The customers' shapes, with the guards above.

const isCalls = (value: unknown): value is Readonly<Record<string, number>> =>
  isRecord(value) && Object.values(value).every(isFiniteNumber)

const isCustomerCounts: Guard<CustomerCounts> = shape({
  generated: isFiniteNumber,
  refused: isFiniteNumber,
  calls: isCalls,
})

const isCustomerMonth: Guard<CustomerMonth> = (value: unknown): value is CustomerMonth =>
  isCustomerCounts(value) &&
  shape({ customer: isString, monthlyInvoices: nullable(isFiniteNumber) })(value)

const isCustomerPage: Guard<CustomerPage> = shape({
  month: isString,
  customers: listOf(isCustomerMonth),
  withoutCustomer: nullable(isCustomerCounts),
  nextCursor: text,
})

const isCustomerAllowance: Guard<CustomerAllowance> = shape({
  customer: isString,
  monthlyInvoices: isFiniteNumber,
})

const isCustomerQuotaProblem = (
  value: unknown,
): value is { customer: string; used: number; limit: number; resetsAt?: unknown } =>
  isRecord(value) &&
  value['type'] === 'https://normapi.de/problems/customer-quota-exceeded' &&
  isString(value['customer']) &&
  isFiniteNumber(value['used']) &&
  isFiniteNumber(value['limit'])
