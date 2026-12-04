# DATA-01 历史逻辑审计

调查范围：本地完整 Git 历史（`git rev-parse --is-shallow-repository` 为 false），基线 `03c62e77967046f11acfbdfc3f0974db0438ad40`，ZIP 提交 `5fcf03411bc073aecb78c2ce5d3bde005062f417`。历史不等于所有外部讨论或真实部署数据。

| 项目 | 首次引入 / 重要修改 | 证据 |
| --- | --- | --- |
| `database()`、`recordings` | `62dca1a0b377b22dad9870d442b08ac633539818` | v1，store `recordings`，keyPath `date` |
| `recordingsV2`、`database()` v2、旧 store 复制 | `0e5a6cf9a038da5147caf5e1846593e0d098149c` | 数据库 v2，新 store keyPath `id`，旧 store 仍保留 |
| `needsLegacyRepair`、`repairLegacyRecords`、两个常量 | `0e5a6cf9a038da5147caf5e1846593e0d098149c` | 同次提交引入固定日期、标记与自动修复 |
| 后续变化 | 至本次 ZIP 提交未改变以上函数主体 | `git log --all -G 'needsLegacyRepair|repairLegacyRecords|LEGACY_REPAIR_KEY|LEGACY_REPAIR_DATE|recordingsV2|recordings|function database' -- app.js`；ZIP 修改范围另见其 diff |

`0e5a6cf` 的标题为 `fix recording session saving`；它的测试将 `2026-09-01`、零秒记录判为需要修复，将 `2026-09-04`、600 秒判为不需要。提交差异显示它调整了结束录音时锁定日期和时长的机制。**UNKNOWN**：固定日期的设计来源、真实异常数据的具体样本与成因、哪些用户需要修复，以及外部是否存在更可靠的历史证据；上述测试和提交标题不足以证明这些事实。

`englishRecorderLegacyRepairV1-store` 缺失且旧 store 存在时，`database()` 读取旧 store，用现有 `id` 或 `date-filename` 生成键，执行 `put` 到 V2 后设置该标记；无记录时也设置。`englishRecorderLegacyRepairV1` 存在时修复函数直接返回；缺失且无符合条件录音时仅设置修复标记；否则复制符合条件的 V2 录音到固定日期和固定 ID，合并所有日期元数据并设置标记。两标记分别控制两个操作，互不代替。两个 store 的 `put` 不检查冲突，浏览器 K 场景证明可能覆盖不同内容。新旧 store 跨事务与 localStorage 不构成一个原子操作。

测试 B/C/D/E/G/H/J/L 证明复制和错误元数据变更；I 在标记成功写入后连续三次重启未产生新变化，这不证明其他中断点或数据排列安全。K 证明 ID 冲突可覆盖。是否仍需任何自动历史修复：**UNKNOWN**；没有可验证的识别依据支持保留现行自动修复，停用方向见方案报告，但尚未实施。
