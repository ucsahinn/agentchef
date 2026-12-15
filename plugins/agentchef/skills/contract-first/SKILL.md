---
name: contract-first
description: Contract-first API and schema workflow where an OpenAPI or JSON Schema file is the single source and code follows it. Use when adding or changing an API, event, or shared data shape that more than one consumer depends on.
disable-model-invocation: true
---

# Contract First

Invoke as `$contract-first` or `$agentchef:contract-first`.

## Rule

Change the contract first, review it, then change producers and consumers.
Never change the app and "update the spec later": the spec drifts and the
consumers break silently.

## Steps

1. Locate the single source (OpenAPI file, JSON Schema, protobuf). If several
   exist, name the winner and mark the others generated.
2. Write the contract change: names, types, required versus optional, error
   shapes, and examples.
3. Classify compatibility: adding an optional field is compatible; removing,
   renaming, narrowing a type, or making a field required is breaking.
4. Breaking change: version it, or use expand-contract across releases.
5. Generate or hand-update types and clients from the contract; do not edit
   generated files.
6. Add contract tests: validate sample requests and responses against the
   schema in CI.
7. Update the changelog and consumer docs in the same change.

Checklist and examples: [contract-checklist.md](references/contract-checklist.md).
