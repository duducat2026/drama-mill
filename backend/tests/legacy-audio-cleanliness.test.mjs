/**
 * U3 改写自 remove-audio-tts-structure.test.mjs：
 * 旧「一刀切删音频」语义升级为「历史音频链路残留清洁性」——
 * 继续封禁 2026-10 下线的旧设计（voice_assigner agent / ai_voices 表 / audio_config_id /
 * minimax-tts / voiceStyle 列 / generate-tts 端点），U3 新链路正向结构由
 * audio-pipeline-structure.test.mjs 锁定，两者边界互斥。
 */
import { readFileSync, existsSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readEpisodeRouteSources } from './helpers/episode-route-sources.mjs'
import { readSchemaSources } from './helpers/schema-sources.mjs'
import { readMysqlSchemaSources } from './helpers/mysql-schema-sources.mjs'
import { readAgentsIndexSources } from './helpers/agents-index-sources.mjs'

const root = new URL('..', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')
const exists = (path) => existsSync(new URL(path, root))

test('legacy voice-assigner agent and tools stay removed', () => {
  const agents = readAgentsIndexSources(root)
  const skills = read('src/agents/skills.ts')

  assert.doesNotMatch(agents, /voice_assigner/)
  assert.doesNotMatch(agents, /createVoiceTools/)
  assert.doesNotMatch(skills, /voice_assigner/)
  assert.equal(exists('src/agents/tools/voice-tools.ts'), false)
  assert.equal(exists('workspace/skills/voice_assigner/SKILL.md'), false)
})

test('legacy audio service artifacts stay removed (U3 uses new pipeline only)', () => {
  const index = read('src/index.ts')
  const ai = read('src/services/ai.ts')
  const registry = read('src/services/adapters/registry.ts')

  // 旧配置字段与旧路由：U3 走 tts serviceType + voices.ts，绝不允许复活
  // （不用裸 /audio/：U3 注释合法提及 /audio/speech 端点路径）
  assert.doesNotMatch(index, /aiVoices/)
  assert.doesNotMatch(ai, /'audio'/)
  assert.doesNotMatch(ai, /getAudioConfig/)
  assert.doesNotMatch(registry, /minimax-tts/)
  assert.equal(exists('src/routes/aiVoices.ts'), false)
  assert.equal(exists('src/services/adapters/minimax-tts.ts'), false)
  assert.match(read('src/services/adapters/volcengine-video.ts'), /generate_audio:\s*record\.generateAudio/)
  assert.doesNotMatch(read('src/services/adapters/volcengine-video.ts'), /generate_audio:\s*false/)
})

test('legacy TTS endpoints and audio-specific schema fields stay removed', () => {
  const episodes = readEpisodeRouteSources(root)
  const storyboards = read('src/routes/storyboards.ts')
  const characters = read('src/routes/characters.ts')
  const schema = readSchemaSources(root)
  const mysqlSchema = readMysqlSchemaSources(root)

  assert.doesNotMatch(episodes, /audio_config_id/)
  assert.doesNotMatch(episodes, /assign_voices/)
  assert.doesNotMatch(episodes, /generate_voice_samples/)
  assert.doesNotMatch(storyboards, /generate-tts/)
  assert.doesNotMatch(storyboards, /ttsAudioUrl/)
  assert.doesNotMatch(characters, /generate-voice-sample/)
  assert.doesNotMatch(characters, /voiceStyle/)
  assert.doesNotMatch(schema, /audioConfigId/)
  assert.doesNotMatch(schema, /voiceStyle/)
  assert.doesNotMatch(schema, /voiceSampleUrl/)
  assert.doesNotMatch(schema, /voiceProvider/)
  assert.doesNotMatch(schema, /ttsAudioUrl/)
  assert.doesNotMatch(schema, /aiVoices/)
  assert.doesNotMatch(mysqlSchema, /audio_config_id/)
  assert.doesNotMatch(mysqlSchema, /voice_style/)
  assert.doesNotMatch(mysqlSchema, /voice_sample_url/)
  assert.doesNotMatch(mysqlSchema, /voice_provider/)
  assert.doesNotMatch(mysqlSchema, /tts_audio_url/)
  // 历史 ai_voices 表不复活：U3 音色存 voices 新表
  assert.doesNotMatch(mysqlSchema, /CREATE TABLE IF NOT EXISTS ai_voices/)
  assert.doesNotMatch(mysqlSchema, /ai_voices/)
})
