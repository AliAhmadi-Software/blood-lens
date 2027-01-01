# Blood Lens

**Map a codebase from the command line.** Blood Lens scans Python, Go and JavaScript source and writes a dependency graph with file paths and line numbers. For Python services it can also connect HTTP and WebSocket client calls to likely route handlers.

The scanner runs locally on Windows x64. It needs no server, agent, API key, language runtime for the scanned project, or Tree-sitter installation. It never imports or runs your application.

```mermaid
flowchart LR
  A[Source directory] --> C[Blood parsers]
  B[Raw ustar archive] --> C
  C --> D[Import resolution]
  C --> E[Python API evidence]
  D --> F[Edges and cycles]
  E --> G[Routes and clients]
  F --> H[TSV report]
  G --> H
  H --> I[Your UI or CI job]
```

### Where is the Blood code?

The scanner lives in [src/](src). Start with [driver.blood](src/driver.blood), then [Python](src/python.blood), [Go and JavaScript](src/modules.blood), and [graph resolution](src/graph.blood). The [C adapter](native/winio.c) calls Windows file APIs. JavaScript runs the development tools and tests, and PowerShell drives the build.

GitHub's language bar omits extensions missing from [Linguist's language registry](https://github.com/github-linguist/linguist/blob/main/lib/linguist/languages.yml), including `.blood` at the time of writing. The bar therefore excludes the engine. See [how Linguist counts languages](https://github.com/github-linguist/linguist/blob/main/docs/overrides.md#detectable).

## Try it

Use a [local build](#build) or a package containing `bin/blood-lens.exe`. Run these commands from the project root.

```powershell
.\bin\blood-lens.exe .\examples\demo .\demo.tsv
Get-Content .\demo.tsv | Where-Object { $_ -match '^[EC]\t' }
```

The demo has **11 source files, 10 internal edges and one cycle**. Each `E` points from the importer to its dependency. A `C` lists the members of a cycle. Here are four rows from the demo.

```text
E   go:.              go:orders
E   pricing/main.py   pricing/rules.py
E   web/api.js        web/view.js
C   web/api.js        web/view.js
```

Use a dedicated report path outside the scanned directory. Each successful scan overwrites the report. The file is UTF-8 and tab-separated. Keep empty fields when reading it.

## What it finds

| Source | Evidence |
| --- | --- |
| Python · `.py` | Local and relative imports, classes, functions, call counts, inferred service roles, selected FastAPI and Flask routes, HTTP and WebSocket client candidates |
| Go · `.go` and `go.mod` | Single and grouped imports, aliases, local package dependencies and package cycles |
| JavaScript · `.js`, `.mjs`, `.cjs`, `.jsx` | ES imports, re-exports, literal dynamic imports, CommonJS references and warnings for unresolved expressions |

The language readers are specialized Blood parsers for architecture analysis. They do not build a complete syntax tree. Route matches are static inferences. The report cannot establish runtime latency, prove that a request happened or validate every language construct. [Read the scope and limitations](docs/architecture.md#boundaries).

## Run a scan

```powershell
# Full directory scan with no application cache
.\bin\blood-lens.exe D:\code\shop .\shop.tsv

# A resident worker for repeated full scans
.\bin\blood-lens.exe D:\code\shop .\shop.tsv batch

# Incremental updates, with optional persistence between processes
.\bin\blood-lens.exe D:\code\shop .\shop.tsv watch cache

# Directly read an existing uncompressed POSIX ustar archive
.\bin\blood-lens.exe .\shop.tar .\shop.tsv ustar
```

| Option | Behavior |
| --- | --- |
| `batch` | Wait for `ready`, then send `scan` for a fresh graph or `quit` to exit. Incompatible with `watch` and `cache`. |
| `watch` | Scan immediately. Send `edit relative/file.py` after a change or `scan` after a rename, addition, deletion or module change. The caller supplies filesystem events. |
| `cache` | Verify persisted file results by content and layout. Disabled by default. |
| `ustar` | Read the archive directly. Can be combined with `batch`. |
| `py` | Limit the inventory to Python. |
| `profile` | Write per-file read, recognition and resolution timings to `OUT.tsv.profile` after the status line. |
| `std-io` | Use Blood standard filesystem operations for directory scans and report writes. |

For an editor or dashboard, start one worker per project. Read the report after its `scan` completion line. A changed file is parsed again in full, while the graph retains unaffected evidence. See the [process and report contract](docs/protocol.md) for field definitions and request ordering.

## Performance

**Does a complete scan finish in 100 ms?** On the measured Windows system the resident worker met the p95 target in the workspace. The installed library exceeded it. File opening was the largest measured difference.

Both existing CPython 3.13.2 directories contained the same Python inputs. Every invocation rediscovered the tree, read the files and wrote all 103,400 report rows. No archive, application cache or saved inventory was used. Windows filesystem caching was left intact. The scanner decoded 34,227,690 bytes across 1,736 files and skipped three non-UTF-8 fixtures in both directories.

| Directory | Mode | Median (ms) | 95% CI for median | p95 (ms) | Under 100 ms |
| --- | --- | ---: | ---: | ---: | ---: |
| Installed library | Resident | 136.75 | 134.40–139.42 | 147.62 | 0/32 |
| Workspace library | Resident | 60.95 | 59.73–62.08 | 71.38 | 32/32 |
| Installed library | Fresh | 169.42 | 168.56–172.95 | 187.06 | 0/32 |
| Workspace library | Fresh | 98.67 | 97.79–100.13 | 106.53 | 20/32 |

These are verification results for the retained build on one i7-10870H host with 24 workers. A randomized crossover study tested a priority queue, which slowed workspace scans. The retained FIFO build showed no conclusive speed change versus the baseline. The [study report](benchmarks/directory-study/README.md) includes both comparisons, paired intervals, per-operation profiles and raw samples.

[Measurement protocol](benchmarks/directory-study/protocol.md) · [Reproduction commands](benchmarks/directory-study/README.md#audit-and-reproduction) · [Parser checks](benchmarks/README.md#accuracy-checks)

## Build

The tested toolchain is [Blood 0.0.30](https://github.com/anomalyco/blood) with its matching standard library store, LLVM-MinGW 20261215 x86_64 UCRT (Clang 23) and PowerShell 7.3 or newer. Put `blood`, `clang-23.exe`, `llvm-rc.exe` and `llvm-cvtres.exe` on PATH. Make sure the parent directory is writable for the default build workspace.

```powershell
pwsh -NoProfile -File ./build.ps1
node --test tests/lens.test.cjs tests/study.test.cjs
```

The build type-checks the Blood package, emits LLVM IR, compiles the units and links a small [Win32 I/O adapter](native/winio.c). The parsers, resolver, cycle detection, cache and service matching live in [src](src). Node.js 24 and Windows `tar.exe` are used for testing. No npm dependencies are required.

## Explore the project

- [Architecture and source map](docs/architecture.md)
- [TSV format and UI integration](docs/protocol.md)
- [Example repository](examples/demo)
- [Benchmark guide](benchmarks/README.md)
