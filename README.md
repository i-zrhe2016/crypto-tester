# cryptotester

网页端 BTCUSD 最近一年 4 小时 K 线的自动复盘小工具。

- 数据源：Bitfinex 公共 API（`tBTCUSD`，`4h`，最近一年）
- 前端渲染：TradingView Lightweight Charts（MIT）
- 功能：播放/暂停、重开、倍速（0.5x~8x）

## 使用方法

1. 启动内置服务器（带 Bitfinex 代理，解决浏览器 CORS）：

   - Python 3: `python3 server.py 5173`

2. 在浏览器打开 `http://localhost:5173`（或对应端口）。

3. 页面加载后会自动开始播放最近一个月的 4h K 线。可使用顶部控件进行暂停/继续、重开、调整速度。

> 若改用其他静态服务器，则需要自行提供 `/api/candles` → Bitfinex 的反向代理以避免 CORS。

## 技术说明

- K 线接口：`https://api-pub.bitfinex.com/v2/candles/trade:4h:tBTCUSD/hist?start=...&end=...&sort=1&limit=1000`
- 数据结构（Bitfinex）：`[ MTS, OPEN, CLOSE, HIGH, LOW, VOLUME ]`
- 映射到 Lightweight Charts 所需的 `{ time, open, high, low, close }`。

## 声明

本项目仅用于学习与演示，不构成任何投资建议。请自行承担使用风险。
