# 最终 DOM 映射

业务基线 4202fb878f23a95e723d709e2878a2b4c814c3d8。全部原始静态 ID 均保留，未发现重复 ID。

| 基线 ID | 当前元素 | 业务用途 |
|---|---|---|
| todayText | span | 保留原有业务绑定 |
| secureWarn | div | 保留原有业务绑定 |
| outsideTask | div | 保留原有业务绑定 |
| status | span | 保留原有业务绑定 |
| recordingState | span | 保留原有业务绑定 |
| timer | div | 保留原有业务绑定 |
| bar | i | 保留原有业务绑定 |
| phase | div | 保留原有业务绑定 |
| start | button | 保留原有业务绑定 |
| pause | button | 保留原有业务绑定 |
| stop | button | 保留原有业务绑定 |
| player | audio | 保留原有业务绑定 |
| saveBox | div | 保留原有业务绑定 |
| audioSaveStatus | h3 | 保留原有业务绑定 |
| fileInfo | span | 保留原有业务绑定 |
| downloadAudio | button | 保留原有业务绑定 |
| retryAudio | button | 保留原有业务绑定 |
| lessonNum | h2 | 保留原有业务绑定 |
| weekRange | div | 保留原有业务绑定 |
| lessonProgress | input | 保留原有业务绑定 |
| readCount | input | 保留原有业务绑定 |
| note | textarea | 保留原有业务绑定 |
| editDateStatus | span | 保留原有业务绑定 |
| saveRecord | button | 保留原有业务绑定 |
| exportCsv | button | 保留原有业务绑定 |
| calendar | div | 保留原有业务绑定 |
| packMonth | input | 保留原有业务绑定 |
| packWeek | select | 保留原有业务绑定 |
| packBtn | button | 保留原有业务绑定 |
| packCancel | button | 保留原有业务绑定 |
| packShare | button | 保留原有业务绑定 |
| packDownload | a | 保留原有业务绑定 |
| packStatus | p | 保留原有业务绑定 |
| monthList | div | 保留原有业务绑定 |

录音状态及计时器分别更新 stText、tMin 和 tSec。新增 dec、inc、backToday、导航和主题按钮在 app.js 绑定。备份范围、取消、分享、下载与录音重试保留正式控件。
