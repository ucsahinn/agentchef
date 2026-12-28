# Recon Recipes

Tools are examples; use what is already installed. Flags differ by version:
check `--help` first ("verify before use"). Nothing here installs software.

## Setup

```bash
mkdir -p scratch/re/sample && cp -r "<artifact>" scratch/re/sample/
find scratch/re/sample -type f -exec sha256sum {} +   # record hashes before and after analysis
```

PowerShell:

```powershell
New-Item -ItemType Directory -Force scratch/re/sample | Out-Null
Copy-Item -Recurse -LiteralPath "<artifact>" scratch/re/sample/
Get-ChildItem -Recurse -File scratch/re/sample | Get-FileHash -Algorithm SHA256
```

Use a read-only mount or file permissions where the OS allows it.

## Strings and layout

```bash
rg -a -o "https?://[^\s\"']{4,}" scratch/re/sample | sort -u
rg -a -n -i "error|failed|license|token|password" scratch/re/sample | head -50
```

Report matches as file:offset and category, not full secret values.

## Native binaries

- File type and headers: `file`, then a header dump tool for PE or ELF.
- Imports hint behavior (network, crypto, process, registry).
- For a decompiler pass, run the headless analyzer against a copy of the
  binary with analysis skipped and the project opened read-only, export the
  function list, then inspect named functions. Do not auto-run scripts shipped
  with the sample.

## Electron apps

- List the app archive contents without extracting over the original
  (`npx @electron/asar list <file>` extracts nothing; confirm the tool's
  current syntax first).
- Read the main process entry, preload scripts, and the list of IPC channel
  names (`ipcMain.handle`, `ipcRenderer.invoke`). Map channel to handler.
- Note remote content loaded into windows, `nodeIntegration`, and
  `contextIsolation` settings: these decide the attack surface.

## SQLite and data files

Open read-only (`sqlite3 -readonly`), list tables with `.schema`, sample rows
with `LIMIT`, and redact personal data in the report.

## Minified web bundles

Search for route tables, API base URLs, and feature flags. Source maps, when
present, are evidence; mark anything reconstructed as `inferred`.

## Report template

```
Artifact: name, size, sha256
Goal and authorization: ...
Findings:
- [observed] <claim> (<path>:<offset>)
- [inferred] <claim> (from: ...)
- [unknown] <question> (would be settled by: ...)
Not done: dynamic execution, network capture, ...
```
