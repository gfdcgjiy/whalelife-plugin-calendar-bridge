# 日历桥 calendar-bridge

导入 .ics 课表/考试/日程，按天或未来 N 天查询，关键词搜索，导出 .ics。数据保存在 data/calendar.json，最多 5000 条。v1 支持 VEVENT 单次日程、全天日程与常见折叠行；重复日程 RRULE 暂不展开，会在导入结果中提示跳过；CalDAV 双向同步后置。5 个模型工具：calendar_import / calendar_upcoming / calendar_day / calendar_search / calendar_remove；页面 /plugins/calendar-bridge/。

## 安装与使用

把发行包 .wlpkg.gz 通过 WhaleLife 控制台的插件管理安装并启用，打开左侧导航里的「日历桥」页面即可。本插件只使用 WhaleLife 公开契约（ctx.tools / ctx.web / ctx.config），不直接读写主干或其他插件数据。

## 测试

单元测试位于 tests/，使用：

```powershell
& 'C:\dafeiyu\tools\node24\node.exe' --test tests\model.test.ts
```

