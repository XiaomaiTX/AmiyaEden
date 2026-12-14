/**
 * 快速入口配置
 *
 * 上游模板的应用列表与快速链接演示条目（作者官网、文档、社区、B 站、
 * 分析/礼花/聊天/定价等不存在的路由）不属于本项目功能，已清空；
 * 该组件当前也未挂载。保留配置结构以便后续按需接入真实入口。
 */
import type { FastEnterConfig } from '@/types/config'

const fastEnterConfig: FastEnterConfig = {
  minWidth: 1200,
  applications: [],
  quickLinks: []
}

export default Object.freeze(fastEnterConfig)
