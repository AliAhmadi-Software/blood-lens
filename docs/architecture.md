# How Blood Lens reads a repository

## From files to a graph

A file record owns its path, the current source, extracted facts and resolved output. Facts are short-lived. The CLI writes UTF-8 TSV so a consumer can build its own graph without linking against the scanner.

1. [Inventory](../src/io.blood) takes file sizes from directory entries. For ordinary full scans the [Blood work queue](../src/pipeline.blood) mixes directory visits with source reads and parsing. A shared queue prioritizes pending directories, then files of at least 32 KiB, then smaller files. Workers release the queue lock before any I/O or parsing. The final directory producer signals completion and workers drain all remaining jobs before joining. The scanner then resolves evidence against the complete layout. Cache and watch retain the level-by-level walk so they can validate prior results before parsing. An optional [ustar reader](../src/archive.blood) reads the entire input once per request and records byte offsets in memory. It never extracts files.
2. [Layout](../src/graph.blood) indexes path names and the nearest Go module.
3. [Python](../src/python.blood) follows strings, comments, scopes and imports. It handles declarations, decorators, selected patterns and nested f-string expressions. [Go and JavaScript](../src/modules.blood) share a tokenizer for module references. None of these readers executes source code or constructs a complete syntax tree.
4. [Resolution](../src/links.blood) links import evidence to local files or packages. [Service analysis](../src/protocol.blood) connects known app and router declarations to route candidates. It matches literal outbound targets by normalized host, method and path. Variable hostnames and service discovery can prevent matches.
5. [Graph maintenance](../src/delta.blood) builds forward and reverse edges and finds strongly connected components. Each report includes the full graph, even after an incremental update.

## What survives a scan

| Mode | Retained state |
| --- | --- |
| Default | The report only. The process exits. |
| `batch` | Runtime and worker pool. No file contents, graph or parsed records are reused by the next request. |
| `watch` | Previous source bytes, per-file reports and the graph in the live process. |
| `cache` | Resolved per-file results under `OUT.tsv.blood.cache/`. May be used with `watch`. |

For a known file edit, the parent sends `edit relative/path.py`. Blood Lens compares source content, recomputes file facts as needed, and updates edges for that file or Go package. It repairs cycles in the affected region. Service routing is recomputed if the API evidence changes. The parent must request a full scan for a path addition, deletion, rename or module layout change. Keep requests serialized. A directory can change while a scan runs, so request another scan if the parent observed a concurrent edit.

The optional [cache](../src/cache.blood) hashes a format version, layout, path and source content. A full cached scan still reads the files. A checksum catches corrupt results, which are recomputed. Store the cache and reports in a trusted directory. They may contain private project metadata such as endpoint names and module paths.

## Boundaries

- Source files must be UTF-8 and at most 4 MiB each. Unreadable, undecodable and larger files produce `X`. Unsupported extensions and excluded directories are outside the inventory.
- Python recognition is lexical. The error flag covers structural problems the recognizer detects. A zero flag cannot prove syntax validity. Oversized evidence may emit a warning, and an unsupported structure can stop recognition of later declarations.
- Relative module resolution does not run package managers, evaluate Python import hooks, apply bundler aliases, or resolve Go replacements. JS template interpolation, shadowed `require` names, JSX text, regex ambiguity, escaped specifiers and unusual syntax can cause false positives or omissions.
- Dynamic route registration, custom HTTP wrappers and nested framework behavior may need manual review. A cycle is a reason to inspect coupling. It does not establish a performance problem or a bug.
- The archive mode expects trusted uncompressed POSIX ustar with regular files and directory entries. Avoid links, PAX, GNU long names, absolute paths and duplicate files. The archive and decoded sources must fit in memory. Archive mode does not support edit events or persistent caching.

### Default exclusions

```text
.git .hg .venv venv __pycache__ node_modules vendor dist build .next
.cache coverage .tox target site-packages dist-packages
```
