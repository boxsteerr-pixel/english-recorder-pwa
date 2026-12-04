# 合成大文件性能（桌面 Edge）

`tests/large-ui.cjs` 使用真实 IndexedDB 及页面生成，单个合成音频的 100、300、500 MiB 分别约 3.45、9.70、19.70 秒；800 MiB 包含实际下载约 40.84 秒。进度分别发生 207、607、1007、1607 次变化。800 MiB ZIP 已通过 Python 独立流式解压，音频大小和 SHA-256 与合成原文及清单一致，结果见 `evidence/large-ui-800-verification.json`；生成的 800 MiB 临时 ZIP 验证后已移除。100、300、500 MiB 未下载解压；大文件音频 SHA-256 在独立 `node:crypto` 流式计算中匹配。详见 `evidence/large-ui.json` 和 `evidence/large-browser.json`。

独立函数测试中 SHA / ZIP 耗时及最大单浏览器进程工作集高水位：100 MiB 1995/943 ms、335 MiB；300 MiB 5836/3392 ms、535 MiB；500 MiB 11565/7083 ms、740 MiB；800 MiB 22761/11574 ms、1041 MiB。系统记录的各进程 `PeakWorkingSet64` 覆盖进程整个生命周期；不同进程峰值未必同时出现，不能相加当作整体峰值。JavaScript 堆数据只是首尾采样，不能代表总内存。计时器最大间隔分别 33、34、39、41 ms，不是 iPad 主线程测量。

取消测试覆盖校验分块中的中止；受浏览器调度及单块读取影响，响应并非实时保证。Blob 实现和实际峰值依设备而异；大文件安全上限 UNKNOWN。
