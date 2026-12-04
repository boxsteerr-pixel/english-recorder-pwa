# 集成版数据完整性前后对比

`evidence/data01-browser.json` 为隔离 Edge 中 A–L 场景各阶段真实 IndexedDB 快照：包括版本、store、键、日期、时长、原名、MIME、Blob 大小、SHA-256 和 localStorage。非授权新增、删除、覆盖及字段修改均为 0；历史元数据和标记未变。L 合成 v1→v2 创建空的新 store，不复制旧录音。

`tests/verify-synthetic-backups.py` 对 D/E/K/L 的实际下载逐条校验 ZIP 原始数据与快照；`tests/verify-segments.py` 对四种月份核对双 store 来源、分段唯一性、音频哈希及范围内 CSV/JSON。800 MiB 合成 ZIP 已实际下载并流式解压验证，结果为 `evidence/large-ui-800-verification.json`；其余大文件未分别解压。所有快照和 ZIP 均为合成数据，不涉及真实录音。
