# 项目插件与公共能力

跨项目机制由独立包 `@ngt/server-plugins` 维护。先读[公共包索引](../../node_modules/@ngt/server-plugins/README.md)，再按各插件说明接入，公共实现不在本项目重复复制。

| 公共能力   | 导入入口                       | 使用说明                                                                              |
| ---------- | ------------------------------ | ------------------------------------------------------------------------------------- |
| 数据库注入 | @ngt/server-plugins/database   | [database](../../node_modules/@ngt/server-plugins/src/plugins/database/README.md)     |
| 对象存储   | @ngt/server-plugins/oss        | [oss](../../node_modules/@ngt/server-plugins/src/plugins/oss/README.md)               |
| 请求日志   | @ngt/server-plugins/logger     | [logger](../../node_modules/@ngt/server-plugins/src/plugins/logger/README.md)         |
| 分页       | @ngt/server-plugins/pagination | [pagination](../../node_modules/@ngt/server-plugins/src/plugins/pagination/README.md) |

以上相对链接在本项目根执行安装后可用。配置及依赖在 `src/global.ts` 显式组装，公共包不读取本项目环境或 schema。固定产物随模板保存在 vendor，独立克隆也能安装。

以下插件由具体项目自行维护，负责项目身份、结果码、路由及策略契约。

| 项目模块           | 本项目责任                           |
| ------------------ | ------------------------------------ |
| sessionAuth        | Session/Bearer 身份与公开作用域规则  |
| authorize          | 当前身份归属、实际资源授权与默认拒绝 |
| apiOrigin          | 项目网页来源与同源边界               |
| formatResponse     | 项目结果码、响应及错误映射           |
| i18n               | 项目公开语言字典及结果码 key         |
| idempotency        | 项目路由及响应契约相关的幂等策略     |
| listQueryWhitelist | 项目查询、排序、过滤与错误码约定     |

业务 service 使用 src/global.ts 的 createService 获得受保护边界。公开路由通过 publicPlugin 并逐路由声明 useAuth:false。资源修改先授权实际记录，客户端 ownerId 不作为可信归属。

- [结果码](../../docs/response-codes.md)
- [错误类型](../../docs/response-code-error.md)
- [语言资源](./i18n.md)
