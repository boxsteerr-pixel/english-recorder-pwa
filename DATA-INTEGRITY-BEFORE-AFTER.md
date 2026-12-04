# 数据完整性对比

跨午夜修复后 A–L 已重新执行；`evidence/data01-browser.json` 中各阶段既有录音及 localStorage 差异均为零，L 的 v1→v2 仅新增空 store。`evidence/learning-browser.json` 显示学习字段多次保存前后音频字段和 SHA-256 一致。`evidence/midnight-browser.json` 记录两日合成录音字段和 SHA-256 在跨日操作前后相同。

`evidence/data01-browser.json` 包含独立 Origin 中 A–L 各场景之前和之后的 IndexedDB store、主键、字段、大小、SHA-256 与 localStorage 原始值。先前完整运行中已有录音的新增、删除和内容变化均为零，元数据和标记未变；L 从 v1 升至 v2，只创建空的 V2 store。D/E/K/L 的备份后快照亦无记录差异。

跨午夜证据使用模拟时钟和事件，不代表所有设备均已验证。真实用户是否有任何损坏为 UNKNOWN。
