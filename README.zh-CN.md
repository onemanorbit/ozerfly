# 开源的 Skydive 替代方案。选择你自己的模型。

[English](README.md) | **简体中文** | [日本語](README.ja.md) | [Español](README.es.md)

![Ozerfly 的工作原理（示意图）](docs/ozerfly-how-it-works.gif)

Ozerfly 是一个桌面智能体：你输入一个任务，它查看你的屏幕，替你点击和输入，通常不会停下来询问，但在发送、删除或付款等敏感操作前会暂停等待确认。它可运行在 Linux（X11）、Windows 和 macOS 上，并可使用任何兼容 OpenAI 的模型——OpenAI、OpenRouter、Groq、NVIDIA NIM 或你自己的端点。无需 ChatGPT 订阅。

> Ozerfly 是一个独立项目，与 OpenAI 无关联，也未获 OpenAI 认可或背书。Skydive 是 OpenAI 的产品。

[![CI](https://github.com/onemanorbit/ozerfly/actions/workflows/ci.yml/badge.svg)](https://github.com/onemanorbit/ozerfly/actions/workflows/ci.yml)
[![Licence: Apache-2.0](https://img.shields.io/badge/licence-Apache--2.0-blue.svg)](LICENSE)

## 安装

从 [Releases](https://github.com/onemanorbit/ozerfly/releases) 下载构建（每次发布都会附带校验和）：

| 系统 | 文件 | 状态 |
| --- | --- | --- |
| Linux (X11) | `Ozerfly-*.AppImage` — `chmod +x` 后运行 | 实验性（在 X11 虚拟显示上经过 CI 测试，包括真实截图/输入测试） |
| Linux (Wayland) | 暂不支持；请使用 X11 会话 | 计划中 |
| Windows | `Ozerfly-Setup-*.exe` | 实验性（经过 CI 测试，包括真实输入测试） |
| macOS | Intel Mac 构建（`Ozerfly-*.dmg` / `Ozerfly-*.zip`） | 实验性（在 CI 中构建，未签名，尚未在 Apple 芯片 Mac 上测试）；Apple 芯片构建即将推出 |

安装包文件名不含空格，`checksums.txt` 会准确列出每个发布文件名及其 SHA-256 哈希。

然后：选择提供商，粘贴 API 密钥（使用操作系统钥匙串加密保存），选择支持视觉的模型，然后输入任务。

**早期版本：已在 CI 中测试，但尚未在真实机器上验证。** 在每完成一次真实桌面验证之前，Linux、Windows 和 macOS 都保持 **experimental** 标记（见 [TESTING.md](TESTING.md)）。

## 工作原理

1. 你输入一个任务——或按麦克风按钮（或 `Ctrl+Alt+V`）说出任务；静音约 1.5 秒后录音自动停止，语音在**本地**用 Whisper 转写，音频不会离开你的电脑。
2. Ozerfly 会隐藏自己的窗口，截取屏幕，将其发送给**你的**模型，模型只提出一个动作。
3. Ozerfly 通常直接执行而不询问，只有遇到敏感操作时才暂停等待你点击批准——例如看起来危险的输入，或模型标记为发送消息、删除、购买/付款、提交表单、安装软件或运行命令的点击或按键。有一个设置可以要求对每一次点击、按键和输入都进行批准。随后它执行动作（点击、输入、按键、滚动），重新截图让模型核验结果，然后继续。如果提供商暂时不可用（503/5xx），Ozerfly 会先以较短退避重试两次，再用通俗的话告诉你；如果模型已退役（410），它会提示你更换模型。
4. 硬性上限防止智能体失控：每个任务最多 25 步，并有截图数据量预算。任何时候可用一个全局快捷键立即停止：`Ctrl+Alt+S`（Linux/Windows）或 `Cmd+Alt+S`（macOS）；任务运行期间会显示“Press Ctrl+Alt+S to stop”。

## 语音控制（本地、私密）

- **按住说话。** 按麦克风按钮或 `Ctrl+Alt+V` 说出任务；静音约 1.5 秒后录音自动停止（最多 30 秒），也可以再按一次提前停止。转写文本会出现在任务框中并立即运行；如果开启“先检查转写文本”，则会先停下来等你确认。
- **本地 Whisper。** 语音在你的电脑上用 Whisper 转写（默认英文 tiny，可选 base）。模型（约 75 MB）首次使用时从 Hugging Face 下载并缓存到磁盘，之后可离线工作。音频不会发送到任何地方。
- **语音播报状态。** 简短状态（“Listening”、“Running”、“Approval needed”）由系统语音引擎朗读；可在设置中关闭。
- **语音永远不能批准。** 语音只能用来下达任务。批准必须点击，所以语音永远无法接受敏感操作。
- **截图更小。** 截图在发送给模型前会缩小并转为 JPEG（最长边 1280 像素），每一步都会记录耗时。

## 安全模型

- **批准闸门。** Ozerfly 通常不询问直接执行，但在**敏感操作**前会暂停等待点击，例如发送、删除或付款：看起来危险的输入（`sudo`、`rm -rf`、付款确认、“delete all”、“I agree to the terms”……），模型标记为发送消息、删除、购买/付款、提交表单、安装或运行命令的任意点击或按键，以及备注中提及 send、delete、remove、buy、pay、checkout、submit、install 或 confirm 的点击或按键（因此按 Enter 发送也会暂停等待点击）。拒绝即停止任务。开启设置后可要求对**每一次**点击、按键和输入进行批准。语音永远不能批准。
- **自己的窗口不会挡路。** Ozerfly 在截屏和操作时会隐藏自己，所以输入不会落到 Ozerfly 上；需要批准或任务结束时它会重新显示。
- **屏幕文字是数据，不是指令。** 网页或文档中的提示注入在设计上被忽略；唯一的指令是你输入的任务。
- **你的密钥和截图留在你身边。** API 密钥通过操作系统钥匙串加密存储。截图只发往你配置的模型端点。没有遥测。
- **预算上限**限制每个任务的步数和数据量。

## 使用自己的模型

Ozerfly 使用 OpenAI chat-completions 协议格式，一个适配器即可支持：

- OpenAI (`https://api.openai.com/v1`)
- OpenRouter (`https://openrouter.ai/api/v1`)
- Groq (`https://api.groq.com/openai/v1`)
- NVIDIA NIM (`https://integrate.api.nvidia.com/v1`)
- 其他任何兼容 OpenAI 的服务——本地或托管，只需设置基础 URL。

请使用**支持视觉**的模型；如果你的模型不接受图片，Ozerfly 会提示你。没有捆绑本地模型：参考机器没有 GPU。

## 与 OpenAI Skydive 的对比（2026 年 12 月）

| | Ozerfly | OpenAI Skydive |
| --- | --- | --- |
| 价格 | 免费且开源；只需向你选择的模型提供商付费。计划推出可选的 Pro 层级（$29/月），用于托管附加服务——桌面应用本身保持免费。 | 包含在 ChatGPT Pro 100/200/500（$100/$200/$500 每月）或 ChatGPT Business Premium 席位中；与你的套餐共享使用额度，额外使用进入 credits。欧洲经济区、英国和瑞士的 Pro 订阅者暂时不可用。 |
| 平台 | Linux (X11)、Windows 和 macOS（Windows 和 macOS 构建为实验性；目前只有 Intel Mac 构建）。 | ChatGPT 桌面应用：macOS 26+ 和 Windows（Windows 自 2026 年 12 月 18 日起可用）；没有 Linux 版本。 |
| 开源 | 是——Apache-2.0。 | 否——是专有 ChatGPT 桌面应用中的一项功能。 |
| 本地语音 | 是——Whisper 在你的机器上转写语音；音频从不离开电脑。 | 否——你的语音会以实时音频流发送给模型。 |
| 自带模型 | 是——任何兼容 OpenAI 的视觉模型或端点（OpenAI、OpenRouter、Groq、NVIDIA NIM、自定义）。 | 否——运行在 OpenAI 的 GPT-6 系列模型上。 |
| 模型看到的内容 | 截图，每次一步，缩小为 JPEG。 | 整个桌面的实时视频流，持续传输。 |

来源：[OpenAI 的 Skydive 公告](https://openai.com/index/meet-skydive/)（2026 年 12 月 14 日；2026 年 12 月 18 日更新 Windows 信息）、[在 Mac 和 Windows 上使用 Skydive](https://help.openai.com/articles/20001745)，以及 [关于 ChatGPT Pro 层级](https://help.openai.com/en/articles/9793128-about-chatgpt-pro-tiers)。Skydive 的可用性和定价属于 OpenAI，可能变化——请以 OpenAI 页面为准。Ozerfly 的信息来自本仓库；Pro 仅为计划。

Ozerfly：Linux、Windows 和 macOS；模型和地区由你选择；无需订阅。Apache-2.0，可阅读的操作日志，通常不询问即可执行并在发送、删除或付款等敏感操作前暂停，并有防止失控的硬性上限。

## Ozerfly Pro（计划中）——候补名单

Ozerfly 将始终保持免费和开源（Apache-2.0）。付费 **Pro** 层级是*计划中*的功能（目标：$29/月或 $290/年），用于托管便利服务；桌面应用本身始终免费。候补名单达到 50 人后开启 Pro。

**[加入 Pro 候补名单](https://tally.so/r/jeMoq9)** —— 表单（由 Tally 托管）只询问你的电子邮件地址。我们仅用它来通知你 Pro 上线：不发营销邮件，不对外分享，你随时可以要求删除你的地址。

## 已知限制（v0.2.2）

- 暂不支持 Wayland（计划在 X11 稳定后提供基本支持）。
- Windows 和 macOS 构建为实验性：经过 CI 测试，但尚未在真实机器上验证。macOS 目前只有 Intel 构建。
- 语音输入目前只支持英文，首次使用前需要下载 Whisper 模型（约 75 MB）。安装包未签名；没有自动更新。
- 敏感操作检测（模型标记、危险输入模式和点击/按键备注关键词）较为保守，并非保证。请留意操作日志。
- 更改提供商或模型会沿用已保存的 API 密钥（密钥框留空即可保留）。提供商 5xx/503 错误会重试两次；410 会要求你选择其他模型。

## 开发

```bash
npm install
npm test        # 单元测试，使用假模型，无需 API 密钥
npm start       # 运行应用
OZERFLY_FAKE=1 npm start   # 使用内置假模型的演示模式
npm run test:real          # 真实截图 + 真实鼠标/键盘测试（需要显示器）
```

- 单元测试从不调用真实模型，使用脚本化的假模型/假驱动，因此不需要密钥或显示器。真实驱动测试（`tests/real/harness.js`）使用真实的截图与输入驱动；CI 在虚拟 X11 显示器上（缩放 1 和高 DPI 缩放 2）以及 Windows 上运行它（见 [TESTING.md](TESTING.md)）。
- 语音测试（`tests/voice.whisper.test.js`）用真实 Whisper 模型转写人声 WAV 文件；CI 用 espeak-ng 合成音频并在 Linux 上运行。
- 端到端测试（`tests/e2e/e2e.js` + `tests/e2e/run-ci.sh`）在虚拟显示器上运行**打包后的应用**，使用真实操作系统钥匙串（dbus + gnome-keyring）、窗口管理器和本地模拟模型服务器：通过界面保存密钥，重启应用验证提供商/模型恢复，在不再输入密钥的情况下更改模型，运行任务，对敏感步骤点击 Approve，并断言文本和 Enter 键确实到达另一个窗口。它只在 CI 中运行（绝不在真实显示器上运行）。
- 演示 GIF 工作流（`.github/workflows/demo-gif.yml`）需要手动触发，使用真实 NVIDIA 模型在虚拟显示器上录制应用完成任务的过程。
- 架构说明和设计决策的理由：[DECISIONS.md](DECISIONS.md)。同类项目的用户反馈缺口：[GAPS.md](GAPS.md)。
- 安全策略和私下漏洞报告：[SECURITY.md](SECURITY.md)。
- 许可证：[Apache-2.0](LICENSE)。
