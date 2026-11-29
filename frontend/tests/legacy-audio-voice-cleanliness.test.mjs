/**
 * U3 改写自 remove-audio-voice-structure.test.mjs：前端旧「一刀切删音频」语义
 * 升级为历史残留清洁度守卫——继续封禁旧 TTS/音色设计的命名与文案；
 * U3 新链路（voiceAPI/dubAPI、DubPanel、VoiceBindingRow）正向断言由 voice-panel-structure.test.mjs 锁定。
 */
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { episodeViewSource } from './helpers/episode-sources.mjs'
import { readUseApiSources } from './helpers/use-api-sources.mjs'
import { readSettingsSources } from './helpers/settings-page-sources.mjs'
import { readDetailSources } from './helpers/detail-sources.mjs'

const appRoot = new URL('../app/', import.meta.url)
const readApp = (path) => readFileSync(new URL(path, appRoot), 'utf8')

const episodePage = episodeViewSource()
const dramaPage = readDetailSources(new URL('..', import.meta.url))
const settingsPage = readSettingsSources(new URL('..', import.meta.url))
const useApi = readUseApiSources(new URL('..', import.meta.url))

test('frontend API client keeps legacy TTS/voice endpoints removed', () => {
  // U3 新封装叫 voiceAPI/dubAPI；旧命名（generateTTS/ai-voices/voicesAPI）永久封禁
  assert.doesNotMatch(useApi, /generateTTS/)
  assert.doesNotMatch(useApi, /voiceSample/)
  assert.doesNotMatch(useApi, /voicesAPI/)
  assert.doesNotMatch(useApi, /ai-voices/)
  assert.doesNotMatch(useApi, /generate-voice-sample/)
  assert.doesNotMatch(useApi, /generate-tts/)
})

test('episode workbench keeps legacy voice-assignment controls removed', () => {
  assert.doesNotMatch(episodePage, /voice_assigner/)
  assert.doesNotMatch(episodePage, /AI 匹配声音/)
  assert.doesNotMatch(episodePage, /批量试听/)
  assert.doesNotMatch(episodePage, /角色音色/)
  assert.doesNotMatch(episodePage, /已配音色/)
  assert.doesNotMatch(episodePage, /待音色/)
  assert.doesNotMatch(episodePage, /asset-detail-voice-panel/)
  assert.doesNotMatch(episodePage, /updateCharVoice/)
  assert.doesNotMatch(episodePage, /previewVoiceSample/)
  assert.doesNotMatch(episodePage, /voiceProfiles/)
  assert.doesNotMatch(episodePage, /audioConfigs/)
  assert.doesNotMatch(episodePage, /voicesAPI/)
})

test('project and settings pages keep legacy audio service config removed', () => {
  assert.doesNotMatch(dramaPage, /audio_config_id/)
  assert.doesNotMatch(dramaPage, /audioConfigs/)
  assert.doesNotMatch(settingsPage, /voice_assigner/)
  assert.doesNotMatch(settingsPage, /音色分配/)
  // 旧 'audio' 服务类型字符串不得出现（U3 用 'tts'；不用裸 /audio/——openai 提示合法含 /audio/speech）
  assert.doesNotMatch(settingsPage, /serviceTypes[^;]*'audio'/)
  assert.doesNotMatch(settingsPage, /speech-2\.8-hd/)
  // 后端 ai.ts 白名单镜像：providersByType.tts 三厂商且无 model-router
  const cfg = readApp('composables/settings/useAiConfigs.js')
  assert.match(cfg, /tts: \['dashscope', 'openai', 'token-plan'\]/)
  assert.match(cfg, /\{ type: 'tts', label: '配音' \}/)
})
