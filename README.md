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

The Windows scanner overlaps directory discovery with file reads and parsing. Every scan below reopens the source files and writes a complete report. No archive, application cache or retained graph was used. The Windows file cache was left intact.

### Same executable, two locations

Median milliseconds across nine alternating runs per mode on an Intel Core i7-10870H with 24 workers. Both directories produced the same 103,400 records from 34.23 MB of decoded source.

| CPython 3.13.2 Lib | Fresh process | Resident batch | Batch under 100 ms |
| --- | ---: | ---: | ---: |
| [Python installation](benchmarks/windows-io/paths24.json) | 182.6 | 139.8 | 0/9 |
| [Workspace folder](benchmarks/windows-io/paths24.json) | 102.3 | 61.1 | 9/9 |

The 100 ms target depends on the input location and process lifetime. The second directory was a verified copy prepared once before timing. The scanner never copies a directory as part of a scan. Three non-UTF-8 fixtures were skipped in each location, as in the previous build.

### Same location, two versions

The separate paired-build study used 24 workers for the large library and 32 for the other inputs. These batch medians isolate the software change more closely. Small changes may reflect run-to-run variation.

| Directory | Files seen | Previous (ms) | Current (ms) |
| --- | ---: | ---: | ---: |
| [Installed Lib](benchmarks/windows-io/lib24.json) | 1,739 | 144.4 | 139.5 |
| [Workspace Lib](benchmarks/windows-io/libWorkspace24.json) | 1,739 | 71.6 | 69.4 |
| [Six synthetic services](benchmarks/windows-io/py.json) | 1,200 | 37.5 | 38.3 |
| [Memechi backend](benchmarks/windows-io/memechi.json) | 118 | 8.2 | 7.7 |
| [Mixed-language demo](benchmarks/windows-io/demo.json) | 11 | 1.7 | 2.2 |

[Windows I/O study and reproduction commands](benchmarks/windows-io/README.md) · [Original parser validation](benchmarks/README.md#accuracy-checks)

## Build

The tested toolchain is [Blood 0.0.30](https://github.com/anomalyco/blood) with its matching standard library store, LLVM-MinGW 20261215 x86_64 UCRT (Clang 23) and PowerShell 7.3 or newer. Put `blood`, `clang-23.exe`, `llvm-rc.exe` and `llvm-cvtres.exe` on PATH. Make sure the parent directory is writable for the default build workspace.

```powershell
pwsh -NoProfile -File ./build.ps1
node --test tests/lens.test.cjs
```

The build type-checks the Blood package, emits LLVM IR, compiles the units and links a small [Win32 I/O adapter](native/winio.c). The parsers, resolver, cycle detection, cache and service matching live in [src](src). Node.js 24 and Windows `tar.exe` are used for testing. No npm dependencies are required.

## Explore the project

- [Architecture and source map](docs/architecture.md)
- [TSV format and UI integration](docs/protocol.md)
- [Example repository](examples/demo)
- [Benchmark guide](benchmarks/README.md)
