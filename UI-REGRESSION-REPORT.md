# UI 回归报告

原有 27 项自动化测试通过。隔离 Edge 使用合成数据通过 DATA-01 A–L、十次重启、跨午夜草稿及录音、两次暂停后停止与再次录音、录音保存故障注入和副本字节验证、ZIP 重复操作和取消、分享取消及失败、分段 ZIP、Service Worker 更新与离线重载。适配后的测试使用真实导航进入资料页或从完成页返回今日页。

studio-controls.cjs 检查朗读次数变更触发草稿、跨午夜日期锁定、学习字段保存、历史月份导航及主题。studio-viewport.cjs 检查六个视口浅深色、横向溢出和录音入口存在。viewport 的 startVisible 只验证元素可见，不构成首屏完整性或全部控件遮挡检查。iPad 实机与真实后台恢复为 NOT VERIFIED。

## 测试清单

- node --test tests/lesson.test.mjs tests/backup.test.mjs：27/27。
- tests/data01-browser.cjs：A–L、十次重启、只读故障及录音场景通过。
- tests/midnight-suite.cjs：9 个跨午夜与交错保存场景通过。
- tests/record-pause.cjs、tests/record-failure.cjs：两次录音及三类保存失败恢复通过。
- tests/learning-browser.cjs：学习字段及元数据保留通过。
- tests/interaction-browser.cjs、tests/final-cancel.cjs：取消、重复操作及模拟分享异常通过。
- tests/segments-browser.cjs、tests/verify-segments.py：23 个合成 ZIP 通过独立校验。
- tests/verify-synthetic-backups.py：D、E、K、L 冲突及旧 store 音频哈希通过。
- tests/service-worker-browser.cjs：等待、激活、更新失败与离线重载通过。
- tests/studio-controls.cjs：主题、月份导航、展示全部、草稿、合成历史音频哈希通过。
- tests/studio-viewport.cjs：六视口两主题，今日、足迹、资料、成功与失败页面截图，横向溢出检查通过。

既有浏览器脚本采用临时加载器适配本机 Playwright 路径，测试源的业务断言未删除。测试由独立临时浏览器上下文运行。
