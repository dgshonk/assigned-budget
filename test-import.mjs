import { createRequire } from "module";
import { existsSync, readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const require = createRequire(import.meta.url);
const { parseCashAppPdf, parseCashAppCsv, isInternalCashAppMove } = require("./import.js");

const root = dirname(fileURLToPath(import.meta.url));
const samplePdfCandidates = [
  "C:/Users/Docker/AppData/Local/Temp/cashapp-sample/cash-app.pdf",
  join(root, "fixtures", "cash-app-sample.pdf")
];

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

function printRows(label, rows) {
  console.log(label + " row count: " + rows.length);
  for (const row of rows.slice(0, 8)) {
    console.log(
      [row.date, row.payee, row.memo, row.amount, "fee " + row.fee, row.internal ? "internal" : "spend", row.savings ? "savings" : "cash"].join(" | ")
    );
  }
}

const exportCsv = readFileSync(join(root, "fixtures", "cash-app-export.csv"), "utf8");
const exportRows = parseCashAppCsv(exportCsv, "cash-app-export.csv");
printRows("Cash App export CSV", exportRows);
assert(exportRows.length === 9, "Expected 9 kept export rows, got " + exportRows.length);
assert(exportRows[0].date === "2026-03-20", "CSV date should drop the time zone suffix");
assert(exportRows[0].amount === -12.4, "CSV should use Net Amount and keep the minus sign");
assert(exportRows[0].payee === "Jane Doe", "Payee should come from Name of sender/receiver");
assert(exportRows.find((r) => r.payee === "Skip Me") == null, "FAILED/CANCELED rows should be skipped");
assert(exportRows.find((r) => /declined/i.test(r.memo)) == null, "DECLINED rows should be skipped");
const toSavings = exportRows.find((r) => r.memo === "To Savings" || r.payee === "To Savings");
assert(toSavings && toSavings.internal, "To Savings should be marked internal");
const atm = exportRows.find((r) => r.type === "ATM");
assert(atm && !atm.internal, "ATM should not be internal");
assert(atm.amount === -42.5, "ATM should use Net Amount including the fee");
assert(atm.fee === 2.5, "ATM fee should be stored separately");
assert(atm.feeIncluded, "CSV Net Amount already includes the fee");
const instant = exportRows.find((r) => /instant transfer/i.test(r.memo + " " + r.payee));
assert(instant && !instant.internal, "Instant transfer to a debit card should not be internal");
const loanDraw = exportRows.find((r) => /drawdown/i.test(r.memo));
assert(loanDraw && !loanDraw.internal && loanDraw.amount > 0, "Loan drawdown should stay a money-in row");
const loanPay = exportRows.find((r) => /repayment/i.test(r.memo));
assert(loanPay && !loanPay.internal && loanPay.amount < 0, "Loan repayment should stay a money-out row");

const simpleCsv = readFileSync(join(root, "fixtures", "simple.csv"), "utf8");
const simpleRows = parseCashAppCsv(simpleCsv, "simple.csv");
printRows("Simple CSV", simpleRows);
assert(simpleRows.length === 3, "Simple Date/Amount/Payee CSV should still parse");
assert(simpleRows[0].payee === "Coffee Shop" && simpleRows[0].amount === -12.4, "Simple CSV payee/amount");
assert(simpleRows[1].amount === 250, "Simple CSV money in");
assert(simpleRows[2].date === "2026-03-22", "Simple CSV slash dates");

assert(isInternalCashAppMove({ payee: "To Savings", memo: "Transfer" }), "To Savings is internal");
assert(isInternalCashAppMove({ payee: "From Savings", memo: "Transfer" }), "From Savings is internal");
assert(!isInternalCashAppMove({ payee: "To Visa Debit 0429 x0429", memo: "Instant transfer" }), "Instant transfer is not internal");
assert(!isInternalCashAppMove({ payee: "Cash App", memo: "Loan drawdown (#HWVW2XZDH)" }), "Loan drawdown is not internal");
assert(!isInternalCashAppMove({ payee: "Temu.com", memo: "Cash App Card" }), "Card purchases are not internal");

const pdfPath = samplePdfCandidates.find((p) => existsSync(p));
if (!pdfPath) {
  console.log("Sample PDF not found; skipped PDF checks.");
} else {
  const pdfRows = await parseCashAppPdf(readFileSync(pdfPath), "cash-app.pdf");
  printRows("Sample PDF " + pdfPath, pdfRows);
  console.log("Sample PDF total rows: " + pdfRows.length);
  assert(pdfRows.length >= 100, "Sample PDF should produce the real transaction rows, got " + pdfRows.length);
  assert(pdfRows.every((r) => r.date.startsWith("2025-04-")), "Statement year should come from the April 2025 header");
  const moneyIn = pdfRows.find((r) => r.payee.includes("Bancorp") && r.amount === 400);
  assert(moneyIn, "PDF should include + money-in rows such as +400.00 from Bancorp");
  const payment = pdfRows.find((r) => r.payee.includes("Amber Gartside") && r.amount === -375);
  assert(payment, "PDF should include money-out Cash App payments");
  const savingsRows = pdfRows.filter((r) => /to savings/i.test(r.payee + " " + r.memo));
  assert(savingsRows.length >= 1, "PDF should include To Savings transfers");
  assert(savingsRows.every((r) => r.internal && r.amount < 0), "To Savings rows should be internal money-out");
  const instantPdf = pdfRows.find((r) => /instant transfer/i.test(r.memo) || /visa debit/i.test(r.payee));
  assert(instantPdf && !instantPdf.internal, "Instant transfer to debit should not be internal");
  assert(instantPdf.fee === 0.35, "Instant transfer fee should be read from the fee column");
  const loanPdf = pdfRows.find((r) => /loan drawdown/i.test(r.memo));
  assert(loanPdf && loanPdf.amount === 250 && !loanPdf.internal, "Loan drawdown should be money in and not internal");
  const savingsNamed = await parseCashAppPdf(readFileSync(pdfPath), "cash-app-savings.pdf");
  assert(savingsNamed.every((r) => r.savings), "Filename containing savings should mark the statement");
  console.log("Sample PDF checks passed.");
}

console.log("All import tests passed.");
