# DATA-CONC-01 元数据并发写入

基线：`4202fb878f23a95e723d709e2878a2b4c814c3d8`（数据安全与备份集成分支）；未合并 UI 分支或 main。工作区四个已有检出、Git refs/reflog/stash、聊天附件与远程分支中未找到 DATA-CONC-01 分支或 saved-work 快照，故在独立克隆中重新建立本分支。不能确认此前失败现场的原始代码或测试状态。

## 修复

- `readLatestMeta()` 验证最新 localStorage 元数据为对象；非法 JSON、空字符串或错误顶层类型不覆盖原值。
- `updateMeta()` 取得同一 Origin 的 Web Locks 独占锁后重新读取元数据，并仅合并指定日期、指定字段；该日期记录格式异常时拒绝写入。写入完成后更新当前页面缓存。
- `saveMeta()` / `persistPendingAudio()` 使用同一写入路径，录音字段与学习字段分离；没有 Web Locks 或写入失败时，保留可导出/重试的音频及明确提示。
- 学习字段输入监听只标记实际修改字段；`saveRecord` 捕获原编辑日期和字段补丁，保存期间禁用输入、保存失败保留草稿。跨标签 `storage` 事件刷新未修改视图，不覆盖正在编辑的输入。
- Service Worker 缓存名称变更为 `english-recorder-pwa-conc-v9`，保证未来部署时浏览器可发现此版本；更新策略未改变。未部署。

## 跨午夜测试问题

本次从集成基线运行原有跨午夜测试通过。加入锁后旧测试失败，原因是 Web Locks 写入变为异步，旧脚本点击后未等待保存完成即读取 localStorage；测试已改为等待保存确认或失败提示，再断言原日期、目标日期、录音字段及 SHA-256。另增加一个真实 Web Locks 锁被占用、保存排队期间跨午夜、另一标签写入新日期的场景。不能据此声称已复原此前缺失工作现场中失败的根因。

## 验证

均使用隔离 localhost Origin、隔离 Edge 配置和合成数据：

- `node tests/concurrency-browser.cjs`：同日不同字段、两个排队写入与锁未释放前无写入、录音/学习字段交错、模拟时钟跨午夜锁等待、不支持 Web Locks 时失败并保留输入及可导出录音、元数据格式错误不覆盖；通过。结果 `evidence/data-conc-01.json`。
- `node tests/midnight-browser.cjs` 和 `node tests/midnight-suite.cjs`：跨午夜原始单场景与九个组合通过；时钟及可见性事件为模拟。
- `node tests/learning-browser.cjs all`、`node tests/record-failure.cjs`、`node tests/record-pause.cjs`：学习字段、录音写入失败/中止/元数据失败后的恢复及暂停停止通过。
- `node tests/service-worker-browser.cjs`：隔离浏览器中更新等待、资源失败及离线重载通过。
- `node --test tests/lesson.test.mjs`：19/19 通过。未重复 AUD-09 / AUD-10、UI 审核或历史迁移调查。

## 剩余风险

Web Locks 只能协调同一 Origin 内采用相同锁名且遵守该约定的客户端；仍在运行的旧版页面或其他绕过该锁的写入者可能造成覆盖，发布和版本切换须处理旧客户端退出。浏览器不支持 Web Locks 时保存被拒绝，需要兼容性评估；Safari、主屏幕 PWA、真实后台与 iPad 实机未测试。录音 Blob 的 IndexedDB 写入和 localStorage 元数据提交并非同一事务，元数据失败时保留重试/导出，但刷新或关闭可能丢失尚未持久化的音频；同日并发录音的 Blob 写入也不受此元数据锁保护。两个标签同时修改**同一个字段**时按锁内提交顺序以最后一次为准，不提供冲突提示或自动合并文本。数据库结构和同日录音规则未改变。

正式发布仍 BLOCKED，等待后续独立审核和批准的隔离 iPad 验收。
