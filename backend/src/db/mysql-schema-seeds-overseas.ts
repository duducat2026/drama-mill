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

export type StylePresetSeed = {
  name: string
  value: string
  region?: string | null
  sortOrder: number
  prompt: string
  description: string
}

/** U5 八个出海风格；全部为系统内置，按 value 幂等补行且不覆盖用户修改。 */
export const overseasStylePresetSeeds: StylePresetSeed[] = [
  { name: '韩式复仇', value: 'korean_revenge', region: 'east_asia', sortOrder: 30, prompt: 'Korean revenge drama cinematic style, cold urban night, high contrast lighting, intense emotional close-ups, restrained color grading, sharp narrative framing', description: '高反差光影、冷调都市、强情绪特写' },
  { name: '东南亚偶像', value: 'southeast_idol', region: 'southeast_asia', sortOrder: 31, prompt: 'Southeast Asian youth idol drama style, bright tropical street scenes, light airy colors, contemporary fashion, energetic group compositions, clean commercial cinematography', description: '明亮街景、轻盈色彩、青春群像' },
  { name: '拉美电影质感', value: 'latin_cinema', region: 'latin_america', sortOrder: 32, prompt: 'Latin American cinema visual style, warm natural light, documentary handheld camera, rich environmental colors, textured urban neighborhoods, intimate dramatic performances', description: '暖色自然光、纪实手持、浓郁环境色' },
  { name: '欧美都市', value: 'western_urban', region: 'north_america', sortOrder: 33, prompt: 'Western urban drama style, modern architecture, glass reflections, crisp city lighting, tailored contemporary wardrobe, efficient visual rhythm, premium television cinematography', description: '现代建筑、玻璃反射、利落都市节奏' },
  { name: '日式校园', value: 'japanese_school', region: 'east_asia', sortOrder: 34, prompt: 'Japanese school drama style, soft daylight, tasteful school uniforms, club and classroom scenes, fresh clean compositions, youthful natural performances, delicate film color', description: '柔和日光、制服与社团场景、清爽构图' },
  { name: '美式复古', value: 'american_retro', region: 'north_america', sortOrder: 35, prompt: 'American retro period drama style, 1970s film grain, vintage neon signage, muted warm colors, nostalgic practical lighting, classic automobiles, authentic lived-in textures', description: '胶片颗粒、复古招牌、低饱和暖色' },
  { name: '欧洲写实', value: 'european_realism', region: 'europe', sortOrder: 36, prompt: 'European realist cinema style, natural performances, restrained color grading, honest skin and material textures, available light, quiet observational framing, understated drama', description: '自然表演、克制调色、真实材质' },
  { name: '废土生存', value: 'wasteland', region: 'global', sortOrder: 37, prompt: 'Post-apocalyptic wasteland survival style, weathered materials, dusty backlight, industrial ruins, practical survival gear, harsh terrain, cinematic atmospheric depth', description: '风化材质、尘埃逆光、荒原工业遗迹' },
]
