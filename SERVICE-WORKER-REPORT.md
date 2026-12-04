# Service Worker 专项测试

`node tests/service-worker-browser.cjs` 实际启用隔离 Origin 的 Service Worker：安装 v1，受控页面正在进行合成录音和 32 MiB ZIP 生成时安装 v2，v2 等待、页面未刷新、录音与 ZIP 完成；旧客户端关闭后 v2 激活。与应用无关的缓存被保留，离线重载通过。注入 v3 shell 资源 503 后，新 worker 进入 redundant，v2 继续激活且可离线重载。

测试以本地服务替换 worker 缓存版本字符串来模拟更新，未改变真实站点。仅验证当前桌面 Edge 与上述一次调度；旧版 worker 和不同浏览器的全部组合仍未验证。新 worker 不主动 skipWaiting 或 claim，缓存删除按应用前缀限定。
