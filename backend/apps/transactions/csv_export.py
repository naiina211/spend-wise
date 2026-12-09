import csv
from datetime import date

from django.http import StreamingHttpResponse

HEADER = ["Date", "Type", "Category", "Description", "Amount", "Payment method", "Notes"]
_DANGEROUS_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def safe_cell(value) -> str:
    """Neutralise spreadsheet formula injection: Excel/Sheets execute cells starting with = + - @."""
    text = "" if value is None else str(value)
    return "'" + text if text.startswith(_DANGEROUS_PREFIXES) else text


class _Echo:
    def write(self, value):
        return value


def stream_transactions_csv(queryset) -> StreamingHttpResponse:
    writer = csv.writer(_Echo())

    def rows():
        yield writer.writerow(HEADER)
        for tx in queryset.select_related("category").iterator(chunk_size=500):
            yield writer.writerow([
                tx.date.isoformat(), tx.type, safe_cell(tx.category.name), safe_cell(tx.description),
                f"{tx.amount:.2f}", tx.payment_method, safe_cell(tx.notes),
            ])

    response = StreamingHttpResponse(rows(), content_type="text/csv; charset=utf-8")
    response["Content-Disposition"] = f'attachment; filename="spendwise-transactions-{date.today().isoformat()}.csv"'
    return response
