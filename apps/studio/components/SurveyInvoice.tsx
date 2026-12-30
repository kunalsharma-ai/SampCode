'use client';
/**
 * The Invoice tab of a survey (Kunal, 2026-12-30, ADR 0070): once fieldwork is over (Closed), the team bills the
 * client for the survey. The form starts from the survey: its counted completes, the project's client and each
 * vendor's completes. Saving the first invoice moves the survey on to Invoicing. Totals are worked out with the
 * same code as the API (`invoiceTotals` in @zapx/survey-schema), so the preview matches the PDF and Excel copies.
 */
import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Download, FileSpreadsheet, Plus, ReceiptText, Send, Trash2 } from 'lucide-react';
import {
  PAYMENT_TERMS,
  PAYMENT_TERMS_LABEL,
  dueDateFor,
  invoiceTotals,
  money,
  type InvoiceLine,
  type InvoiceTotals,
  type PaymentTerms,
  type VendorPayout,
} from '@zapx/survey-schema';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { can } from '@/lib/permissions';
import { ErrorNote } from '@/components/Shell';
import { InfoTip } from '@/components/neon/InfoTip';

type InvoiceStatus = 'DRAFT' | 'SENT' | 'PAID' | 'CANCELLED';
interface Invoice {
  number: string;
  status: InvoiceStatus;
  clientCompanyId: string | null;
  billTo: string | null;
  poNumber: string | null;
  currency: string;
  billing: 'PER_COMPLETE' | 'FIXED';
  completes: number;
  ratePerComplete: number;
  fixedFee: number;
  extraLines: InvoiceLine[];
  discountPercent: number;
  taxLabel: string | null;
  taxPercent: number;
  issueDate: string | null;
  paymentTerms: PaymentTerms;
  dueDate: string | null;
  notes: string | null;
  vendorPayouts: VendorPayout[];
  sentAt: string | null;
  paidAt: string | null;
  totals: InvoiceTotals;
}
interface InvoiceAnswer {
  saved: boolean;
  invoiceable: boolean;
  surveyStatus: string;
  facts: {
    completes: number;
    directCompletes: number;
    vendors: Array<{ vendorId: string; name: string; completes: number }>;
    project: { name: string; client: string | null; clientId: string | null };
  };
  invoice: Invoice;
}
interface Company {
  id: string;
  name: string;
  contactName?: string | null;
  address?: string | null;
  country?: string | null;
  email?: string | null;
}

const STATUS_LABEL: Record<InvoiceStatus, string> = { DRAFT: 'Draft', SENT: 'Sent', PAID: 'Paid', CANCELLED: 'Cancelled' };
const STATUS_TONE: Record<InvoiceStatus, string> = { DRAFT: 'draft', SENT: 'paused', PAID: 'live', CANCELLED: 'closed' };
const CURRENCIES = ['USD', 'EUR', 'GBP', 'INR', 'AUD', 'CAD', 'SGD', 'AED', 'JPY', 'CHF'];

/** A number input that keeps what is typed and reports a number (empty = 0). */
function NumberField({
  label,
  value,
  onChange,
  step = '0.01',
  min = 0,
  disabled,
  suffix,
  testId,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  step?: string;
  min?: number;
  disabled?: boolean;
  suffix?: string;
  testId?: string;
}) {
  return (
    <label className="field">
      {label}
      <span className="sc-inv-num">
        <input
          type="number"
          inputMode="decimal"
          step={step}
          min={min}
          value={Number.isFinite(value) ? value : 0}
          disabled={disabled}
          data-testid={testId}
          onChange={(e) => onChange(e.target.value === '' ? 0 : Number(e.target.value))}
        />
        {suffix ? <span className="muted small">{suffix}</span> : null}
      </span>
    </label>
  );
}

export function SurveyInvoice({
  surveyId,
  readOnly,
  onSurveyChanged,
}: {
  surveyId: string;
  projectId: string;
  readOnly: boolean;
  /** The survey's status may have changed (the first save moves Closed to Invoicing). */
  onSurveyChanged: () => void;
}) {
  const me = useMe();
  const canEdit = !readOnly && can(me, 'survey.edit');
  const [answer, setAnswer] = useState<InvoiceAnswer | null>(null);
  const [inv, setInv] = useState<Invoice | null>(null);
  const [dirty, setDirty] = useState(false);
  const [clients, setClients] = useState<Company[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const take = (a: InvoiceAnswer) => {
    setAnswer(a);
    setInv(a.invoice);
    setDirty(false);
  };
  useEffect(() => {
    void api<InvoiceAnswer>(`/surveys/${surveyId}/invoice`).then(take, setError);
    void api<Company[]>(`/companies?kind=CLIENT`).then(setClients, () => setClients([]));
  }, [surveyId]);

  const totals = useMemo(() => (inv ? invoiceTotals(inv) : null), [inv]);
  if (!answer || !inv || !totals) {
    return (
      <section className="panel">
        <ErrorNote error={error} />
        {!error ? <p className="muted">Loading the invoice…</p> : null}
      </section>
    );
  }

  const locked = answer.saved && (answer.invoice.status === 'PAID' || answer.invoice.status === 'CANCELLED');
  const editable = canEdit && !locked;
  const set = (patch: Partial<Invoice>) => {
    setInv({ ...inv, ...patch });
    setDirty(true);
    setNotice(null);
  };
  const m = (n: number) => money(n, inv.currency || 'USD');
  const computedDue = dueDateFor(
    inv.paymentTerms,
    inv.issueDate ? new Date(`${inv.issueDate}T00:00:00Z`) : null,
    inv.dueDate ? new Date(`${inv.dueDate}T00:00:00Z`) : null,
  );
  const dueShown = computedDue ? computedDue.toISOString().slice(0, 10) : '';

  const save = async (status?: InvoiceStatus) => {
    setBusy(true);
    setError(null);
    try {
      const { totals: _t, sentAt: _s, paidAt: _p, ...body } = inv;
      const before = answer.surveyStatus;
      const a = await api<InvoiceAnswer>(`/surveys/${surveyId}/invoice`, {
        method: 'PUT',
        body: { ...body, status: status ?? inv.status },
      });
      take(a);
      setNotice(
        status && status !== answer.invoice.status
          ? `Invoice ${a.invoice.number} is now ${STATUS_LABEL[status].toLowerCase()}.`
          : before === 'CLOSED' && a.surveyStatus === 'INVOICING'
            ? `Invoice ${a.invoice.number} saved. The survey moved to Invoicing.`
            : `Invoice ${a.invoice.number} saved.`,
      );
      if (a.surveyStatus !== before) onSurveyChanged();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  const chooseClient = (id: string) => {
    const c = clients.find((x) => x.id === id);
    set({
      clientCompanyId: id || null,
      billTo: c ? [c.name, c.contactName, c.address, c.country, c.email].filter(Boolean).join('\n') : inv.billTo,
    });
  };
  const setLine = (i: number, patch: Partial<InvoiceLine>) =>
    set({ extraLines: inv.extraLines.map((l, j) => (j === i ? { ...l, ...patch } : l)) });
  const setPayout = (i: number, patch: Partial<VendorPayout>) =>
    set({ vendorPayouts: inv.vendorPayouts.map((v, j) => (j === i ? { ...v, ...patch } : v)) });
  const missingVendors = answer.facts.vendors.filter((v) => !inv.vendorPayouts.some((p) => p.vendorId === v.vendorId));

  return (
    <div className="stack sc-invoice" data-testid="survey-invoice">
      <section className="panel stack">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>
            <ReceiptText size={18} aria-hidden="true" /> Invoice {inv.number}
            <InfoTip k="tab.invoice" />
          </h2>
          <span className="row">
            <span className={`badge ${STATUS_TONE[answer.invoice.status]}`} data-testid="invoice-status">
              {answer.saved ? STATUS_LABEL[answer.invoice.status] : 'Not saved yet'}
            </span>
            {answer.saved ? (
              <>
                <a className="btn small" href={`/api/surveys/${surveyId}/invoice.pdf`} data-testid="invoice-pdf">
                  <Download size={14} aria-hidden="true" /> PDF
                </a>
                <a className="btn small" href={`/api/surveys/${surveyId}/invoice.xlsx`} data-testid="invoice-xlsx">
                  <FileSpreadsheet size={14} aria-hidden="true" /> Excel
                </a>
              </>
            ) : null}
          </span>
        </div>
        {!answer.saved && answer.surveyStatus === 'CLOSED' ? (
          <p className="muted small" style={{ margin: 0 }}>
            Filled in from the survey: {answer.facts.completes.toLocaleString()} counted completes (tests left out), the project&apos;s
            client and each vendor&apos;s completes. Saving the invoice moves the survey from Closed to <strong>Invoicing</strong>.
          </p>
        ) : null}
        {locked ? (
          <p className="muted small" style={{ margin: 0 }}>
            This invoice is {STATUS_LABEL[answer.invoice.status].toLowerCase()}, so its amounts are kept as billed. Set it back to Sent to
            change it.
          </p>
        ) : null}
        {notice ? <p className="ok-text">{notice}</p> : null}
        <ErrorNote error={error} />
        {canEdit ? (
          <div className="row">
            {!locked ? (
              <button
                className="primary"
                disabled={busy || (answer.saved && !dirty)}
                onClick={() => void save()}
                data-testid="invoice-save"
              >
                {answer.saved ? 'Save changes' : 'Save invoice'}
              </button>
            ) : null}
            {answer.saved && answer.invoice.status === 'DRAFT' ? (
              <button disabled={busy} onClick={() => void save('SENT')} data-testid="invoice-mark-sent">
                <Send size={14} aria-hidden="true" /> Mark as sent
              </button>
            ) : null}
            {answer.saved && (answer.invoice.status === 'DRAFT' || answer.invoice.status === 'SENT') ? (
              <button disabled={busy} onClick={() => void save('PAID')} data-testid="invoice-mark-paid">
                <CheckCircle2 size={14} aria-hidden="true" /> Mark as paid
              </button>
            ) : null}
            {answer.saved && locked ? (
              <button disabled={busy} onClick={() => void save('SENT')}>
                Back to sent
              </button>
            ) : null}
            {answer.saved && answer.invoice.status !== 'CANCELLED' && answer.invoice.status !== 'PAID' ? (
              <button className="danger" disabled={busy} onClick={() => void save('CANCELLED')}>
                Cancel invoice
              </button>
            ) : null}
            {dirty ? <span className="muted small">Unsaved changes</span> : null}
          </div>
        ) : null}
      </section>

      <div className="sc-inv-grid">
        <section className="panel stack">
          <h3 style={{ margin: 0 }}>Invoice details</h3>
          <fieldset className="sc-inv-fields" disabled={!editable || busy}>
            <label className="field">
              Invoice number
              <input value={inv.number} maxLength={40} onChange={(e) => set({ number: e.target.value })} data-testid="invoice-number" />
            </label>
            <label className="field">
              PO number
              <input
                value={inv.poNumber ?? ''}
                maxLength={80}
                placeholder="Client's purchase order (optional)"
                onChange={(e) => set({ poNumber: e.target.value || null })}
              />
            </label>
            <label className="field">
              Issue date
              <input type="date" value={inv.issueDate ?? ''} onChange={(e) => set({ issueDate: e.target.value || null })} />
            </label>
            <label className="field">
              Payment terms
              <select value={inv.paymentTerms} onChange={(e) => set({ paymentTerms: e.target.value as PaymentTerms })}>
                {PAYMENT_TERMS.map((t) => (
                  <option key={t} value={t}>
                    {PAYMENT_TERMS_LABEL[t]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Due date
              <input
                type="date"
                value={inv.paymentTerms === 'CUSTOM' ? (inv.dueDate ?? '') : dueShown}
                readOnly={inv.paymentTerms !== 'CUSTOM'}
                title={inv.paymentTerms === 'CUSTOM' ? '' : 'Worked out from the issue date and payment terms'}
                onChange={(e) => set({ dueDate: e.target.value || null })}
              />
            </label>
            <label className="field">
              Currency
              <input
                list="sc-inv-currencies"
                value={inv.currency}
                maxLength={3}
                onChange={(e) => set({ currency: e.target.value.toUpperCase() })}
                data-testid="invoice-currency"
              />
              <datalist id="sc-inv-currencies">
                {CURRENCIES.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </label>
          </fieldset>
        </section>

        <section className="panel stack">
          <h3 style={{ margin: 0 }}>Bill to</h3>
          <fieldset className="stack" disabled={!editable || busy} style={{ border: 0, padding: 0, margin: 0 }}>
            <label className="field">
              Client
              <select value={inv.clientCompanyId ?? ''} onChange={(e) => chooseClient(e.target.value)} data-testid="invoice-client">
                <option value="">Not from Companies (type below)</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Name and address on the invoice
              <textarea rows={5} maxLength={600} value={inv.billTo ?? ''} onChange={(e) => set({ billTo: e.target.value || null })} />
            </label>
          </fieldset>
        </section>
      </div>

      <section className="panel stack">
        <h3 style={{ margin: 0 }}>Billing</h3>
        <fieldset className="stack" disabled={!editable || busy} style={{ border: 0, padding: 0, margin: 0 }}>
          <div className="row" role="radiogroup" aria-label="How the survey is billed">
            <label className="check">
              <input
                type="radio"
                name="inv-billing"
                checked={inv.billing === 'PER_COMPLETE'}
                onChange={() => set({ billing: 'PER_COMPLETE' })}
              />
              Per complete
            </label>
            <label className="check">
              <input type="radio" name="inv-billing" checked={inv.billing === 'FIXED'} onChange={() => set({ billing: 'FIXED' })} />
              Fixed project fee
            </label>
          </div>
          <div className="sc-inv-fields">
            {inv.billing === 'PER_COMPLETE' ? (
              <>
                <label className="field">
                  Completes billed
                  <span className="sc-inv-num">
                    <input
                      type="number"
                      min={0}
                      step="1"
                      value={inv.completes}
                      data-testid="invoice-completes"
                      onChange={(e) => set({ completes: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
                    />
                    {inv.completes !== answer.facts.completes ? (
                      <button type="button" className="small" onClick={() => set({ completes: answer.facts.completes })}>
                        Use {answer.facts.completes.toLocaleString()} counted
                      </button>
                    ) : (
                      <span className="muted small">counted in the survey</span>
                    )}
                  </span>
                </label>
                <NumberField
                  label="Rate per complete (CPI)"
                  value={inv.ratePerComplete}
                  onChange={(n) => set({ ratePerComplete: n })}
                  suffix={inv.currency}
                  testId="invoice-rate"
                />
              </>
            ) : (
              <NumberField
                label="Fixed fee"
                value={inv.fixedFee}
                onChange={(n) => set({ fixedFee: n })}
                suffix={inv.currency}
                testId="invoice-fee"
              />
            )}
            <NumberField label="Discount" value={inv.discountPercent} onChange={(n) => set({ discountPercent: n })} suffix="%" />
            <label className="field">
              Tax name
              <input
                value={inv.taxLabel ?? ''}
                maxLength={40}
                placeholder="VAT, GST, Tax…"
                onChange={(e) => set({ taxLabel: e.target.value || null })}
              />
            </label>
            <NumberField label="Tax rate" value={inv.taxPercent} onChange={(n) => set({ taxPercent: n })} suffix="%" testId="invoice-tax" />
          </div>

          <h4 style={{ margin: '8px 0 0' }}>Extra lines</h4>
          <p className="muted small" style={{ margin: 0 }}>
            Set-up, translation, incentives, rush fees… A negative unit price gives a credit.
          </p>
          {inv.extraLines.length ? (
            <table className="data sc-inv-table">
              <thead>
                <tr>
                  <th>Description</th>
                  <th className="num">Quantity</th>
                  <th className="num">Unit price</th>
                  <th className="num">Amount</th>
                  <th aria-label="Remove" />
                </tr>
              </thead>
              <tbody>
                {inv.extraLines.map((l, i) => (
                  <tr key={i}>
                    <td>
                      <input
                        aria-label="Description"
                        value={l.description}
                        maxLength={200}
                        onChange={(e) => setLine(i, { description: e.target.value })}
                      />
                    </td>
                    <td className="num">
                      <input
                        aria-label="Quantity"
                        type="number"
                        min={0}
                        value={l.quantity}
                        onChange={(e) => setLine(i, { quantity: Number(e.target.value) || 0 })}
                      />
                    </td>
                    <td className="num">
                      <input
                        aria-label="Unit price"
                        type="number"
                        step="0.01"
                        value={l.unitPrice}
                        onChange={(e) => setLine(i, { unitPrice: Number(e.target.value) || 0 })}
                      />
                    </td>
                    <td className="num">{m(totals.lines[i + 1]?.amount ?? 0)}</td>
                    <td>
                      <button
                        type="button"
                        className="icon"
                        aria-label="Remove line"
                        onClick={() => set({ extraLines: inv.extraLines.filter((_, j) => j !== i) })}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          <div>
            <button
              type="button"
              className="small"
              disabled={inv.extraLines.length >= 30}
              onClick={() => set({ extraLines: [...inv.extraLines, { description: '', quantity: 1, unitPrice: 0 }] })}
            >
              <Plus size={14} aria-hidden="true" /> Add line
            </button>
          </div>
        </fieldset>

        <dl className="sc-inv-summary" data-testid="invoice-totals">
          <div>
            <dt>Subtotal</dt>
            <dd>{m(totals.subtotal)}</dd>
          </div>
          {totals.discount ? (
            <div>
              <dt>Discount ({inv.discountPercent}%)</dt>
              <dd>- {m(totals.discount)}</dd>
            </div>
          ) : null}
          {inv.taxPercent ? (
            <div>
              <dt>
                {inv.taxLabel || 'Tax'} ({inv.taxPercent}%)
              </dt>
              <dd>{m(totals.tax)}</dd>
            </div>
          ) : null}
          <div className="sc-inv-total">
            <dt>Total due</dt>
            <dd data-testid="invoice-total">{m(totals.total)}</dd>
          </div>
        </dl>
      </section>

      <section className="panel stack">
        <h3 style={{ margin: 0 }}>
          Vendor payouts <span className="muted small">(team only, not on the client PDF)</span>
        </h3>
        <fieldset className="stack" disabled={!editable || busy} style={{ border: 0, padding: 0, margin: 0 }}>
          {inv.vendorPayouts.length ? (
            <table className="data sc-inv-table" data-testid="invoice-payouts">
              <thead>
                <tr>
                  <th>Vendor</th>
                  <th className="num">Completes</th>
                  <th className="num">Cost per complete</th>
                  <th className="num">Owed</th>
                  <th>Paid</th>
                  <th aria-label="Remove" />
                </tr>
              </thead>
              <tbody>
                {inv.vendorPayouts.map((v, i) => (
                  <tr key={`${v.vendorId ?? 'x'}-${i}`}>
                    <td>
                      <input aria-label="Vendor" value={v.name} maxLength={120} onChange={(e) => setPayout(i, { name: e.target.value })} />
                    </td>
                    <td className="num">
                      <input
                        aria-label="Completes"
                        type="number"
                        min={0}
                        step="1"
                        value={v.completes}
                        onChange={(e) => setPayout(i, { completes: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
                      />
                    </td>
                    <td className="num">
                      <input
                        aria-label="Cost per complete"
                        type="number"
                        min={0}
                        step="0.01"
                        value={v.cpi}
                        onChange={(e) => setPayout(i, { cpi: Number(e.target.value) || 0 })}
                      />
                    </td>
                    <td className="num">{m(v.completes * v.cpi)}</td>
                    <td>
                      <input
                        type="checkbox"
                        aria-label="Paid"
                        checked={v.paid}
                        onChange={(e) => setPayout(i, { paid: e.target.checked })}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="icon"
                        aria-label="Remove vendor"
                        onClick={() => set({ vendorPayouts: inv.vendorPayouts.filter((_, j) => j !== i) })}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="muted small" style={{ margin: 0 }}>
              No vendor payouts. Vendors with completes in this survey are added here automatically.
            </p>
          )}
          <div className="row">
            {missingVendors.map((v) => (
              <button
                key={v.vendorId}
                type="button"
                className="small"
                onClick={() =>
                  set({
                    vendorPayouts: [
                      ...inv.vendorPayouts,
                      { vendorId: v.vendorId, name: v.name, completes: v.completes, cpi: 0, paid: false },
                    ],
                  })
                }
              >
                <Plus size={14} aria-hidden="true" /> {v.name}
              </button>
            ))}
            <button
              type="button"
              className="small"
              onClick={() =>
                set({
                  vendorPayouts: [...inv.vendorPayouts, { vendorId: null, name: 'Other supplier', completes: 0, cpi: 0, paid: false }],
                })
              }
            >
              <Plus size={14} aria-hidden="true" /> Other supplier
            </button>
          </div>
        </fieldset>
        <dl className="sc-inv-summary">
          <div>
            <dt>Billed before tax</dt>
            <dd>{m(totals.taxable)}</dd>
          </div>
          <div>
            <dt>Vendor cost</dt>
            <dd>{m(totals.vendorCost)}</dd>
          </div>
          {totals.vendorUnpaid ? (
            <div>
              <dt>Still to pay vendors</dt>
              <dd>{m(totals.vendorUnpaid)}</dd>
            </div>
          ) : null}
          <div className="sc-inv-total">
            <dt>Margin</dt>
            <dd data-testid="invoice-margin">
              {m(totals.margin)}
              {totals.marginPercent !== null ? ` (${totals.marginPercent}%)` : ''}
            </dd>
          </div>
        </dl>
      </section>

      <section className="panel stack">
        <h3 style={{ margin: 0 }}>Notes on the invoice</h3>
        <textarea
          rows={3}
          maxLength={2000}
          disabled={!editable || busy}
          placeholder="Bank details, thank-you note, reference…"
          value={inv.notes ?? ''}
          onChange={(e) => set({ notes: e.target.value || null })}
        />
      </section>
    </div>
  );
}
