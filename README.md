# cryptotester

网页端 BTCUSD 最近一年 4 小时 K 线的自动复盘与画线小工具。

- 数据源：Bitfinex 公共 API（`tBTCUSD`，`4h`，最近一年）
- 功能：自动回放、播放/暂停、重开、倍速（0.5x~8x）、指定开始/结束时间并预加载历史、进度条、趋势线绘制（两点落线，自动停止）

## 技术栈

- 后端：FastAPI + Uvicorn（Python），`httpx` 代理上游数据
- 前端：React 18 + Vite 5 + TypeScript 5
- 图表：TradingView Lightweight Charts v4
- 画线：叠加透明 Canvas，坐标与图表内容区对齐，自适应缩放/滚动

## 运行

方式一：一体化运行（推荐）
- 安装后端依赖：`python3 -m pip install -r backend/requirements.txt`
- 启动：`uvicorn backend.main:app --host 0.0.0.0 --port 5174`
- 访问：`http://localhost:5174`

方式二：前后端联调（开发）
- 后端：`uvicorn backend.main:app --host 0.0.0.0 --port 5175`
- 前端：
  - `cd frontend && npm install`
  - `npm run dev`，访问 `http://localhost:5173`，`/api` 自动代理到 `5175`

方式三：仅前端静态（不推荐）
- 如果用其他静态服务器，需要自行提供 `/api/candles` → Bitfinex 的反向代理来避免 CORS。

## 数据接口说明

- K 线接口：`https://api-pub.bitfinex.com/v2/candles/trade:4h:tBTCUSD/hist?start=...&end=...&sort=1&limit=...`
- 数据结构（Bitfinex）：`[ MTS, OPEN, CLOSE, HIGH, LOW, VOLUME ]`
- 前端映射为 Lightweight Charts 数据：`{ time, open, high, low, close }`

## 声明

本项目仅用于学习与演示，不构成任何投资建议。请自行承担使用风险。
