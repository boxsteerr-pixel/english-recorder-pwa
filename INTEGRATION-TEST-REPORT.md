# 自动化及浏览器回归

最终代码执行 `node --test tests/lesson.test.mjs tests/backup.test.mjs`：26/26 通过（原安全 19 项、ZIP 专项 6 项、SHA 分块 1 项）。`node tests/data01-browser.cjs` A–L、10 次重启、只读故障注入及合成录音通过；`python tests/verify-synthetic-backups.py` D/E/K/L 解压与逐条哈希通过。快照为 `evidence/data01-browser.json`。

`node tests/learning-browser.cjs all` 和 `node tests/midnight-suite.cjs` 通过；时钟及可见性事件为模拟。`node tests/segments-browser.cjs` 与 `python tests/verify-segments.py` 验证 28、29、30、31 天月份的整月及分段 ZIP；各月份分别 29、30、31、32 条来源录音，分段无遗漏或重复。文件在 `evidence/segments/`。

`node tests/record-failure.cjs` 验证合成 IDB 同步错误、真实事务中止 / localStorage 错误、实际下载字节与音频 Blob 一致以及恢复重试。`node tests/record-pause.cjs` 验证两次暂停直接停止。`node tests/interaction-browser.cjs` 测试重复点击、分块校验时取消、重新生成、模拟分享取消及失败和月份切换。

后台限制：无头和有界面 Edge 下切换标签或最小化窗口时，被测页均报告 `visible`；**未实际观测到后台状态，因此后台再恢复未通过验证**。未测 iPad。所有浏览器均使用隔离 Origin、合成数据和独立配置。
