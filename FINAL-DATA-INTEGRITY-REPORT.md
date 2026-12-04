# 最终集成暂停：启动前元数据损坏

状态：BLOCKED；未推送集成分支，未合并 main，未部署。临时集成提交 `2d37a68ed2bf944d3c6b3e68efe3c2019e9319f0`，双亲为 `f9ce7086b90750b399f9b817cfe0dede4b2a8ad3` 和 `f688735d0e01ff440c4617dc75641474f5851e15`。

## 发现

`app.js` 的 `init()` 在注册导航和备份处理器之前直接执行 `JSON.parse(localStorage.getItem(META_KEY) || '{}')`。若启动前元数据是非法 JSON，初始化抛出 SyntaxError，资料页不可打开，用户不能通过现有 UI 使用录音备份入口。隔离浏览器中合成值 `{broken` 复现；原值未被改写，未发现数据被删除。此行为在 `4202fb8`、`f9ce708`、`f688735` 均存在，是此前基线问题，并非此次合并新引入。

与之不同，原有 `tests/concurrency-browser.cjs` 中损坏元数据场景是在页面完成初始化之后注入；该项通过并不证明启动前损坏时可用。

## 复现

`node tests/corrupt-start-reproduction.cjs`。隔离本地 Origin、独立 Edge 上下文、合成元数据；输出 SyntaxError，读取原值仍为 `{broken`，点击资料标签后数据页不可见。没有访问真实用户数据。

## 已完成验证

27/27 自动化、DATA-CONC-01、DATA-01 A–L、跨午夜九场景、录音错误恢复、重复录音、分段 ZIP 独立校验、取消及模拟分享、Service Worker 更新与离线、六视口两主题、次数按钮与保存锁时序均通过。此发现使最终数据安全验收不能通过；iPad 和真实 Safari 分享仍未验证。

## 后续

等待负责人决定是否授权对损坏元数据启动失败及只读备份恢复入口进行专项修复和复测。不得以空元数据覆盖原值，不得自动修复或迁移历史数据。正式 main 当前已核对为 `03c62e77967046f11acfbdfc3f0974db0438ad40`。


## 后续收口结果

原暂停记录保留如上。DATA-INIT-01 已接入启动降级、原值独立导出及历史录音备份，专项结果见 DATA-INIT-01-REPORT.md 和 evidence/data-init-01/results.json。负责人随后将并发业务规则调整为单实例写入；实际应用互斥、只读备份及交接测试结果见 SESSION-WRITE-REPORT.md。原并发写入失败证据不视为通过。

现有测试均为隔离浏览器和合成数据。负责人接受无法独立证明每次交接读取最新持久值的理论限制；旧版页面不遵守新锁协议。iPad Safari 与真实后台恢复未验证。等待 GPT 最终审核和发布授权。
