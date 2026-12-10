# ChatGPT Navigator

**ChatGPT 导航助手**是一款管理 ChatGPT 项目与对话收藏的 Chrome 扩展。把常用链接放进多级文件夹，通过星标、标签和搜索快速找到。点击工具栏图标呼出，用完即关闭，不占用 ChatGPT 的左右侧栏。

数据只保存在本机。无需注册账号、启动服务或编译代码。

## 功能

| 功能 | 说明 |
| --- | --- |
| 收藏当前页面 | 读取用户主动收藏页面的标题与 URL；重复链接直接编辑 |
| 项目与对话 | 支持普通对话、Projects、项目内对话和自定义 GPT，可手动修正类型 |
| 文件夹与星标 | 多级目录、文件夹颜色、独立星标顺序，不人为限制数量 |
| 搜索与标签 | 本地搜索标题、文件夹路径和标签，支持中文与英文 |
| 收藏管理 | 编辑、复制链接、拖拽排序、批量移动和确认删除 |
| 智能整理历史 | 选择 ChatGPT 账号导出目录，按创建或更新时间筛选对话和项目，在本机预览并批量归类 |
| 最近访问 | 只记录通过本扩展打开的收藏，展示最近 10 条不同记录 |
| 备份恢复 | 完整 JSON 导出、合并导入和经确认的覆盖导入 |
| 外观与键盘 | 浅色、深色、跟随系统，方向键选择、Enter 打开 |

收藏与星标独立于 ChatGPT 原生置顶。实际容量受 Chrome 本地存储配额和设备性能限制。

## 界面预览

以下截图来自扩展在隔离 Chrome for Testing 中的实际运行，展示的名称与链接均为通用合成示例。首次安装不会自带这些收藏。

| 浅色 Popup | 深色 Popup |
| --- | --- |
| <img src="docs/screenshots/popup-light.png" width="315" alt="浅色工具栏弹出窗口"> | <img src="docs/screenshots/popup-dark.png" width="315" alt="深色工具栏弹出窗口"> |

![收藏管理页](docs/screenshots/manager-light.png)

## 安装

1. 下载[项目 ZIP](https://github.com/ygao1981/chatgpt-navigator/archive/refs/heads/main.zip)，解压到一个长期保留的目录。也可以运行 `git clone https://github.com/ygao1981/chatgpt-navigator.git`。
2. 在 Chrome 地址栏打开 `chrome://extensions`，开启右上角“开发者模式”。
3. 点击“加载已解压的扩展程序”，选择包含 `manifest.json` 的目录。部分版本将按钮称为“加载未打包的扩展程序”。
4. 点击工具栏的扩展程序按钮，将 **ChatGPT Navigator** 固定到工具栏。

选择的目录应直接包含 `manifest.json`。无需安装 Node.js、Python 或任何运行时依赖，也无需执行构建。

最低声明版本为 Chrome **114**。实际浏览器测试使用 Chrome for Testing 159，未在 Chrome 114 二进制上验收。版本依据见[设计文档](docs/DESIGN.md)，完整结果见[测试报告](docs/TEST_REPORT.md)。本项目尚未发布到 Chrome Web Store。

更新已有安装时，把新版文件放回**原加载目录**，然后在 `chrome://extensions` 点击 Navigator 的“重新加载”，确认版本为 **1.1.0**。保留原目录和扩展身份可继续访问已有收藏。

1.0.2 修复原生弹窗加载卡住的问题。图标直接创建为内嵌 SVG 图形，不再等待外部 SVG 图标文件。1.0.1 的入口重新绑定未解决这一加载问题。[修复证据与限制](docs/TEST_REPORT.md#102-弹窗加载修复)

## 日常使用

- 打开 ChatGPT 项目或对话，点击扩展图标，再点“收藏当前页面”。确认名称、类型、文件夹后保存。已收藏的链接直接进入编辑。
- 搜索名称、文件夹或标签；点击收藏打开。对话筛选也包含项目内对话。
- 点击星标即可集中显示常用条目，数量不受人为限制。
- “管理收藏”打开独立标签页，可添加链接、多级文件夹、编辑标签、批量移动删除和拖拽整理。
- 普通列表拖动条目到另一条目前，调整其在目标文件夹中的顺序；星标筛选内拖动只调整星标顺序。拖动文件夹到另一文件夹移入其内部，拖到“全部收藏”移到顶层；同级上下移和精确改父级也可用按钮完成。
- 默认替换当前活动的 ChatGPT 标签页。当前页不是 ChatGPT，或无法读取其地址时新建标签页。条目菜单支持明确的新标签页打开。
- Popup 自动聚焦搜索框。上下方向键选择，Enter 打开；Esc 先清空搜索，再关闭。Chrome 原生机制负责点击外部关闭。
- “设置”切换浅色、深色、跟随系统及默认打开方式。快捷键默认不绑定，可在 `chrome://extensions/shortcuts` 配置。

完整操作见 [中文使用说明](docs/USER_GUIDE.md)。

## 按时间整理账号历史

1. 在 ChatGPT 打开「设置 → 数据控制 → 导出数据」，下载并解压账号导出包。[OpenAI 导出说明](https://help.openai.com/en/articles/7260999-exporting-your-chatgpt-history-and-data)
2. 打开 Navigator 的「管理收藏 → 智能整理历史」，选择解压目录，或多选全部 `conversations.json` / 编号分卷。附有项目名和链接的 `projects.json` 也可一同选择。[分卷说明](https://help.openai.com/en/articles/9106926-transfer-exported-conversations-between-chatgpt-accounts)
3. 选全部、最近 7 / 30 / 90 天或自选日期。可按创建时间或最近更新筛选。修改预览中个别文件夹，或选「此次跳过」，再点「确认归类」。确认数量覆盖当前日期范围内的所有分页。

本机分类器按标题相似度匹配内置示例和已有文件夹中的收藏。它使用 TF-IDF 机器学习算法，无需 API 密钥或下载大模型。项目有可识别的归属时，对话可沿用项目分类。标题含义不清时保留在「未分类」。已有标题、星标、标签和手动分类优先保留。

导出反映生成时的账号数据。项目可从项目清单或对话中的项目标识识别；未出现在来源中的空项目无法枚举。缺少项目名时显示短编号，缺少日期的记录可在「全部时间」找到。归类结果在 Navigator 文件夹中查看。

## 本地数据与备份

所有业务数据写入 `chrome.storage.local`，没有服务器、云端同步或账号识别。Chrome 114 起该区域通常有 10 MB 配额；本扩展不申请 `unlimitedStorage`，也不人为限制收藏、星标或文件夹数量。写入错误会提示，保存成功后才报告成功。

管理页“导出备份”下载完整 JSON，包含文件夹、收藏、标签、顺序、最近访问和设置。下载开始后请确认文件已保存。“合并导入”跳过重复 URL，保留已有名称、分类和设置；“覆盖导入”替换全部数据，需要明确确认，并提供导出现有数据入口。

完整校验失败时不写入。数据损坏时停止写入，提供原始数据导出和经确认的有效备份恢复。恢复事务同时保留原始损坏数据，空间不足则整体失败。暂无历史版本结构需要迁移，未知版本不会自动转换或清空。

**卸载扩展或删除 Chrome 用户配置会导致本地数据丢失。请定期导出备份。** 更新时保留原扩展和加载路径，不要先卸载；更新前先备份。不要在多个不同目录重复加载并期望自动共用数据。

## 权限与隐私

仅申请 `storage`（保存本地收藏）和 `activeTab`（用户主动呼出后读取当前页标题与 URL）。打开目标标签页不需要全局 `tabs` 权限。[Chrome 官方 Tabs 说明](https://developer.chrome.com/docs/extensions/reference/api/tabs)

无主机权限、网页脚本、页面注入、聊天正文读取、凭证访问、遥测或主动外部网络请求。安全说明见 [SECURITY.md](docs/SECURITY.md)。

## 与 Superpower 共存及限制

两个扩展各自保存数据。Navigator 使用独立 Popup 和管理标签页，不读取或改动 Superpower、ChatGPT 侧栏、原生置顶或网页内容；默认没有快捷键，因此不主动占用组合键。

**Superpower 与真实 ChatGPT 的同时启用、流式回复及账号访问尚未在本次隔离环境实际验收。** 不能把结构独立视为兼容测试已通过；请按测试报告中的人工步骤完成。

仅接受 `https://chatgpt.com` 链接。URL 类型识别是建议，官方未承诺稳定的 Projects URL 格式；新格式或普通 `/c/` 形式的项目内对话可手动选择类型。保留查询参数和片段，所以参数不同的地址可能被视为不同收藏，避免错误合并。链接保存不代表账号具有访问权限。切换 ChatGPT 账号后本地收藏仍存在，可用文件夹区分账号。

管理页通常是当前活动页，因此从管理页打开收藏会新建标签页。不扫描全部历史、不验证链接远端是否存在、不读取聊天内容、不同步其他设备、不修改 ChatGPT 置顶。

## 开发与验证

运行时没有第三方依赖。开发使用 Node.js 22+ 和锁文件固定的 Playwright；Windows PowerShell：

```powershell
npm.cmd ci --cache .npm-cache
npm.cmd test
npm.cmd run check
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path (Get-Location).Path '.browsers'
npx.cmd playwright install chromium
npm.cmd run test:browser
npm.cmd run test:drag
npm.cmd run test:actions
npm.cmd run test:upgrade
npm.cmd run test:toolbar
npm.cmd run test:history
npm.cmd run package
```

浏览器测试面向 Windows，默认使用项目 `.browsers/chromium-1255/chrome-win64/chrome.exe`；可用进程级 `NAVIGATOR_CHROMIUM` 指定具有 `Extensions.triggerAction` 测试接口的 Chrome for Testing。测试配置保存在 `output/playwright/` 下的独立目录。导航测试中的外部页面均由本地合成页面替代，不读取真实用户 Chrome 配置或账号。调试标志仅用于测试进程，产品不需要。

`npm run check` 执行语法检查、Manifest 权限白名单及网络/注入危险 API 静态扫描；原生 JavaScript 项目没有构建或类型编译步骤。`npm test` 为 Node 内置测试。性能记录包括 1000 条模拟收藏和 5 次浏览器实测，不代表硬件无关的延迟保证。完整证据见 [TEST_REPORT.md](docs/TEST_REPORT.md)。

已记录的本地验证包括 31 项业务与存储测试、18 项浏览器主流程、6 项管理操作，以及拖拽同步和版本号升级副本检查。这些结果不等于远程 CI、真实账号或 Superpower 共存验收。

1.0.1 新增 6 项工具栏单元测试（总计 37 项）和 4 项工具栏浏览器回归。新的工具栏测试不暂停或恢复弹窗目标，覆盖正常入口、全局绑定丢失、标签页绑定丢失及数据保留；仍通过 CDP 触发，不等同于用户个人 Chrome 的鼠标验收。

1.0.2 将工具栏回归扩展为 5 项，要求弹窗文档完成加载，并校验 27 个图标的形状及无外部资源依赖。设置进程级 `NAVIGATOR_HEADLESS=1` 可在无可见窗口的隔离 Chrome 中运行工具栏与主流程测试，虚拟屏幕设为 1600 × 1200。报告注明实际模式；自动化仍不能替代个人 Chrome 的鼠标验收。

`npm.cmd run package` 在 `release/` 生成可加载目录、版本 ZIP 和 SHA-256 校验文件。发布包采用明确文件清单，不包含 node_modules、浏览器、测试配置、用户数据或凭证。GitHub 的项目 ZIP 可直接解压加载，不必先运行打包命令。

## 项目结构

```text
manifest.json       扩展声明与最小权限
src/background.js   消息入口和标签页打开
src/lib/            数据校验、统一存储、URL 校验与共用界面逻辑
src/popup/          工具栏快速导航
src/manager/        完整收藏管理
assets/icons/       本地图标
tests/              业务、存储和隔离浏览器测试
scripts/            检查、打包与报告脚本
docs/               使用说明、设计、安全和实际测试记录
```

## 反馈与贡献

通过 [Issues](https://github.com/ygao1981/chatgpt-navigator/issues) 提交问题或建议。报告问题时注明 Chrome 版本、扩展版本和复现步骤。不要公开上传包含个人收藏、私有项目链接或账号信息的备份文件。

修改代码前阅读[设计文档](docs/DESIGN.md)与[安全说明](docs/SECURITY.md)，保持最小权限、本地存储和不注入网页的边界。提交前运行与修改相关的检查。

## 许可证

使用 [MIT License](LICENSE)。这是独立开发的浏览器扩展，不是 OpenAI 官方产品。

## 文档

[架构设计](docs/DESIGN.md) · [安全与隐私](docs/SECURITY.md) · [中文使用说明](docs/USER_GUIDE.md) · [实际测试报告](docs/TEST_REPORT.md) · [版本记录](CHANGELOG.md)
