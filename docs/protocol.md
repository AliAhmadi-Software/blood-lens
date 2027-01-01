# Process and report contract

Use one child process per project and give each child its own report path outside the source tree. No listening port, API key, or network access is required. Treat the contents of the report as private source metadata.

## Request lifecycle

Run `blood-lens.exe ROOT OUT.tsv batch` for repeated full scans. Wait for the UTF-8 line `ready`. Write `scan\n`, then wait for one line beginning with `scan\t`. Read the report **after** that line. To stop the child, write `quit\n` or close stdin. Use one outstanding request at a time. The command stream is for a trusted local parent. Never forward arbitrary network input to it.

For incremental updates launch with `watch`. The first full scan runs immediately. After its status line, send `edit relative/path.py\n` for a single existing file or `scan\n` after additions, renames, deletions, module changes, or a missed event. The parent owns filesystem notifications. Each successful operation replaces the whole report. Do not mix the batch and watch protocols.

The tab-separated status fields are listed in order below. All four timestamps are cumulative nanoseconds from the start of this request.

```text
scan  files  bytes  skipped  reused  treeEdits  inventoryNs  localNs  graphNs  totalNs  workers  diskHits  touched
```

In a native directory scan without watch or cache, inventoryNs includes overlapping discovery, reads, parsing and layout construction. localNs then includes resolving the per-file evidence against that layout. Compare localNs across versions when assessing total work before global graph assembly. For watch, cache, archive and standard I/O, inventoryNs still measures inventory and layout before parallel file processing.

The legacy treeEdits field stays zero. An edit re-parses the changed file in full. The graph reuses unaffected evidence. totalNs stops after report writing and cache checkpointing, before process exit. For user-facing latency measure wall time outside the process. On an unexpected exit, discard any partial report and read stderr.

## Reading a report

Split UTF-8 lines on tabs and **preserve empty fields**. Ignore unknown tags. Records form an unordered multiset. Sort a copy for diffs. Line numbers start at one. File paths are relative to the project root and use forward slashes.

| Tag | Fields after the tag | Meaning |
| --- | --- | --- |
| F | path, bytes, error, calls | Source file, structural error flag and Python call count |
| X | path | File skipped because reading or decoding failed, or the size limit was exceeded |
| I | path, line, kind, specifier, target | Import evidence. An empty target can represent an external package |
| E | from, to | Unique internal dependency. The source imports the target |
| C | member, member, … | Strongly connected component. A self-loop can have a single member |
| D | path, line, kind, name | Python class (9) or function (10) |
| M | path, service, role | Python service and inferred role |
| R | path, line, service, method, route | Registered route candidate |
| N | path, line, host, method, route, target, targetLine | Outbound call candidate |
| W | path, line, reason | Dynamic or unsupported import (7) or oversized evidence (15) |

Import kinds are Go (1), Python import (2), Python from (3), JS static import or re-export (4), CommonJS require (5) and dynamic JS import (6). Go graph nodes represent packages such as `go:orders`. Python and JavaScript nodes represent files.

An unresolved N record ends in a single status field instead of the two target fields. Values are `dynamic`, `unmatched`, or `ambiguous`. HTTP and WEBSOCKET are distinct. A match is inferred statically from host, method and path. It does not show that a request occurred.

Use E records to build both incoming and outgoing adjacency lists. Keep I records for source links, C records for cycles and R/N records for the service view. Render fields as text and resolve paths relative to the selected root.

## Optional file timing

With `profile` the scanner writes `OUT.tsv.profile` after the normal status line. For a one-shot scan wait for successful process exit before reading it. Each line contains a project-relative path followed by seven tab-separated numbers.

```text
path  sourceNs  parseNs  resolveNs  reasonCode  openNs  readNs  closeNs
```

The last three columns are populated for direct, uncached Windows directory scans and are zero when unavailable. They time CreateFileW, ReadFile and CloseHandle separately. They are included in sourceNs, which also covers setup and decoding. Parallel workers overlap, so summing these intervals measures aggregate worker time and cannot be interpreted as elapsed scan latency. Use unprofiled runs for throughput comparisons.
