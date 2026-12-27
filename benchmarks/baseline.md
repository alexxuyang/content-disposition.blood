# Blood 与 npm content-disposition 性能对比

Apple M1 Max，macOS 27.3 arm64。Blood 0.0.25 Release 编译本库 0.2.0，Node.js 24.19.0 运行 npm content-disposition 3.1.0。对比通用兼容接口。

**中文文件名的四项测试中 Blood 都更快。** 常见英文短文件名的生成和解析则是 npm 更快。按两者耗时之比超过 1.05 才计为明显差异，36 项中 Blood 领先 22 项，npm 领先 10 项，另有 4 项接近。这个分界仅用于阅读，未进行统计显著性检验。

## 方法

- 采用[上游基准](https://github.com/jshttp/content-disposition/blob/v3.1.0/src/index.bench.ts)的 32 组输入，另加 `2026年度财务报告.pdf` 及对应响应头的 4 组输入。每轮在计时循环外核对返回内容。解析结果包含类型及全部参数。
- 两端分别用单调时钟测量批量调用。每组从 128 次起按倍数预热和校准，直至一批约 12 ms 或达到上限。保留每次调用的最新结果。编译、启动、准备输入、校验和打印不计入耗时。
- 串行运行 Blood 正序、Node 正序、Node 逆序、Blood 逆序。每轮每项采集 7 批，共 14 批。表中为各批每次调用耗时的中位数，单位 ns。倍数为 npm 耗时除以 Blood 耗时，大于 1 表示 Blood 更快。
- 属于热循环微基准，包含循环、返回值处理和运行时开销。输入固定，未测内存、网络、磁盘、启动时间或真实 HTTP 请求吞吐量。两端的字符串表示及内存管理不同。非法 UTF-8 样本会进入 npm 的异常处理分支，两轮波动较大，应单独看待。
- [原始样本](m1-max.json)中的每对数字分别是批次调用次数和该批总纳秒数。未对不同场景加权算总分。

## 中文文件名

| 场景 | Blood ns | npm ns | Blood 相对吞吐量 |
|---|---:|---:|---:|
| create.cn | 589.1 | 865.6 | 1.469× |
| parse.cn | 508.3 | 609.6 | 1.199× |
| encode.cn | 74.2 | 310.3 | 4.182× |
| decode.cn | 135.2 | 315.8 | 2.337× |

## 上游场景

| 场景 | Blood ns | npm ns | Blood 相对吞吐量 |
|---|---:|---:|---:|
| create.empty | 28.7 | 25.7 | 0.895× |
| create.ascii | 247.4 | 138.0 | 0.558× |
| parse.long | 404.9 | 223.3 | 0.552× |
| parse.type | 37.6 | 33.4 | 0.887× |
| parse.upper | 250.3 | 156.2 | 0.624× |
| parse.token | 249.3 | 141.0 | 0.565× |
| parse.quoted | 252.9 | 136.3 | 0.539× |
| parse.escaped | 263.7 | 205.3 | 0.778× |
| parse.extended | 349.2 | 378.6 | 1.084× |
| parse.multipart | 348.8 | 241.0 | 0.691× |
| decode.tail | 197.4 | 97.6 | 0.495× |
| decode.dense | 651.8 | 1237.8 | 1.899× |
| decode.plain | 61.6 | 62.9 | 1.021× |
| decode.badLatin | 49.5 | 76.8 | 1.553× |
| decode.utf8 | 69.4 | 193.3 | 2.785× |
| decode.badUtf8 | 79.2 | 4171.8 | 52.703× |
| decode.latin | 86.0 | 160.9 | 1.871× |
| encode.utf8 | 66.8 | 160.2 | 2.397× |
| format.token | 95.6 | 103.0 | 1.077× |
| multipart.token | 100.8 | 117.1 | 1.163× |
| format.quoted | 114.0 | 123.2 | 1.080× |
| multipart.quoted | 105.3 | 110.5 | 1.049× |
| format.escaped | 143.6 | 184.1 | 1.282× |
| multipart.escaped | 114.8 | 183.5 | 1.598× |
| format.latin1 | 105.6 | 124.3 | 1.177× |
| multipart.latin1 | 105.1 | 115.3 | 1.097× |
| format.extended | 158.6 | 247.2 | 1.558× |
| multipart.extended | 105.1 | 148.5 | 1.413× |
| format.longToken | 344.0 | 512.7 | 1.491× |
| multipart.longToken | 118.4 | 115.7 | 0.977× |
| format.longQuoted | 501.3 | 539.7 | 1.077× |
| multipart.longQuoted | 119.6 | 119.1 | 0.996× |

## 复测

将 Blood 0.0.25 和 Node.js 24 放入 PATH，在库根目录运行。脚本校验 npm 入口文件摘要，在临时目录构建独立调用程序。

```sh
work=$(mktemp -d)
curl -fsSL https://registry.npmjs.org/content-disposition/-/content-disposition-3.1.0.tgz -o "$work/npm.tgz"
tar -xzf "$work/npm.tgz" -C "$work"
node tools/bench.mjs "$work/package" > "$work/results.json"
```

入口为 [bench.mjs](../tools/bench.mjs)，Blood 计时循环见 [bench.blood.in](../tools/bench.blood.in)。
