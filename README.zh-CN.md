# content-disposition.blood

[![CI](https://github.com/alexxuyang/content-disposition.blood/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/alexxuyang/content-disposition.blood/actions/workflows/ci.yml)

[English](README.md) · 简体中文 · [v0.2.0](https://github.com/alexxuyang/content-disposition.blood/releases/tag/v0.2.0) · [MIT](LICENSE)

用纯 [Blood](https://github.com/anomalyco/blood) 生成和解析 HTTP `Content-Disposition` 字段值。可为多语言下载文件名提供英文备用名，读取服务器建议的文件名，也可处理 multipart 表单字段。零运行时依赖，无需 FFI 或系统权限。

跨平台 CI 和每周性能测试使用 Blood 0.0.28。手动运行 Benchmark 时，勾选 `compare_025` 可在同一台 Linux x64 机器上对照 0.0.25。

## 快速上手

在现有 Blood 项目目录中安装指定版本。包名和命名空间均为 `disposition`。

```sh
blood pkg add github:alexxuyang/content-disposition.blood@v0.2.0 --name disposition
```

把下面的测试保存到项目源码目录，运行 `blood test`。传给解析器的值不包含字段名前缀。

```blood
namespace app

test "download" {
    let header = disposition.attachment_with_fallback("报告.pdf", "report.pdf")?
    let parsed = disposition.parse(header)?
    assert parsed.kind == "attachment"
    assert (parsed.filename ?? "") == "报告.pdf"
}
```

完整的响应头如下

```http
Content-Disposition: attachment; filename="report.pdf"; filename*=UTF-8''%E6%8A%A5%E5%91%8A.pdf
```

## 如何选择接口

**下载和预览文件**时，推荐严格接口。非法输入返回 `std.Malformed`。接口拒绝空文件名、`.`、`..`、路径分隔符、ASCII 控制字符和重复参数名，支持 [RFC 6266](https://www.rfc-editor.org/rfc/rfc6266) 与 [RFC 8187](https://www.rfc-editor.org/rfc/rfc8187) 中的 UTF-8 文件名用法。

| 调用 | 行为 |
| --- | --- |
| `attachment(name)` | 建议下载。备用名中的非 ASCII 字符与百分号替换为下划线。 |
| `attachment_with_fallback(name, fallback)` | 为旧客户端指定不含百分号的可打印 ASCII 备用名。 |
| `inline_file(name)` | 建议内联展示，同时提供另存为时的文件名。 |
| `parse(value)` | 返回小写的 `kind` 和可选的 `filename`。优先使用有效的 `filename*`，忽略其他参数。 |

**任意参数或 multipart 表单字段**可使用对照 [npm content-disposition 3.1.0](https://github.com/jshttp/content-disposition/tree/v3.1.0) 设计的通用接口。每次只处理一个字段值，不负责拆分整个请求体。

| npm | Blood | 行为 |
| --- | --- | --- |
| create | `create(filename, options)` | 默认建议下载。`.None` 省略文件名，`.Some("")` 发送空文件名。 |
| parse | `parse_header(value, options)` | 容忍不完整输入，返回 `Header`，类型和参数名转小写。 |
| format | `format(header, options)` | 按插入顺序输出参数。 |
| encodeExtended | `encode_extended(value)` | 生成包含字符集前缀的 UTF-8 百分号编码。 |
| decodeExtended | `decode_extended(value)` | 解码 UTF-8、UTF8 或 ISO-8859-1。非法值返回 `.None`。 |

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

- `CreateOptions.kind` 选择类型。`fallback` 支持 `.Auto`、`.Disabled` 和 `.Custom("report.pdf")`。自动模式按 UTF-16 码元将非 ASCII 字符替换成问号。
- `Options { extended: false }` 保留星号键名并关闭自动扩展编码。`Options { multipart: true }` 按浏览器表单规则转义引号和换行符。
- 通用解析保留同名输入的首个值。成功解码的扩展参数覆盖普通参数，无法解码时保留原键名。Blood 的数字键按插入顺序排列，不表示未配对的 UTF-16 代理码元。

解析出的文件名仅供参考。通用解析可能保留路径或解出换行符。保存前请检查系统保留名、扩展名和重名冲突，避免把外部输入直接拼入响应头。

## 与 npm 的性能对比

**两次完整复测中，Blood 在全部 36 项的耗时中位数均低于 npm。** 下表选取代表性场景，每端合并 28 批取单次调用耗时的中位数。倍数大于 1 表示 Blood 吞吐量更高。

| 场景 | Blood（ns） | npm（ns） | npm 耗时 / Blood 耗时 |
|---|---:|---:|---:|
| `create.ascii` | 43.3 | 136.9 | 3.16× |
| `parse.token` | 118.5 | 140.4 | 1.18× |
| `parse.quoted` | 119.1 | 135.7 | 1.14× |
| `format.longQuoted` | 478.2 | 539.1 | 1.13× |
| `create.cn` | 250.1 | 867.4 | 3.47× |
| `parse.cn` | 388.1 | 614.1 | 1.58× |
| `encode.cn` | 74.1 | 309.1 | 4.17× |
| `decode.cn` | 90.5 | 316.6 | 3.50× |

测试环境为 Apple M1 Max、macOS 27.3 arm64、Blood 0.0.25 Release、Node.js 24.19.0 和 npm content-disposition 3.1.0。输入包括[上游 32 个场景](https://github.com/jshttp/content-disposition/blob/v3.1.0/src/index.bench.ts)，以及以 `2026年度财务报告.pdf` 为例的 4 个中文场景（cn）。测试通用接口在固定输入、预热后的表现，不计启动、编译和 I/O。结果不代表真实 HTTP 吞吐量或其他机器上的性能。

[完整 36 项结果](benchmarks/README.md) · [第一轮数据](benchmarks/optimized-1.json) · [第二轮数据](benchmarks/optimized-2.json)

## 测试与复现

克隆仓库后，在根目录使用 Blood 0.0.28 运行原生测试。这些命令无需 Node.js。

```sh
blood check
blood lint
blood test
blood test --release
```

如需对照 npm，请将 Node.js 22+ 和 Blood 加入 PATH。对照工具验证文件摘要后，通过 Node 断言适配器运行上游 244 个测试，逐项核对 4,860 次调用和 7 个额外编码样例。错误用例只比较是否拒绝输入。最后一条命令生成新一轮性能数据。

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

## 许可证

采用 [MIT](LICENSE) 许可证。另请参阅 [jshttp/content-disposition 的 MIT 声明](tools/LICENSE.jshttp)。
