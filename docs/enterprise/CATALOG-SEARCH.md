# Catalog search and facets

**QA-13 · Owner: Codex · Backend verified**

`GET /api/products` continues to return `success`, `count`, and `data`. The response also returns `total` before pagination and `facets` from the same PostgreSQL snapshot.

| Query | Meaning |
| --- | --- |
| `search` | Case-insensitive terms matched across frame and active variant attributes. All terms must match. |
| `category` | Exact category ID or slug. |
| `collection`, `shape`, `material`, `gender`, `brand` | Case-insensitive exact facet values. Collection uses its ID. |
| `minPrice`, `maxPrice` | Inclusive bounds for the base frame price in KSh. Variant and lens adjustments remain part of checkout pricing. |
| `inStock` | `true` returns frames with available units. `false` returns out-of-stock frames. Omit for both. |
| `sort` | `relevance` (default, exact SKU first), `price-asc`, `price-desc`, or `name`. A SKU tie-breaker keeps pages stable. |
| `limit`, `offset` | Optional page size (1–100) and offset. Omitting `limit` preserves the established unpaginated behavior. |

Example: `/api/products?search=round&material=acetate&inStock=true&sort=price-asc&limit=12`.

Facet arrays contain `value`, `label`, and `count` for each category, collection, shape, material, gender, and brand. `facets.price` contains `min` and `max`. `facets.availability` contains `inStock` and `outOfStock` frame counts. A facet applies search and the other active filters while omitting its own filter, so shoppers can see alternatives. Facets remain available on empty pagination results.

The PostgreSQL integration suite asserts multi-term search, exact case-insensitive filters, reservation-aware stock, facet behavior on empty pages and invalid price ranges.
