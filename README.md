# ReceiptEdit Invoice PDF

A GitHub Action that turns JSON into an invoice, quote or receipt PDF with the free [ReceiptEdit API](https://receiptedit.com/developers) and saves the file in your workflow. Use it to bill a client on a schedule, attach a receipt to a release, or test your own invoice data.

The API is free: 300 documents a month per account. Making a file needs a free API key from [receiptedit.com/account/developer](https://receiptedit.com/account/developer). Checking a payload with `dry-run` needs no key.

## Usage

1. Create a free key at [receiptedit.com/account/developer](https://receiptedit.com/account/developer).
2. Save it as a repository secret named `RECEIPTEDIT_API_KEY` (Settings, Secrets and variables, Actions).
3. Add a step:

```yaml
- uses: receiptedit/invoice-pdf-action@v1
  id: invoice
  with:
    type: invoice
    api-key: ${{ secrets.RECEIPTEDIT_API_KEY }}
    output-path: out/INV-1001.pdf
    payload: |
      {
        "number": "INV-1001",
        "date": "2026-12-19",
        "seller": { "name": "Northwind Studio", "address": "120 Harbor Road\nPortland, OR 97201" },
        "buyer": { "name": "Contoso", "address": "48 Market Street\nSeattle, WA 98101" },
        "items": [
          { "description": "Logo design", "quantity": 3, "unit_price": 85 },
          { "description": "Brand guide", "quantity": 1, "unit_price": 240 }
        ],
        "tax_rate": 8.25,
        "tax_label": "Sales tax"
      }

- uses: actions/upload-artifact@v7
  with:
    name: invoice
    path: ${{ steps.invoice.outputs.file }}
```

### A receipt from a JSON file

```yaml
- uses: receiptedit/invoice-pdf-action@v1
  with:
    type: receipt
    payload-file: billing/receipt.json
    api-key: ${{ secrets.RECEIPTEDIT_API_KEY }}
```

### Check a payload without a key

`dry-run: "true"` checks the JSON and works out the totals. No file is made and nothing counts toward your limit.

```yaml
- uses: receiptedit/invoice-pdf-action@v1
  id: check
  with:
    payload-file: billing/invoice.json
    dry-run: "true"
- run: echo "Total ${{ steps.check.outputs.total }} ${{ steps.check.outputs.currency }}"
```

## Inputs

| Input | Required | Default | Description |
| --- | --- | --- | --- |
| `type` | no | `invoice` | `invoice` or `receipt`. Quotes, estimates, proforma invoices, credit notes, purchase orders and packing slips use `invoice` with `document_type` in the payload. |
| `payload` | one of the two | | Request body as a JSON string. |
| `payload-file` | one of the two | | Path to a JSON file with the request body, relative to the workspace. |
| `api-key` | yes, to make a file | | Free key (`re_live_...`). Pass it from a secret. Not needed with `dry-run`. |
| `output-path` | no | `receiptedit-<type>.<format>` | Where to save the file, relative to the workspace. |
| `dry-run` | no | `false` | `true` only checks the payload and returns the totals. |
| `idempotency-key` | no | | Any unique value. A retry with the same key and body returns the same document for 24 hours and does not count again. |
| `api-url` | no | `https://receiptedit.com` | Base URL of the API. |

## Outputs

| Output | Description |
| --- | --- |
| `file` | Path of the saved file. Empty in dry-run. |
| `document-id` | Document ID stamped into the file information. |
| `total` | Document total. |
| `currency` | Currency of the total, for example `USD`. |
| `remaining` | Documents left this month for your account. |
| `download-url` | 24 hour download link, when the payload sets `"output": "link"`. |

## Payload

The payload is the JSON body of `POST /api/v1/invoices` or `POST /api/v1/receipts`. The main fields:

- `seller` (required): your business, with `name` and optional `address`, `email`, `phone`, `tax_id`.
- `items` (required): lines with `description`, `quantity` and `unit_price`.
- `buyer`, `number`, `date`, `currency` (ISO code, default `USD`), `tax_rate` or `taxes`, `discount`, `shipping`, `notes`.
- `document_type`: for invoices `invoice`, `quote`, `estimate`, `proforma`, `credit_note`, `purchase_order` or `packing_slip`; for receipts `receipt`, `donation_receipt` or `rent_receipt`.
- `layout`: `classic` or `modern` for invoices, `thermal` or `simple` for receipts.
- `format`: `pdf` (default) or `png`. `language`: one of 11 label languages.

Invoices can also be EU e-invoices (Factur-X, ZUGFeRD, XRechnung, Peppol BIS). See the full list of fields in the [invoice API docs](https://receiptedit.com/developers/invoice-api), the [receipt API docs](https://receiptedit.com/developers/receipt-api) and the [OpenAPI file](https://receiptedit.com/api/v1/openapi.json).

Documents are for your own business. Business names that match a brand from the ReceiptEdit template catalog are refused with a 422 error.

## Errors

The step fails with the API's error code and message, for example `INVALID_INPUT items[0].unit_price must be a number.` or `INVALID_KEY`. When the API is busy (429 or 503) the action waits and tries again twice.

## Links

- Developer docs: https://receiptedit.com/developers
- OpenAPI: https://receiptedit.com/api/v1/openapi.json
- Privacy policy: https://receiptedit.com/privacy-policy
- Terms: https://receiptedit.com/terms-and-conditions#api
- Contact: hello@receiptedit.com

## License

MIT
