# 账户生命周期管理

[English](README.md) · [简体中文](README.zh-CN.md)

一套可复用的 Agent Skill 与无运行时依赖的 Node.js 参考代码，用于账户状态控制、暂停、申诉、恢复、凭证变更后的会话撤销、管理员审计及安全通知。

项目独立于任何已部署应用。集成方使用自己的身份系统、权限、认证、数据库、业务规则和通知服务；示例仅包含合成数据。

## 功能

| 功能 | 说明 |
| --- | --- |
| 状态机 | 正常、暂停及终态关闭；明确限制各类状态转换，并将申诉绑定至对应暂停事件。 |
| 会话控制 | 验证已认证主体、过期时间、撤销状态、当前安全版本、路由范围及可选的近期二次验证凭据。 |
| 申诉 | 参考实现每次暂停仅允许一条申诉；审批或驳回必须关联当前案件；独立的管理员恢复流程。 |
| 审计和通知 | 生成带稳定标识的事件及通知记录，将私有备注与用户可见状态分离。 |
| 可复用 Skill | 结构化指令及实现、持久化、操作和验证参考。 |

## 1. 安装 Agent Skill

克隆至临时位置，然后将内层目录复制至目标项目的 `.agents/skills/`。

```bash
git clone https://github.com/auraliushale-rgb/account-lifecycle.git
mkdir -p .agents/skills
cp -R account-lifecycle/account-lifecycle .agents/skills/
```

Windows PowerShell：

```powershell
git clone https://github.com/auraliushale-rgb/account-lifecycle.git
New-Item -ItemType Directory -Force .agents/skills | Out-Null
Copy-Item -Recurse account-lifecycle/account-lifecycle .agents/skills/
```

若需要跨项目安装，可将包含 `SKILL.md` 的内层 `account-lifecycle` 文件夹复制至 `~/.agents/skills/`。调用：

```text
$account-lifecycle
```

示例指令：“使用 account-lifecycle Skill 为当前项目实现账户暂停、申诉和安全会话失效功能，复用已有的认证及数据库。”

其他支持 Agent Skills 目录格式的助手，可以根据自身安装说明导入相同的内层目录。

## 2. 在应用中调用参考模块

环境要求：Node.js 20 或以上，不需要第三方运行时依赖。

```bash
npm install github:auraliushale-rgb/account-lifecycle
```

CommonJS：

```js
const {
  createAccount, ACTIONS, ROUTES, applyTransition, accessDecision, ownerStatus
} = require('account-lifecycle');
```

ES Module 可以导入 CommonJS 的默认命名空间，再解构相关导出。

### 账户状态转换

```js
const account = createAccount('synthetic-user');
const staff = {
  id: 'synthetic-staff',
  role: 'admin',
  verified: true,
  stepUpVerified: true,
  scopes: ['account:suspend']
};
const result = applyTransition(account, {
  type: ACTIONS.SUSPEND,
  suspensionId: 'synthetic-incident',
  reasonCode: 'policy_review',
  internalReason: 'Synthetic review note'
}, staff, { expectedRevision: account.revision, now: Date.now() });

console.log(result.account.status); // suspended（暂停）
console.log(result.revokeSessions); // true（需要撤销会话）
console.log(ownerStatus(result.account)); // 受限的所有者状态视图
```

这只是内存示例。不得使用未经验证的客户端 JSON 构造可信操作者。实际使用时应先认证并授权操作者，在事务中加载当前状态、验证权限与近期认证证明，通过版本比较更新持久化状态，记录事件历史、审计及通知队列，并使旧会话失效。本模块仅返回状态变更建议，不是持久化系统或认证服务。

### 访问决策

```js
const now = Date.now();
const freshSession = {
  authenticated: true,
  accountId: result.account.id,
  expiresAt: now + 60000,
  revoked: false,
  epoch: result.account.sessionEpoch,
  kind: 'normal',
  assuredAt: now
};
const decision = accessDecision(result.account, freshSession, {
  route: ROUTES.BUSINESS, now
});
// 处于暂停状态的账户无法访问普通业务功能。
```

会话必须来自可信服务端的认证结果。账户状态、前端页面跳转或有效令牌本身都不足以授权，仍需在对象层及数据存储层实施权限控制。

## 3. API

- `createAccount(id)`：创建版本与安全版本均为零的初始正常账户快照，用于参考示例。
- `applyTransition(account, action, trustedActor, { expectedRevision, now })`：返回账户变更建议、审计事件、通知、私有记录及会话撤销标志。权限或状态不合法、版本过旧时抛出 `LifecycleError`。
- `accessDecision(account, session, { route, now, requireStepUp, stepUpMaxAgeMs })`：返回受限访问决策；账户或会话数据无效时默认拒绝。
- `ownerStatus(account)`：只投影特定状态及申诉字段，必须先验证账户所有者对状态接口的访问权限。
- `STATUS`、`ROUTES`、`ACTIONS`、`LifecycleError`：导出的常量和错误类型。

## 4. 集成边界

模块不会连接身份提供方、数据库或邮件服务。集成应用需要实现：

- 真实身份认证、管理员权限及近期二次验证；
- 对所有受保护路由及直接数据或存储访问进行服务端控制；
- 加锁或版本比较的事务更新、暂停及申诉唯一约束、幂等处理和不可任意修改的审计／通知记录；
- 身份提供方会话和刷新令牌撤销、受限支持授权安全、CSRF 及限流；
- 独立的已验证隐私及删除工作流与真实通知投递。

不要因为普通工具拒绝或未经证实的推断就自动暂停用户。应采用适合应用及相关义务的管理和申诉规则。这是参考代码，而非完整系统级安全认证。

## 5. 仓库结构

```text
account-lifecycle/
  SKILL.md
  assets/
    account-lifecycle.cjs
    account-lifecycle.test.cjs
  references/
    state-model.md
    session-enforcement.md
    persistence.md
    operations.md
    verification.md
README.md
README.zh-CN.md
package.json
package-lock.json
LICENSE
```

详见 [Skill](account-lifecycle/SKILL.md)、[状态模型](account-lifecycle/references/state-model.md)、[会话控制](account-lifecycle/references/session-enforcement.md)、[持久化](account-lifecycle/references/persistence.md)、[操作指南](account-lifecycle/references/operations.md) 及[验证清单](account-lifecycle/references/verification.md)。

## 6. 测试

```bash
npm ci
npm test
```

内置测试使用合成身份，覆盖访问控制、特权角色、安全版本失效、暂停后的受限支持、申诉绑定、旧版本请求、恢复、关闭及安全的状态和事件投影。测试不会执行真实数据库事务、发送邮件或验证身份提供方的真实会话，集成后应另行进行端到端检查。

## 许可证

本项目采用 [MIT 许可证](LICENSE)。
