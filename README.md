# Assigned

Zero-based budget for phone and laptop. Every dollar gets a job. Data stays on the device.

## Open it

Open `index.html` in a browser, or from this folder run:

```
npm start
```

Then go to `http://localhost:8000`. Insights can answer questions about the month. With `XAI_API_KEY` set, those questions go to Grok. Without a key, Assigned answers from the local numbers on this device.

Plan is the starting screen. Enter expected income, give the rest a job, and get **Left to assign** to `$0.00`.

## Import a Cash App statement

1. In Cash App, download the monthly statement as PDF or CSV.
2. Open **Import**.
3. Choose the PDF or CSV. Lines stay on this phone or laptop.
4. Internal Cash App savings moves stay excluded. Recategorize a line if the guess is wrong; Assigned learns that payee.

`import.js` reads Cash App monthly PDFs and CSV exports on the device. Savings moves such as To Savings stay excluded. ATM pulls, instant transfers, card purchases, and Cash App loans still count.

To check the parser:

```
node test-import.mjs
```

## Move a backup between phone and laptop

There is no login and no cloud sync.

1. On the first device, open **Import** and tap **Export backup**.
2. Send the `assigned-backup-….json` file to the other device.
3. On the other device, open **Import**, choose that JSON under **Backup**, and confirm. Restore replaces the budget on that device.

Statement files and backup files use separate pickers so a JSON backup cannot be loaded as a statement by accident.
