# 主机资源监控告警阈值调研

> 调研日期：2026-03-09  
> 范围：CPU / 内存 / 磁盘使用率的 Warning·Critical（或同类两档/三档）百分比惯例；并对照绝对可用空间阈值。  
> 原则：优先一手来源（官方文档、官方模板、产品默认配置）；找不到则标明「未找到官方默认」，不编造。

---

## 1. 结论摘要（产品决策）

1. **行业主流不是 60/85。** 主流开源监控与云厂商更常把「告警级」放在 **约 80%–90%**（警告）与 **约 90%–95%+**（严重）；Prometheus node-mixin、Dynatrace 磁盘甚至更靠后（可用空间 <5% / <3%，约等于已用 >95% / >97%）。
2. **当前产品的 60/85 偏激进、易吵。** 尤其内存（Linux 常年偏高）与大容量磁盘，60% 警告会长期黄灯，不符合「冷静、少打扰的机柜面板」调性。
3. **用户倾向的 80/95 更贴近行业「少打扰」一端。** 磁盘两档在 Zabbix / Checkmk / Datadog 教程里常见 **80/90（已用）**；把危险档提到 **95%** 则更接近 Prometheus / Dynatrace / Checkmk magic factor 对大盘的处理，适合全局固定、不可按主机调优的桌面面板。
4. **云厂商对 CPU 常给单档推荐约 80%（AWS / Azure AMBA），不是 60%。** Google Cloud 示例与 Prometheus / Zabbix 则更常写 **90%** 持续一段时间才告警。
5. **磁盘除百分比外，绝对可用空间阈值确实有先例。** New Relic 建议「已用 >90% **或** 可用 <1GB」；Nagios 支持库示例用过 **10GB / 5GB**；Azure 官方基线更偏百分比（数据盘可用 <10%、系统盘 <20%）。产品现有 **≤20GB 警告 / ≤10GB 危险** 比 New Relic 更早提醒，作为百分比的补充合理。
6. **SRE 不规定统一百分比。** Google SRE 强调 saturation 与「未满即可能降级」，阈值应由负载测试得出；文档示例常出现约 **80%** 作为可靠运行的目标利用率上限，而不是 60%。

---

## 2. 各厂商 / 项目阈值表

说明：

- 「已用 %」= utilization / used；「可用 %」= free / available。换算：可用 20% ≈ 已用 80%。
- 许多产品只有**单档**告警（无有 Warning 或仅有一条 Critical），表中会如实标注。
- Severity 名称按原文（Warning / Average / Critical / info 等）。

### 2.1 Zabbix（官方 Linux 模板）

| 指标 | 警告 | 危险 / 严重 | 备注 | 来源 |
|------|------|-------------|------|------|
| CPU 利用率 | **≥90%** 持续 5m → Severity **Warning** | 模板**无第二档百分比** | 宏 `{$CPU.UTIL.CRIT}` 默认 `90`；触发器名虽含 Crit 宏，优先级为 Warning | [Linux by Zabbix agent README](https://github.com/zabbix/zabbix/blob/master/templates/os/linux/README.md) |
| 内存利用率 | **≥90%** 持续 5m → **Average** | 无第二档百分比 | 宏 `{$MEMORY.UTIL.MAX}`=`90` | 同上 |
| 可用内存（绝对） | — | **&lt;20M** 持续 5m → **Average** | 宏 `{$MEMORY.AVAILABLE.MIN}`=`20M` | 同上 |
| 文件系统已用 | **≥80%** → Warning | **≥90%** → Average | 宏 `{$VFS.FS.PUSED.MAX.WARN}`=`80`，`{$VFS.FS.PUSED.MAX.CRIT}`=`90` | 同上 |
| inode 可用 | 可用 **&lt;20%** → Warning | 可用 **&lt;10%** → Average | 宏 `{$VFS.FS.INODE.PFREE.MIN.WARN/CRIT}` | 同上 |

Windows 官方模板同样：CPU `{$CPU.UTIL.CRIT}`=`90`，内存 `{$MEMORY.UTIL.MAX}`=`90`（见 [Zabbix Windows integration](https://www.zabbix.com/integrations/windows)）。

### 2.2 Prometheus / node_exporter mixin（官方 node-mixin）

| 指标 | 警告 | 危险 / 严重 | 备注 | 来源 |
|------|------|-------------|------|------|
| CPU 高使用 | **&gt;90%** 持续 15m | — | 默认 severity=`info`；`cpuHighUsageThreshold: 90` | [config.libsonnet](https://github.com/prometheus/node_exporter/blob/master/docs/node-mixin/config.libsonnet)、[alerts.libsonnet](https://github.com/prometheus/node_exporter/blob/master/docs/node-mixin/alerts/alerts.libsonnet) |
| 内存高使用 | **&gt;90%** 持续 15m | — | severity=`warning`；`memoryHighUtilizationThreshold: 90` | 同上 |
| 文件系统即将耗尽（预测） | 可用 **&lt;40%** 且预测 24h 内耗尽 | 可用 **&lt;20%** 且预测 4h 内耗尽 | `fsSpaceFillingUpWarning/CriticalThreshold` | 同上 |
| 文件系统几乎耗尽（当前） | 可用 **&lt;5%** | 可用 **&lt;3%** | 约等于已用 **&gt;95% / &gt;97%** | 同上 |

kube-prometheus-stack 默认规则与上述一致（CPU/内存 &gt;90%），见 [node-exporter.yaml](https://github.com/prometheus-community/helm-charts/blob/main/charts/kube-prometheus-stack/templates/prometheus/rules-1.14/node-exporter.yaml)。

### 2.3 Datadog

| 指标 | 警告 | 危险 / 严重 | 备注 | 来源 |
|------|------|-------------|------|------|
| 磁盘已用（入门教程示例） | **&gt;0.8（80%）** | **&gt;0.9（90%）** | 官方 Getting Started 示例，非强制全局默认 | [Getting Started with Monitors](https://docs.datadoghq.com/getting_started/monitors/) |
| Kubernetes 节点磁盘（Recommended Monitor 文中示例） | **&gt;85%** | **&gt;88%** | 博客截图说明；属推荐监视器预填值示例 | [Recommended Monitors 博客](https://www.datadoghq.com/blog/datadog-recommended-monitors/) |
| 主机 CPU / 内存通用默认 | **未找到官方默认** | **未找到官方默认** | 有 Automatic / Recommended Monitors，但公开文档未给出统一主机 CPU/内存数字阈值 | [Monitor Best Practices](https://docs.datadoghq.com/monitors/guide/monitor_best_practices/) 等 |

### 2.4 New Relic

| 指标 | 警告 | 危险 / 严重 | 备注 | 来源 |
|------|------|-------------|------|------|
| CPU | — | **&gt;80%** 持续 5 分钟 | Scorecard / 成熟度文档中的「essential」建议 | [L1 Infrastructure alert coverage](https://docs.newrelic.com/docs/new-relic-solutions/observability-maturity/business-uptime/l1-infrastructure-alert-coverage/) |
| 内存 | — | **&gt;85%** 持续 5 分钟 | 同上 | 同上 |
| 磁盘 | — | **已用 &gt;90%** **或** **可用 &lt;1GB** | 百分比与绝对空间二选一逻辑 | 同上 |

注：这是官方成熟度/覆盖率指南中的推荐值，不是安装后不可改的硬编码默认引擎阈值。

### 2.5 Dynatrace

| 指标 | 警告 | 危险 / 严重 | 备注 | 来源 |
|------|------|-------------|------|------|
| CPU 饱和 | — | 平均 CPU **&gt;95%**（30 个 10s 窗口中 18 个违规） | 默认资源事件 | [Resource events](https://docs.dynatrace.com/docs/dynatrace-intelligence/root-cause-analysis/event-analysis-and-correlation/event-categories/resource-events) |
| 内存饱和（Linux/AIX） | — | 使用率 **&gt;80%** **且** page fault **&gt;20/s**（同窗口逻辑） | 需同时满足页错误条件，非纯百分比 | 同上 |
| 内存饱和（Windows） | — | 使用率 **&gt;90%** **且** page fault **&gt;100/s** | 同上 | 同上 |
| 磁盘空间不足 | — | 可用空间 **&lt;3%** | 约已用 **&gt;97%** | 同上 |

### 2.6 AWS CloudWatch

| 指标 | 警告 | 危险 / 严重 | 备注 | 来源 |
|------|------|-------------|------|------|
| EC2 `CPUUtilization` | — | 推荐阈值 **80** | 文中说明典型可设 **70–80%**，按负载调整；需 3/3 个 300s 点 | [Recommended alarms (Classic)](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Best_Practice_Recommended_Alarms_AWS_Services.html) |
| ECS / Task CPU | — | 推荐 **80**（文中亦写约 80–85%） | 同上 | 同上 |
| RDS CPU（PromQL 推荐告警） | — | **&gt;90** | [Recommended PromQL alarms](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Recommended_PromQL_Alarms.html) |
| 主机内存 / 磁盘已用 % 通用默认 | **未找到官方默认** | **未找到官方默认** | EC2 主机客户机磁盘需 CloudWatch Agent 等；推荐告警目录以服务指标为主 | 同上 |

### 2.7 Azure Monitor

| 指标 | 警告 | 危险 / 严重 | 备注 | 来源 |
|------|------|-------------|------|------|
| VM Percentage CPU（AMBA 服务页） | — | threshold **80** | Azure Monitor Baseline Alerts | [AMBA virtualMachines](https://azure.github.io/azure-monitor-baseline-alerts/services/Compute/virtualMachines/) |
| VM High CPU（AMBA-ALZ 模式表） | **&gt;85**（Severity Warning） | — | 订阅级策略表 | [AMBA Alerts Details](https://azure.github.io/azure-monitor-baseline-alerts/patterns/alz/getting-started/Alerts-Details/index.html) |
| 数据盘可用空间 % | — | 可用 **&lt;10%** | Log Alert threshold `10` | [AMBA virtualMachines](https://azure.github.io/azure-monitor-baseline-alerts/services/Compute/virtualMachines/) |
| OS 盘可用空间 % | — | 可用 **&lt;20%** | threshold `20` | 同上 |
| 绝对 GB 官方基线 | **未找到官方默认** | **未找到官方默认** | Microsoft Q&A 工程师示例用过 20GB/10GB 查询，**非**产品默认模板 | [Q&A 示例](https://learn.microsoft.com/en-us/answers/questions/165893/help-to-set-up-azure-alert-for-disk-space-alert-wh) |

### 2.8 Google Cloud Monitoring

| 指标 | 警告 | 危险 / 严重 | 备注 | 来源 |
|------|------|-------------|------|------|
| GCE CPU（文档 JSON 示例） | — | **&gt;90%** 持续 15 分钟 | 示例策略，非全产品强制默认 | [Alerting policies in JSON](https://docs.cloud.google.com/monitoring/alerts/policies-in-json) |
| 可用磁盘（同页叙述示例） | — | 可用 **&lt;10%** | 文中举例说明阈值策略用途 | 同上 |
| Filestore 预测告警示例 | — | 可用百分比阈值 **20**（含 1h 预测） | 示例 | 同上 |
| 通用主机内存默认 | **未找到官方默认** | **未找到官方默认** | — | — |

### 2.9 Nagios / Monitoring Plugins

| 指标 | 警告 | 危险 / 严重 | 备注 | 来源 |
|------|------|-------------|------|------|
| `check_disk` | **插件无内置默认**；须显式 `-w/-c` | 同左 | 阈值按**剩余空间**理解 | [check_disk man](https://www.monitoring-plugins.org/doc/man/check_disk.html) |
| 磁盘（Nagios 支持库示例） | 剩余 **10%** / **10GB** | 剩余 **5%** / **5GB** | 支持文章示例，不是插件硬编码 | [Nagios KB Disk Space Checks](https://support.nagios.com/kb/article.php?id=770) |

### 2.10 Icinga 2（ITL 默认）

| 指标 | 警告 | 危险 / 严重 | 备注 | 来源 |
|------|------|-------------|------|------|
| disk（Linux，`disk_wfree`/`disk_cfree`） | 剩余 **20%**（≈已用 80%） | 剩余 **10%**（≈已用 90%） | ITL 文档默认 | [Icinga Template Library](https://icinga.com/docs/icinga-2/latest/doc/10-icinga-template-library/) |
| disk-windows | 剩余 **20%** | 剩余 **10%** | 同上 | 同上 |
| disk-smb（已用） | 已用 **85%** | 已用 **95%** | 同上 | 同上 |
| memory-windows（按剩余） | 剩余 **10%**（≈已用 90%） | 剩余 **5%**（≈已用 95%） | 同上 | 同上 |
| nscp-local-cpu | 已用 **80%** | 已用 **90%** | 同上 | 同上 |
| nscp-local-memory（used 模式） | 已用 **80%** | 已用 **90%** | free 模式则为剩余 20/10 | 同上 |

### 2.11 Checkmk

| 指标 | 警告 | 危险 / 严重 | 备注 | 来源 |
|------|------|-------------|------|------|
| 文件系统已用 | **80%** | **90%** | 官方文档明确默认 | [Fine-tuning the monitoring](https://docs.checkmk.com/latest/en/intro_finetune.html) |
| 大磁盘（Magic factor 说明） | 可自动抬高到约 **95%** 等 | 同步抬高 | 参考大小默认 20 GiB、factor 0.8 | [Best practices](https://docs.checkmk.com/latest/en/intro_bestpractise.html) |
| Linux CPU utilization | **默认不告警（恒 OK）** | — | 需规则「CPU utilization on Linux/UNIX」才设档 | [kernel_util integration](https://checkmk.com/integrations/kernel_util) |
| Windows CPU（历史变更） | 曾改为 **90%** | **95%** | Werk #6394；此前等价「无级别」 | [Werk #6394](https://checkmk.com/werk/6394) |
| CPU load（每核） | load **5** | load **10** | 视频教程口述默认；非利用率 % | [Working with rules & setting thresholds](https://checkmk.com/videos/ep-8-p1-working-with-rules-and-setting-thresholds) |

### 2.12 LibreNMS

| 指标 | 警告 | 危险 / 严重 | 备注 | 来源 |
|------|------|-------------|------|------|
| Processor | 默认 **75%**（单档 warn） | **无官方 Critical 百分比档** | `processor.default_perc_warn` | [Configuration](https://docs.librenms.org/Support/Configuration/)、[Processor.php](https://github.com/librenms/librenms/blob/master/LibreNMS/Device/Processor.php) |
| Storage | 默认 **60%**（单档 warn） | **无官方 Critical 百分比档** | `storage_perc_warn`；社区长期认为 60% 过低，改 95% 的 PR 未作为默认合入 | [Configuration](https://docs.librenms.org/Support/Configuration/)、[PR #7974](https://github.com/librenms/librenms/pull/7974) |
| Memory | 按 OS/mempool 发现；Linux 物理内存等可很高（如讨论中的 99%） | 无统一全局两档 | 发现配置 `warn_percent` | [Mem/CPU Information](https://docs.librenms.org/Developing/os/Mem-CPU-Information/)、[PR #10618](https://github.com/librenms/librenms/pull/10618) |

### 2.13 SRE / 运维指南（非产品默认模板）

| 来源 | 说法 | 是否给出固定 % | 链接 |
|------|------|----------------|------|
| Google SRE Book（Four Golden Signals · Saturation） | 许多系统在 **达到 100% 利用率之前** 就会性能下降；需要 utilization target；也强调「磁盘即将写满」类预测 | **无统一 CPU/内存/磁盘告警百分比** | [Monitoring Distributed Systems](https://sre.google/sre-book/monitoring-distributed-systems/) |
| SRE Best Practices for Capacity Management | Target utilization = 仍能可靠运行的最高利用率；峰值也不应冲到 100%；文中举例某服务在监控测到约 **80%** 开始异常则把目标定为 80% | **示例 80%，非规范强制** | [PDF](https://static.googleusercontent.com/media/sre.google/en/static/pdf/login_winter20_10_torres.pdf) / [研究页](https://research.google/pubs/sre-best-practices-for-capacity-management/) |
| Google Cloud 负载测试指南 | 最优利用率因应用而异，可远低于 100%；举例峰值内存 **80%** 比 **99%** 更能扛毛刺 | **示例** | [Load testing backend services](https://cloud.google.com/load-balancing/docs/backend-service-load-testing) |

---

## 3. 「60/85」与「80/95」对照评价

| 维度 | 当前 **60 / 85** | 用户倾向 **80 / 95** |
|------|------------------|----------------------|
| 与行业主流对齐 | **偏早、偏吵**。几乎没有主流主机模板把 Warning 定在 60% 已用（LibreNMS storage 的 60% 反而是被社区吐槽的例外）。Critical/危险 85% 也早于 Zabbix/Checkmk 磁盘的 90% 与 Prometheus 的 ~95%+。 | **更贴近「少打扰」集群**。警告 80% ≈ Zabbix/Checkmk/Icinga（剩余 20%）/Datadog 磁盘教程；危险 95% ≈ Prometheus 几乎耗尽、Dynatrace 磁盘、Icinga SMB、Checkmk 大盘 magic 后的区间。 |
| CPU | 60% 警告对批处理/编译机极易误报；AWS/Azure 推荐单档约 80%，Zabbix/Prometheus 约 90%。 | 80% 警告与云推荐起点一致；95% 危险接近 Dynatrace/现代「近饱和」告警。 |
| 内存 | 60% 对 Linux 几乎不可用（cache/buffer 观感、或真实已用也常高于 60%）。行业要么 90%（Zabbix/Prometheus），要么带 page-fault 条件（Dynatrace）。 | 仍可能对「故意高水位」内存服务偏紧，但远好于 60%；与 New Relic 85%、Dynatrace Linux 80%（另加页错误）同量级。 |
| 磁盘 % | 60/85 会让半满盘长期警告。 | 80/95 对「全局固定、UI 同档」更合适；若选 80/90 则与 Zabbix/Checkmk 默认完全同构。 |
| 适合机柜面板调性 | 不符合「冷静、运维向、少打扰」。 | **符合**：黄灯表示「该留意」，红灯表示「接近不可逆饱和」。 |

**结论：** 若只能二选一，**80/95 比 60/85 更贴近行业，也更适合本产品。** 60/85 缺少一手来源背书。

---

## 4. 磁盘绝对可用空间阈值的行业对照

| 来源 | 警告 | 危险 / 建议动作点 | 性质 | 链接 |
|------|------|-------------------|------|------|
| 本产品现状 | **≤20GB** | **≤10GB** | 产品既有规则 | — |
| New Relic 指南 | — | 可用 **&lt;1GB**（与已用 &gt;90% 并列） | 官方成熟度建议 | [L1 Infrastructure alert coverage](https://docs.newrelic.com/docs/new-relic-solutions/observability-maturity/business-uptime/l1-infrastructure-alert-coverage/) |
| Nagios 支持库示例 | 剩余 **10GB** | 剩余 **5GB** | 示例命令，非插件默认 | [KB #770](https://support.nagios.com/kb/article.php?id=770) |
| Zabbix | 内存可用 **&lt;20M**（非磁盘） | — | 绝对阈值用在内存 | [Linux template](https://github.com/zabbix/zabbix/blob/master/templates/os/linux/README.md) |
| Azure AMBA | **未找到官方 GB 默认**；给的是可用 **&lt;10% / &lt;20%** | — | 官方基线 | [AMBA VM](https://azure.github.io/azure-monitor-baseline-alerts/services/Compute/virtualMachines/) |
| Microsoft Q&A 示例查询 | 示例常写 **20GB** | 也可改 **10GB** | 工程师答疑示例，**非**正式默认模板 | [Q&A](https://learn.microsoft.com/en-us/answers/questions/165893/help-to-set-up-azure-alert-for-disk-space-alert-wh) |
| Prometheus node-mixin | 以 **可用 %** 与预测为主 | 无固定 GB 默认 | 官方 mixin | [config.libsonnet](https://github.com/prometheus/node_exporter/blob/master/docs/node-mixin/config.libsonnet) |
| Checkmk | 强调大盘上纯百分比不好用，提供 **Dynamic levels / Magic factor**（参考 20 GiB） | — | 官方最佳实践 | [Best practices](https://docs.checkmk.com/latest/en/intro_bestpractise.html) |

**对照结论：**

- 行业**更普遍**用「剩余百分比」或「预测耗尽时间」，而不是统一 GB。
- 一旦采用绝对阈值，**10GB / 5GB**（Nagios 示例）与 **1GB**（New Relic）都比产品的 20/10 **更晚**告警。
- 在百分比已提高到 80/95 的前提下，保留 **20GB / 10GB** 作为「小盘或仍有绝对余量要求」的安全网，仍然合理，且偏保守（更早提醒），与面板「看得见风险」不冲突；若追求极致少打扰，可考虑改为 **10GB / 5GB**，但非必须。

---

## 5. 推荐方案

### 5.1 主推荐（符合少打扰机柜面板）

| 档位 | 百分比（CPU / 内存 / 磁盘共用） | 磁盘绝对可用（建议保持） |
|------|----------------------------------|--------------------------|
| 警告 | **≥ 80%** | **≤ 20GB** |
| 危险 | **≥ 95%** | **≤ 10GB** |

**理由：**

1. 警告 80%：与 Zabbix/Checkmk/Icinga 磁盘警告、AWS/Azure CPU 推荐起点、Icinga NSClient CPU/内存 80 对齐，告别 60% 长期黄灯。
2. 危险 95%：比 90% 更少打扰，贴近 Prometheus「几乎耗尽」、Dynatrace 磁盘、Checkmk 大盘抬升后的实践；适合**全局固定、UI Meter 同档、用户不可调**的产品约束。
3. 与用户已倾向的 80/95 一致，调研支持「改」而非「维持 60/85」。
4. 绝对空间 20/10 继续补百分比在超大盘上「95% 仍剩很多」、在小盘上「百分比已高但 GB 仍够用」两类盲区。

### 5.2 可选折中（若希望危险档更早）

| 方案 | 警告 | 危险 | 何时选用 |
|------|------|------|----------|
| **80 / 90** | 80% | 90% | 希望与 Zabbix/Checkmk/Datadog 磁盘教程**完全同构**；危险稍早 |
| **75 / 90** | 75% | 90% | 略接近 LibreNMS CPU 75% warn，但仍偏吵于主推荐 |
| **80 / 95**（主推） | 80% | 95% | 默认选择 |
| **70 / 90** | 70% | 90% | 仅当刻意要比云厂商「更敏感」；对机柜面板仍可能偏闹 |

**不推荐维持 60/85**，也**不建议**把警告降到 70% 以下作为全局固定默认。

### 5.3 实现时注意（调研侧提示，非改码）

- 行业告警几乎都带 **持续时间**（Zabbix 5m、Prometheus 15m、New Relic 5m、Dynatrace 滑动窗口）。若 UI Meter 是瞬时上色、告警也是瞬时，95% 仍可能因毛刺闪红——产品若只能固定阈值，至少应在告警通道保留短时抑制/持续条件（若已有则保持）。
- 内存若统计口径含 cache，阈值观感会与「真正压力」偏离；这是口径问题，不是再把阈值降回 60% 能解决的。

---

## 6. 参考来源列表

每条主张均可回链到下列一手或官方材料：

1. Zabbix Linux 模板 README（宏与触发器）：https://github.com/zabbix/zabbix/blob/master/templates/os/linux/README.md  
2. Zabbix Windows 集成页：https://www.zabbix.com/integrations/windows  
3. Prometheus node_exporter mixin 配置：https://github.com/prometheus/node_exporter/blob/master/docs/node-mixin/config.libsonnet  
4. Prometheus node_exporter mixin 告警：https://github.com/prometheus/node_exporter/blob/master/docs/node-mixin/alerts/alerts.libsonnet  
5. kube-prometheus-stack node-exporter 规则：https://github.com/prometheus-community/helm-charts/blob/main/charts/kube-prometheus-stack/templates/prometheus/rules-1.14/node-exporter.yaml  
6. Datadog Getting Started with Monitors（磁盘 0.8 / 0.9 示例）：https://docs.datadoghq.com/getting_started/monitors/  
7. Datadog Recommended Monitors 博客（K8s 磁盘 85% / 88% 示例）：https://www.datadoghq.com/blog/datadog-recommended-monitors/  
8. New Relic L1 Infrastructure alert coverage：https://docs.newrelic.com/docs/new-relic-solutions/observability-maturity/business-uptime/l1-infrastructure-alert-coverage/  
9. Dynatrace Resource events：https://docs.dynatrace.com/docs/dynatrace-intelligence/root-cause-analysis/event-analysis-and-correlation/event-categories/resource-events  
10. AWS CloudWatch Recommended alarms：https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Best_Practice_Recommended_Alarms_AWS_Services.html  
11. AWS CloudWatch Recommended PromQL alarms：https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Recommended_PromQL_Alarms.html  
12. Azure Monitor Baseline Alerts · virtualMachines：https://azure.github.io/azure-monitor-baseline-alerts/services/Compute/virtualMachines/  
13. Azure Monitor Baseline Alerts · Alerts Details：https://azure.github.io/azure-monitor-baseline-alerts/patterns/alz/getting-started/Alerts-Details/index.html  
14. Google Cloud Monitoring · policies in JSON：https://docs.cloud.google.com/monitoring/alerts/policies-in-json  
15. Monitoring Plugins `check_disk`：https://www.monitoring-plugins.org/doc/man/check_disk.html  
16. Nagios Support KB Disk Space Checks：https://support.nagios.com/kb/article.php?id=770  
17. Icinga 2 Template Library：https://icinga.com/docs/icinga-2/latest/doc/10-icinga-template-library/  
18. Checkmk Fine-tuning：https://docs.checkmk.com/latest/en/intro_finetune.html  
19. Checkmk Best practices（magic factor）：https://docs.checkmk.com/latest/en/intro_bestpractise.html  
20. Checkmk kernel_util：https://checkmk.com/integrations/kernel_util  
21. Checkmk Werk #6394：https://checkmk.com/werk/6394  
22. LibreNMS Configuration：https://docs.librenms.org/Support/Configuration/  
23. LibreNMS Processor 发现默认 75：https://github.com/librenms/librenms/blob/master/LibreNMS/Device/Processor.php  
24. Google SRE Book · Monitoring Distributed Systems：https://sre.google/sre-book/monitoring-distributed-systems/  
25. SRE Best Practices for Capacity Management（PDF）：https://static.googleusercontent.com/media/sre.google/en/static/pdf/login_winter20_10_torres.pdf  
26. Google Cloud load testing guidelines：https://cloud.google.com/load-balancing/docs/backend-service-load-testing  

---

## 附录：快速对照（已用 %）

| 产品 | CPU | 内存 | 磁盘 |
|------|-----|------|------|
| Zabbix | 90（单档 Warning） | 90（单档） | 80 / 90 |
| Prometheus node-mixin | 90（info） | 90（warning） | 可用 &lt;5% / &lt;3%（≈已用 95 / 97） |
| Datadog（文档示例） | 未找到官方默认 | 未找到官方默认 | 80 / 90（教程）；K8s 示例 85 / 88 |
| New Relic（指南） | 80 | 85 | 90 或 &lt;1GB |
| Dynatrace | 95 | 80+页错误（Linux）/ 90+页错误（Win） | 可用 &lt;3% |
| AWS EC2 推荐 | 80（单档） | 未找到 | 未找到通用 % 默认 |
| Azure AMBA | 80 或 85 | 未找到通用 | 可用 &lt;10%（数据盘）/ &lt;20%（OS） |
| GCP 文档示例 | 90 | 未找到 | 可用 &lt;10%（叙述示例） |
| Icinga disk | — | Win 剩余 10/5；NSCP 已用 80/90 | 剩余 20/10（≈已用 80/90） |
| Checkmk FS | Linux 默认不告警 | — | 80 / 90 |
| LibreNMS | warn 75 | 因 OS 而异 | warn 60（单档，偏噪） |
| **本产品现状** | **60 / 85** | **60 / 85** | **60 / 85** + 20GB/10GB |
| **本调研推荐** | **80 / 95** | **80 / 95** | **80 / 95** + 保持 20GB/10GB |
