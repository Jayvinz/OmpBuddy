# OmpBuddy 项目规则

## CI / 发版
- 提交、推送或覆盖 tag 触发 GitHub Actions CI 后，不要在会话中等待 CI 完成（不要用 `gh run watch` 阻塞等待）；报告触发的 run ID 即可，由用户自行查看结果。
