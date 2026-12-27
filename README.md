# assigned-budget
Phone and laptop zero-based budget

## Cash App import

`import.js` reads Cash App monthly PDF statements and CSV exports on the device. It does not load a PDF library from a CDN.

```html
<script src="import.js"></script>
<script>
  async function onPdf(file) {
    const rows = await AssignedImport.parseCashAppPdf(await file.arrayBuffer(), file.name);
    // rows: { date, payee, memo, amount, fee, type, source, account, savings, internal }
  }
  function onCsv(text, filename) {
    return AssignedImport.parseCashAppCsv(text, filename);
  }
</script>
```

- PDF dates are `MMM D`; the year comes from the statement header such as `April 2025 Account Statement`.
- PDF money-in amounts are prefixed with `+`. Fees stay in `fee`. Signed `amount` is positive for money in and negative for money out.
- CSV export uses `Net Amount` when present, skips `FAILED` / `CANCELED` / `DECLINED`, and takes payee from `Name of sender/receiver`, then `Notes`, then `Transaction Type`. A simple `Date,Amount,Payee` CSV still works.
- `internal` is true for moves between spending and savings (`To Savings`, `From Savings`, and similar). ATM, instant transfer to a debit card, card purchases, and loan drawdown/repayment are not internal.
- A filename or statement that indicates savings sets `savings` and `account` to Cash App Savings.

Run `node test-import.mjs` to parse the CSV fixtures and the sample PDF when it is present.
