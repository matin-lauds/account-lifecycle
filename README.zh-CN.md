# 账户生命周期管理

**简体中文** · [English](README.en.md)

一个无第三方依赖的 Node.js 状态机，覆盖账户暂停、申诉、恢复、凭证变更和关闭。它将**账户状态、会话有效性和操作权限**分开判断，并为每次成功的状态转换生成审计事件和待发送的通知。可直接使用[服务端模块](account-lifecycle/assets/account-lifecycle.cjs)，也可将 [Agent Skill](account-lifecycle/SKILL.md) 用于设计和审查现有系统。

## 快速验证一次暂停

在使用 Node.js 20 或更高版本的应用中安装模块。若已克隆本仓库，也可直接从仓库根目录运行示例。

```sh
npm install github:matin-lauds/account-lifecycle
```

将下面的代码保存为 `demo.cjs`，运行 `node demo.cjs`。所有身份、时间和会话均为模拟数据。真实系统必须由服务端验证身份并独立签发受限会话，不能从客户端提交的字段构造可信身份或替换旧会话的版本号。

```js
const {
  ACTIONS, ROUTES, createAccount, applyTransition, accessDecision, ownerStatus
} = require('account-lifecycle')

const now = 1_800_000_000_000
const account = createAccount('demo-owner')
const session = {
  authenticated: true, kind: 'normal', accountId: account.id,
  epoch: account.sessionEpoch, expiresAt: now + 60_000, revoked: false
}
const staff = {
  id: 'demo-reviewer', role: 'admin', scopes: ['account:suspend'],
  verified: true, stepUpVerified: true
}
const result = applyTransition(account, {
  type: ACTIONS.SUSPEND, suspensionId: 'case-01',
  reasonCode: 'policy_review', internalReason: 'Synthetic review note'
}, staff, { expectedRevision: account.revision, now })

const current = result.account
const support = {
  ...session, kind: 'support', epoch: current.sessionEpoch,
  suspensionId: 'case-01', supportRoutes: [ROUTES.STATUS]
}
const check = (state, proof, route) =>
  accessDecision(state, proof, { route, now })

console.log(check(account, session, ROUTES.BUSINESS).reason)
console.log(check(current, session, ROUTES.BUSINESS).reason)
console.log(check(current, support, ROUTES.BUSINESS).reason)
if (check(current, support, ROUTES.STATUS).allowed) {
  console.log(ownerStatus(current).status, current.revision,
    current.sessionEpoch, result.revokeSessions)
}
```

预期输出如下。

```text
allowed
stale-session
restricted-session
suspended 1 1 true
```

暂停前的业务访问通过。暂停后，原会话的 `epoch` 落后于当前账户的 `sessionEpoch`。新签发的受限会话只获准查询状态，访问业务路由仍被拒绝。最后一行表示账户已暂停、记录版本和会话版本都变为 1，应用需要撤销旧会话。

## 状态转换与权限

每次成功调用 `applyTransition` 都会生成新的账户快照，`revision` 加 1。仅当 `revokeSessions` 为 `true` 时，`sessionEpoch` 才加 1。因此，提交申诉与批准申诉对会话的影响不同。

| 操作常量 | 操作者与所需权限 | 状态变化 | 会话版本 |
| --- | --- | --- | --- |
| `SUSPEND` | 管理员 `account:suspend` | 正常 → 暂停，建立新的暂停事件 | +1 |
| `APPEAL` | 本人 `appeal:submit` | 保持暂停，向本次事件提交一条待审申诉 | 不变 |
| `DECIDE` | 管理员 `appeal:decide` | 批准时恢复正常，驳回时保持暂停 | 仅批准时 +1 |
| `REINSTATE` | 管理员 `account:reinstate` | 解除指定暂停，同时取消尚在等待的申诉 | +1 |
| `ROTATE` | 正常账户本人 `security:manage` 或管理员 `security:revoke` | 保留账户状态，使旧会话失效 | +1 |
| `CLOSE` | 关闭任务执行者 `closure-worker`，权限 `account:finalize-closure` | 正常或暂停 → 已关闭，取消待审申诉 | +1 |

除关闭任务执行者外，操作者均需通过近期二次验证。申诉绑定当前 `suspensionId`，每次暂停只接受一次申诉。审批还须匹配待审的 `appealId`。恢复账户后需要新会话，原有会话仍然失效。`closed` 是终态，应用应在独立的隐私与清理任务完成后才执行关闭。

## 模块接口

- `createAccount(id)` 创建 `active` 状态的内存快照，两个版本号初始均为 0。
- `applyTransition(account, action, trustedActor, { expectedRevision, now })` 返回 `account`、`event`、`notification`、`privateRecord` 和 `revokeSessions`。调用方负责持久化及执行副作用。
- `accessDecision(account, session, { route, now, requireStepUp, stepUpMaxAgeMs })` 返回 `{ allowed, reason }`。时间使用毫秒。启用二次验证时，默认允许的证明时长为 300,000 毫秒。
- `ownerStatus(account)` 仅返回状态、版本和有限的事件及申诉字段。先验证访问者身份并授权状态路由，再向本人展示。
- `ACTIONS`、`STATUS`、`ROUTES` 提供常量。ES 模块可默认导入 CommonJS 模块后解构使用。

### 如何处理拒绝与冲突

| 返回结果或异常 | 应用处理 |
| --- | --- |
| `LifecycleError.code` 为 `STALE_REVISION` | 重新读取快照和当前权限，确认原操作仍适用后再处理。 |
| `SUSPENSION_MISMATCH` 或 `APPEAL_NOT_PENDING` | 刷新当前案件和申诉状态，避免把旧决定应用到另一事件。 |
| `APPEAL_ALREADY_EXISTS` | 展示本次事件已有的申诉进度，保留原始记录。 |
| `stale-session` 或 `stale-support-session` | 停止受保护请求，重新认证并核对当前暂停事件。 |
| `step-up-required` | 完成本次操作需要的身份验证，再由服务端重新判定。 |

## 接入服务端

1. **核实操作者。** 从可信身份服务读取角色、权限、近期验证和当前会话。使用服务端路由常量，独立检查目标对象权限。暂停决定应依据已核实的业务规则，避免由单次工具拒绝或未经核实的推断触发。
2. **提交状态。** 在同一事务内锁定账户或按版本条件更新，校验事件归属、申诉唯一性和请求幂等性。保存状态、案件历史、审计事件与通知队列记录。内部备注 `privateRecord` 放入单独的受限存储。
3. **执行撤销。** 每次读取受保护的 API、数据库或对象存储时检查最新会话版本。通过身份服务撤销旧会话、刷新令牌和相关验证证明，失败时持久化重试。受限会话应短时有效，仅能访问明确授权的状态、申诉或隐私申请路由。
4. **投递与审计。** 用 `event.eventId` 关联审计记录与通知，按事件去重。实际邮件投递、限流、CSRF 防护和数据删除由应用实现。通知中不得包含内部备注或凭证。

[状态模型](account-lifecycle/references/state-model.md) · [会话控制](account-lifecycle/references/session-enforcement.md) · [持久化与并发](account-lifecycle/references/persistence.md) · [运营与处置](account-lifecycle/references/operations.md)

## 在编程助手中使用

在目标项目根目录按所在环境选择一组命令，安装 [Agent Skill](account-lifecycle/SKILL.md)。已有本地副本可跳过克隆，按实际位置调整复制路径。

**Bash**

```bash
git clone https://github.com/matin-lauds/account-lifecycle.git
mkdir -p .agents/skills
cp -R account-lifecycle/account-lifecycle .agents/skills/
```

**PowerShell**

```powershell
git clone https://github.com/matin-lauds/account-lifecycle.git
New-Item -ItemType Directory -Force .agents/skills | Out-Null
Copy-Item -Recurse account-lifecycle/account-lifecycle .agents/skills/
```

安装后应能找到 `.agents/skills/account-lifecycle/SKILL.md`。如需跨项目使用，将同一内层目录复制到 `~/.agents/skills/`。其他兼容的编程助手也可以导入该目录。在 Codex 中可以这样调用。

> $account-lifecycle 复用现有认证和数据库，检查暂停、申诉与恢复流程。验证旧会话失效，并补充两名管理员同时处理同一申诉的测试。

## 运行测试

在仓库根目录运行以下命令。

```sh
npm ci
npm test
```

[8 项单元测试](account-lifecycle/assets/account-lifecycle.test.cjs)使用合成身份，覆盖会话版本、路由范围、角色权限、申诉绑定、版本冲突、恢复与关闭，以及用户可见字段和审计事件。接入后请按[验证清单](account-lifecycle/references/verification.md)另行检查真实事务竞争、身份服务撤销、数据层权限和通知重试。

## 许可证

[MIT](LICENSE)。
