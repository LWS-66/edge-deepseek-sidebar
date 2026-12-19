# DeepSeek 侧边栏（Edge 非官方扩展）

> [!NOTE]
> 这是一个**个人开源的非官方项目**，与 DeepSeek 官方（杭州深度求索人工智能基础技术研究有限公司）没有关联，也未获得官方背书。使用本扩展需要自备 [DeepSeek API Key](https://platform.deepseek.com/api_keys)，调用费用按 DeepSeek 官方 API 价格计费。

![版本](https://img.shields.io/badge/version-1.0.1-4d6bfe)
![许可证](https://img.shields.io/badge/license-MIT-green)

<p align="center">
  <img src="docs/preview-empty.png" width="300" alt="空白状态">
  <img src="docs/preview-chat.png" width="300" alt="对话与网页上下文">
</p>

在 Microsoft Edge（以及其他 Chromium 浏览器）的侧边栏里和 DeepSeek 对话，可以把**当前网页正文**或**选中的文字**作为上下文一起发送。

## 功能

- Edge 侧边栏聊天：流式输出、多轮对话、停止生成、复制回答
- 模型切换：`deepseek-flash`（DeepSeek V4.1 Flash，推荐）/ `deepseek-v4-pro`
- 思考模式开关 + 思考强度（`low` / `high` / `max`），可折叠查看"思考过程"
- **读取整页**：点一下把当前网页正文附加到下一次提问；自动跳过导航、页眉页脚、脚本等噪声，最多 2 万字
- **读取选区**：先在页面上选中文字，再点"读取选区"，把选中的文字附加到下一次提问
- 输入框上方显示已附加的内容来源和字数，可随时移除
- 切换标签页或刷新页面时自动清除旧上下文，避免发错内容
- 对话与设置持久化保存，关闭侧边栏再打开还在
- API Key 只保存在本机浏览器；请求直接发往 DeepSeek（或自定义的兼容网关），不经过中转服务器
- 侧边栏 API 不可用时，点击图标会回退为一个小弹窗窗口

## 快速开始

### 1. 准备 API Key

1. 打开 [DeepSeek 开放平台](https://platform.deepseek.com/api_keys) 创建一个 API Key（以 `sk-` 开头）。
2. 确认账户里有可用余额。API 按 token 计费，和网页版会员不是一回事。

### 2. 在 Edge 中加载扩展

1. 地址栏输入 `edge://extensions` 回车。
2. 打开页面左下角的 **开发人员模式**。
3. 点击 **加载解压缩的扩展**，选择包含 `manifest.json` 的目录（解压后的项目根目录）。
4. 扩展列表里会出现 **DeepSeek 侧边栏**。可以点工具栏的扩展图标把它固定到工具栏。
5. 点击 DeepSeek 图标打开侧边栏；首次打开会弹出设置窗口，粘贴 API Key，点 **保存**。

加载后，地址栏右侧的"扩展"菜单里也会出现本扩展，并带有"允许在所有站点上使用"以及按站点开关的权限选项（Edge 自带的扩展权限界面）。

> [!TIP]
> 扩展 ID 由加载路径决定。升级时请**覆盖原来加载的文件夹再重新加载**；换到新目录加载会被 Edge 当成一个新扩展，API Key 和对话历史需要重新填。

### 3. 开始使用

- 直接输入问题，Enter 发送，Shift+Enter 换行。
- 点 **读取整页** 再提问（例如"总结这个页面"）。
- 先在网页上选中一段文字，再点 **读取选区** 然后提问（例如"解释这段"）。
- 发送后输入框上方的上下文会被用掉；想连续问同一个页面，就再点一次"读取整页"。

## 设置项

| 设置 | 说明 |
| --- | --- |
| DeepSeek API Key | 必填。保存在 `chrome.storage.local`（本机浏览器配置目录）里 |
| API 地址 | 可选。默认 `https://api.deepseek.com`；也可以填任何 OpenAI 兼容网关（例如 `https://你的代理/v1`） |
| 模型 | `deepseek-flash`（V4.1 Flash）或 `deepseek-v4-pro` |
| 思考 | 关闭后请求里传 `thinking: {type: "disabled"}`，响应更快、更省 |
| 思考强度 | `low` / `high` / `max`，对应 API 的 `reasoning_effort` |

模型名和参数以目前的 DeepSeek API 文档为准（[模型 & 价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)、[思考模式](https://api-docs.deepseek.com/zh-cn/guides/thinking_mode/)）。如果 DeepSeek 以后调整模型名，改 `lib/deepseek.js` 里的 `MODELS` 即可。

## 权限说明

| 权限 | 为什么需要 |
| --- | --- |
| `sidePanel` | 在 Edge 侧边栏里显示聊天界面 |
| `storage` | 保存 API Key、设置和对话历史 |
| `tabs` | 获取当前标签页的标题和 ID，并在切换/刷新页面时清理上下文 |
| `scripting` | 页面刚装好扩展、内容脚本还没注入时，补注入一次 |
| `clipboardWrite` | "复制"按钮把回答复制到剪贴板 |
| `<all_urls>`（主机权限） | 读取当前网页正文/选区；访问 `api.deepseek.com` 或你填写的 API 地址 |
| `content_scripts` 匹配 `<all_urls>` | 内容脚本只做一件事：收到消息时返回页面正文或选中文字，不主动上传任何数据 |

如果不想让它在某些网站上可用，可以在 Edge 的扩展权限界面里按站点限制。关闭后，那些页面就读不到内容。

## 隐私与费用

- API Key 和对话仅保存在本机 Edge 配置目录；扩展不采集、不上传任何遥测数据。
- 只有当你在侧边栏点"读取整页 / 读取选区"并发送消息时，对应的网页文字才会随请求发给 DeepSeek API（或你自定义的 API 地址）。
- 网页正文最长 2 万字，会按模型价格计入输入 token；发送前可以在上下文条看到字数。
- 本扩展不提供 DeepSeek 账号登录，也不代替网页版会员；使用 API 需要自己的 Key 和余额。

## 已知限制

- 不能读取 `edge://` 内置页面、Microsoft Edge 加载项商店、内置 PDF 阅读器、`file://` 页面（除非在扩展详情里额外开启"允许访问文件 URL"）。
- 页面正文和选中文字最多 2 万字，超出部分会被截断。
- 侧边栏依赖 Chromium `sidePanel`（Edge 114+）。更老的浏览器会走弹窗回退。
- 未上架 Microsoft Edge 加载项商店；如需上架，需要自己的开发者账号。
- 内置 Markdown 渲染是轻量实现：支持标题（h1–h4）、加粗、行内代码、代码块、列表、http(s) 链接；暂不支持表格、图片、斜体等。
- 网页正文会做简单去噪（跳过 script/style/导航/页眉页脚/表单等），复杂站点可能仍带少量噪声。

## 常见问题

### 报错 HTTP 401 / `Authentication Fails` 怎么办？

这是 API Key 被 DeepSeek 服务器拒绝，不是扩展读取页面的问题。常见原因：

- Key 复制不完整，或粘进去了空格/换行
- Key 已在平台被删除或重新生成，旧 Key 立即失效
- 填的不是 API Key（例如网页登录态、账号密码、别家平台的 Key）
- 设置里把 API 地址改成了别的网关，却仍用 DeepSeek 的 Key

处理：到 [API Keys 页面](https://platform.deepseek.com/api_keys) 创建新 Key，立刻完整复制（只显示一次），在扩展设置里清空旧 Key 粘贴新的；API 地址留空（默认官方地址）。Key 有效但余额不足时通常是另一条错误（`Insufficient Balance`），不是 401。

### 回答显示成原始 `**` / `##` 标记？

v1.0.0 有一个显示时序问题：流式输出的最后一帧会把已经排版好的内容覆盖回纯文本。**1.0.1 已修复**。更新后如果当前窗口还显示旧内容，把侧边栏关掉再打开；旧版可以覆盖原文件夹后在 `edge://extensions` 点"重新加载"。

### 可以用其他模型或网关吗？

可以。设置里可以填 OpenAI 兼容的 API 地址；如果网关支持的模型名不同，改 `lib/deepseek.js` 里的 `MODELS`。扩展只依赖 `POST {baseUrl}/chat/completions` 的流式响应（`Authorization: Bearer`），以及 DeepSeek 格式的 `reasoning_content`。

### 它会不会读我所有网页？

内容脚本声明在 `<all_urls>` 上，但只有在收到扩展消息时才返回页面正文或选区；它不会后台收集、不会自动发送。网页内容只有在点击"读取整页/读取选区"并发送提问时才会发到 API。仍可在 Edge 的扩展权限里按站点关闭访问。

### 为什么没有上架 Edge 加载项商店？

这是个人项目，目前只以源码和 Release 压缩包形式发布，需要手动"加载解压缩的扩展"。上架需要开发者账号并遵守 Microsoft Edge 加载项商店的政策。

## 开发与测试

扩展本身是纯前端、无构建步骤。测试需要 Node.js：

```bash
npm test                          # 单元测试（Node 20+）：SSE 解析、Markdown 渲染、清单检查等 18 项
node scripts/smoke-edge.mjs       # 可选：无头 Edge 端到端冒烟测试（Node 22+，需要本机安装 Edge）
```

冒烟测试会用临时配置目录启动无头 Edge、加载本扩展，并用本地测试页和 mock 流式响应验证"加载 → 读取整页 → 读取选区 → 发送 → Markdown 渲染 → 持久化"共 8 项，不需要真实 API Key。可以通过环境变量覆盖 Edge 路径和截图目录：`EDGE_PATH`、`SMOKE_SCREENSHOT_DIR`。

CI 在 `.github/workflows/test.yml` 中运行 `npm test`。

改完代码后，到 `edge://extensions` 点本扩展的"重新加载"即可生效。

## 项目结构

```
manifest.json          MV3 清单
background.js          service worker：点击图标打开侧边栏 / 回退弹窗
content.js             内容脚本：提取页面正文和选区
sidepanel.html/css/js  侧边栏界面与交互
lib/deepseek.js        DeepSeek API 客户端、SSE 解析、消息拼接
lib/markdown.js        无依赖的安全 Markdown 渲染
icons/                 16/32/48/128 图标
scripts/               图标生成脚本、Edge 冒烟测试
tests/                 Node 内置测试
docs/                  界面截图
.github/workflows/     自动测试
README.md / CHANGELOG.md / LICENSE
```

## 修改建议

- 想加新模型：在 `lib/deepseek.js` 的 `MODELS` 里加一项（`id` 必须是 API 的模型名）。
- 想改页面截断长度：`content.js` 的 `MAX_PAGE_CHARS` 和 `sidepanel.js` 的 `MAX_CONTEXT_CHARS` 一起改。
- 想改系统提示词：`lib/deepseek.js` 的 `SYSTEM_PROMPT`。

## 贡献

欢迎 Issue 和 PR。提交前请跑一遍 `npm test`，并且不要把 API Key、浏览器配置目录、真实网页截图等敏感内容提交上来。

## 许可证

[MIT](LICENSE) © 2026 kirito
