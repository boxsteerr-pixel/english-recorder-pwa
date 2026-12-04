# DATA-01 回归报告

跨午夜修复后重新执行 `node tests/data01-browser.cjs`，A–L、10 次重启、只读故障注入和合成麦克风录音通过；输出为 `evidence/data01-browser.json`。`node tests/learning-browser.cjs all` 覆盖首次保存、修改、清空、朗读字段、900 秒和 42 秒保存、无录音保存、可见性事件、页面刷新、多次保存以及音频哈希不变，输出 `evidence/learning-browser.json`。`python tests/verify-synthetic-backups.py` 核验 D/E/K/L 通过；`node --test tests/lesson.test.mjs` 19 项通过。可见性切换为事件模拟，非真实后台。正式发布仍阻止。

ZIP 分支 25 项 = 其 `lesson.test.mjs` 19 项加 `backup.test.mjs` 6 项；安全分支保留 19 项并将原来要求自动修复的测试改成禁止启动时自动修复。六项 ZIP 专项测试没有并入安全分支，因为 ZIP 功能明确留待后续集成；已在原 ZIP 分支重新执行 25/25 通过，不表示这六项在安全分支执行。安全分支另外执行独立浏览器和解压测试，不能将两分支测试数相加作为集成验证。

隔离 Edge headless、随机 127.0.0.1 Origin、独立临时 browser context、合成数据；Service Worker 被测试环境阻止。A–L 回归包含 10 次重启，既有数据和标记无最终变化；D/E/K/L 执行浏览器下载。详见 `evidence/data01-browser.json`。

历史失败记录 `evidence/last-run-failure.txt` 保留修复前的学习备注断言；补充修复后合成麦克风场景走过开始、暂停、继续、停止、录音保存和学习备注保存。只读故障注入在报告快照中有预期错误，重启后数据未变。

`python tests/verify-synthetic-backups.py` 对 D/E/K/L 的已下载合成 ZIP 使用独立 `zipfile` 检查音频 SHA-256、来源与字段，输出 1/2/2/1 条通过。合成 ZIP 仅是测试数据。
