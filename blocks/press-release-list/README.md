# press-release-list

Custom **custom** block. 

## Authoring (Document Authoring)

Model: `standalone`

Single block table of two-column key/value configuration rows. Do not author list items; they are fetched from the query index. Every row is optional.

| Key | Default | Meaning |
| --- | --- | --- |
| Heading | `Latest` | Label above the list (leave value empty to hide) |
| Source | `/media-centre/press-releases/query-index.json` | Query index to read (columns `path`, `title`, `date`, `tags`) |
| Limit | `10` | Items shown initially |
| Load more | `10` | Items added per "Load more +" click |
| Filters | none | Comma-separated recommended tag pills; omit to hide the pill row |

`date` may be unix seconds, an Excel serial date or a string such as `27 July 2026`; it is shown as `DD Month YYYY`. `tags` may be a JSON-array string or comma-separated. Items are sorted newest first; the listing page and rows without a title are skipped. A missing or empty index shows "No press releases found".

## Supported variations

No variations.

## Universal Editor fields

N/A (Document Authoring project)
