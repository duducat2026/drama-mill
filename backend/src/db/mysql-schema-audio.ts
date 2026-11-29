/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

/**
 * MySQL — U3 音频链路：subtitles / voices 建表 + 官方预设音色种子。
 * 预设音色展示名与描述全部自写（不抄厂商音色表原名）；种子幂等：key WHERE NOT EXISTS。
 */
export const mysqlSchemaAudioStatements: string[] = [
  `CREATE TABLE IF NOT EXISTS subtitles (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    drama_id INT NOT NULL,
    episode_id INT NOT NULL,
    storyboard_id INT NOT NULL,
    seq INT NOT NULL DEFAULT 0,
    speaker VARCHAR(120),
    speaker_kind VARCHAR(8) NOT NULL DEFAULT 'role',
    character_id INT,
    text TEXT NOT NULL,
    audio_path VARCHAR(255),
    duration_ms INT,
    start_ms INT,
    end_ms INT,
    tts_task_id INT,
    status VARCHAR(16) NOT NULL DEFAULT 'pending',
    error TEXT,
    user_id INT,
    created_at VARCHAR(64) NOT NULL,
    updated_at VARCHAR(64) NOT NULL,
    deleted_at VARCHAR(64),
    INDEX idx_subtitles_episode (episode_id, status),
    INDEX idx_subtitles_sb (storyboard_id, seq)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS voices (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    \`key\` VARCHAR(64) NOT NULL,
    name VARCHAR(120) NOT NULL,
    kind VARCHAR(8) NOT NULL DEFAULT 'preset',
    provider VARCHAR(32),
    voice_ref VARCHAR(120),
    description TEXT,
    sample_path VARCHAR(255),
    origin VARCHAR(16) NOT NULL DEFAULT 'created',
    user_id INT,
    workspace_id INT,
    created_at VARCHAR(64) NOT NULL,
    updated_at VARCHAR(64) NOT NULL,
    deleted_at VARCHAR(64),
    UNIQUE KEY uk_voices_key (\`key\`),
    INDEX idx_voices_owner (user_id, kind, deleted_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
]

/** 官方预设音色（user_id NULL、origin=official）：展示名/描述自写，voice_ref 为厂商通用 ID */
export const presetVoiceSeeds = [
  { key: 'voice-narrator-quiet', name: '旁白·知性女声', provider: 'dashscope', voice_ref: 'Serena', description: '沉稳清晰的叙事声线，适合旁白与画外音。' },
  { key: 'voice-female-gentle', name: '清雅女声·晚晴', provider: 'dashscope', voice_ref: 'Cherry', description: '温柔明亮的青年女声，适配女主与邻家角色。' },
  { key: 'voice-male-calm', name: '沉稳男声·长泊', provider: 'dashscope', voice_ref: 'Ethan', description: '平实可靠的成年男声，适配导师、长官型角色。' },
  { key: 'voice-female-sweet', name: '软糯少女·初雪', provider: 'dashscope', voice_ref: 'Chelsie', description: '甜美俏皮的少女声线，适配丫鬟、学妹类角色。' },
  { key: 'voice-en-neutral', name: '中性英文·灰调', provider: 'openai', voice_ref: 'alloy', description: '均衡中性，适合出海英文样片旁白。' },
  { key: 'voice-en-male-warm', name: '英文男声·暖木', provider: 'openai', voice_ref: 'echo', description: '偏低暖男声，适配都市剧英文旁白。' },
  { key: 'voice-en-female-bright', name: '英文女声·晴野', provider: 'openai', voice_ref: 'nova', description: '清亮女声，适配出海剧女主对白。' },
  { key: 'voice-en-female-soft', name: '英文女声·微光', provider: 'openai', voice_ref: 'shimmer', description: '空灵轻柔，适合回忆与梦境段落。' },
]

export function officialVoiceSeedStatements(now: string): string[] {
  return presetVoiceSeeds.map((v) =>
    `INSERT INTO voices (\`key\`, name, kind, provider, voice_ref, description, origin, user_id, created_at, updated_at)
     SELECT '${v.key}', '${v.name}', 'preset', '${v.provider}', '${v.voice_ref}', '${v.description}', 'official', NULL, '${now}', '${now}'
     WHERE NOT EXISTS (SELECT 1 FROM voices WHERE \`key\` = '${v.key}')`)
}
