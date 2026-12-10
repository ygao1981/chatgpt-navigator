# V1.0 实际测试报告

测试日期：2026-12-10。测试使用本项目隔离 Chrome for Testing 配置和合成页面，未登录真实账号，未读取真实聊天。

## 1.0.2 弹窗加载修复

[READ] 用户在 Chrome 159 中反馈：1.0.1 重载后工具栏仍不弹窗，直接打开扩展页面正常；空白页也失败，其他扩展可正常弹窗。实际诊断显示入口已启用并固定，两个最简弹窗正常。Navigator 原始文档在 8 秒后仍为 `interactive`，界面节点已生成但原生弹窗未显示。内嵌图标候选达到 `complete` 且获得焦点。这些反馈是用户提供的诊断结果，不计为自动化执行。

[RUN] 没有加载 Superpower 的隔离 Chrome for Testing 159.0.8154.6 中，同样观察到原始文档在 8 秒后仍未加载结束，内嵌图标候选完成加载并显示。由此可知，复现此故障不需要 Superpower。[INFERRED] 外部 SVG `use` 加载是本次绕开的阻塞环节；未核实 Chrome 内部触发条件，不宣称解释了所有扩展兼容问题。

[RUN] 图标回归修复前失败：`bookmark: icon must not wait for another resource`，实际仍依赖 `assets/icons/symbols.svg#bookmark`。改为在现有 UI 模块内直接创建 SVG 图形后，5/5 工具栏回归通过，校验全部 27 个图标的形状与原图一致、无外部引用，并要求 `document.readyState === 'complete'`。37/37 单元测试及静态检查通过。[工具栏结果](test-results/toolbar-1.0.2.json)

[READ] 正式改动集中于共用 `icon()` 渲染函数。原 SVG 文件保留为几何参考和测试基准，页面不再依赖它加载图标。没有新增权限、数据结构或第三方依赖。

[READ] 用户已在实际 Chrome 重新加载正式 1.0.2，并确认“能弹出，搜索框和列表正常”。这补充了真实工具栏操作验收；未将它扩大为 Superpower 全部功能的兼容验收。

[RUN] 本次完整浏览器主流程 18/18 通过，覆盖收藏、管理、导入恢复、主题、1000 条数据操作、重启及扩展重载。[本次结果](test-results/browser-1.0.2.json)。工具栏与主流程自动化均使用无可见窗口模式、1600 × 1200 虚拟屏幕，保留 420 × 560 尺寸断言；实际工具栏显示由上面的用户反馈补充。

[READ] 调试记录将早先的 `Unexpected token '<'` 缩小到新建 ChatGPT 标签页的测试阶段，来源是外站页面而非扩展页。仅清理重启前网页未消除该异常。[RUN] 为隔离测试进程增加禁止外部域名解析和不继承代理的参数后，原有全部用例及异常断言通过；每个用例现在即时检查异常，重启前也关闭测试外网页签。产品运行配置没有增加这些测试参数。

## 1.0.1 工具栏入口恢复

[RUN] `npm.cmd test`：37/37 通过，其中 6 项为新增工具栏测试。`npm.cmd run check`：9 个运行时 JavaScript 文件、Manifest、权限及网络/注入静态检查通过。

[RUN] 本次完整浏览器主流程最终 18/18 通过，包括收藏、activeTab、管理、导入恢复、重启和扩展重载。[本次结果](test-results/browser-1.0.1.json)。首次运行在最后的未捕获异常检查中发现一条 `Unexpected token '<'`，当时仅记录了消息，无法归因。增加页面 URL 和堆栈记录后重跑未复现，未删掉该异常断言，也未将第一次运行计为通过。该次异常原因仍未知。

[RUN] `npm.cmd run test:toolbar`：4/4 通过。独立 Chrome for Testing 159.0.8154.6 使用原始 CDP 连接，未启用目标自动接管或等待调试器，也未调用 `Runtime.runIfWaitingForDebugger`。当时验证了原生弹窗目标、420 × 560 文档尺寸、搜索框焦点及内容节点，但没有等待文档完成加载，不能据此证明弹窗已实际显示。1.0.2 已补上该漏检。恢复没有新增导航标签页，原有收藏与设置完整相同，权限仍为 storage、activeTab。

[RUN] 修复前在隔离配置中通过 `chrome.action.setPopup({popup: ''})` 模拟绑定丢失，再触发工具栏 Action，报错 `Timed out: toolbar click must create the native popup`。加入恢复逻辑后，同一个测试通过。此测试证明恢复机制覆盖该失败状态，不证明用户个人 Chrome 发生过相同的状态变化。[原始结果](test-results/toolbar.json)

[READ] Chrome 指定了 Popup 时不会发送 `action.onClicked`。恢复监听只处理没有弹窗绑定的点击；正常入口继续使用 Manifest 的 `action.default_popup`。[Chrome Action 官方文档](https://developer.chrome.com/docs/extensions/reference/api/action)。主动打开原生弹窗的 `action.openPopup` 从 Chrome 127 起向普通扩展开放；114–126 的失败分支只经接口适配单元测试，未在这些版本的二进制运行。

[UNKNOWN] 1.0.1 交付时尚未确认用户个人 Chrome 故障的根因。原生窗口控制工具在选择独立测试窗口时报告窗口归属错误，因此当时没有完成物理鼠标点击验收。后续的加载对照及正式版本用户验收见上方 1.0.2 记录。原有 Playwright 主流程会恢复被驱动暂停的弹窗目标，不能单独代替个人 Chrome 的实际点击。

## 结论与证据范围

[RUN] Node 业务与存储测试 31/31 通过。浏览器主流程 18/18、补充管理操作 6/6、拖拽同步回归 1/1、版本号升级保留 1/1 通过。权限和代码静态检查通过。可以交付本地 V1.0 安装包；真实 ChatGPT 与 Superpower 共存、最低 Chrome 114、未来代码或数据结构升级仍未验证。

[READ] 源码使用 Action Popup 和独立管理页，仅申请 storage、activeTab，没有 content_scripts、host_permissions、页面注入、私有 API 或主动外部请求代码。静态检查不能单独证明所有运行路径安全，需结合以下实际执行证据。

## 环境

| 项目 | 实际值 |
| --- | --- |
| 本地系统 | Windows 10，win32 10.0.19045 |
| CPU | AMD Ryzen 7 5800H with Radeon Graphics，16 逻辑处理器 |
| 内存 | 32 GiB，测试开始可用约 12 GiB |
| Node.js | v24.7.0 |
| Playwright | 1.65.2，仅开发依赖 |
| Chrome for Testing | 159.0.8154.6，项目内下载 |
| 页面 | 本地拦截生成的 ChatGPT 官方 URL 合成文档，无真实账号 |
| 数据 | 1000 条合成收藏、6 个文件夹；深层树另用 3000 层单元测试 |

本机使用 150% 显示缩放。Popup 实测 420 × 560 CSS 像素，原生截图 630 × 840 图像像素。管理页检查了 1280 × 900 和 600 × 900 视口。

## 业务与存储自动化

[RUN] node --test --test-reporter=tap tests/model.test.js tests/store.test.js，31 项通过，0 失败、0 跳过。逐项原始结果见 [unit-tests.tap](test-results/unit-tests.tap)。

覆盖 URL 安全与类型建议、保守去重、收藏增删改、文件夹父级/颜色/顺序、3000 层无递归树校验、循环/缺失引用、星标独立排序、中文/英文/标签/祖先目录搜索、最近 10 条唯一记录、JSON 往返、合并 ID 冲突及文件夹顺序、覆盖版本检查、恶意与无效 JSON、V1 迁移幂等及未知版本拒绝、原型污染防护、标签和设置。

存储测试使用明确的内存适配器验证 100 个重叠命令串行写入、失败队列恢复、Worker 模块重建读持久态、损坏状态保留、配额失败不报告成功、恢复原件保留。内存适配器不等于真实 Chrome，下面另列实际浏览器验证。

## 真实浏览器主流程

npm.cmd run test:browser。通过 Chrome DevTools 的 Extensions.triggerAction 触发实际工具栏 Action，测试驱动接管原生 Popup 的目标，不把普通扩展标签页冒充 Popup。

| 测试项目 | 结果 |
| --- | --- |
| MV3 加载、管理页空状态、最小权限与默认无快捷键 | [RUN] PASS |
| 真实工具栏 Popup、activeTab 授权、自动聚焦、Projects 收藏 | [RUN] PASS |
| 当前链接去重、普通对话、项目内对话、手动类型 | [RUN] PASS |
| Popup 上下键与 Enter、当前 ChatGPT 页导航、Popup 关闭及最近访问 | [RUN] PASS |
| 当前其他网站保留，收藏新建标签页打开 | [RUN] PASS |
| 管理页手动添加与恶意标题纯文本渲染 | [RUN] PASS |
| 文件夹名称、颜色及多级父级选择 | [RUN] PASS |
| 批量选择与移动持久化 | [RUN] PASS |
| 真实 HTML 拖拽排序、结构移动与循环防护 | [RUN] PASS |
| 两个真实 Chrome 窗口并发 40 次保存、页面同步与同条目编辑冲突 | [RUN] PASS |
| 模拟存储失败，表单保留，未错误报告成功 | [RUN] PASS |
| 真实备份下载、无效导入不写入、合并去重 | [RUN] PASS |
| 覆盖导入明确确认及完整元数据恢复 | [RUN] PASS |
| 浅深色管理页和原生 Popup 截图、窄屏无横向溢出 | [RUN] PASS |
| 损坏数据阻止普通写入、原件下载和确认恢复 | [RUN] PASS |
| 1000 条模拟收藏，8 种操作各 5 轮实测 | [RUN] PASS |
| 真实浏览器进程重启、同版本扩展重载，数据保持 | [RUN] PASS |
| 页面未处理异常与扩展来源外部资源请求检查 | [RUN] PASS |

这里的“真实浏览器”指真实 Chrome for Testing 运行扩展，目标网页内容仍为合成数据。导航成功表示 Tabs API 完成导航，不证明真实账号具有目标项目访问权限。

## 管理操作与失败路径

npm.cmd run test:actions，真实隔离 Chrome，全部操作使用合成记录。

| 测试项目 | 结果 |
| --- | --- |
| 真实 Chrome 超额 storage.set 拒绝，两个键均未被覆盖 | [RUN] PASS |
| 星标切换及独立拖拽排序，文件夹顺序保持 | [RUN] PASS |
| 标签改名和确认删除，收藏保留 | [RUN] PASS |
| 外观、默认打开方式和跟随系统设置持久化 | [RUN] PASS |
| 文件夹删除的保留收藏与删除内部记录两条路径 | [RUN] PASS |
| 批量删除取消与确认 | [RUN] PASS |
| 拖拽期间并发存储变更保留源 DOM，dragend 后显示最新数据 | [RUN] PASS |
| 隔离副本 1.0.0 → 1.0.1 版本号升级，1000 条及全部设置保留 | [RUN] PASS |

拖拽同步回归运行 npm.cmd run test:drag。它通过 HTML 拖拽事件和真实 storage.onChanged 验证重绘时机，不代替主流程中的实际鼠标拖拽测试。修复前同一断言明确失败，修复后通过。版本号升级另运行 npm.cmd run test:upgrade，在隔离副本中仅将 Manifest 版本改为 1.0.1，同一加载路径和配置下重启浏览器，核对 1000 条完整数据、设置和深色界面；代码和 schemaVersion 1 没有改变。

## 1000 条收藏实测

预定结论仅是“记录本机完成规定操作的耗时”，没有与其他实现比较速度。每项 5 轮，以下为端到端自动化墙钟时间，单位毫秒。计时包含 CDP/Playwright 往返、Chrome 存储和结果就绪等待；包含断言所确认的实际工作，不只计发出请求。

| 操作 | 中位数 ms | 最小–最大 ms |
| --- | ---: | ---: |
| 原生 Popup 启动至数据就绪 | 937.62 | 903.46–1615.72 |
| Popup 搜索并核对 1 条结果 | 29.42 | 17.42–33.64 |
| 项目筛选并核对 334 条结果 | 214.59 | 194.31–237.45 |
| 文件夹折叠并保存 | 223.92 | 154.5–234.74 |
| 实际鼠标拖拽并核对保存顺序 | 253.8 | 204.98–315.03 |
| 新增收藏并确认共 1001 条 | 865.49 | 836.17–1681.15 |
| 读取最新数据并导出 1001 条 JSON | 1234.66 | 1198.43–2023.33 |
| 覆盖导入并核对恢复 1000 条 | 1168.8 | 471.31–1865.45 |

每次搜索核对实际结果数量，筛选核对 334 条项目，拖拽核对目标文件夹及前后顺序，保存核对 1001 条，JSON 导出解析后核对数量，导入完成后核对恢复 1000 条。全部 5 轮完成，操作错误 0。

[RUN] 一次独立 CPU 诊断观察到整表重建及布局、样式计算开销，诊断运行不计入上表。管理页据此跳过无关重建并复用未变化的行 DOM，未引入虚拟列表、索引或后台缓存。诊断见 [perf-diagnostic.json](test-results/perf-diagnostic.json)。

[INFERRED] 上表混合了浏览器消息往返、同步存储和 DOM 重绘，不能把总时间当作单个函数耗时。Windows 工作站存在其他进程，未能控制实时 CPU 负载，因此不用于性能优劣结论或固定延迟承诺。原始样本见 [browser.json](test-results/browser.json)。

## 静态检查与自主反方复查

[RUN] npm.cmd run check 对 8 个运行时 JavaScript 文件及测试/脚本执行 Node 语法检查，检查 Manifest 权限白名单、无默认快捷键、打包资源存在，以及网络客户端、eval、HTML 注入和敏感 Chrome API 的禁用模式。没有配置独立 ESLint 或类型编译器，不把此检查称为完整静态证明。

[READ] 开发自查覆盖 Worker 消息来源、URL 入口、完整状态校验、每种变更命令、合并映射、损坏恢复、界面并发和安全渲染。此检查不是第三方安全审计。

发现并修复：合并导入的同级文件夹顺序反转；菜单打开后编辑初始值陈旧；存储同步在拖拽中替换源节点。前后分别通过排序单元回归、最新值/编辑冲突处理和失败后转通过的拖拽回归验证。

测试环境与驱动修正：CDP Enter 需带字符事件；原生 Popup 截图先聚焦窗口并等待本地字体就绪，捕获失败时重试。Chrome 扩展错误卡片证实，未开启开发者模式会使命令行加载的扩展在重载后被禁用；测试按安装说明开启隔离配置的开发者模式后验证正常。runtime.reload 还会关闭旧扩展页，测试等待扩展重新启用后重开页面。没有删掉有效断言来通过测试。

一次早期浏览器版本命令未指定配置目录，Chrome for Testing 尝试访问默认目录，被沙盒拒绝。此后所有浏览器启动均明确指定项目内隔离配置。未把该失败探测当作通过的验证。

## 已知限制与未验证项

| 项目 | 证据及限制 |
| --- | --- |
| Superpower 实际共存 | [UNKNOWN] 未安装至测试配置、未登录真实 ChatGPT。结构独立不能算实际兼容通过 |
| 真实 Projects URL 和项目权限 | [UNKNOWN] 官方未规定稳定 URL 契约；合成地址验证识别规则，真实格式需人工核对；允许手动类型 |
| 最低 Chrome 114 | [READ] 依据使用的 API 和本地配额选定；未在 114 二进制运行 |
| 未来版本升级 | [RUN] 实测同代码/同结构的 1.0.0 到 1.0.1 版本号升级保留；[UNKNOWN] 不代表未来功能变更或结构迁移已验证 |
| Worker 自然空闲终止 | [UNKNOWN] 已测模块重建和真实重载；未专门等待每种自然回收条件 |
| 点击 Popup 外部、用户自设系统快捷键 | [READ] 使用 Chrome 原生机制、默认无绑定；仍需人工检查实际工具栏操作 |
| 剪贴板复制与每一种设备辅助技术 | [UNKNOWN] 复制使用 Clipboard API；未做系统剪贴板和屏幕阅读器完整验收 |
| 极端容量、断电与磁盘损坏 | [UNKNOWN] 验证 1000 条及实际超额拒绝，不保证设备故障零丢失 |
| 全平台 | [UNKNOWN] 未在 macOS/Linux 或其他浏览器运行，目标为 Windows Chrome |

## 最终人工验收

1. 先在个人 Chrome 保持 Superpower 启用，加载发布目录并固定 Navigator 图标。确认扩展没有错误。
2. 打开一条普通对话、一个原生项目和项目内对话，分别从实际工具栏收藏。核对 URL、默认类型和标题，可手动修正。
3. 核对 ChatGPT 左栏、Superpower 右栏和对话区宽度保持。通过 Navigator 打开收藏，再发送消息并检查流式回复及 Superpower 常用功能。
4. 添加超过原生置顶数量的星标，创建子文件夹，拖拽排序，搜索中文，编辑标签，核对 Popup 与管理页同步。
5. 在非 ChatGPT 网站打开收藏，确认原网站不被覆盖。分别检查当前页、新标签页和复制链接操作。
6. 在 Chrome 快捷键页设置无冲突组合键，实际呼出 Popup。检查方向键、Enter、Esc 和点击外部关闭。
7. 导出 JSON 并确认下载，先合并导入同份文件核对无重复，再在有备份时检查覆盖导入。用损坏 JSON 确认原数据保持。
8. 两个窗口各保存不同收藏，关闭重开 Popup、重启浏览器后检查保留。未来真实升级前备份，用原目录加载新版检查数据。
9. 分别禁用 Navigator 和 Superpower，核对另一个仍能独立使用。若 Superpower 改写网页标题，确认仍可通过 URL 收藏和跳转。

## 原始证据

- [Node TAP 输出](test-results/unit-tests.tap)
- [浏览器结果与性能样本](test-results/browser.json)
- [补充管理操作结果](test-results/manager-actions.json)
- [拖拽同步回归输出](test-results/drag-refresh.txt)
- [版本号升级测试](test-results/upgrade.json)
- [浅色 Popup](screenshots/popup-light.png)、[深色 Popup](screenshots/popup-dark.png)、[管理页](screenshots/manager-light.png)

本报告记录本地隔离测试。源代码发布状态以 [GitHub 仓库](https://github.com/ygao1981/chatgpt-navigator) 为准，尚未发布至 Chrome Web Store。
