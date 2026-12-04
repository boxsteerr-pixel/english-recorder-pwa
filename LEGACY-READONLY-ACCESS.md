# 旧录音只读访问草稿

按月查询从 `recordings` 和 `recordingsV2` 各自以只读事务读取，保留两边记录，不作数据库去重；原记录中的文件名不变。备份为每条录音生成不同的 `audio/<store>/<顺序>_<原名>` 路径，清单 `recordings-manifest.json` 包含来源 store、原键、原 ID、日期、时长、文件名、MIME、Blob 大小和 SHA-256。文件名中路径分隔符等仅在 ZIP 路径中替换；原名保存在清单。

旧 v1 数据库按原有机制升级到版本 2，创建空新 store，不迁移旧数据。其实际验证记录见 `evidence/data01-browser.json`；只读查询对不存在数据库首次打开仍需建库，非既有数据测试。此方案尚未通过全部验收。
