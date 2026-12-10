# 技术设计

## 范围与视觉

V1 是只管理链接元数据的本地书签工具。Action Popup 固定 420 × 560，头部搜索和收藏入口、可滚动导航区、固定底栏；管理页使用文件夹树和列表，复杂操作用原生对话框。

遵循用户参考图：石墨文字 #202123、浅灰底 #f5f5f5、白色操作区 #ffffff、分隔线 #dedede、星标金色 #b7790b、状态绿色 #087f5b。使用 Windows 本地 Segoe UI / Microsoft YaHei UI 字体。行内小图标和紧凑留白承载信息，不使用大卡片、渐变和远程资源。深色主题集中在 CSS 变量。

## 模块与数据

- `url-parser.js`：HTTPS / 精确 chatgpt.com 主机白名单；保留查询参数、片段和路径；类型建议不代表服务端契约。
- `model.js`：完整数据校验、纯数据命令、文件夹树、搜索、导入合并。
- `store.js`：后台唯一写入队列，每条命令重读最新持久化状态，成功保存后才确认。
- `background.js`：消息入口、标签页打开。无页面脚本或网络客户端。
- `client.js` / `ui.js`：页面通讯、订阅、主题、安全 DOM 和共用编辑对话框。
- Popup：快速收藏、星标、搜索、最近访问、键盘选择。
- 管理页：整理、排序、批量移动删除、标签、导入导出、设置。

`schemaVersion:1`，增加 `revision`（持久化提交序号）。数据包含 folders、bookmarks、settings。标签存于收藏 tags 数组；最近访问存于 lastOpenedAt，不重复维护索引。未分类是稳定 ID `inbox`，不能删除、移动或改名。顺序按同级 order、星标按 starOrder。收藏和文件夹无数量限制；容量受 storage.local 配额约束。

## 读写、并发与异常

页面只发送命令，不提交旧的完整快照。Worker 对读写统一排队，每次重新读 storage.local；校验、应用操作、再次校验、原子写入一个状态键。写入确认只返回 revision 和操作结果，避免把完整数据重复传回；页面通过 storage.onChanged 重读。队列错误不会阻塞后续请求。编辑收藏携带原 updatedAt，冲突时要求重新打开编辑。破坏性导入携带 revision，预览后有变更则拒绝，要求重新确认。渲染序号避免异步回读倒序。表单打开时不覆盖输入。

Worker 可随时被回收，不把内存当数据源；重启后从本地状态重新读。管理页拖拽期间照常接收最新数据，但把列表重绘推迟到 dragend，防止同步刷新替换拖拽源节点。1000 条实测和 CPU 诊断暴露了重复整表重建，管理页现比较实际显示字段与顺序：内容不变时跳过表格重建，内容变化时复用未变的行 DOM。行复用只限当前可见结果，不作为业务数据来源；编辑仍读取最新记录。不使用虚拟列表、全文索引或后台数据缓存。

无效状态不自动重置；提供原始数据导出及经确认的有效备份恢复，并在恢复事务中保留损坏原件。V1 没有虚构的旧版结构迁移；V1 校验和默认值补齐保持幂等，未知结构版本拒绝且保留原值。存储失败不显示成功。

## URL 策略与打开方式

仅支持 `https://chatgpt.com`，拒绝凭据、非默认端口、反斜线混淆、控制字符和其他协议 / 主机。通过 URL 对象解析，使用其规范化结果去重，不删除参数、片段、尾斜线，不把项目内部 `/c/` 链接改写为 `/c/`。

`/c/{id}` 建议为普通对话；`/g/g-p-…/project` 建议为项目；`/g/g-p-…/c/{id}` 建议为项目对话；普通 `/g/g-…` 建议为 GPT。未识别路径要求手动选择类型。上述路径仅是启发式，官方未承诺永久格式；不访问目标来判断类型。项目内对话若使用 `/c/`，用户可手动改成项目对话。

默认只在当前活动页仍可读且属于 ChatGPT 时替换该页；否则新建标签页。管理页通常是活动页，因此打开收藏会新建标签页。打开失败不写最近访问；成功打开后记录最近访问失败时显示部分成功，不重复打开链接。

## 账号历史整理

管理页的 `history.html` 独立于工具栏加载。`export-reader.js` 按 UTF-8 数据块检查 JSON 结构，只组装记录顶层允许的标量，跳过消息树和附件。`history.js` 合并分卷，核对链接，把带项目标识的对话与项目清单关联。当前支持文件根数组及带同名列表的对象。

`classifier.js` 把中文分词、汉字双字词和英文词转成 TF-IDF 向量，用最近邻给出文件夹建议。内置通用标题用于首次使用，已有文件夹名和收藏标题提供个人示例。低相似度或候选接近时建议未分类。项目名可作为新文件夹；具有相同项目标识的对话可复用该建议。模型不调用生成式服务。

预览保存在管理标签页内存。日期范围从本地日历起始的午夜计算至结束日的下一午夜。确认时仅发送需要变更的标题、安全链接、类型、目标文件夹及预览所见的 revision。后台一次写入，保留已有收藏的身份和用户元数据。导出日期不写入本地操作时间字段。

其他项目分别通过侧栏选择器、导出分卷或登录后的网页接口收集数据。这里采用主动选择导出目录的方式获取历史。[侧栏适配实例](https://github.com/ElectricGamer61/NestFolders/blob/f6a7df164575e409c24d1bcbf14731fc8aca4058/App/siteAdapter.js#L34-L46) · [导出项目映射实例](https://github.com/kweb-/ChatGPTDataExportParser/blob/6569c655a81feeef4fda1fee598e240ba88b6d23/parser/project_mapper.py#L17-L38) · [侧栏和账号数据的区别](https://help.openai.com/en/articles/10056348-finding-your-chats-projects-and-files-in-chatgpt)

## 安全和 UI 后续修改边界

DOM 使用 textContent / createElement。运行时仅 storage、activeTab；无 host_permissions、content_scripts、外部请求或网页注入。CSP 禁止网络连接和远程脚本，允许本地动态颜色样式。HTML / CSS / 图标可自由美化，但必须保留元素 ID、data-action 及可访问名称，或同步修改事件绑定。不得随 UI 优化擅改权限、URL 白名单、存储写入入口、完整导入校验、确认和冲突保护。

## 核实依据（2026-12-10）

- [Manifest V3](https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3)
- [Popup 尺寸与关闭](https://developer.chrome.com/docs/extensions/develop/ui/add-popup)
- [Action](https://developer.chrome.com/docs/extensions/reference/api/action)
- [activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab)
- [Tabs 权限](https://developer.chrome.com/docs/extensions/reference/api/tabs)
- [Storage 与配额](https://developer.chrome.com/docs/extensions/reference/api/storage)
- [Commands](https://developer.chrome.com/docs/extensions/reference/api/commands)
- [Worker 生命周期](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle)
- [CSP](https://developer.chrome.com/docs/extensions/reference/manifest/content-security-policy)
- [Projects 官方说明（未规定 URL 契约）](https://help.openai.com/en/articles/10169521-projects-in-chatgpt)

最低 Chrome 114：使用 MV3、原生 Promise 扩展 API、storage.local（该版起 10 MB），未使用较新版本的 action.openPopup。测试工具可用它呼出真实 Popup，但产品没有此 API 依赖。快捷键仅声明 `_execute_action`，不指定默认组合。
