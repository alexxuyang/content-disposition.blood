# content-disposition.blood

[![CI](https://github.com/alexxuyang/content-disposition.blood/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/alexxuyang/content-disposition.blood/actions/workflows/ci.yml)

English · [简体中文](README.zh-CN.md) · [v0.2.0](https://github.com/alexxuyang/content-disposition.blood/releases/tag/v0.2.0) · [MIT](LICENSE)

Generate and parse HTTP `Content-Disposition` values in pure [Blood](https://github.com/anomalyco/blood). Send a Unicode download name with a readable fallback, read a server's suggested filename, or format a multipart field. No runtime dependencies, FFI or host capabilities.

Cross-platform CI and weekly benchmarks use Blood 0.0.28. Select `compare_025` when running Benchmark manually to compare with 0.0.25 on the same Linux x64 runner.

## Quick start

From an existing Blood project, add the tagged release. The package and namespace are both `disposition`.

```sh
blood pkg add github:alexxuyang/content-disposition.blood@v0.2.0 --name disposition
```

Save this test in your source directory and run `blood test`. Use the returned value without the header name.

```blood
namespace app

test "download" {
    let header = disposition.attachment_with_fallback("报告.pdf", "report.pdf")?
    let parsed = disposition.parse(header)?
    assert parsed.kind == "attachment"
    assert (parsed.filename ?? "") == "报告.pdf"
}
```

The complete response header is

```http
Content-Disposition: attachment; filename="report.pdf"; filename*=UTF-8''%E6%8A%A5%E5%91%8A.pdf
```

## Which API should I use?

**For download filenames**, the strict helpers return `std.Malformed` on invalid input. They reject empty names, `.` and `..`, path separators, ASCII controls and duplicate parameter names. They implement a UTF-8 profile of [RFC 6266](https://www.rfc-editor.org/rfc/rfc6266) and [RFC 8187](https://www.rfc-editor.org/rfc/rfc8187).

| Call | Behavior |
| --- | --- |
| `attachment(name)` | Suggest a download. The ASCII fallback substitutes underscores for non-ASCII characters and percent signs. |
| `attachment_with_fallback(name, fallback)` | Supply printable ASCII without percent signs for older clients. |
| `inline_file(name)` | Suggest inline display with a name for Save As. |
| `parse(value)` | Return lowercase `kind` and optional `filename`. A valid `filename*` takes precedence. Other parameters are discarded. |

**For arbitrary parameters or multipart fields**, use the API modeled on [npm content-disposition 3.1.0](https://github.com/jshttp/content-disposition/tree/v3.1.0). This handles one header value at a time. It does not split multipart bodies.

| npm | Blood | Behavior |
| --- | --- | --- |
| create | `create(filename, options)` | Defaults to attachment. `.None` omits the filename. `.Some("")` sends an empty name. |
| parse | `parse_header(value, options)` | Recover incomplete input and return a `Header` with lowercase type and parameter names. |
| format | `format(header, options)` | Serialize the ordered parameter map. |
| encodeExtended | `encode_extended(value)` | Percent-encode UTF-8 with its charset prefix. |
| decodeExtended | `decode_extended(value)` | Decode UTF-8, UTF8 or ISO-8859-1. Invalid values return `.None`. |

```blood
namespace app

test "generic API" {
    let opts = disposition.CreateOptions { fallback: .Custom("report.pdf") }
    let value = disposition.create(.Some("报告.pdf"), opts)?
    let h = disposition.parse_header(value)
    assert h.parameters.get("filename")? == "报告.pdf"
    let form = disposition.Header { kind: "form-data" }
    form.parameters.insert("name", "upload")
    form.parameters.insert("filename", "报告.pdf")
    let wire = disposition.format(form, disposition.Options { multipart: true })?
    assert wire == "form-data; name=\"upload\"; filename=\"报告.pdf\""
}
```

- `CreateOptions.kind` selects the type. `fallback` supports `.Auto`, `.Disabled` or `.Custom("report.pdf")`. Auto uses a question mark per non-ASCII UTF-16 code unit.
- `Options { extended: false }` preserves starred keys and disables automatic extended encoding. `Options { multipart: true }` uses browser form escaping for quotes and line breaks.
- Generic parsing keeps the first occurrence of a duplicate key. Decoded extended parameters override plain values. Invalid extended values keep their original keys. Blood keeps numeric keys in insertion order and does not represent unpaired UTF-16 surrogates.

Treat parsed names as suggestions. Generic parsing can retain paths and decode line breaks. Check platform-specific filenames, extensions and collisions before saving. Never interpolate untrusted values directly into response headers.

## Performance vs npm

Blood had a lower median time in **36 of 36 cases in both runs**. The table shows selected per-call medians across 28 batches per implementation. A ratio above 1 means Blood completed more operations per second.

| Case | Blood (ns) | npm (ns) | npm time / Blood time |
|---|---:|---:|---:|
| `create.ascii` | 43.3 | 136.9 | 3.16× |
| `parse.token` | 118.5 | 140.4 | 1.18× |
| `parse.quoted` | 119.1 | 135.7 | 1.14× |
| `format.longQuoted` | 478.2 | 539.1 | 1.13× |
| `create.cn` | 250.1 | 867.4 | 3.47× |
| `parse.cn` | 388.1 | 614.1 | 1.58× |
| `encode.cn` | 74.1 | 309.1 | 4.17× |
| `decode.cn` | 90.5 | 316.6 | 3.50× |

Apple M1 Max, macOS 27.3 arm64, Blood 0.0.25 Release, Node.js 24.19.0 and npm content-disposition 3.1.0. We used the [32 upstream inputs](https://github.com/jshttp/content-disposition/blob/v3.1.0/src/index.bench.ts) and four cases with `2026年度财务报告.pdf` (cn). The benchmark compares the generic API on fixed inputs after warm-up. It excludes startup, compilation and I/O. These results do not predict end-to-end HTTP throughput or performance on other machines.

[All 36 results](benchmarks/README.md) · [Run 1](benchmarks/optimized-1.json) · [Run 2](benchmarks/optimized-2.json)

## Tests and reproduction

From a clone, run the native tests with Blood 0.0.28. No Node installation is needed for these commands.

```sh
blood check
blood lint
blood test
blood test --release
```

For the optional comparison, put Node.js 22+ and Blood on PATH. The replay tool verifies file digests, runs 244 upstream tests using a Node assertion adapter and checks 4,860 calls plus seven encoding cases against Blood. Error checks compare rejection only. The last command writes a fresh benchmark run.

```sh
work=$(mktemp -d)
curl -fsSL https://registry.npmjs.org/content-disposition/-/content-disposition-3.1.0.tgz -o "$work/npm.tgz"
curl -fsSL https://codeload.github.com/jshttp/content-disposition/tar.gz/refs/tags/v3.1.0 -o "$work/src.tgz"
tar -xzf "$work/npm.tgz" -C "$work"
tar -xzf "$work/src.tgz" -C "$work"
node tools/replay.mjs "$work/package" "$work/content-disposition-3.1.0"
node tools/replay.mjs "$work/package" "$work/content-disposition-3.1.0" --release
node tools/bench.mjs "$work/package" > "$work/results.json"
```

## License

[MIT](LICENSE). See the [upstream MIT notice](tools/LICENSE.jshttp) for jshttp/content-disposition.
