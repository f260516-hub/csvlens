# CSV Lens

**Drop in any CSV file and understand it in seconds.** CSV Lens detects each column's type, summarises it, draws its distribution, finds correlations, fits regression lines, groups and totals, and lets you filter rows with simple expressions. Everything is computed in your browser, with no libraries and no uploads.

**Open it:** https://f260516-hub.github.io/csvlens/ ("Use sample shop sales" loads a year of synthetic orders)

## What it does

- **Robust reading:** RFC 4180 parsing (quoted fields, escaped quotes, line breaks inside fields, CRLF, byte-order mark), automatic delimiter detection (comma, semicolon, tab, pipe), ragged rows, duplicate or empty headers
- **Type inference:** numbers (including `1,234.5`, European `1.234,5`, currency like `Rs. 1,500` or `$99`, percentages and accounting negatives like `(250)`), dates (ISO, and day/month vs month/day disambiguation), yes/no, categories and free text; common missing markers (`NA`, `null`, `-`, ...)
- **Column cards:** count, missing, min, max, mean, median, standard deviation and sum, with a histogram (Freedman-Diaconis bins) or top-values chart
- **Correlation heatmap** (Pearson) for numeric columns; click any square to plot the pair
- **Scatter plot** with least-squares regression line, r and R²
- **Group and total:** sum, average, count, min or max of any numeric column by any category, or a time series by day, month or year for date columns
- **Filters:** `city = Lahore and amount > 1000`, `(qty >= 3 or discount_pct > 0) and category contains elec`, `order_date >= 2024-06-01`
- Handles 100,000 rows comfortably

## Tests

`npm test` runs 13 tests: CSV edge cases, ragged rows and header clean-up, delimiter sniffing, number parsing across formats, date parsing and disambiguation, type inference, summary statistics with quartiles matching Excel's `QUARTILE.INC`, histograms that count every value once, top values, Pearson and Spearman correlation (Spearman catches a monotonic curve Pearson misses), regression, group-by, time-series bucketing, the filter language (and/or, parentheses, contains, date comparisons, error messages), and parsing plus typing **100,000 rows within the time budget**.

## Run locally

```bash
python3 -m http.server 8000   # open http://localhost:8000
npm test
```

## Built with AI

This project was built openly with AI.

- **Aoun** chose the project, set the goals (an analysis tool useful for real spreadsheets, private by design, tested on messy data) and directs the work.
- **Claude** (Anthropic's AI assistant) wrote the parser, the statistics, the charts, the tests and this README.
- Tests run on every push with GitHub Actions.

## License

MIT
